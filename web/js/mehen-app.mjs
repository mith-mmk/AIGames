// Mehen app: Predynastic Egyptian coiled serpent spiral board with 60 carved
// segments, sculpted central serpent head, glossy marble pawns, sunburst Lion
// figurines, and 4 clickable flat throwing sticks.

import { loadThree } from "./medieval-three.mjs";
import { createRng } from "./medieval-util.mjs";
import { MoveGuide3D } from "./ancient-guide.mjs";
import {
    applyMove,
    chooseAiMove,
    countsFor,
    createGame,
    HEAD,
    isSafeCoil,
    legalMoves,
    LION_ESCAPED,
    passTurn,
    rollSticks,
    SEGMENTS
} from "./mehen-core.mjs";

// Archimedean spiral from outer tail (seg 0) inward to central head (seg 59)
function segWorld(seg) {
    if (seg >= HEAD) return { x: 0, z: 0 };
    const t = seg / (SEGMENTS - 1);
    const radius = 3.58 - Math.pow(t, 0.78) * 2.5;
    const angle = Math.PI * 0.45 + t * Math.PI * 5.2;
    return { x: Math.cos(angle) * radius, z: Math.sin(angle) * radius };
}

function trayWorld(player, slot) {
    const sign = player === 1 ? -1 : 1;
    return { x: sign * 4.55, z: -1.5 + slot * 0.62 };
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

export class MehenGame {
    constructor(container, ui) {
        if (!container) throw new TypeError("MehenGame requires a scene container");
        this.container = container;
        this.ui = ui || {};
        this.THREE = null;
        this.renderer = null;
        this.scene = null;
        this.camera = null;
        this.raycaster = null;
        this.state = null;
        this.variantId = (ui.variantSelect && ui.variantSelect.value) || "hunt";
        this.difficultyId = (ui.difficultySelect && ui.difficultySelect.value) || "medium";
        this.humanSide = ui.sideSelect && ui.sideSelect.value === "second" ? 2 : 1;
        this.rng = createRng(606061);
        this.pawnMeshes = { 1: [], 2: [] };
        this.lionMeshes = { 1: null, 2: null };
        this.stickMeshes = [];
        this.destRings = [];
        this.guide = null;
        this.hoveredKey = null;
        this.basePrompt = "";
        this.diceAnim = null;
        this.busy = false;
        this.comToken = 0;
        this.cam = { azimuth: 0, baseAzimuth: 0, elevation: 1.0, distance: 13.8 };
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
        ctx.fillStyle = "#3a2617";
        ctx.fillRect(0, 0, 512, 512);
        for (let p = 0; p < 4; p += 1) {
            ctx.fillStyle = p % 2 === 0 ? "#442e1d" : "#342214";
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

        this.scene.add(new THREE.AmbientLight(0xffe6c0, 0.62));
        this.scene.add(new THREE.HemisphereLight(0xffe8c6, 0x3b2a19, 0.55));
        const sun = new THREE.DirectionalLight(0xffdba4, 2.0);
        sun.position.set(5, 11, 5);
        sun.castShadow = true;
        sun.shadow.mapSize.set(2048, 2048);
        this.scene.add(sun);

        const table = new THREE.Mesh(
            new THREE.PlaneGeometry(46, 46),
            new THREE.MeshStandardMaterial({ map: this.makeWoodTexture(), roughness: 0.9 })
        );
        table.rotation.x = -Math.PI / 2;
        table.position.y = -0.34;
        table.receiveShadow = true;
        this.scene.add(table);

        // Circular limestone serpent pedestal
        const stoneDisc = new THREE.Mesh(
            new THREE.CylinderGeometry(4.05, 4.18, 0.3, 48),
            new THREE.MeshStandardMaterial({ color: 0xccb588, roughness: 0.8 })
        );
        stoneDisc.position.y = -0.15;
        stoneDisc.receiveShadow = true;
        stoneDisc.castShadow = true;
        this.scene.add(stoneDisc);

        const rim = new THREE.Mesh(
            new THREE.TorusGeometry(4.02, 0.08, 10, 64),
            new THREE.MeshStandardMaterial({ color: 0xc29940, roughness: 0.35, metalness: 0.7 })
        );
        rim.rotation.x = Math.PI / 2;
        rim.position.y = 0.01;
        this.scene.add(rim);

        // 60 carved serpent coil segments
        const matEven = new THREE.MeshStandardMaterial({ color: 0x2b7578, roughness: 0.5 });
        const matOdd = new THREE.MeshStandardMaterial({ color: 0xead8b0, roughness: 0.55 });
        const matSafe = new THREE.MeshStandardMaterial({ color: 0xd9ad42, roughness: 0.32, metalness: 0.65 });
        const segGeo = new THREE.BoxGeometry(0.36, 0.14, 0.28);
        for (let i = 0; i < HEAD; i += 1) {
            const p = segWorld(i);
            const next = segWorld(i + 1);
            const angle = Math.atan2(next.z - p.z, next.x - p.x);
            const safe = isSafeCoil(i);
            const tile = new THREE.Mesh(segGeo, safe ? matSafe : (i % 2 === 0 ? matEven : matOdd));
            tile.position.set(p.x, 0.07, p.z);
            tile.rotation.y = -angle;
            tile.receiveShadow = true;
            tile.castShadow = true;
            this.scene.add(tile);
        }

        // Sculpted golden serpent head at the center
        const headGroup = new THREE.Group();
        const headMat = new THREE.MeshStandardMaterial({ color: 0x246567, roughness: 0.38, metalness: 0.25 });
        const eyeMat = new THREE.MeshStandardMaterial({ color: 0xf4c842, emissive: 0x805508, emissiveIntensity: 0.5 });
        const headBase = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.72, 0.2, 24), matSafe);
        headBase.position.y = 0.1;
        headGroup.add(headBase);
        const skull = new THREE.Mesh(new THREE.SphereGeometry(0.38, 16, 12), headMat);
        skull.scale.set(1.15, 0.65, 1.35);
        skull.position.y = 0.3;
        skull.castShadow = true;
        headGroup.add(skull);
        for (const s of [-1, 1]) {
            const eye = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), eyeMat);
            eye.position.set(s * 0.18, 0.42, 0.24);
            headGroup.add(eye);
        }
        this.scene.add(headGroup);

        // 4 flat throwing sticks in front of the serpent disc
        const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf4e8c4, roughness: 0.5 });
        const darkMat = new THREE.MeshStandardMaterial({ color: 0x3b2416, roughness: 0.75 });
        for (let i = 0; i < 4; i += 1) {
            const stick = new THREE.Mesh(
                new THREE.BoxGeometry(1.65, 0.08, 0.24),
                [darkMat, darkMat, whiteMat, darkMat, darkMat, darkMat]
            );
            const z = 4.45 + (i - 1.5) * 0.32;
            stick.position.set(0, -0.28, z);
            stick.castShadow = true;
            stick.userData.baseX = 0;
            stick.userData.baseZ = z;
            this.scene.add(stick);
            this.stickMeshes.push(stick);
        }

        // Highlight rings
        const goldMat = new THREE.MeshStandardMaterial({
            color: 0xe6be5c, emissive: 0x997319, emissiveIntensity: 0.85, roughness: 0.35
        });
        const redMat = new THREE.MeshStandardMaterial({
            color: 0xc9422e, emissive: 0x7d2115, emissiveIntensity: 0.9, roughness: 0.35
        });
        this.destRings = [];
        for (let i = 0; i < 10; i += 1) {
            const r = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.045, 10, 28), goldMat.clone());
            r.userData.goldMat = r.material;
            r.userData.redMat = redMat;
            r.rotation.x = Math.PI / 2;
            r.position.y = 0.18;
            r.visible = false;
            this.scene.add(r);
            this.destRings.push(r);
        }

        // Golden entry chevron pointing into tail segment 0
        const p0 = segWorld(0);
        const p1 = segWorld(1);
        const startAng = Math.atan2(p1.z - p0.z, p1.x - p0.x);
        const entryArrow = new THREE.Mesh(
            new THREE.ConeGeometry(0.18, 0.42, 3),
            new THREE.MeshStandardMaterial({ color: 0xf4c842, emissive: 0x805a0e, emissiveIntensity: 0.6 })
        );
        entryArrow.rotation.x = Math.PI / 2;
        entryArrow.rotation.z = startAng + Math.PI / 2;
        entryArrow.scale.set(1, 1, 0.35);
        entryArrow.position.set(p0.x - Math.cos(startAng) * 0.56, 0.12, p0.z - Math.sin(startAng) * 0.56);
        this.scene.add(entryArrow);

        this.guide = new MoveGuide3D(THREE, this.scene, 12);
        this.applyCamera();
        this.resizeObserver = new ResizeObserver(() => this.handleResize());
        this.resizeObserver.observe(this.container);
    }

    makeLion(player) {
        const THREE = this.THREE;
        const g = new THREE.Group();
        const mat = new THREE.MeshStandardMaterial({
            color: player === 1 ? 0xefe2be : 0x26202a, roughness: 0.4, metalness: 0.12
        });
        const gold = new THREE.MeshStandardMaterial({ color: 0xdeae3a, roughness: 0.28, metalness: 0.78 });
        const body = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.23, 0.32, 16), mat);
        body.position.y = 0.16;
        body.castShadow = true;
        g.add(body);
        const mane = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.048, 8, 16), gold);
        mane.position.y = 0.42;
        g.add(mane);
        const head = new THREE.Mesh(new THREE.SphereGeometry(0.13, 14, 10), mat);
        head.position.y = 0.42;
        head.castShadow = true;
        g.add(head);
        return g;
    }

    buildPieces() {
        const THREE = this.THREE;
        for (const p of [1, 2]) {
            for (const m of this.pawnMeshes[p]) this.scene.remove(m);
            this.pawnMeshes[p] = [];
            if (this.lionMeshes[p]) this.scene.remove(this.lionMeshes[p]);
            this.lionMeshes[p] = null;

            const mat = new THREE.MeshStandardMaterial({
                color: p === 1 ? 0xf2e4c2 : 0x1e2c44, roughness: 0.22, metalness: 0.18
            });
            for (let i = 0; i < this.state.variant.pawns; i += 1) {
                const marble = new THREE.Mesh(new THREE.SphereGeometry(0.18, 18, 14), mat);
                marble.castShadow = true;
                marble.traverse((c) => {
                    c.userData.kind = "pawn";
                    c.userData.piecePlayer = p;
                    c.userData.pieceIndex = i;
                });
                this.scene.add(marble);
                this.pawnMeshes[p].push(marble);
            }
            if (this.state.variant.hasLion) {
                const lion = this.makeLion(p);
                lion.traverse((c) => {
                    c.userData.kind = "lion";
                    c.userData.piecePlayer = p;
                });
                this.scene.add(lion);
                this.lionMeshes[p] = lion;
            }
        }
    }

    syncPieces() {
        for (const p of [1, 2]) {
            let traySlot = 0;
            let headSlot = 0;
            this.state.pawns[p - 1].forEach((pos, idx) => {
                const m = this.pawnMeshes[p][idx];
                if (!m) return;
                if (pos === -1) {
                    const pt = trayWorld(p, traySlot);
                    traySlot += 1;
                    m.position.set(pt.x, -0.14, pt.z);
                } else if (pos === HEAD) {
                    const a = (headSlot / 6) * Math.PI * 2 + (p === 1 ? 0 : 0.35);
                    headSlot += 1;
                    m.position.set(Math.cos(a) * 0.44, 0.35, Math.sin(a) * 0.44);
                } else {
                    const pt = segWorld(pos);
                    m.position.set(pt.x, 0.32, pt.z);
                }
                m.userData.pieceFrom = pos;
            });
            const lion = this.lionMeshes[p];
            if (lion) {
                const lpos = this.state.lions[p - 1];
                if (lpos === -1) {
                    lion.visible = true;
                    lion.position.set(p === 1 ? -4.55 : 4.55, -0.32, 2.35);
                } else if (lpos === LION_ESCAPED) {
                    lion.visible = false;
                } else {
                    const pt = segWorld(lpos);
                    lion.visible = true;
                    lion.position.set(pt.x, lpos === HEAD ? 0.48 : 0.14, pt.z);
                }
                lion.traverse((c) => { c.userData.pieceFrom = lpos; });
            }
        }
    }

    pieceWorld(player, kind, pos, index) {
        if (kind === "lion") {
            if (pos === -1) return { x: player === 1 ? -4.55 : 4.55, y: 0.0, z: 2.35 };
            if (pos === LION_ESCAPED) {
                const pt = segWorld(0);
                return { x: pt.x - 0.55, y: 0.18, z: pt.z + 0.15 };
            }
            const pt = segWorld(pos);
            return { x: pt.x, y: pos === HEAD ? 0.55 : 0.3, z: pt.z };
        }
        if (pos === -1) {
            let slot = 0;
            const list = this.state.pawns[player - 1];
            for (let i = 0; i < index; i += 1) {
                if (list[i] === -1) slot += 1;
            }
            const pt = trayWorld(player, slot);
            return { x: pt.x, y: 0.05, z: pt.z };
        }
        if (pos === HEAD) return { x: 0, y: 0.45, z: 0 };
        const pt = segWorld(pos);
        return { x: pt.x, y: 0.32, z: pt.z };
    }

    syncHighlights() {
        for (const r of this.destRings) {
            r.visible = false;
            r.userData.move = null;
        }
        if (this.guide) this.guide.clearAll();
        this.hoveredKey = null;
        const s = this.state;
        if (!s || s.winner || s.turn !== this.humanSide || s.roll === null) return;
        const moves = legalMoves(s);
        if (this.guide) {
            this.guide.showMovableSources(moves.map((m) => {
                const pt = this.pieceWorld(this.humanSide, m.kind, m.from, m.index);
                return { x: pt.x, y: m.from === -1 ? -0.18 : 0.18, z: pt.z };
            }));
        }
        moves.forEach((m, i) => {
            if (i >= this.destRings.length) return;
            const ring = this.destRings[i];
            const pt = m.kind === "lion" && m.escaped
                ? segWorld(0)
                : segWorld(m.to);
            ring.position.set(pt.x, m.to === HEAD ? 0.25 : 0.18, pt.z);
            ring.material = m.capture ? ring.userData.redMat : ring.userData.goldMat;
            ring.userData.move = m;
            ring.visible = true;
        });
    }

    snapSticks(sticks) {
        this.stickMeshes.forEach((m, i) => {
            const up = sticks ? sticks[i] === 1 : i % 2 === 0;
            m.position.set(m.userData.baseX, -0.28, m.userData.baseZ);
            m.rotation.set(up ? 0 : Math.PI, (i - 1.5) * 0.04, 0);
        });
    }

    animateSticks(sticks) {
        this.diceAnim = { until: performance.now() + 540, sticks: sticks.slice() };
    }

    reset(variantId) {
        this.comToken += 1;
        this.variantId = variantId;
        this.busy = false;
        this.diceAnim = null;
        this.state = createGame(this.variantId);
        if (!this.THREE || !this.scene || !this.camera) return;
        this.cam.baseAzimuth = 0;
        this.cam.azimuth = 0;
        this.applyCamera();
        this.buildPieces();
        this.syncPieces();
        this.snapSticks([1, 0, 1, 0]);
        this.syncHighlights();
        this.syncHUD(this.humanSide === 2
            ? "新しい対局です。象牙（先手）から始まります。"
            : "新しい対局です。投げ棒（手前）またはボタンで振ってください。");
        this.updateControls();
        if (this.state.turn !== this.humanSide) void this.runCom(this.comToken);
    }

    restart() { this.reset(this.variantId); }
    setVariant(id) { this.reset(id); }
    setDifficulty(id) { this.difficultyId = id; }
    setSide(side) { this.humanSide = side === 2 ? 2 : 1; this.reset(this.variantId); }

    syncHUD(message) {
        const s = this.state;
        if (!s) return;
        const h = countsFor(s, this.humanSide);
        const c = countsFor(s, 3 - this.humanSide);
        const lionStr = s.variant.hasLion
            ? "｜獅子 " + (h.lion === -1 ? "眠" : h.lion === LION_ESCAPED ? "脱出" : "出陣") +
              "/" + (c.lion === -1 ? "眠" : c.lion === LION_ESCAPED ? "脱出" : "出陣")
            : "";
        const rollStr = s.roll !== null ? "｜出目 " + s.roll : "";
        const turnStr = s.winner
            ? (s.winner === this.humanSide ? "あなたの勝利です" : "相手の勝利です")
            : (s.turn === this.humanSide ? "あなたの番" : "相手の番");
        setText(
            this.ui.statusText,
            "蛇頭 あなた " + h.head + "/" + s.variant.pawns +
            "・相手 " + c.head + "/" + s.variant.pawns + lionStr + rollStr + "｜" + turnStr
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
        } catch { this.audioCtx = null; }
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
        } catch { /* optional */ }
    }

    async handleRoll() {
        const s = this.state;
        if (!s || s.winner || s.turn !== this.humanSide || s.roll !== null || this.busy) return;
        this.ensureAudio();
        const token = this.comToken;
        this.busy = true;
        this.updateControls();
        this.state = rollSticks(s, this.rng);
        this.animateSticks(this.state.sticks);
        this.playTone(720, 0.08, 0.1);
        await pacer(580);
        if (this.destroyed || token !== this.comToken) return;
        if (legalMoves(this.state).length === 0) {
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
        this.syncHighlights();
        this.basePrompt = "出目は " + this.state.roll + "。駒または光るマスに合わせると行き先が出ます。";
        this.syncHUD(this.basePrompt);
    }

    previewLabel(move) {
        if (move.kind === "lion") {
            const toStr = move.escaped ? "尾から脱出！" : (move.to + 1) + "節";
            return "獅子：" + (move.from + 1) + "節 → " + toStr + (move.capture ? "（捕獲！）" : "");
        }
        const fromStr = move.from === -1 ? "控え" : (move.from + 1) + "節";
        const toStr = move.reachedHead ? "蛇頭（ゴール）" : (move.to + 1) + "節";
        const tags = [];
        if (move.capture) tags.push("捕獲！");
        if (isSafeCoil(move.to)) tags.push("安全マス");
        return "玉：" + fromStr + " → " + toStr + (tags.length ? "（" + tags.join("・") + "）" : "");
    }

    resolveHoverMove(e) {
        const s = this.state;
        if (!s || s.winner || s.turn !== this.humanSide || s.roll === null || this.busy || !this.THREE) return null;
        const rect = this.renderer.domElement.getBoundingClientRect();
        const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        const ny = -((e.clientY - rect.top) / rect.height) * 2 + 1;
        this.raycaster.setFromCamera(new this.THREE.Vector2(nx, ny), this.camera);
        const moves = legalMoves(s);
        const pickables = [...this.pawnMeshes[this.humanSide]];
        if (this.lionMeshes[this.humanSide] && this.lionMeshes[this.humanSide].visible) {
            pickables.push(this.lionMeshes[this.humanSide]);
        }
        const hits = this.raycaster.intersectObjects(pickables, true);
        if (hits.length > 0) {
            const obj = hits[0].object;
            return moves.find((m) => m.kind === obj.userData.kind && m.from === obj.userData.pieceFrom) || null;
        }
        const ringHits = this.raycaster.intersectObjects(this.destRings.filter((r) => r.visible), false);
        if (ringHits.length > 0 && ringHits[0].object.userData.move) {
            return ringHits[0].object.userData.move;
        }
        return null;
    }

    handleHover(e) {
        if (!this.guide) return;
        const mv = this.resolveHoverMove(e);
        const key = mv ? mv.kind + ":" + mv.from + "->" + mv.to : null;
        if (key === this.hoveredKey) return;
        this.hoveredKey = key;
        if (!mv) {
            this.guide.clearArc();
            if (this.basePrompt && this.state && this.state.turn === this.humanSide && this.state.roll !== null) {
                setText(this.ui.gameMessage, this.basePrompt);
            }
            return;
        }
        const fromPt = this.pieceWorld(this.humanSide, mv.kind, mv.from, mv.index);
        const toPt = this.pieceWorld(this.humanSide, mv.kind, mv.to, mv.index);
        this.guide.showArc(fromPt, toPt, { color: mv.capture ? "red" : "gold", arcHeight: 1.35 });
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
        this.syncPieces();
        this.syncHighlights();
        const ev = this.state.lastEvents || [];
        if (ev.includes("lionCapture") || ev.includes("capture")) this.playTone(180, 0.16, 0.15);
        else if (ev.includes("awaken") || ev.includes("escape")) this.playTone(880, 0.16, 0.13);
        else this.playTone(460, 0.08, 0.1);
        if (this.state.winner) {
            this.syncHUD(this.state.winner === this.humanSide
                ? "勝利！ミーヘンの蛇を制しました！"
                : "敗北…金の安全マスと獅子の出陣を活かしましょう。");
            return;
        }
        const notes = [];
        if (ev.includes("awaken")) notes.push("獅子が蛇頭から目覚めました！");
        if (ev.includes("lionCapture")) notes.push("獅子が相手の駒を捕らえました！");
        if (ev.includes("escape")) notes.push("獅子が尾から脱出！");
        if (ev.includes("capture")) notes.push("相手の駒を戻しました！");
        if (this.state.extraTurn) {
            this.syncHUD((notes.join(" ") || "移動しました。") + " もう一度振れます！");
            return;
        }
        this.syncHUD((notes.join(" ") || "移動しました。") + " 相手の番です。");
        this.comToken += 1;
        void this.runCom(this.comToken);
    }

    async runCom(token) {
        await pacer(520);
        while (!this.destroyed && token === this.comToken && this.state && !this.state.winner && this.state.turn !== this.humanSide) {
            this.state = rollSticks(this.state, this.rng);
            this.animateSticks(this.state.sticks);
            this.playTone(620, 0.07, 0.08);
            this.syncHUD("相手が振りました（出目 " + this.state.roll + "）…");
            await pacer(600);
            if (this.destroyed || token !== this.comToken) return;
            const moves = legalMoves(this.state);
            if (moves.length === 0) {
                this.state = passTurn(this.state);
                this.syncHUD("相手は動けませんでした。あなたの番です。");
                return;
            }
            const mv = chooseAiMove(this.state, this.difficultyId, this.rng);
            this.state = applyMove(this.state, mv);
            this.syncPieces();
            this.syncHighlights();
            if (this.state.winner) {
                this.syncHUD("敗北…相手がミーヘンを制しました。");
                return;
            }
            if (this.state.extraTurn) {
                this.syncHUD("相手がもう一度振ります…");
                await pacer(480);
            } else {
                this.syncHUD("あなたの番です。投げ棒を振ってください。");
            }
        }
    }

    startLoop() {
        const tick = () => {
            if (this.destroyed) return;
            if (this.diceAnim) {
                const now = performance.now();
                if (now < this.diceAnim.until) {
                    const t = 1 - (this.diceAnim.until - now) / 540;
                    const lift = Math.sin(t * Math.PI) * 1.1;
                    this.stickMeshes.forEach((m, i) => {
                        m.rotation.x += 0.32 + i * 0.02;
                        m.position.y = -0.28 + lift;
                    });
                } else {
                    this.snapSticks(this.diceAnim.sticks);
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
        const t = new this.THREE.Vector3(0, 0, 0.3);
        const { azimuth, elevation, distance } = this.cam;
        this.camera.position.set(
            distance * Math.cos(elevation) * Math.sin(azimuth),
            distance * Math.sin(elevation),
            distance * Math.cos(elevation) * Math.cos(azimuth) + 0.3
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
        this.cam.azimuth = clamp(this.cam.azimuth - dx * 0.004, -1.0, 1.0);
        this.cam.elevation = clamp(this.cam.elevation + dy * 0.003, 0.5, 1.35);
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

        if (this.state.turn === this.humanSide && this.state.roll === null && !this.state.winner) {
            if (this.raycaster.intersectObjects(this.stickMeshes, false).length > 0) {
                void this.handleRoll();
                return;
            }
        }
        if (this.state.winner || this.state.turn !== this.humanSide || this.state.roll === null) return;

        const moves = legalMoves(this.state);
        const pickables = [...this.pawnMeshes[this.humanSide]];
        if (this.lionMeshes[this.humanSide] && this.lionMeshes[this.humanSide].visible) {
            pickables.push(this.lionMeshes[this.humanSide]);
        }
        const hits = this.raycaster.intersectObjects(pickables, true);
        if (hits.length > 0) {
            const obj = hits[0].object;
            const kind = obj.userData.kind;
            const from = obj.userData.pieceFrom;
            const mv = moves.find((m) => m.kind === kind && m.from === from);
            if (mv) {
                this.commitMove(mv);
                return;
            }
            this.setMessage("その駒はこの出目では動かせません。");
            return;
        }
        const ringHits = this.raycaster.intersectObjects(this.destRings.filter((r) => r.visible), false);
        if (ringHits.length > 0 && ringHits[0].object.userData.move) {
            this.commitMove(ringHits[0].object.userData.move);
        }
    }

    handleWheel(e) {
        e.preventDefault();
        const f = 1 + clamp(e.deltaY, -120, 120) * 0.0009;
        this.cam.distance = clamp(this.cam.distance * f, 8, 18);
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

function bindMehenEvents(game) {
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
    const game = new MehenGame(ui.container, ui);
    bindMehenEvents(game);
    game.init().catch((err) => {
        console.error(err);
        if (ui.gameMessage) ui.gameMessage.textContent = "3D描画の初期化に失敗しました: " + err.message;
    });
}
