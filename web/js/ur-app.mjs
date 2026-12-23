// Royal Game of Ur app: Three.js 3D implementation of the 20-square
// Mesopotamian race game with lapis/shell tiles, rosettes, and 4 clickable
// tetrahedral dice.

import { loadThree } from "./medieval-three.mjs";
import { createRng } from "./medieval-util.mjs";
import { MoveGuide3D } from "./ancient-guide.mjs";
import {
    applyMove,
    chooseAiMove,
    countsFor,
    createGame,
    isRosette,
    legalMoves,
    passTurn,
    rollTetraDice,
    TRACK_LENGTH
} from "./ur-core.mjs";

const CELL = 1.05;

// 20 physical squares on the 8x3 dumbbell board
function tileWorld(col, row) {
    return { x: (col - 3.5) * CELL, z: row * CELL };
}

function stepToWorld(player, step) {
    const row = player === 1 ? 1 : -1;
    if (step >= 0 && step <= 3) return tileWorld(3 - step, row);
    if (step >= 4 && step <= 11) return tileWorld(step - 4, 0);
    if (step === 12) return tileWorld(7, row);
    if (step === 13) return tileWorld(6, row);
    return null;
}

function trayWorld(player, slot) {
    const rowZ = player === 1 ? 2.15 : -2.15;
    return { x: -3.2 + slot * 0.62, z: rowZ };
}

function homeWorld(player, slot) {
    const rowZ = player === 1 ? 2.15 : -2.15;
    return { x: 1.8 + slot * 0.45, z: rowZ };
}

function pacer(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function clamp(v, lo, hi) {
    return Math.min(hi, Math.max(lo, v));
}

function setText(el, text) {
    if (el && text && el.textContent !== text) el.textContent = text;
}

export class UrGame {
    constructor(container, ui) {
        if (!container) throw new TypeError("UrGame requires a scene container");
        this.container = container;
        this.ui = ui || {};
        this.THREE = null;
        this.renderer = null;
        this.scene = null;
        this.camera = null;
        this.raycaster = null;
        this.state = null;
        this.variantId = (ui.variantSelect && ui.variantSelect.value) || "finkel";
        this.difficultyId = (ui.difficultySelect && ui.difficultySelect.value) || "medium";
        this.humanSide = ui.sideSelect && ui.sideSelect.value === "second" ? 2 : 1;
        this.rng = createRng(405060);
        this.stoneMeshes = { 1: [], 2: [] };
        this.diceMeshes = [];
        this.highlightGroup = null;
        this.destRings = [];
        this.selectedRing = null;
        this.trayPads = {};
        this.guide = null;
        this.hoveredKey = null;
        this.basePrompt = "";
        this.diceAnim = null;
        this.busy = false;
        this.comToken = 0;
        this.selectedFrom = null;
        this.cam = { azimuth: 0, baseAzimuth: 0, elevation: 0.92, distance: 11.2 };
        this.dragging = false;
        this.dragMoved = false;
        this.lastX = 0;
        this.lastY = 0;
        this.rafId = null;
        this.destroyed = false;
        this.audioCtx = null;
        this.resizeObserver = null;
    }

    async init() {
        const THREE = await loadThree();
        this.THREE = THREE;
        this.buildScene();
        this.reset(this.variantId);
        this.startLoop();
    }

    makeWoodTexture() {
        const THREE = this.THREE;
        const canvas = document.createElement("canvas");
        canvas.width = 512;
        canvas.height = 512;
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#3f2a19";
        ctx.fillRect(0, 0, 512, 512);
        for (let p = 0; p < 4; p += 1) {
            ctx.fillStyle = p % 2 === 0 ? "#49311d" : "#3a2616";
            ctx.fillRect(0, p * 128, 512, 128);
            ctx.strokeStyle = "rgba(18,10,4,0.8)";
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.moveTo(0, p * 128);
            ctx.lineTo(512, p * 128);
            ctx.stroke();
        }
        const tex = new THREE.CanvasTexture(canvas);
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(3, 3);
        tex.colorSpace = THREE.SRGBColorSpace;
        return tex;
    }

    makeTileTexture(kind) {
        const THREE = this.THREE;
        const canvas = document.createElement("canvas");
        canvas.width = 256;
        canvas.height = 256;
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#263e6c"; // lapis border
        ctx.fillRect(0, 0, 256, 256);
        ctx.fillStyle = "#e8d8b4"; // shell inlay
        ctx.fillRect(16, 16, 224, 224);
        ctx.strokeStyle = "#8a5c28";
        ctx.lineWidth = 6;
        ctx.strokeRect(24, 24, 208, 208);

        if (kind === "rosette") {
            ctx.fillStyle = "#1d335c";
            ctx.fillRect(28, 28, 200, 200);
            ctx.save();
            ctx.translate(128, 128);
            for (let i = 0; i < 8; i += 1) {
                ctx.rotate(Math.PI / 4);
                ctx.fillStyle = i % 2 === 0 ? "#e7c162" : "#c74e38";
                ctx.beginPath();
                ctx.ellipse(0, -56, 22, 46, 0, 0, Math.PI * 2);
                ctx.fill();
                ctx.strokeStyle = "#f6ebd0";
                ctx.lineWidth = 3;
                ctx.stroke();
            }
            ctx.fillStyle = "#f4df9a";
            ctx.beginPath();
            ctx.arc(0, 0, 24, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
        } else if (kind === "eyes") {
            ctx.fillStyle = "#263e6c";
            for (const [x, y] of [[78, 78], [178, 78], [78, 178], [178, 178], [128, 128]]) {
                ctx.beginPath();
                ctx.arc(x, y, 22, 0, Math.PI * 2);
                ctx.fill();
                ctx.fillStyle = "#f4e6c6";
                ctx.beginPath();
                ctx.arc(x, y, 11, 0, Math.PI * 2);
                ctx.fill();
                ctx.fillStyle = "#b94932";
                ctx.beginPath();
                ctx.arc(x, y, 5, 0, Math.PI * 2);
                ctx.fill();
                ctx.fillStyle = "#263e6c";
            }
        } else if (kind === "checker") {
            const s = 44;
            for (let r = 0; r < 4; r += 1) {
                for (let c = 0; c < 4; c += 1) {
                    ctx.fillStyle = (r + c) % 2 === 0 ? "#243b68" : "#c95b3c";
                    ctx.fillRect(40 + c * s, 40 + r * s, s, s);
                }
            }
        } else {
            ctx.fillStyle = "#243b68";
            for (let r = 0; r < 3; r += 1) {
                for (let c = 0; c < 3; c += 1) {
                    ctx.beginPath();
                    ctx.moveTo(64 + c * 64, 46 + r * 64);
                    ctx.lineTo(84 + c * 64, 66 + r * 64);
                    ctx.lineTo(64 + c * 64, 86 + r * 64);
                    ctx.lineTo(44 + c * 64, 66 + r * 64);
                    ctx.closePath();
                    ctx.fill();
                }
            }
        }
        const tex = new THREE.CanvasTexture(canvas);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = 4;
        return tex;
    }

    buildScene() {
        const THREE = this.THREE;
        const w = this.container.clientWidth || 800;
        const h = this.container.clientHeight || 600;
        this.renderer = new THREE.WebGLRenderer({ antialias: true });
        this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        this.renderer.setSize(w, h);
        this.renderer.shadowMap.enabled = true;
        this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
        this.container.appendChild(this.renderer.domElement);

        this.scene = new THREE.Scene();
        this.scene.background = new THREE.Color(0x1f1711);
        this.scene.fog = new THREE.FogExp2(0x1f1711, 0.008);
        this.camera = new THREE.PerspectiveCamera(42, w / h, 0.1, 120);
        this.raycaster = new THREE.Raycaster();

        this.scene.add(new THREE.AmbientLight(0xffe6c0, 0.6));
        this.scene.add(new THREE.HemisphereLight(0xffe8c6, 0x3b2a19, 0.55));
        const sun = new THREE.DirectionalLight(0xffdba4, 2.0);
        sun.position.set(5, 10, 5);
        sun.castShadow = true;
        sun.shadow.mapSize.set(2048, 2048);
        sun.shadow.camera.left = -8;
        sun.shadow.camera.right = 8;
        sun.shadow.camera.top = 8;
        sun.shadow.camera.bottom = -8;
        this.scene.add(sun);

        const table = new THREE.Mesh(
            new THREE.PlaneGeometry(46, 46),
            new THREE.MeshStandardMaterial({ map: this.makeWoodTexture(), roughness: 0.9 })
        );
        table.rotation.x = -Math.PI / 2;
        table.position.y = -0.35;
        table.receiveShadow = true;
        this.scene.add(table);

        const matRosette = new THREE.MeshStandardMaterial({ map: this.makeTileTexture("rosette"), roughness: 0.5 });
        const matEyes = new THREE.MeshStandardMaterial({ map: this.makeTileTexture("eyes"), roughness: 0.55 });
        const matChecker = new THREE.MeshStandardMaterial({ map: this.makeTileTexture("checker"), roughness: 0.55 });
        const matDiamond = new THREE.MeshStandardMaterial({ map: this.makeTileTexture("diamond"), roughness: 0.55 });
        const woodSide = new THREE.MeshStandardMaterial({ color: 0x5c3c22, roughness: 0.72 });

        // Build 20 dumbbell tiles (col 0..7, row -1..1 except (4,±1),(5,±1))
        for (let col = 0; col < 8; col += 1) {
            for (const row of [-1, 0, 1]) {
                if (row !== 0 && (col === 4 || col === 5)) continue;
                const { x, z } = tileWorld(col, row);
                const rosette = (row !== 0 && (col === 0 || col === 6)) || (row === 0 && col === 3);
                const topMat = rosette
                    ? matRosette
                    : row === 0
                        ? (col % 2 === 0 ? matEyes : matChecker)
                        : (col % 2 === 0 ? matDiamond : matEyes);
                const tile = new THREE.Mesh(
                    new THREE.BoxGeometry(CELL * 0.97, 0.32, CELL * 0.97),
                    [woodSide, woodSide, topMat, woodSide, woodSide, woodSide]
                );
                tile.position.set(x, -0.16, z);
                tile.castShadow = true;
                tile.receiveShadow = true;
                this.scene.add(tile);
            }
        }
        // Thin cedar bridge connecting the main box and the small head
        const bridge = new THREE.Mesh(new THREE.BoxGeometry(CELL * 2.1, 0.16, CELL * 1.18), woodSide);
        bridge.position.set(tileWorld(4.5, 0).x, -0.24, 0);
        bridge.receiveShadow = true;
        this.scene.add(bridge);

        // Start trays
        for (const p of [1, 2]) {
            const z = p === 1 ? 2.15 : -2.15;
            const pad = new THREE.Mesh(
                new THREE.BoxGeometry(4.5, 0.08, 0.92),
                new THREE.MeshStandardMaterial({ color: p === 1 ? 0x2c4268 : 0x5c2b21, roughness: 0.78 })
            );
            pad.position.set(-1.35, -0.31, z);
            pad.receiveShadow = true;
            pad.userData.trayPlayer = p;
            this.scene.add(pad);
            this.trayPads[p] = pad;
        }

        // 4 Tetrahedral dice on the left side
        const dieGeo = new THREE.TetrahedronGeometry(0.42, 0);
        const pipGeo = new THREE.SphereGeometry(0.085, 10, 8);
        const pipMat = new THREE.MeshStandardMaterial({ color: 0xf4e8c4, roughness: 0.3 });
        const bodyMat = new THREE.MeshStandardMaterial({ color: 0x1e2c44, roughness: 0.4, metalness: 0.15 });
        const posAttr = dieGeo.attributes.position;
        const uniqueVerts = [];
        for (let i = 0; i < posAttr.count; i += 1) {
            const vx = posAttr.getX(i);
            const vy = posAttr.getY(i);
            const vz = posAttr.getZ(i);
            if (!uniqueVerts.some((u) => Math.hypot(u.x - vx, u.y - vy, u.z - vz) < 0.05)) {
                uniqueVerts.push({ x: vx, y: vy, z: vz });
            }
        }
        for (let i = 0; i < 4; i += 1) {
            const group = new THREE.Group();
            const die = new THREE.Mesh(dieGeo, bodyMat);
            die.castShadow = true;
            die.userData.dieIndex = i;
            group.add(die);
            // Two marked vertices represent 1/2 chance of marking up when rolled
            for (let v = 0; v < 2 && v < uniqueVerts.length; v += 1) {
                const pip = new THREE.Mesh(pipGeo, pipMat);
                pip.position.set(uniqueVerts[v].x * 0.92, uniqueVerts[v].y * 0.92, uniqueVerts[v].z * 0.92);
                pip.userData.dieIndex = i;
                group.add(pip);
            }
            const x = -5.45 + (i % 2) * 0.92;
            const z = -0.55 + Math.floor(i / 2) * 1.1;
            group.position.set(x, -0.04, z);
            group.userData.baseX = x;
            group.userData.baseZ = z;
            this.scene.add(group);
            this.diceMeshes.push(group);
        }

        // Highlights
        const goldMat = new THREE.MeshStandardMaterial({
            color: 0xe6be5c, emissive: 0x997319, emissiveIntensity: 0.85, roughness: 0.35
        });
        const redMat = new THREE.MeshStandardMaterial({
            color: 0xc9422e, emissive: 0x7d2115, emissiveIntensity: 0.9, roughness: 0.35
        });
        this.selectedRing = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.045, 10, 32), goldMat);
        this.selectedRing.rotation.x = Math.PI / 2;
        this.selectedRing.position.y = 0.04;
        this.selectedRing.visible = false;
        this.scene.add(this.selectedRing);
        this.destRings = [];
        for (let i = 0; i < 6; i += 1) {
            const r = new THREE.Mesh(new THREE.TorusGeometry(0.4, 0.05, 10, 32), goldMat.clone());
            r.userData.goldMat = r.material;
            r.userData.redMat = redMat;
            r.rotation.x = Math.PI / 2;
            r.position.y = 0.05;
            r.visible = false;
            this.scene.add(r);
            this.destRings.push(r);
        }

        // Subtle flat golden directional chevrons along the Ur path turns
        const chevMat = new THREE.MeshStandardMaterial({ color: 0xe8c468, roughness: 0.35, metalness: 0.6 });
        const chevGeo = new THREE.ConeGeometry(0.11, 0.24, 3);
        const addChev = (x, z, rotY) => {
            const c = new THREE.Mesh(chevGeo, chevMat);
            c.rotation.x = Math.PI / 2;
            c.rotation.z = rotY;
            c.scale.set(1, 1, 0.25);
            c.position.set(x, 0.015, z);
            this.scene.add(c);
        };
        for (const row of [-1, 1]) {
            const z = row * CELL;
            addChev(tileWorld(2.5, row).x, z, Math.PI / 2);  // start left
            addChev(tileWorld(0, row).x, row * CELL * 0.52, row > 0 ? Math.PI : 0); // turn to center
            addChev(tileWorld(7, row).x, row * CELL * 0.52, row > 0 ? 0 : Math.PI); // turn to finish
            addChev(tileWorld(6.5, row).x, z, Math.PI / 2);  // finish left
        }
        addChev(tileWorld(4.5, 0).x, 0, -Math.PI / 2); // center bridge rightward

        this.guide = new MoveGuide3D(THREE, this.scene, 10);
        this.applyCamera();
        this.resizeObserver = new ResizeObserver(() => this.handleResize());
        this.resizeObserver.observe(this.container);
    }

    buildStoneMeshes() {
        const THREE = this.THREE;
        for (const p of [1, 2]) {
            for (const m of this.stoneMeshes[p]) this.scene.remove(m);
            this.stoneMeshes[p] = [];
            const count = this.state.variant.stones;
            const mainMat = new THREE.MeshStandardMaterial({
                color: p === 1 ? 0xefe3c2 : 0x2a1f1c, roughness: 0.42, metalness: 0.08
            });
            const dotMat = new THREE.MeshStandardMaterial({
                color: p === 1 ? 0x264b8a : 0xd05338, roughness: 0.35, metalness: 0.15
            });
            for (let i = 0; i < count; i += 1) {
                const g = new THREE.Group();
                const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.34, 0.14, 24), mainMat);
                disc.position.y = 0.07;
                disc.castShadow = true;
                disc.receiveShadow = true;
                g.add(disc);
                for (let d = 0; d < 5; d += 1) {
                    const dot = new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 8), dotMat);
                    if (d === 0) dot.position.set(0, 0.15, 0);
                    else {
                        const a = ((d - 1) / 4) * Math.PI * 2;
                        dot.position.set(Math.cos(a) * 0.16, 0.15, Math.sin(a) * 0.16);
                    }
                    g.add(dot);
                }
                g.traverse((c) => {
                    c.userData.stonePlayer = p;
                    c.userData.stoneIndex = i;
                });
                this.scene.add(g);
                this.stoneMeshes[p].push(g);
            }
        }
    }

    syncStones() {
        for (const p of [1, 2]) {
            let traySlot = 0;
            let homeSlot = 0;
            this.state.stones[p - 1].forEach((pos, idx) => {
                const mesh = this.stoneMeshes[p][idx];
                if (!mesh) return;
                if (pos === -1) {
                    const pt = trayWorld(p, traySlot);
                    traySlot += 1;
                    mesh.position.set(pt.x, -0.27, pt.z);
                } else if (pos === TRACK_LENGTH) {
                    const pt = homeWorld(p, homeSlot);
                    homeSlot += 1;
                    mesh.position.set(pt.x, -0.34, pt.z);
                } else {
                    const pt = stepToWorld(p, pos);
                    mesh.position.set(pt.x, 0.01, pt.z);
                }
                mesh.traverse((c) => { c.userData.stoneFrom = pos; });
            });
        }
    }

    stoneWorld(player, pos, idx) {
        if (pos === -1) {
            let slot = 0;
            const list = this.state.stones[player - 1];
            for (let i = 0; i < idx; i += 1) {
                if (list[i] === -1) slot += 1;
            }
            const pt = trayWorld(player, slot);
            return { x: pt.x, y: -0.18, z: pt.z };
        }
        if (pos === TRACK_LENGTH) {
            const pt = homeWorld(player, 0);
            return { x: pt.x, y: -0.26, z: pt.z };
        }
        const pt = stepToWorld(player, pos);
        return { x: pt.x, y: 0.14, z: pt.z };
    }

    syncHighlights() {
        this.selectedRing.visible = false;
        for (const r of this.destRings) {
            r.visible = false;
            r.userData.move = null;
        }
        if (this.guide) this.guide.clearAll();
        this.hoveredKey = null;
        const s = this.state;
        if (!s || s.winner || s.turn !== this.humanSide || s.roll === null || s.roll === 0) return;
        const moves = legalMoves(s);
        if (this.guide) {
            this.guide.showMovableSources(moves.map((m) => {
                const pt = this.stoneWorld(this.humanSide, m.from, m.stoneIndex);
                return { x: pt.x, y: m.from === -1 ? -0.2 : 0.05, z: pt.z };
            }));
        }
        if (this.selectedFrom !== null) {
            const matching = moves.filter((m) => m.from === this.selectedFrom);
            if (matching.length > 0) {
                if (this.selectedFrom >= 0) {
                    const sp = stepToWorld(this.humanSide, this.selectedFrom);
                    this.selectedRing.position.set(sp.x, 0.05, sp.z);
                    this.selectedRing.visible = true;
                }
                matching.forEach((m, i) => {
                    if (i >= this.destRings.length) return;
                    const ring = this.destRings[i];
                    const pt = m.to === TRACK_LENGTH ? homeWorld(this.humanSide, 0) : stepToWorld(this.humanSide, m.to);
                    ring.position.set(pt.x, m.to === TRACK_LENGTH ? -0.26 : 0.06, pt.z);
                    ring.material = m.capture ? ring.userData.redMat : ring.userData.goldMat;
                    ring.userData.move = m;
                    ring.visible = true;
                });
                return;
            }
        }
        moves.forEach((m, i) => {
            if (i >= this.destRings.length) return;
            const ring = this.destRings[i];
            const pt = m.to === TRACK_LENGTH ? homeWorld(this.humanSide, 0) : stepToWorld(this.humanSide, m.to);
            ring.position.set(pt.x, m.to === TRACK_LENGTH ? -0.26 : 0.06, pt.z);
            ring.material = m.capture ? ring.userData.redMat : ring.userData.goldMat;
            ring.userData.move = m;
            ring.visible = true;
        });
    }

    snapDice(dice) {
        this.diceMeshes.forEach((group, i) => {
            const val = dice ? dice[i] : 0;
            // Upright white pip points up when val === 1
            group.position.set(group.userData.baseX, -0.04, group.userData.baseZ);
            group.rotation.set(val === 1 ? 0 : Math.PI, i * 0.9, val === 1 ? 0 : 0.5);
        });
    }

    animateDice(dice) {
        this.diceAnim = { until: performance.now() + 560, dice: dice.slice() };
    }

    reset(variantId) {
        this.comToken += 1;
        this.variantId = variantId;
        this.busy = false;
        this.diceAnim = null;
        this.selectedFrom = null;
        this.state = createGame(this.variantId);
        if (!this.THREE || !this.scene || !this.camera) return;
        this.cam.baseAzimuth = this.humanSide === 2 ? Math.PI : 0;
        this.cam.azimuth = this.cam.baseAzimuth;
        this.applyCamera();
        this.buildStoneMeshes();
        this.syncStones();
        this.snapDice([1, 0, 1, 0]);
        this.syncHighlights();
        this.syncHUD(this.humanSide === 2
            ? "新しい対局です。相手が先手です。"
            : "新しい対局です。ダイス（または左の4面体）を振ってください。");
        this.updateControls();
        if (this.state.turn !== this.humanSide) void this.runCom(this.comToken);
    }

    restart() {
        this.reset(this.variantId);
    }

    setVariant(id) {
        this.reset(id);
    }

    setDifficulty(id) {
        this.difficultyId = id;
    }

    setSide(side) {
        this.humanSide = side === 2 ? 2 : 1;
        this.reset(this.variantId);
    }

    syncHUD(message) {
        const s = this.state;
        if (!s) return;
        const h = countsFor(s, this.humanSide);
        const c = countsFor(s, 3 - this.humanSide);
        const rollStr = s.roll !== null ? "｜出目 " + s.roll : "";
        const turnStr = s.winner
            ? (s.winner === this.humanSide ? "あなたの勝利です" : "相手の勝利です")
            : (s.turn === this.humanSide ? "あなたの番" : "相手の番");
        setText(
            this.ui.statusText,
            "ゴール あなた " + h.home + "/" + s.variant.stones +
            "・相手 " + c.home + "/" + s.variant.stones +
            "｜控え " + h.tray + "/" + c.tray + rollStr + "｜" + turnStr
        );
        if (message) setText(this.ui.gameMessage, message);
        this.updateControls();
    }

    updateControls() {
        if (!this.ui.rollButton) return;
        const canRoll = !!this.state && !this.state.winner &&
            this.state.turn === this.humanSide && this.state.roll === null && !this.busy;
        this.ui.rollButton.disabled = !canRoll;
    }

    ensureAudio() {
        try {
            if (!this.audioCtx) {
                const AC = window.AudioContext || window.webkitAudioContext;
                if (AC) this.audioCtx = new AC();
            }
            if (this.audioCtx && this.audioCtx.state === "suspended") this.audioCtx.resume();
        } catch {
            this.audioCtx = null;
        }
    }

    playTone(freq, dur, vol) {
        if (!this.audioCtx) return;
        try {
            const osc = this.audioCtx.createOscillator();
            const gain = this.audioCtx.createGain();
            osc.type = "triangle";
            osc.frequency.value = freq;
            gain.gain.setValueAtTime(vol || 0.1, this.audioCtx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.001, this.audioCtx.currentTime + dur);
            osc.connect(gain);
            gain.connect(this.audioCtx.destination);
            osc.start();
            osc.stop(this.audioCtx.currentTime + dur + 0.02);
        } catch {
            // Optional sound.
        }
    }

    async handleRoll() {
        const s = this.state;
        if (!s || s.winner || s.turn !== this.humanSide || s.roll !== null || this.busy) return;
        this.ensureAudio();
        const token = this.comToken;
        this.busy = true;
        this.updateControls();
        this.state = rollTetraDice(s, this.rng);
        this.animateDice(this.state.dice);
        this.playTone(720, 0.08, 0.1);
        await pacer(600);
        if (this.destroyed || token !== this.comToken) return;
        const moves = legalMoves(this.state);
        if (moves.length === 0) {
            this.syncHUD("出目は " + this.state.roll + "。動かせないため番を終えます…");
            await pacer(680);
            if (this.destroyed || token !== this.comToken) return;
            this.state = passTurn(this.state);
            this.busy = false;
            this.syncHighlights();
            this.syncHUD("相手の番です。");
            this.comToken += 1;
            void this.runCom(this.comToken);
            return;
        }
        this.busy = false;
        this.selectedFrom = null;
        this.syncHighlights();
        this.basePrompt = "出目は " + this.state.roll + "。駒または光るマスに合わせると行き先が出ます。";
        this.syncHUD(this.basePrompt);
    }

    previewLabel(move) {
        const fromStr = move.from === -1 ? "控え" : (move.from + 1) + "歩目";
        const toStr = move.to === TRACK_LENGTH ? "ゴール" : (move.to + 1) + "歩目";
        const tags = [];
        if (move.capture) tags.push("捕獲！");
        if (move.rosette) tags.push("ロゼット・再ロール");
        if (move.bearOff) tags.push("上がり！");
        return fromStr + " → " + toStr + (tags.length ? "（" + tags.join("・") + "）" : "");
    }

    resolveHoverMove(e) {
        const s = this.state;
        if (!s || s.winner || s.turn !== this.humanSide || s.roll === null || this.busy || !this.THREE) return null;
        const rect = this.renderer.domElement.getBoundingClientRect();
        const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        const ny = -((e.clientY - rect.top) / rect.height) * 2 + 1;
        this.raycaster.setFromCamera(new this.THREE.Vector2(nx, ny), this.camera);
        const moves = legalMoves(s);
        const stoneHits = this.raycaster.intersectObjects(this.stoneMeshes[this.humanSide], true);
        if (stoneHits.length > 0) {
            const from = stoneHits[0].object.userData.stoneFrom;
            return moves.find((m) => m.from === from) || null;
        }
        const ringHits = this.raycaster.intersectObjects(this.destRings.filter((r) => r.visible), false);
        if (ringHits.length > 0 && ringHits[0].object.userData.move) {
            return ringHits[0].object.userData.move;
        }
        const trayPad = this.trayPads[this.humanSide];
        if (trayPad && this.raycaster.intersectObject(trayPad, false).length > 0) {
            return moves.find((m) => m.from === -1) || null;
        }
        return null;
    }

    handleHover(e) {
        if (!this.guide) return;
        const mv = this.resolveHoverMove(e);
        const key = mv ? mv.from + "->" + mv.to : null;
        if (key === this.hoveredKey) return;
        this.hoveredKey = key;
        if (!mv) {
            this.guide.clearArc();
            if (this.basePrompt && this.state && this.state.turn === this.humanSide && this.state.roll !== null) {
                setText(this.ui.gameMessage, this.basePrompt);
            }
            return;
        }
        const fromPt = this.stoneWorld(this.humanSide, mv.from, mv.stoneIndex);
        const toPt = this.stoneWorld(this.humanSide, mv.to, mv.stoneIndex);
        this.guide.showArc(fromPt, toPt, { color: mv.capture ? "red" : "gold" });
        setText(this.ui.gameMessage, this.previewLabel(mv));
    }

    handlePointerLeave() {
        if (!this.guide || this.hoveredKey === null) return;
        this.hoveredKey = null;
        this.guide.clearArc();
        if (this.basePrompt && this.state && this.state.turn === this.humanSide && this.state.roll !== null) {
            setText(this.ui.gameMessage, this.basePrompt);
        }
    }

    commitMove(move) {
        this.state = applyMove(this.state, move);
        this.selectedFrom = null;
        this.syncStones();
        this.syncHighlights();
        const ev = this.state.lastEvents || [];
        if (ev.includes("capture")) this.playTone(180, 0.16, 0.15);
        else if (ev.includes("rosette")) this.playTone(880, 0.14, 0.12);
        else this.playTone(460, 0.08, 0.1);
        if (this.state.winner) {
            this.syncHUD(this.state.winner === this.humanSide
                ? "勝利！すべての駒をゴールさせました！"
                : "敗北…ロゼット（花模様）を活かすのが鍵です。");
            return;
        }
        if (this.state.extraTurn) {
            this.syncHUD("ロゼットに止まりました！もう一度ダイスを振れます。");
            return;
        }
        const notes = [];
        if (ev.includes("capture")) notes.push("相手の駒を振り出しに戻しました！");
        if (ev.includes("bearOff")) notes.push("ゴール！");
        this.syncHUD((notes.join(" ") || "移動しました。") + " 相手の番です。");
        this.comToken += 1;
        void this.runCom(this.comToken);
    }

    async runCom(token) {
        await pacer(520);
        while (!this.destroyed && token === this.comToken && this.state && !this.state.winner && this.state.turn !== this.humanSide) {
            this.state = rollTetraDice(this.state, this.rng);
            this.animateDice(this.state.dice);
            this.playTone(620, 0.07, 0.08);
            this.syncHUD("相手が振りました（出目 " + this.state.roll + "）…");
            await pacer(640);
            if (this.destroyed || token !== this.comToken) return;
            const moves = legalMoves(this.state);
            if (moves.length === 0) {
                this.state = passTurn(this.state);
                this.syncHUD("相手は動けませんでした。あなたの番です。");
                return;
            }
            const mv = chooseAiMove(this.state, this.difficultyId, this.rng);
            this.state = applyMove(this.state, mv);
            this.syncStones();
            this.syncHighlights();
            const ev = this.state.lastEvents || [];
            if (ev.includes("capture")) this.playTone(170, 0.14, 0.13);
            else if (ev.includes("rosette")) this.playTone(760, 0.12, 0.1);
            else this.playTone(360, 0.07, 0.08);
            if (this.state.winner) {
                this.syncHUD("敗北…相手がすべての駒をゴールさせました。");
                return;
            }
            if (this.state.extraTurn) {
                this.syncHUD("相手がロゼットに止まり、もう一度振ります…");
                await pacer(480);
            } else {
                this.syncHUD(ev.includes("capture")
                    ? "駒を戻されました！あなたの番です。ダイスを振ってください。"
                    : "あなたの番です。ダイスを振ってください。");
            }
        }
    }

    startLoop() {
        const tick = () => {
            if (this.destroyed) return;
            if (this.diceAnim) {
                const now = performance.now();
                if (now < this.diceAnim.until) {
                    const t = 1 - (this.diceAnim.until - now) / 560;
                    const lift = Math.sin(t * Math.PI) * 1.1;
                    this.diceMeshes.forEach((g, i) => {
                        g.rotation.x += 0.25 + i * 0.03;
                        g.rotation.y += 0.29;
                        g.position.y = -0.04 + lift;
                    });
                } else {
                    this.snapDice(this.diceAnim.dice);
                    this.diceAnim = null;
                }
            }
            this.renderer.render(this.scene, this.camera);
            this.rafId = requestAnimationFrame(tick);
        };
        this.rafId = requestAnimationFrame(tick);
    }

    applyCamera() {
        if (!this.THREE || !this.camera) return;
        const t = new this.THREE.Vector3(0, 0, 0);
        const { azimuth, elevation, distance } = this.cam;
        this.camera.position.set(
            distance * Math.cos(elevation) * Math.sin(azimuth),
            distance * Math.sin(elevation),
            distance * Math.cos(elevation) * Math.cos(azimuth)
        );
        this.camera.lookAt(t);
    }

    handleResize() {
        if (!this.renderer || !this.camera) return;
        const w = this.container.clientWidth;
        const h = this.container.clientHeight;
        if (!w || !h) return;
        this.camera.aspect = w / h;
        this.camera.updateProjectionMatrix();
        this.renderer.setSize(w, h);
    }

    handlePointerDown(e) {
        this.ensureAudio();
        this.dragging = true;
        this.dragMoved = false;
        this.lastX = e.clientX;
        this.lastY = e.clientY;
        try { this.renderer.domElement.setPointerCapture(e.pointerId); } catch { /* optional */ }
    }

    handlePointerMove(e) {
        if (!this.dragging) {
            this.handleHover(e);
            return;
        }
        const dx = e.clientX - this.lastX;
        const dy = e.clientY - this.lastY;
        this.lastX = e.clientX;
        this.lastY = e.clientY;
        if (Math.abs(dx) + Math.abs(dy) > 2) this.dragMoved = true;
        if (!this.dragMoved) return;
        const b = this.cam.baseAzimuth;
        this.cam.azimuth = clamp(this.cam.azimuth - dx * 0.004, b - 0.9, b + 0.9);
        this.cam.elevation = clamp(this.cam.elevation + dy * 0.003, 0.45, 1.32);
        this.applyCamera();
    }

    handlePointerUp(e) {
        const wasDrag = this.dragMoved;
        this.dragging = false;
        this.dragMoved = false;
        if (wasDrag || !this.THREE || !this.state || this.busy) return;
        const rect = this.renderer.domElement.getBoundingClientRect();
        const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        const ny = -((e.clientY - rect.top) / rect.height) * 2 + 1;
        this.raycaster.setFromCamera(new this.THREE.Vector2(nx, ny), this.camera);

        // Clicking dice rolls
        if (this.state.turn === this.humanSide && this.state.roll === null && !this.state.winner) {
            if (this.raycaster.intersectObjects(this.diceMeshes, true).length > 0) {
                void this.handleRoll();
                return;
            }
        }
        if (this.state.winner || this.state.turn !== this.humanSide || this.state.roll === null) return;

        const moves = legalMoves(this.state);
        // Clicking a stone executes its move directly if unambiguous
        const myMeshes = this.stoneMeshes[this.humanSide];
        const stoneHits = this.raycaster.intersectObjects(myMeshes, true);
        if (stoneHits.length > 0) {
            const from = stoneHits[0].object.userData.stoneFrom;
            const mv = moves.find((m) => m.from === from);
            if (mv) {
                this.commitMove(mv);
                return;
            }
            this.setMessage("その駒はこの出目では動かせません。");
            return;
        }
        // Clicking destination ring
        const ringHits = this.raycaster.intersectObjects(this.destRings.filter((r) => r.visible), false);
        if (ringHits.length > 0 && ringHits[0].object.userData.move) {
            this.commitMove(ringHits[0].object.userData.move);
            return;
        }
        // Clicking tray enters a new stone
        const trayPad = this.trayPads[this.humanSide];
        if (trayPad && this.raycaster.intersectObject(trayPad, false).length > 0) {
            const enterMove = moves.find((m) => m.from === -1);
            if (enterMove) this.commitMove(enterMove);
        }
    }

    handleWheel(e) {
        e.preventDefault();
        const f = 1 + clamp(e.deltaY, -120, 120) * 0.0009;
        this.cam.distance = clamp(this.cam.distance * f, 7.5, 16.5);
        this.applyCamera();
    }

    destroy() {
        this.destroyed = true;
        this.comToken += 1;
        if (this.guide) this.guide.dispose();
        if (this.rafId !== null) cancelAnimationFrame(this.rafId);
        if (this.resizeObserver) this.resizeObserver.disconnect();
        if (this.renderer) this.renderer.dispose();
    }
}

// Keep unused import check happy
void isRosette;

function bindUrEvents(game) {
    const ui = game.ui;
    const on = (el, type, fn) => { if (el) el.addEventListener(type, fn); };
    on(ui.variantSelect, "change", () => game.setVariant(ui.variantSelect.value));
    on(ui.difficultySelect, "change", () => game.setDifficulty(ui.difficultySelect.value));
    on(ui.sideSelect, "change", () => game.setSide(ui.sideSelect.value === "second" ? 2 : 1));
    on(ui.rollButton, "click", () => { void game.handleRoll(); });
    on(ui.restartButton, "click", () => game.restart());
    on(game.container, "pointerdown", (e) => game.handlePointerDown(e));
    on(game.container, "pointermove", (e) => game.handlePointerMove(e));
    on(game.container, "pointerup", (e) => game.handlePointerUp(e));
    on(game.container, "pointerleave", () => game.handlePointerLeave());
    on(game.container, "wheel", (e) => game.handleWheel(e));
}

const ui = {
    container: document.getElementById("scene"),
    variantSelect: document.getElementById("variantSelect"),
    difficultySelect: document.getElementById("difficultySelect"),
    sideSelect: document.getElementById("sideSelect"),
    rollButton: document.getElementById("rollButton"),
    restartButton: document.getElementById("restartButton"),
    gameMessage: document.getElementById("gameMessage"),
    statusText: document.getElementById("statusText")
};

if (ui.container) {
    const game = new UrGame(ui.container, ui);
    bindUrEvents(game);
    game.init().catch((err) => {
        console.error(err);
        if (ui.gameMessage) ui.gameMessage.textContent = "3D描画の初期化に失敗しました: " + err.message;
    });
}
