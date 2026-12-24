// Mancala app: carved African hardwood board with 12 circular pits, 2 end
// stores, glossy colorful gemstone/cowrie seeds, dynamic seed count labels,
// and MoveGuide3D hover preview arcs showing exact landing pit/store.

import { loadThree } from "./medieval-three.mjs";
import { createRng } from "./medieval-util.mjs";
import { MoveGuide3D } from "./ancient-guide.mjs";
import {
    applyMove,
    chooseAiMove,
    createGame,
    legalMoves,
    P1_STORE,
    P2_STORE,
    pitsOf,
    previewMove
} from "./mancala-core.mjs";

function pitWorld(idx) {
    if (idx === P1_STORE) return { x: 4.55, z: 0 };
    if (idx === P2_STORE) return { x: -4.55, z: 0 };
    if (idx >= 0 && idx <= 5) return { x: -3.25 + idx * 1.3, z: 1.05 };
    // P2 pits 7..12 run right->left along the top row
    return { x: 3.25 - (idx - 7) * 1.3, z: -1.05 };
}

function pacer(ms) { return new Promise((r) => setTimeout(r, ms)); }
function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }
function setText(el, text) { if (el && text && el.textContent !== text) el.textContent = text; }

const SEED_COLORS = [0xe8d5a8, 0xc75c3e, 0x3b8c8e, 0xd9a843, 0x5c6ea3, 0x7b9c54];

export class MancalaGame {
    constructor(container, ui) {
        if (!container) throw new TypeError("MancalaGame requires a scene container");
        this.container = container;
        this.ui = ui || {};
        this.THREE = null;
        this.renderer = null;
        this.scene = null;
        this.camera = null;
        this.raycaster = null;
        this.state = null;
        this.variantId = (ui.variantSelect && ui.variantSelect.value) || "kalah";
        this.difficultyId = (ui.difficultySelect && ui.difficultySelect.value) || "medium";
        this.humanSide = ui.sideSelect && ui.sideSelect.value === "second" ? 2 : 1;
        this.rng = createRng(121212);
        this.pitTargets = [];
        this.seedGroup = null;
        this.labelSprites = [];
        this.guide = null;
        this.hoveredPit = null;
        this.basePrompt = "";
        this.cam = { azimuth: 0, baseAzimuth: 0, elevation: 0.94, distance: 10.6 };
        this.dragging = false;
        this.dragMoved = false;
        this.lastX = 0;
        this.lastY = 0;
        this.rafId = null;
        this.destroyed = false;
        this.comToken = 0;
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
        const c = document.createElement("canvas");
        c.width = 512; c.height = 512;
        const ctx = c.getContext("2d");
        ctx.fillStyle = "#3a2517"; ctx.fillRect(0, 0, 512, 512);
        for (let p = 0; p < 4; p += 1) {
            ctx.fillStyle = p % 2 === 0 ? "#462e1c" : "#332013";
            ctx.fillRect(0, p * 128, 512, 128);
            ctx.strokeStyle = "rgba(18,10,4,0.78)"; ctx.lineWidth = 3;
            ctx.beginPath(); ctx.moveTo(0, p * 128); ctx.lineTo(512, p * 128); ctx.stroke();
        }
        const tex = new THREE.CanvasTexture(c);
        tex.wrapS = THREE.RepeatWrapping; tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(3, 3); tex.colorSpace = THREE.SRGBColorSpace;
        return tex;
    }

    makeLabelSprite(text, isStore) {
        const THREE = this.THREE;
        const c = document.createElement("canvas");
        c.width = 128; c.height = 64;
        const tex = new THREE.CanvasTexture(c);
        tex.colorSpace = THREE.SRGBColorSpace;
        const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
        const sprite = new THREE.Sprite(mat);
        sprite.scale.set(isStore ? 1.15 : 0.85, isStore ? 0.58 : 0.42, 1);
        sprite.userData.canvas = c;
        sprite.userData.texture = tex;
        this.updateLabelSprite(sprite, text, isStore);
        return sprite;
    }

    updateLabelSprite(sprite, text, isStore) {
        const c = sprite.userData.canvas;
        const ctx = c.getContext("2d");
        ctx.clearRect(0, 0, 128, 64);
        ctx.fillStyle = isStore ? "rgba(212,164,56,0.92)" : "rgba(24,18,12,0.82)";
        ctx.strokeStyle = isStore ? "#2a1a0f" : "#d8b25c";
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.roundRect(22, 10, 84, 44, 14);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = isStore ? "#24160b" : "#f4e7c4";
        ctx.font = "bold 32px Georgia, serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(String(text), 64, 34);
        sprite.userData.texture.needsUpdate = true;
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
        sun.position.set(5, 10, 5); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
        this.scene.add(sun);

        const table = new THREE.Mesh(
            new THREE.PlaneGeometry(46, 46),
            new THREE.MeshStandardMaterial({ map: this.makeWoodTexture(), roughness: 0.9 })
        );
        table.rotation.x = -Math.PI / 2; table.position.y = -0.5; table.receiveShadow = true;
        this.scene.add(table);

        // Carved hardwood Mancala slab
        const bodyMat = new THREE.MeshStandardMaterial({ color: 0x6e4221, roughness: 0.62 });
        const bowlMat = new THREE.MeshStandardMaterial({ color: 0x2d1a0d, roughness: 0.85 });
        const rimMat = new THREE.MeshStandardMaterial({ color: 0xc29840, roughness: 0.35, metalness: 0.6 });
        const slab = new THREE.Mesh(new THREE.BoxGeometry(10.8, 0.52, 3.65), bodyMat);
        slab.position.y = -0.24; slab.castShadow = true; slab.receiveShadow = true;
        this.scene.add(slab);

        // 12 circular pits + 2 large end stores + seed count badges
        for (let i = 0; i < 14; i += 1) {
            const pt = pitWorld(i);
            const isStore = i === P1_STORE || i === P2_STORE;
            if (isStore) {
                const well = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.56, 0.22, 24), bowlMat);
                well.scale.set(1, 1, 2.15); well.position.set(pt.x, -0.05, pt.z);
                well.receiveShadow = true;
                this.scene.add(well);
                const lbl = this.makeLabelSprite("0", true);
                lbl.position.set(pt.x, 0.72, 1.75);
                this.scene.add(lbl);
                this.labelSprites[i] = lbl;
            } else {
                const well = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.44, 0.2, 24), bowlMat);
                well.position.set(pt.x, -0.04, pt.z); well.receiveShadow = true;
                well.userData.pitIndex = i;
                this.scene.add(well);
                const rim = new THREE.Mesh(new THREE.TorusGeometry(0.51, 0.032, 8, 28), rimMat);
                rim.rotation.x = Math.PI / 2; rim.position.set(pt.x, 0.03, pt.z);
                this.scene.add(rim);
                this.pitTargets.push(well);

                const lbl = this.makeLabelSprite("4", false);
                lbl.position.set(pt.x, 0.46, pt.z + (i <= 5 ? 0.72 : -0.72));
                this.scene.add(lbl);
                this.labelSprites[i] = lbl;
            }
        }

        this.seedMats = SEED_COLORS.map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.25, metalness: 0.15 }));
        this.seedGeo = new THREE.SphereGeometry(0.13, 12, 10);
        this.guide = new MoveGuide3D(THREE, this.scene, 8);
        this.applyCamera();
        this.resizeObserver = new ResizeObserver(() => this.handleResize());
        this.resizeObserver.observe(this.container);
    }

    syncSeeds() {
        const THREE = this.THREE;
        if (this.seedGroup) this.scene.remove(this.seedGroup);
        const group = new THREE.Group();
        for (let i = 0; i < 14; i += 1) {
            const count = this.state.pits[i];
            const isStore = i === P1_STORE || i === P2_STORE;
            if (this.labelSprites[i]) this.updateLabelSprite(this.labelSprites[i], count, isStore);
            const pt = pitWorld(i);
            const visualCount = Math.min(count, isStore ? 28 : 16);
            for (let s = 0; s < visualCount; s += 1) {
                const seed = new THREE.Mesh(this.seedGeo, this.seedMats[(i * 7 + s * 3) % this.seedMats.length]);
                const layer = Math.floor(s / (isStore ? 8 : 5));
                const ang = (s * 2.399) + i * 0.7;
                const rad = isStore ? (0.14 + (s % 4) * 0.1) : (s % 5 === 0 ? 0.02 : 0.22);
                const sx = pt.x + Math.cos(ang) * rad;
                const sz = pt.z + Math.sin(ang) * (isStore ? rad * 2.1 : rad);
                seed.position.set(sx, 0.1 + layer * 0.16, sz);
                seed.scale.set(1.1, 0.78, 0.9);
                seed.castShadow = true;
                if (!isStore) seed.userData.pitIndex = i;
                group.add(seed);
            }
        }
        this.seedGroup = group;
        this.scene.add(group);
    }

    syncHighlights() {
        if (this.guide) this.guide.clearAll();
        this.hoveredPit = null;
        const s = this.state;
        if (!s || s.winner || s.turn !== this.humanSide) return;
        const moves = legalMoves(s);
        if (this.guide) {
            this.guide.showMovableSources(moves.map((i) => {
                const pt = pitWorld(i);
                return { x: pt.x, y: 0.08, z: pt.z };
            }));
        }
    }

    reset(variantId) {
        this.comToken += 1;
        this.variantId = variantId;
        this.state = createGame(this.variantId);
        if (!this.THREE || !this.scene || !this.camera) return;
        this.cam.baseAzimuth = this.humanSide === 2 ? Math.PI : 0;
        this.cam.azimuth = this.cam.baseAzimuth;
        this.applyCamera();
        this.syncSeeds();
        this.syncHighlights();
        this.basePrompt = this.humanSide === 2 ? "新しい対局です。相手が先手です。" : "新しい対局です。手前の穴を選んで種をまきましょう。";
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
        const mine = s.pits[this.humanSide === 1 ? P1_STORE : P2_STORE];
        const theirs = s.pits[this.humanSide === 1 ? P2_STORE : P1_STORE];
        const turnStr = s.winner === -1
            ? "引き分けです"
            : s.winner
                ? (s.winner === this.humanSide ? "あなたの勝利です" : "相手の勝利です")
                : (s.turn === this.humanSide ? "あなたの番" : "相手の番");
        setText(this.ui.statusText, "ストア あなた " + mine + " / 相手 " + theirs + "｜" + turnStr);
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
            const osc = this.audioCtx.createOscillator(); const gain = this.audioCtx.createGain();
            osc.type = "triangle"; osc.frequency.value = freq;
            gain.gain.setValueAtTime(vol || 0.1, this.audioCtx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.001, this.audioCtx.currentTime + dur);
            osc.connect(gain); gain.connect(this.audioCtx.destination);
            osc.start(); osc.stop(this.audioCtx.currentTime + dur + 0.02);
        } catch { /* optional */ }
    }

    pickPit(e) {
        const rect = this.renderer.domElement.getBoundingClientRect();
        const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        const ny = -((e.clientY - rect.top) / rect.height) * 2 + 1;
        this.raycaster.setFromCamera(new this.THREE.Vector2(nx, ny), this.camera);
        const targets = [...this.pitTargets];
        if (this.seedGroup) this.seedGroup.traverse((c) => { if (c.userData.pitIndex !== undefined) targets.push(c); });
        const hits = this.raycaster.intersectObjects(targets, false);
        return hits.length > 0 ? hits[0].object.userData.pitIndex : null;
    }

    handleHover(e) {
        if (!this.guide || !this.THREE || !this.state || this.state.winner || this.state.turn !== this.humanSide) return;
        const pit = this.pickPit(e);
        if (pit === this.hoveredPit) return;
        this.hoveredPit = pit;
        if (pit === null || !legalMoves(this.state).includes(pit)) {
            this.guide.clearArc();
            if (this.basePrompt) setText(this.ui.gameMessage, this.basePrompt);
            return;
        }
        const prev = previewMove(this.state, pit);
        if (!prev) return;
        const fp = pitWorld(prev.from); const tp = pitWorld(prev.to);
        this.guide.showArc({ x: fp.x, y: 0.28, z: fp.z }, { x: tp.x, y: 0.28, z: tp.z }, {
            color: prev.captured > 0 ? "red" : "gold",
            arcHeight: 1.4
        });
        const label = "穴" + (pitsOf(this.humanSide).indexOf(pit) + 1) + "（" + this.state.pits[pit] + "粒）";
        const notes = [];
        if (prev.extraTurn) notes.push("自ストア着地・もう一度！");
        if (prev.captured > 0) notes.push(prev.captured + "粒獲得！");
        setText(this.ui.gameMessage, label + " → " + (prev.to === P1_STORE || prev.to === P2_STORE ? "ストア" : "着地") + (notes.length ? "（" + notes.join("・") + "）" : ""));
    }

    handlePointerLeave() {
        this.hoveredPit = null;
        if (this.guide) this.guide.clearArc();
        if (this.basePrompt && this.state && this.state.turn === this.humanSide && !this.state.winner) {
            setText(this.ui.gameMessage, this.basePrompt);
        }
    }

    commitMove(pit) {
        this.state = applyMove(this.state, pit);
        this.syncSeeds();
        this.syncHighlights();
        if (this.state.lastCapture > 0) this.playTone(840, 0.14, 0.13);
        else if (this.state.extraTurn) this.playTone(720, 0.12, 0.12);
        else this.playTone(460, 0.08, 0.1);
        if (this.state.winner) {
            this.syncHUD(this.state.winner === -1 ? "引き分けです！" : this.state.winner === this.humanSide ? "勝利！相手より多く種を集めました！" : "敗北…再戦しましょう。");
            return;
        }
        if (this.state.extraTurn) {
            this.basePrompt = "ストアにぴったり着地！もう一度まけます。";
            this.syncHUD(this.basePrompt);
            return;
        }
        this.syncHUD(this.state.lastCapture > 0 ? this.state.lastCapture + "粒獲得！相手の番です。" : "相手の番です。");
        this.comToken += 1;
        void this.runCom(this.comToken);
    }

    async runCom(token) {
        await pacer(540);
        while (!this.destroyed && token === this.comToken && this.state && !this.state.winner && this.state.turn !== this.humanSide) {
            const mv = chooseAiMove(this.state, this.difficultyId, this.rng);
            if (mv === null) break;
            this.state = applyMove(this.state, mv);
            this.syncSeeds();
            this.syncHighlights();
            if (this.state.lastCapture > 0) this.playTone(210, 0.15, 0.12);
            else this.playTone(350, 0.07, 0.08);
            if (this.state.winner) {
                this.syncHUD(this.state.winner === -1 ? "引き分けです！" : "敗北…相手が勝利しました。");
                return;
            }
            if (this.state.extraTurn) {
                this.syncHUD("相手がストアに着地！もう一度まきます…");
                await pacer(520);
            } else {
                this.basePrompt = this.state.lastCapture > 0 ? "相手が" + this.state.lastCapture + "粒獲得！あなたの番です。" : "あなたの番です。穴を選んでください。";
                this.syncHUD(this.basePrompt);
            }
        }
    }

    startLoop() {
        const tick = () => {
            if (this.destroyed) return;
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
        this.cam.elevation = clamp(this.cam.elevation + dy * 0.003, 0.48, 1.32);
        this.applyCamera();
    }

    handlePointerUp(e) {
        const wasDrag = this.dragMoved;
        this.dragging = false; this.dragMoved = false;
        if (wasDrag || !this.THREE || !this.state || this.state.winner || this.state.turn !== this.humanSide) return;
        const pit = this.pickPit(e);
        if (pit === null) return;
        if (legalMoves(this.state).includes(pit)) this.commitMove(pit);
        else setText(this.ui.gameMessage, "自分の種が入っている穴を選んでください。");
    }

    handleWheel(e) {
        e.preventDefault();
        const f = 1 + clamp(e.deltaY, -120, 120) * 0.0009;
        this.cam.distance = clamp(this.cam.distance * f, 7.5, 16);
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

function bindMancalaEvents(game) {
    const ui = game.ui;
    const on = (el, type, fn) => { if (el) el.addEventListener(type, fn); };
    on(ui.variantSelect, "change", () => game.setVariant(ui.variantSelect.value));
    on(ui.difficultySelect, "change", () => game.setDifficulty(ui.difficultySelect.value));
    on(ui.sideSelect, "change", () => game.setSide(ui.sideSelect.value === "second" ? 2 : 1));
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
    restartButton: document.getElementById("restartButton"),
    gameMessage: document.getElementById("gameMessage"),
    statusText: document.getElementById("statusText")
};

if (ui.container) {
    const game = new MancalaGame(ui.container, ui);
    bindMancalaEvents(game);
    game.init().catch((err) => {
        console.error(err);
        if (ui.gameMessage) ui.gameMessage.textContent = "3D描画の初期化に失敗しました: " + err.message;
    });
}
