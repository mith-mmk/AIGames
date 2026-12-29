// Patolli app: iconic Aztec cross-shaped 52-square board with turquoise
// central hub sanctuary, red triangle bonus squares, jade & obsidian gemstone
// tokens, 5 clickable 3D marked patolli beans, and MoveGuide3D hover arcs.

import { loadThree } from "./medieval-three.mjs";
import { createRng } from "./medieval-util.mjs";
import { MoveGuide3D } from "./ancient-guide.mjs";
import {
    applyMove,
    boardSquare,
    BONUS_TRIANGLES,
    CENTER_SAFE,
    chooseAiMove,
    countsFor,
    createGame,
    legalMoves,
    passTurn,
    rollPatolliBeans,
    TRACK_LENGTH
} from "./patolli-core.mjs";

const CELL = 0.72;

// 52 squares indexed 0..51 CCW around the 4 arms + 2x2 central hub
const SQUARE_COORDS = [
    // East arm outward (0..5) & inward (6..11) + NE hub (12)
    [1.5, 0.5], [2.5, 0.5], [3.5, 0.5], [4.5, 0.5], [5.5, 0.5], [6.5, 0.5],
    [6.5, -0.5], [5.5, -0.5], [4.5, -0.5], [3.5, -0.5], [2.5, -0.5], [1.5, -0.5],
    [0.5, -0.5],
    // North arm outward (13..18) & inward (19..24) + NW hub (25)
    [0.5, -1.5], [0.5, -2.5], [0.5, -3.5], [0.5, -4.5], [0.5, -5.5], [0.5, -6.5],
    [-0.5, -6.5], [-0.5, -5.5], [-0.5, -4.5], [-0.5, -3.5], [-0.5, -2.5], [-0.5, -1.5],
    [-0.5, -0.5],
    // West arm outward (26..31) & inward (32..37) + SW hub (38)
    [-1.5, -0.5], [-2.5, -0.5], [-3.5, -0.5], [-4.5, -0.5], [-5.5, -0.5], [-6.5, -0.5],
    [-6.5, 0.5], [-5.5, 0.5], [-4.5, 0.5], [-3.5, 0.5], [-2.5, 0.5], [-1.5, 0.5],
    [-0.5, 0.5],
    // South arm outward (39..44) & inward (45..50) + SE hub (51)
    [-0.5, 1.5], [-0.5, 2.5], [-0.5, 3.5], [-0.5, 4.5], [-0.5, 5.5], [-0.5, 6.5],
    [0.5, 6.5], [0.5, 5.5], [0.5, 4.5], [0.5, 3.5], [0.5, 2.5], [0.5, 1.5],
    [0.5, 0.5]
];

function squareWorld(sq) {
    const [gx, gz] = SQUARE_COORDS[sq];
    return { x: gx * CELL, z: gz * CELL };
}

function waitingWorld(player, slot) {
    if (player === 1) return { x: 2.1 + slot * 0.65, z: 2.05 };
    return { x: -2.1 - slot * 0.65, z: -2.05 };
}

function homeWorld(player, slot) {
    if (player === 1) return { x: 2.1 + slot * 0.55, z: 3.22 };
    return { x: -2.1 - slot * 0.55, z: -3.22 };
}

function pacer(ms) { return new Promise((r) => setTimeout(r, ms)); }
function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }
function setText(el, text) { if (el && text && el.textContent !== text) el.textContent = text; }

export class PatolliGame {
    constructor(container, ui) {
        if (!container) throw new TypeError("PatolliGame requires a scene container");
        this.container = container;
        this.ui = ui || {};
        this.THREE = null;
        this.renderer = null;
        this.scene = null;
        this.camera = null;
        this.raycaster = null;
        this.state = null;
        this.variantId = (ui.variantSelect && ui.variantSelect.value) || "standard";
        this.difficultyId = (ui.difficultySelect && ui.difficultySelect.value) || "medium";
        this.humanSide = ui.sideSelect && ui.sideSelect.value === "second" ? 2 : 1;
        this.rng = createRng(525252);
        this.tokenMeshes = { 1: [], 2: [] };
        this.trayLabels = {};
        this.beanMeshes = [];
        this.beanAnim = null;
        this.guide = null;
        this.hoveredIdx = null;
        this.basePrompt = "";
        this.busy = false;
        this.comToken = 0;
        this.cam = { azimuth: 0, baseAzimuth: 0, elevation: 1.04, distance: 15.6 };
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

    makeMatTexture() {
        const THREE = this.THREE;
        const c = document.createElement("canvas");
        c.width = 512; c.height = 512;
        const ctx = c.getContext("2d");
        ctx.fillStyle = "#362519"; ctx.fillRect(0, 0, 512, 512);
        for (let i = 0; i < 512; i += 16) {
            ctx.fillStyle = i % 32 === 0 ? "rgba(218,176,94,0.05)" : "rgba(18,10,4,0.22)";
            ctx.fillRect(0, i, 512, 8);
            ctx.fillRect(i, 0, 8, 512);
        }
        const tex = new THREE.CanvasTexture(c);
        tex.wrapS = THREE.RepeatWrapping; tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(4, 4); tex.colorSpace = THREE.SRGBColorSpace;
        return tex;
    }

    makeTileTexture(sq) {
        const THREE = this.THREE;
        const c = document.createElement("canvas");
        c.width = 128; c.height = 128;
        const ctx = c.getContext("2d");
        const isSafe = CENTER_SAFE.includes(sq);
        const isBonus = BONUS_TRIANGLES.includes(sq);
        const isEntry1 = sq === 0;
        const isEntry2 = sq === 26;
        const isFinish1 = sq === 51;
        const isFinish2 = sq === 25;

        ctx.fillStyle = isSafe ? "#2c7a78" : isBonus ? "#f0d49e" : isEntry1 ? "#cbe3d8" : isEntry2 ? "#e3c5be" : "#e5cda0";
        ctx.fillRect(0, 0, 128, 128);
        ctx.strokeStyle = "#3a2514";
        ctx.lineWidth = 10;
        ctx.strokeRect(5, 5, 118, 118);

        if (isBonus) {
            // Aztec red triangle bonus glyph
            ctx.fillStyle = "#b82e24";
            ctx.beginPath();
            ctx.moveTo(64, 22);
            ctx.lineTo(106, 98);
            ctx.lineTo(22, 98);
            ctx.closePath();
            ctx.fill();
            ctx.fillStyle = "#f9e7a2";
            ctx.beginPath();
            ctx.arc(64, 72, 10, 0, Math.PI * 2);
            ctx.fill();
        } else if (isSafe) {
            // Turquoise sun sanctuary glyph
            ctx.strokeStyle = "#f4d372";
            ctx.lineWidth = 6;
            ctx.beginPath();
            ctx.arc(64, 64, 30, 0, Math.PI * 2);
            ctx.stroke();
            ctx.fillStyle = "#f4d372";
            ctx.beginPath();
            ctx.arc(64, 64, 12, 0, Math.PI * 2);
            ctx.fill();
            if (isFinish1 || isFinish2) {
                ctx.fillStyle = isFinish1 ? "rgba(22,82,66,0.92)" : "rgba(130,32,24,0.92)";
                ctx.fillRect(10, 10, 62, 32);
                ctx.fillStyle = "#f9e7a2";
                ctx.font = "bold 22px Georgia, sans-serif";
                ctx.textAlign = "center";
                ctx.textBaseline = "middle";
                ctx.fillText(isFinish1 ? "翠終" : "朱終", 41, 27);
            }
        } else if (isEntry1 || isEntry2) {
            ctx.fillStyle = isEntry1 ? "#1e6e5c" : "#8f2c22";
            ctx.font = "bold 36px Georgia, serif";
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText(isEntry1 ? "翠" : "朱", 64, 48);
            ctx.font = "bold 22px Georgia, sans-serif";
            ctx.fillText("入口", 64, 88);
        } else {
            // Carved golden directional chevron pointing along CCW track order
            const [cx, cz] = SQUARE_COORDS[sq];
            const [nx, nz] = SQUARE_COORDS[(sq + 1) % 52];
            const ang = Math.atan2(nz - cz, nx - cx);
            ctx.save();
            ctx.translate(64, 64);
            ctx.rotate(ang);
            ctx.strokeStyle = "rgba(138,88,24,0.78)";
            ctx.fillStyle = "rgba(194,132,34,0.88)";
            ctx.lineWidth = 5;
            ctx.beginPath();
            ctx.moveTo(-22, 0);
            ctx.lineTo(14, 0);
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(28, 0);
            ctx.lineTo(-4, -20);
            ctx.lineTo(4, 0);
            ctx.lineTo(-4, 20);
            ctx.closePath();
            ctx.fill();
            ctx.restore();
        }
        const tex = new THREE.CanvasTexture(c);
        tex.colorSpace = THREE.SRGBColorSpace;
        return tex;
    }

    makeTrayLabel(text, isGoal) {
        const THREE = this.THREE;
        const c = document.createElement("canvas");
        c.width = 192; c.height = 52;
        const tex = new THREE.CanvasTexture(c);
        tex.colorSpace = THREE.SRGBColorSpace;
        const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
        const sprite = new THREE.Sprite(mat);
        sprite.scale.set(1.55, 0.42, 1);
        sprite.userData.canvas = c;
        sprite.userData.texture = tex;
        this.updateTrayLabel(sprite, text, isGoal);
        return sprite;
    }

    updateTrayLabel(sprite, text, isGoal) {
        const c = sprite.userData.canvas;
        const ctx = c.getContext("2d");
        ctx.clearRect(0, 0, c.width, c.height);
        ctx.fillStyle = isGoal ? "rgba(42,32,16,0.92)" : "rgba(28,22,16,0.88)";
        ctx.strokeStyle = isGoal ? "#f0cf72" : "#9c8364";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.roundRect(4, 4, c.width - 8, c.height - 8, 12);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = isGoal ? "#f9e7a2" : "#e6d8be";
        ctx.font = "bold 24px Georgia, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(String(text), c.width / 2, c.height / 2 + 1);
        sprite.userData.texture.needsUpdate = true;
    }

    syncTrayLabels() {
        const p1Owner = this.humanSide === 1 ? "あなた" : "相手";
        const p2Owner = this.humanSide === 2 ? "あなた" : "相手";
        if (this.trayLabels.p1Wait) this.updateTrayLabel(this.trayLabels.p1Wait, p1Owner + " 待機", false);
        if (this.trayLabels.p1Goal) this.updateTrayLabel(this.trayLabels.p1Goal, p1Owner + " ゴール", true);
        if (this.trayLabels.p2Wait) this.updateTrayLabel(this.trayLabels.p2Wait, p2Owner + " 待機", false);
        if (this.trayLabels.p2Goal) this.updateTrayLabel(this.trayLabels.p2Goal, p2Owner + " ゴール", true);
    }

    makeBeanMaterials() {
        const THREE = this.THREE;
        // Top (+Y) has bright white dot, bottom (-Y) is plain dark crimson bean
        const cTop = document.createElement("canvas");
        cTop.width = 64; cTop.height = 64;
        const tctx = cTop.getContext("2d");
        tctx.fillStyle = "#5c2019"; tctx.fillRect(0, 0, 64, 64);
        tctx.fillStyle = "#fbf5e4";
        tctx.beginPath(); tctx.arc(32, 32, 16, 0, Math.PI * 2); tctx.fill();
        const topTex = new THREE.CanvasTexture(cTop);
        topTex.colorSpace = THREE.SRGBColorSpace;

        const plainMat = new THREE.MeshStandardMaterial({ color: 0x5c2019, roughness: 0.35 });
        const dotMat = new THREE.MeshStandardMaterial({ map: topTex, roughness: 0.32 });
        return [plainMat, plainMat, dotMat, plainMat, plainMat, plainMat];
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

        this.scene.add(new THREE.AmbientLight(0xffe8c6, 0.66));
        this.scene.add(new THREE.HemisphereLight(0xfff0d2, 0x3b2a19, 0.56));
        const sun = new THREE.DirectionalLight(0xffdfa8, 2.0);
        sun.position.set(5, 12, 6); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
        this.scene.add(sun);

        const table = new THREE.Mesh(
            new THREE.PlaneGeometry(48, 48),
            new THREE.MeshStandardMaterial({ map: this.makeMatTexture(), roughness: 0.92 })
        );
        table.rotation.x = -Math.PI / 2; table.position.y = -0.35; table.receiveShadow = true;
        this.scene.add(table);

        // Obsidian/cedar cross base under the 52 stone tiles
        const baseMat = new THREE.MeshStandardMaterial({ color: 0x452d1a, roughness: 0.72 });
        const armH = new THREE.Mesh(new THREE.BoxGeometry(14.5 * CELL, 0.24, 2.4 * CELL), baseMat);
        armH.position.y = -0.18; armH.castShadow = true; armH.receiveShadow = true;
        this.scene.add(armH);
        const armV = new THREE.Mesh(new THREE.BoxGeometry(2.4 * CELL, 0.24, 14.5 * CELL), baseMat);
        armV.position.y = -0.18; armV.castShadow = true; armV.receiveShadow = true;
        this.scene.add(armV);

        // 52 distinct raised Aztec stone tiles
        const sideMat = new THREE.MeshStandardMaterial({ color: 0x5c3e24, roughness: 0.7 });
        const tileGeo = new THREE.BoxGeometry(CELL - 0.05, 0.14, CELL - 0.05);
        for (let sq = 0; sq < 52; sq += 1) {
            const pt = squareWorld(sq);
            const topMat = new THREE.MeshStandardMaterial({ map: this.makeTileTexture(sq), roughness: 0.55 });
            const tile = new THREE.Mesh(tileGeo, [sideMat, sideMat, topMat, sideMat, sideMat, sideMat]);
            tile.position.set(pt.x, -0.02, pt.z);
            tile.receiveShadow = true;
            this.scene.add(tile);
        }

        // Distinct start ("待機") and goal ("ゴール") trays + owner badges for both sides
        const waitTrayMat = new THREE.MeshStandardMaterial({ color: 0x3f3023, roughness: 0.9 });
        const p1GoalMat = new THREE.MeshStandardMaterial({ color: 0x1e574c, roughness: 0.72 });
        const p2GoalMat = new THREE.MeshStandardMaterial({ color: 0x6b251e, roughness: 0.72 });
        const trimMat = new THREE.MeshStandardMaterial({ color: 0xe6be5c, roughness: 0.35, metalness: 0.65 });
        const addTray = (x, z, w, d, mat, bordered) => {
            const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.08, d), mat);
            m.position.set(x, -0.3, z);
            m.receiveShadow = true;
            this.scene.add(m);
            if (bordered) {
                const frame = new THREE.Mesh(new THREE.BoxGeometry(w + 0.1, 0.04, d + 0.1), trimMat);
                frame.position.set(x, -0.32, z);
                this.scene.add(frame);
            }
        };
        addTray(3.08, 2.05, 2.68, 0.82, waitTrayMat, false);
        addTray(2.93, 3.22, 2.48, 0.82, p1GoalMat, true);
        addTray(-3.08, -2.05, 2.68, 0.82, waitTrayMat, false);
        addTray(-2.93, -3.22, 2.48, 0.82, p2GoalMat, true);

        const p1WaitLbl = this.makeTrayLabel("あなた 待機", false);
        p1WaitLbl.position.set(3.05, 0.02, 1.32);
        this.scene.add(p1WaitLbl);
        const p1GoalLbl = this.makeTrayLabel("あなた ゴール", true);
        p1GoalLbl.position.set(3.05, 0.02, 3.92);
        this.scene.add(p1GoalLbl);
        const p2WaitLbl = this.makeTrayLabel("相手 待機", false);
        p2WaitLbl.position.set(-3.05, 0.02, -1.32);
        this.scene.add(p2WaitLbl);
        const p2GoalLbl = this.makeTrayLabel("相手 ゴール", true);
        p2GoalLbl.position.set(-3.05, 0.02, -3.92);
        this.scene.add(p2GoalLbl);
        this.trayLabels = { p1Wait: p1WaitLbl, p1Goal: p1GoalLbl, p2Wait: p2WaitLbl, p2Goal: p2GoalLbl };

        // Woven tray + 5 clickable 3D patolli beans in the SW open quadrant
        const tray = new THREE.Mesh(
            new THREE.CylinderGeometry(1.38, 1.48, 0.12, 28),
            new THREE.MeshStandardMaterial({ color: 0x4e3522, roughness: 0.88 })
        );
        tray.position.set(-3.1, -0.26, 2.95);
        tray.receiveShadow = true;
        tray.userData.isBean = true;
        this.scene.add(tray);

        const beanMats = this.makeBeanMaterials();
        const beanGeo = new THREE.BoxGeometry(0.42, 0.16, 0.28);
        for (let i = 0; i < 5; i += 1) {
            const ang = (i / 5) * Math.PI * 2;
            const b = new THREE.Mesh(beanGeo, beanMats);
            b.position.set(-3.1 + Math.cos(ang) * 0.62, -0.1, 2.95 + Math.sin(ang) * 0.62);
            b.rotation.y = ang * 0.7;
            b.castShadow = true;
            b.userData.isBean = true;
            this.scene.add(b);
            this.beanMeshes.push(b);
        }

        // Token materials: Jade turquoise vs Obsidian vermilion
        this.p1Mat = new THREE.MeshStandardMaterial({ color: 0x2ba38f, roughness: 0.25, metalness: 0.2 });
        this.p2Mat = new THREE.MeshStandardMaterial({ color: 0xc23c2d, roughness: 0.28, metalness: 0.18 });
        this.goldTrim = new THREE.MeshStandardMaterial({ color: 0xf0c965, roughness: 0.28, metalness: 0.7 });

        this.guide = new MoveGuide3D(THREE, this.scene, 8);
        this.applyCamera();
        this.resizeObserver = new ResizeObserver(() => this.handleResize());
        this.resizeObserver.observe(this.container);
    }

    ensureTokenMeshes() {
        const THREE = this.THREE;
        for (const p of [1, 2]) {
            for (const m of this.tokenMeshes[p]) this.scene.remove(m);
            this.tokenMeshes[p] = [];
            for (let i = 0; i < this.state.variant.pieces; i += 1) {
                const grp = new THREE.Group();
                const gem = new THREE.Mesh(
                    new THREE.CylinderGeometry(0.24, 0.28, 0.22, 6),
                    p === 1 ? this.p1Mat : this.p2Mat
                );
                gem.castShadow = true;
                gem.userData.player = p;
                gem.userData.pieceIdx = i;
                grp.add(gem);
                const band = new THREE.Mesh(
                    new THREE.TorusGeometry(0.24, 0.024, 8, 16),
                    this.goldTrim
                );
                band.rotation.x = Math.PI / 2;
                band.position.y = 0.09;
                grp.add(band);
                this.scene.add(grp);
                this.tokenMeshes[p].push(grp);
            }
        }
    }

    pieceWorld(player, pieceIdx, step) {
        if (step === -1) return waitingWorld(player, pieceIdx);
        if (step >= TRACK_LENGTH) return homeWorld(player, pieceIdx);
        return squareWorld(boardSquare(player, step));
    }

    syncTokens() {
        for (const p of [1, 2]) {
            this.state.pieces[p].forEach((step, idx) => {
                const mesh = this.tokenMeshes[p][idx];
                if (!mesh) return;
                const pt = this.pieceWorld(p, idx, step);
                const y = (step === -1 || step >= TRACK_LENGTH) ? -0.22 : 0.16;
                mesh.position.set(pt.x, y, pt.z);
            });
        }
    }

    syncHighlights() {
        if (this.guide) this.guide.clearAll();
        this.hoveredIdx = null;
        if (!this.state || this.state.winner || this.state.turn !== this.humanSide || !this.state.roll || this.busy) return;
        const moves = legalMoves(this.state);
        const pts = moves.map((m) => {
            const p = this.pieceWorld(this.humanSide, m.pieceIdx, m.fromStep);
            return { x: p.x, y: m.fromStep === -1 ? -0.14 : 0.12, z: p.z };
        });
        if (this.guide) this.guide.showMovableSources(pts);
    }

    reset(variantId) {
        this.comToken += 1;
        this.busy = false;
        this.beanAnim = null;
        this.variantId = variantId;
        this.state = createGame(this.variantId);
        if (!this.THREE || !this.scene || !this.camera) return;
        this.cam.baseAzimuth = this.humanSide === 2 ? Math.PI : 0;
        this.cam.azimuth = this.cam.baseAzimuth;
        this.applyCamera();
        this.syncTrayLabels();
        this.ensureTokenMeshes();
        this.syncTokens();
        this.syncHighlights();
        this.basePrompt = this.humanSide === 2
            ? "新しい対局です。相手（翠）が先手です。"
            : "5粒の豆（または「豆を振る」）をクリックして振りましょう。";
        this.syncHUD(this.basePrompt);
        if (this.state.turn !== this.humanSide) void this.runCom(this.comToken);
    }

    restart() { this.reset(this.variantId); }
    setVariant(id) { this.reset(id); }
    setDifficulty(id) { this.difficultyId = id; }
    setSide(side) { this.humanSide = side === 2 ? 2 : 1; this.reset(this.variantId); }

    syncHUD(message) {
        const s = this.state;
        if (!s) return;
        const mine = countsFor(s, this.humanSide);
        const theirs = countsFor(s, 3 - this.humanSide);
        const turnStr = s.winner
            ? (s.winner === this.humanSide ? "あなたの勝利です" : "相手の勝利です")
            : (s.turn === this.humanSide ? "あなたの番" : "相手の番");
        const rollStr = s.roll ? ("｜出目 " + s.roll.name) : "";
        setText(this.ui.statusText, `ゴール あなた ${mine.home}/${s.variant.pieces} ・ 相手 ${theirs.home}/${s.variant.pieces}｜${turnStr}${rollStr}`);
        if (this.ui.rollButton) {
            this.ui.rollButton.disabled = Boolean(s.winner || s.turn !== this.humanSide || s.roll || this.busy);
        }
        if (message) setText(this.ui.gameMessage, message);
    }

    ensureAudio() {
        try {
            if (!this.audioCtx) {
                const AC = window.AudioContext || window.webkitAudioContext;
                if (AC) this.audioCtx = new AC();
            }
            if (this.audioCtx && this.audioCtx.state === "suspended") this.audioCtx.resume();
        } catch { this.audioCtx = null; }
    }

    playTone(freq, dur, vol) {
        if (!this.audioCtx) return;
        try {
            const osc = this.audioCtx.createOscillator();
            const gain = this.audioCtx.createGain();
            osc.type = "triangle"; osc.frequency.value = freq;
            gain.gain.setValueAtTime(vol || 0.09, this.audioCtx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.001, this.audioCtx.currentTime + dur);
            osc.connect(gain); gain.connect(this.audioCtx.destination);
            osc.start(); osc.stop(this.audioCtx.currentTime + dur + 0.02);
        } catch { /* optional */ }
    }

    animateBeans(beans) {
        return new Promise((resolve) => {
            this.playTone(580, 0.08, 0.09);
            this.beanAnim = {
                start: performance.now(),
                duration: 520,
                targets: beans.map((v) => (v ? 0 : Math.PI)),
                resolve
            };
        });
    }

    async triggerRoll() {
        this.ensureAudio();
        if (this.busy || !this.state || this.state.winner || this.state.turn !== this.humanSide || this.state.roll) return;
        this.busy = true;
        const roll = rollPatolliBeans(this.rng);
        setText(this.ui.gameMessage, "5粒の豆を振っています…");
        this.syncHUD();
        await this.animateBeans(roll.beans);
        if (this.destroyed) return;
        this.state = { ...this.state, roll };
        const moves = legalMoves(this.state);
        this.busy = false;
        if (moves.length === 0) {
            this.state = passTurn(this.state);
            this.syncHUD(roll.name + "（動かせる駒がないためパス）。相手の番です。");
            this.comToken += 1;
            void this.runCom(this.comToken);
            return;
        }
        this.syncHighlights();
        this.basePrompt = roll.name + "が出ました！光る駒を選んでください。";
        this.syncHUD(this.basePrompt);
    }

    pickObject(e) {
        const rect = this.renderer.domElement.getBoundingClientRect();
        const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        const ny = -((e.clientY - rect.top) / rect.height) * 2 + 1;
        this.raycaster.setFromCamera(new this.THREE.Vector2(nx, ny), this.camera);
        const targets = [...this.beanMeshes];
        for (const p of [1, 2]) {
            for (const grp of this.tokenMeshes[p]) {
                grp.traverse((c) => { if (c.userData.pieceIdx !== undefined) targets.push(c); });
            }
        }
        return this.raycaster.intersectObjects(targets, false);
    }

    handleHover(e) {
        if (this.busy || !this.guide || !this.state || this.state.winner || this.state.turn !== this.humanSide || !this.state.roll) return;
        const hits = this.pickObject(e);
        const hit = hits.find((h) => h.object.userData.player === this.humanSide);
        const idx = hit ? hit.object.userData.pieceIdx : null;
        if (idx === this.hoveredIdx) return;
        this.hoveredIdx = idx;
        if (idx === null) {
            this.guide.clearArc();
            if (this.basePrompt) setText(this.ui.gameMessage, this.basePrompt);
            return;
        }
        const mv = legalMoves(this.state).find((m) => m.pieceIdx === idx);
        if (!mv) {
            this.guide.clearArc();
            return;
        }
        const fp = this.pieceWorld(this.humanSide, mv.pieceIdx, mv.fromStep);
        const tp = this.pieceWorld(this.humanSide, mv.pieceIdx, mv.toStep);
        this.guide.showArc(
            { x: fp.x, y: mv.fromStep === -1 ? 0.0 : 0.25, z: fp.z },
            { x: tp.x, y: mv.toStep >= TRACK_LENGTH ? 0.0 : 0.25, z: tp.z },
            { color: mv.capturedIdx !== null ? "red" : "gold", arcHeight: 1.6 }
        );
        const notes = [];
        if (mv.isFinish) notes.push("ゴール！");
        if (mv.capturedIdx !== null) notes.push("相手の駒を捕獲！");
        if (mv.isBonus) notes.push("赤い三角マスでもう1回！");
        setText(this.ui.gameMessage, notes.length ? notes.join(" ") : (this.state.roll.name + "進みます"));
    }

    handlePointerLeave() {
        this.hoveredIdx = null;
        if (this.guide) this.guide.clearArc();
        if (!this.busy && this.basePrompt && this.state && this.state.turn === this.humanSide && !this.state.winner) {
            setText(this.ui.gameMessage, this.basePrompt);
        }
    }

    commitMove(mv) {
        this.state = applyMove(this.state, mv);
        this.syncTokens();
        this.syncHighlights();
        this.playTone(mv.capturedIdx !== null ? 800 : mv.isBonus ? 680 : 460, 0.12, 0.11);
        if (this.state.winner) {
            this.syncHUD(this.state.winner === this.humanSide ? "勝利！すべての駒がゴールしました！" : "敗北…相手が先にゴールしました。");
            return;
        }
        if (this.state.turn === this.humanSide) {
            this.basePrompt = (this.state.lastEvent || "もう一度！") + " 豆をクリックして振ってください。";
            this.syncHUD(this.basePrompt);
            return;
        }
        this.syncHUD((this.state.lastEvent ? this.state.lastEvent + " " : "") + "相手の番です。");
        this.comToken += 1;
        void this.runCom(this.comToken);
    }

    async runCom(token) {
        await pacer(520);
        while (!this.destroyed && token === this.comToken && this.state && !this.state.winner && this.state.turn !== this.humanSide) {
            const roll = rollPatolliBeans(this.rng);
            this.busy = true;
            setText(this.ui.gameMessage, "相手が豆を振っています…");
            await this.animateBeans(roll.beans);
            if (this.destroyed || token !== this.comToken) return;
            this.state = { ...this.state, roll };
            const mv = chooseAiMove(this.state, this.difficultyId, this.rng);
            this.busy = false;
            if (!mv) {
                this.state = passTurn(this.state);
                this.basePrompt = "相手は" + roll.name + "（パス）。あなたの番です。";
                this.syncHUD(this.basePrompt);
                return;
            }
            this.syncHUD("相手は" + roll.name + "を出しました。");
            const actor = this.state.turn;
            if (this.guide) {
                const fp = this.pieceWorld(actor, mv.pieceIdx, mv.fromStep);
                const tp = this.pieceWorld(actor, mv.pieceIdx, mv.toStep);
                this.guide.showArc(
                    { x: fp.x, y: mv.fromStep === -1 ? 0.0 : 0.25, z: fp.z },
                    { x: tp.x, y: mv.toStep >= TRACK_LENGTH ? 0.0 : 0.25, z: tp.z },
                    { color: mv.capturedIdx !== null ? "red" : "gold", arcHeight: 1.7 }
                );
            }
            await pacer(450);
            if (this.destroyed || token !== this.comToken) return;
            this.state = applyMove(this.state, mv);
            this.syncTokens();
            this.playTone(mv.capturedIdx !== null ? 210 : 340, 0.1, 0.09);
            await pacer(220);
            if (this.guide) this.guide.clearArc();
            if (this.destroyed || token !== this.comToken) return;
            if (this.state.winner) {
                this.syncHUD("敗北…相手がすべての駒をゴールさせました。");
                return;
            }
            if (this.state.turn !== this.humanSide) {
                this.syncHUD("相手：" + (this.state.lastEvent || "もう1回！"));
                await pacer(520);
            } else {
                this.basePrompt = (this.state.lastEvent ? "相手：" + this.state.lastEvent + " " : "") + "あなたの番です。豆を振ってください。";
                this.syncHUD(this.basePrompt);
            }
        }
    }

    startLoop() {
        const tick = (now) => {
            if (this.destroyed) return;
            if (this.beanAnim) {
                const t = Math.min(1, (now - this.beanAnim.start) / this.beanAnim.duration);
                const ease = 1 - Math.pow(1 - t, 3);
                for (let i = 0; i < this.beanMeshes.length; i += 1) {
                    const b = this.beanMeshes[i];
                    b.position.y = -0.1 + Math.sin(t * Math.PI) * 1.1;
                    b.rotation.z = (1 - ease) * Math.PI * (3 + i * 0.5) + ease * this.beanAnim.targets[i];
                }
                if (t >= 1) {
                    const done = this.beanAnim.resolve;
                    this.beanAnim = null;
                    done();
                }
            }
            this.renderer.render(this.scene, this.camera);
            this.rafId = requestAnimationFrame(tick);
        };
        this.rafId = requestAnimationFrame(tick);
    }

    applyCamera() {
        if (!this.THREE || !this.camera) return;
        const target = new this.THREE.Vector3(0, 0, 0);
        const { azimuth, elevation, distance } = this.cam;
        this.camera.position.set(
            distance * Math.cos(elevation) * Math.sin(azimuth),
            distance * Math.sin(elevation),
            distance * Math.cos(elevation) * Math.cos(azimuth)
        );
        this.camera.lookAt(target);
    }

    handleResize() {
        if (!this.renderer || !this.camera) return;
        const w = this.container.clientWidth; const h = this.container.clientHeight;
        if (!w || !h) return;
        this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
        this.renderer.setSize(w, h);
    }

    handlePointerDown(e) {
        this.ensureAudio();
        this.dragging = true; this.dragMoved = false;
        this.lastX = e.clientX; this.lastY = e.clientY;
        try { this.renderer.domElement.setPointerCapture(e.pointerId); } catch { /* optional */ }
    }

    handlePointerMove(e) {
        if (!this.dragging) { this.handleHover(e); return; }
        const dx = e.clientX - this.lastX; const dy = e.clientY - this.lastY;
        this.lastX = e.clientX; this.lastY = e.clientY;
        if (Math.abs(dx) + Math.abs(dy) > 2) this.dragMoved = true;
        if (!this.dragMoved) return;
        const b = this.cam.baseAzimuth;
        this.cam.azimuth = clamp(this.cam.azimuth - dx * 0.004, b - 0.85, b + 0.85);
        this.cam.elevation = clamp(this.cam.elevation + dy * 0.003, 0.55, 1.42);
        this.applyCamera();
    }

    handlePointerUp(e) {
        const wasDrag = this.dragMoved;
        this.dragging = false; this.dragMoved = false;
        if (wasDrag || this.busy || !this.state || this.state.winner || this.state.turn !== this.humanSide) return;
        const hits = this.pickObject(e);
        if (hits.length === 0) return;
        if (!this.state.roll) {
            if (hits.some((h) => h.object.userData.isBean)) void this.triggerRoll();
            return;
        }
        const pieceHit = hits.find((h) => h.object.userData.player === this.humanSide);
        if (!pieceHit) return;
        const mv = legalMoves(this.state).find((m) => m.pieceIdx === pieceHit.object.userData.pieceIdx);
        if (mv) this.commitMove(mv);
    }

    handleWheel(e) {
        e.preventDefault();
        const f = 1 + clamp(e.deltaY, -120, 120) * 0.0009;
        this.cam.distance = clamp(this.cam.distance * f, 8.5, 22);
        this.applyCamera();
    }

    destroy() {
        this.destroyed = true; this.comToken += 1;
        if (this.guide) this.guide.dispose();
        if (this.rafId !== null) cancelAnimationFrame(this.rafId);
        if (this.resizeObserver) this.resizeObserver.disconnect();
        if (this.renderer) this.renderer.dispose();
    }
}

function bindPatolliEvents(game) {
    const ui = game.ui;
    const on = (el, type, fn) => { if (el) el.addEventListener(type, fn); };
    on(ui.variantSelect, "change", () => game.setVariant(ui.variantSelect.value));
    on(ui.difficultySelect, "change", () => game.setDifficulty(ui.difficultySelect.value));
    on(ui.sideSelect, "change", () => game.setSide(ui.sideSelect.value === "second" ? 2 : 1));
    on(ui.rollButton, "click", () => void game.triggerRoll());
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
    const game = new PatolliGame(ui.container, ui);
    bindPatolliEvents(game);
    game.init().catch((err) => {
        console.error(err);
        if (ui.gameMessage) ui.gameMessage.textContent = "3D描画の初期化に失敗しました: " + err.message;
    });
}
