// Ludus Latrunculorum app: Roman travertine & porphyry 8x8 board, sculpted
// legionary pawns and crested-plume Dux commanders, with MoveGuide3D hover arcs.

import { loadThree } from "./medieval-three.mjs";
import { createRng } from "./medieval-util.mjs";
import { MoveGuide3D } from "./ancient-guide.mjs";
import {
    applyMove,
    chooseAiMove,
    countPieces,
    createGame,
    indexOf,
    legalMoves,
    previewCaptures,
    SIZE
} from "./latrunculi-core.mjs";

const CELL = 0.98;

function cellWorld(index) {
    const x = index % SIZE;
    const y = Math.floor(index / SIZE);
    return { x: (x - (SIZE - 1) / 2) * CELL, z: ((SIZE - 1) / 2 - y) * CELL };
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

export class LatrunculiGame {
    constructor(container, ui) {
        if (!container) throw new TypeError("LatrunculiGame requires a scene container");
        this.container = container;
        this.ui = ui || {};
        this.THREE = null;
        this.renderer = null;
        this.scene = null;
        this.camera = null;
        this.raycaster = null;
        this.state = null;
        this.variantId = (ui.variantSelect && ui.variantSelect.value) || "imperial";
        this.difficultyId = (ui.difficultySelect && ui.difficultySelect.value) || "medium";
        this.humanSide = ui.sideSelect && ui.sideSelect.value === "second" ? 2 : 1;
        this.rng = createRng(80808);
        this.pieceGroup = null;
        this.boardTop = null;
        this.selected = null;
        this.destDots = [];
        this.captureRings = [];
        this.guide = null;
        this.hoveredTo = null;
        this.cam = { azimuth: 0, baseAzimuth: 0, elevation: 0.92, distance: 11.8 };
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
        ctx.fillStyle = "#3a2719";
        ctx.fillRect(0, 0, 512, 512);
        for (let p = 0; p < 4; p += 1) {
            ctx.fillStyle = p % 2 === 0 ? "#442f1e" : "#342215";
            ctx.fillRect(0, p * 128, 512, 128);
            ctx.strokeStyle = "rgba(18,10,4,0.78)";
            ctx.lineWidth = 3;
            ctx.beginPath(); ctx.moveTo(0, p * 128); ctx.lineTo(512, p * 128); ctx.stroke();
        }
        const tex = new THREE.CanvasTexture(c);
        tex.wrapS = THREE.RepeatWrapping; tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(3, 3); tex.colorSpace = THREE.SRGBColorSpace;
        return tex;
    }

    makeBoardTexture() {
        const THREE = this.THREE;
        const c = document.createElement("canvas");
        c.width = 1024; c.height = 1024;
        const ctx = c.getContext("2d");
        const step = 1024 / SIZE;
        for (let y = 0; y < SIZE; y += 1) {
            for (let x = 0; x < SIZE; x += 1) {
                // Travertine & muted porphyry checker
                ctx.fillStyle = (x + y) % 2 === 0 ? "#e6d8be" : "#8b473a";
                ctx.fillRect(x * step, y * step, step, step);
            }
        }
        ctx.strokeStyle = "#b58b38";
        ctx.lineWidth = 6;
        for (let i = 0; i <= SIZE; i += 1) {
            ctx.beginPath(); ctx.moveTo(i * step, 0); ctx.lineTo(i * step, 1024); ctx.stroke();
            ctx.beginPath(); ctx.moveTo(0, i * step); ctx.lineTo(1024, i * step); ctx.stroke();
        }
        const tex = new THREE.CanvasTexture(c);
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
        this.scene.add(sun);

        const table = new THREE.Mesh(
            new THREE.PlaneGeometry(46, 46),
            new THREE.MeshStandardMaterial({ map: this.makeWoodTexture(), roughness: 0.9 })
        );
        table.rotation.x = -Math.PI / 2; table.position.y = -0.36; table.receiveShadow = true;
        this.scene.add(table);

        const gridSide = SIZE * CELL;
        const base = new THREE.Mesh(
            new THREE.BoxGeometry(gridSide + 0.65, 0.36, gridSide + 0.65),
            new THREE.MeshStandardMaterial({ color: 0x4f3926, roughness: 0.72 })
        );
        base.position.y = -0.18; base.castShadow = true; base.receiveShadow = true;
        this.scene.add(base);

        this.boardTop = new THREE.Mesh(
            new THREE.PlaneGeometry(gridSide, gridSide),
            new THREE.MeshStandardMaterial({ map: this.makeBoardTexture(), roughness: 0.7 })
        );
        this.boardTop.rotation.x = -Math.PI / 2;
        this.boardTop.position.y = 0.015;
        this.boardTop.receiveShadow = true;
        this.scene.add(this.boardTop);

        const goldMat = new THREE.MeshStandardMaterial({
            color: 0xe6be5c, emissive: 0x997319, emissiveIntensity: 0.85, roughness: 0.35
        });
        const redMat = new THREE.MeshStandardMaterial({
            color: 0xc9422e, emissive: 0x7d2115, emissiveIntensity: 0.9, roughness: 0.35
        });
        for (let i = 0; i < 18; i += 1) {
            const dot = new THREE.Mesh(new THREE.SphereGeometry(0.11, 14, 10), goldMat);
            dot.visible = false;
            this.scene.add(dot);
            this.destDots.push(dot);
        }
        for (let i = 0; i < 4; i += 1) {
            const ring = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.05, 10, 28), redMat);
            ring.rotation.x = Math.PI / 2;
            ring.visible = false;
            this.scene.add(ring);
            this.captureRings.push(ring);
        }

        this.guide = new MoveGuide3D(THREE, this.scene, 10);
        this.applyCamera();
        this.resizeObserver = new ResizeObserver(() => this.handleResize());
        this.resizeObserver.observe(this.container);
    }

    makePieceMesh(piece) {
        const THREE = this.THREE;
        const g = new THREE.Group();
        const mat = new THREE.MeshStandardMaterial({
            color: piece.player === 1 ? 0xf2e6c8 : 0x2a1f1c, roughness: 0.42, metalness: 0.08
        });
        const accent = new THREE.MeshStandardMaterial({
            color: piece.player === 1 ? 0xd4a438 : 0xc24832, roughness: 0.32, metalness: 0.65
        });
        if (piece.type === "dux") {
            const body = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.3, 0.56, 20), mat);
            body.position.y = 0.28; body.castShadow = true; g.add(body);
            const band = new THREE.Mesh(new THREE.TorusGeometry(0.27, 0.032, 8, 20), accent);
            band.rotation.x = Math.PI / 2; band.position.y = 0.44; g.add(band);
            const crest = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.32, 0.36), accent);
            crest.position.y = 0.72; crest.castShadow = true; g.add(crest);
        } else {
            const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.31, 0.22, 22), mat);
            disc.position.y = 0.11; disc.castShadow = true; g.add(disc);
            const ring = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.024, 8, 20), accent);
            ring.rotation.x = Math.PI / 2; ring.position.y = 0.22; g.add(ring);
        }
        return g;
    }

    syncPieces() {
        if (this.pieceGroup) this.scene.remove(this.pieceGroup);
        const group = new this.THREE.Group();
        this.state.board.forEach((piece, index) => {
            if (!piece) return;
            const mesh = this.makePieceMesh(piece);
            const pt = cellWorld(index);
            mesh.position.set(pt.x, 0.02, pt.z);
            mesh.traverse((c) => { c.userData.cell = index; });
            group.add(mesh);
        });
        this.pieceGroup = group;
        this.scene.add(group);
    }

    syncHighlights() {
        for (const d of this.destDots) d.visible = false;
        for (const r of this.captureRings) r.visible = false;
        if (this.guide) this.guide.clearAll();
        this.hoveredTo = null;
        const s = this.state;
        if (!s || s.winner || s.turn !== this.humanSide) return;
        const moves = legalMoves(s);
        if (this.selected === null) {
            const froms = [...new Set(moves.map((m) => m.from))];
            if (this.guide) {
                this.guide.showMovableSources(froms.map((f) => {
                    const pt = cellWorld(f);
                    return { x: pt.x, y: 0.05, z: pt.z };
                }));
            }
            return;
        }
        const sp = cellWorld(this.selected);
        if (this.guide) this.guide.showMovableSources([{ x: sp.x, y: 0.06, z: sp.z }]);
        moves.filter((m) => m.from === this.selected).forEach((m, i) => {
            if (i >= this.destDots.length) return;
            const pt = cellWorld(m.to);
            this.destDots[i].position.set(pt.x, 0.28, pt.z);
            this.destDots[i].visible = true;
        });
    }

    reset(variantId) {
        this.comToken += 1;
        this.variantId = variantId;
        this.selected = null;
        this.state = createGame(this.variantId);
        if (!this.THREE || !this.scene || !this.camera) return;
        this.cam.baseAzimuth = this.humanSide === 2 ? Math.PI : 0;
        this.cam.azimuth = this.cam.baseAzimuth;
        this.applyCamera();
        this.syncPieces();
        this.syncHighlights();
        this.syncHUD(this.humanSide === 2
            ? "新しい対局です。相手が先手です。"
            : "新しい対局です。駒を選んで相手を挟み撃ちにしましょう。");
        if (this.state.turn !== this.humanSide) void this.runCom(this.comToken);
    }

    restart() { this.reset(this.variantId); }
    setVariant(id) { this.reset(id); }
    setDifficulty(id) { this.difficultyId = id; }
    setSide(side) { this.humanSide = side === 2 ? 2 : 1; this.reset(this.variantId); }

    syncHUD(message) {
        const s = this.state;
        if (!s) return;
        const mine = countPieces(s.board, this.humanSide);
        const theirs = countPieces(s.board, 3 - this.humanSide);
        const turnStr = s.winner === -1
            ? "引き分けです"
            : s.winner
                ? (s.winner === this.humanSide ? "あなたの勝利です" : "相手の勝利です")
                : (s.turn === this.humanSide ? "あなたの番" : "相手の番");
        setText(this.ui.statusText, "駒数 あなた " + mine + " / 相手 " + theirs + "｜" + turnStr);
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
            gain.gain.setValueAtTime(vol || 0.1, this.audioCtx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.001, this.audioCtx.currentTime + dur);
            osc.connect(gain); gain.connect(this.audioCtx.destination);
            osc.start(); osc.stop(this.audioCtx.currentTime + dur + 0.02);
        } catch { /* optional */ }
    }

    pickCell(e) {
        const rect = this.renderer.domElement.getBoundingClientRect();
        const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        const ny = -((e.clientY - rect.top) / rect.height) * 2 + 1;
        this.raycaster.setFromCamera(new this.THREE.Vector2(nx, ny), this.camera);
        const meshes = [];
        if (this.pieceGroup) this.pieceGroup.traverse((c) => meshes.push(c));
        const pHits = this.raycaster.intersectObjects(meshes, false);
        if (pHits.length > 0 && pHits[0].object.userData.cell !== undefined) return pHits[0].object.userData.cell;
        const bHits = this.raycaster.intersectObject(this.boardTop, false);
        if (bHits.length === 0) return null;
        const p = bHits[0].point;
        const gx = Math.round(p.x / CELL + (SIZE - 1) / 2);
        const gy = Math.round((SIZE - 1) / 2 - p.z / CELL);
        if (gx < 0 || gx >= SIZE || gy < 0 || gy >= SIZE) return null;
        return indexOf(gx, gy);
    }

    handleHover(e) {
        if (!this.guide || !this.THREE || !this.state || this.state.winner || this.state.turn !== this.humanSide || this.selected === null) return;
        const cell = this.pickCell(e);
        if (cell === this.hoveredTo) return;
        this.hoveredTo = cell;
        for (const r of this.captureRings) r.visible = false;
        if (cell === null) { this.guide.clearArc(); return; }
        const mv = legalMoves(this.state).find((m) => m.from === this.selected && m.to === cell);
        if (!mv) { this.guide.clearArc(); return; }
        const caps = previewCaptures(this.state, mv);
        const fp = cellWorld(mv.from);
        const tp = cellWorld(mv.to);
        this.guide.showArc({ x: fp.x, y: 0.22, z: fp.z }, { x: tp.x, y: 0.22, z: tp.z }, { color: caps.length ? "red" : "gold" });
        caps.forEach((ci, idx) => {
            if (idx >= this.captureRings.length) return;
            const cp = cellWorld(ci);
            this.captureRings[idx].position.set(cp.x, 0.08, cp.z);
            this.captureRings[idx].visible = true;
        });
        if (caps.length) setText(this.ui.gameMessage, "挟み撃ちで " + caps.length + " 個捕獲できます！");
    }

    handlePointerLeave() {
        this.hoveredTo = null;
        if (this.guide) this.guide.clearArc();
        for (const r of this.captureRings) r.visible = false;
    }

    commitMove(move) {
        this.state = applyMove(this.state, move);
        this.selected = null;
        this.syncPieces();
        this.syncHighlights();
        const caps = this.state.lastCaptures.length;
        if (caps > 0) this.playTone(180, 0.18, 0.15);
        else this.playTone(440, 0.07, 0.1);
        if (this.state.winner) {
            this.syncHUD(this.state.winner === -1 ? "引き分けです。" : this.state.winner === this.humanSide ? "勝利！敵軍を打ち破りました！" : "敗北…包囲陣形に気をつけましょう。");
            return;
        }
        this.syncHUD(caps > 0 ? caps + "個捕獲しました！相手の番です。" : "相手の番です。");
        this.comToken += 1;
        void this.runCom(this.comToken);
    }

    async runCom(token) {
        await pacer(520);
        if (this.destroyed || token !== this.comToken || !this.state || this.state.winner || this.state.turn === this.humanSide) return;
        const mv = chooseAiMove(this.state, this.difficultyId, this.rng);
        if (!mv) return;
        this.state = applyMove(this.state, mv);
        this.syncPieces();
        this.syncHighlights();
        const caps = this.state.lastCaptures.length;
        if (caps > 0) this.playTone(170, 0.16, 0.13);
        else this.playTone(340, 0.07, 0.08);
        if (this.state.winner) {
            this.syncHUD(this.state.winner === -1 ? "引き分けです。" : "敗北…相手が勝利しました。");
            return;
        }
        this.syncHUD(caps > 0 ? "相手が" + caps + "個捕獲しました！あなたの番です。" : "あなたの番です。");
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
        this.cam.azimuth = clamp(this.cam.azimuth - dx * 0.004, b - 0.95, b + 0.95);
        this.cam.elevation = clamp(this.cam.elevation + dy * 0.003, 0.46, 1.32);
        this.applyCamera();
    }

    handlePointerUp(e) {
        const wasDrag = this.dragMoved;
        this.dragging = false; this.dragMoved = false;
        if (wasDrag || !this.THREE || !this.state || this.state.winner || this.state.turn !== this.humanSide) return;
        const cell = this.pickCell(e);
        if (cell === null) return;
        const p = this.state.board[cell];
        if (p && p.player === this.humanSide) {
            this.selected = legalMoves(this.state).some((m) => m.from === cell) ? cell : null;
            this.syncHighlights();
            if (this.selected !== null) {
                this.playTone(540, 0.06, 0.08);
                setText(this.ui.gameMessage, p.type === "dux" ? "司令官（縦横＋斜め1歩）を選択。" : "兵士（縦横スライド）を選択。");
            }
            return;
        }
        if (this.selected !== null) {
            const mv = legalMoves(this.state).find((m) => m.from === this.selected && m.to === cell);
            if (mv) this.commitMove(mv);
            else setText(this.ui.gameMessage, "そこへは移動できません。");
        }
    }

    handleWheel(e) {
        e.preventDefault();
        const f = 1 + clamp(e.deltaY, -120, 120) * 0.0009;
        this.cam.distance = clamp(this.cam.distance * f, 7.5, 17);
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

function bindLatrunculiEvents(game) {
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
    const game = new LatrunculiGame(ui.container, ui);
    bindLatrunculiEvents(game);
    game.init().catch((err) => {
        console.error(err);
        if (ui.gameMessage) ui.gameMessage.textContent = "3D描画の初期化に失敗しました: " + err.message;
    });
}
