// Hnefatafl app: Nordic oak & carved slate board with golden Throne and
// corner sanctuaries, tall crowned Viking King, ivory Defenders, dark iron
// Attackers, and MoveGuide3D hover arcs with capture rings.

import { loadThree } from "./medieval-three.mjs";
import { createRng } from "./medieval-util.mjs";
import { MoveGuide3D } from "./ancient-guide.mjs";
import {
    applyMove,
    ATTACKER,
    chooseAiMove,
    createGame,
    DEFENDER,
    indexOf,
    isCorner,
    isThrone,
    legalMoves,
    previewCaptures
} from "./hnefatafl-core.mjs";

function cellWorld(size, index) {
    const cell = size === 11 ? 0.78 : 0.92;
    const x = index % size;
    const y = Math.floor(index / size);
    return { x: (x - (size - 1) / 2) * cell, z: ((size - 1) / 2 - y) * cell, cell };
}

function pacer(ms) { return new Promise((r) => setTimeout(r, ms)); }
function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }
function setText(el, text) { if (el && text && el.textContent !== text) el.textContent = text; }

export class HnefataflGame {
    constructor(container, ui) {
        if (!container) throw new TypeError("HnefataflGame requires a scene container");
        this.container = container;
        this.ui = ui || {};
        this.THREE = null;
        this.renderer = null;
        this.scene = null;
        this.camera = null;
        this.raycaster = null;
        this.state = null;
        this.variantId = (ui.variantSelect && ui.variantSelect.value) || "tablut";
        this.difficultyId = (ui.difficultySelect && ui.difficultySelect.value) || "medium";
        this.humanSide = ui.sideSelect && ui.sideSelect.value === "defender" ? DEFENDER : ATTACKER;
        this.rng = createRng(10660);
        this.boardTop = null;
        this.boardBase = null;
        this.pieceGroup = null;
        this.selected = null;
        this.destDots = [];
        this.captureRings = [];
        this.guide = null;
        this.hoveredTo = null;
        this.cam = { azimuth: 0, baseAzimuth: 0, elevation: 0.92, distance: 12.6 };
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
        ctx.fillStyle = "#31241a"; ctx.fillRect(0, 0, 512, 512);
        for (let p = 0; p < 4; p += 1) {
            ctx.fillStyle = p % 2 === 0 ? "#3a2b1e" : "#2c2017";
            ctx.fillRect(0, p * 128, 512, 128);
            ctx.strokeStyle = "rgba(12,8,4,0.8)"; ctx.lineWidth = 3;
            ctx.beginPath(); ctx.moveTo(0, p * 128); ctx.lineTo(512, p * 128); ctx.stroke();
        }
        const tex = new THREE.CanvasTexture(c);
        tex.wrapS = THREE.RepeatWrapping; tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(3, 3); tex.colorSpace = THREE.SRGBColorSpace;
        return tex;
    }

    makeBoardTexture(size) {
        const THREE = this.THREE;
        const c = document.createElement("canvas");
        c.width = 1024; c.height = 1024;
        const ctx = c.getContext("2d");
        const step = 1024 / size;
        for (let y = 0; y < size; y += 1) {
            for (let x = 0; x < size; x += 1) {
                const throne = isThrone(size, x, y);
                const corner = isCorner(size, x, y);
                if (throne) ctx.fillStyle = "#8c6927";
                else if (corner) ctx.fillStyle = "#3e5e68";
                else ctx.fillStyle = (x + y) % 2 === 0 ? "#c8b38d" : "#8e7552";
                ctx.fillRect(x * step, y * step, step, step);
                if (throne || corner) {
                    ctx.strokeStyle = "#f0cf72"; ctx.lineWidth = 6;
                    const m = step * 0.2;
                    ctx.beginPath();
                    ctx.moveTo(x * step + m, y * step + m);
                    ctx.lineTo((x + 1) * step - m, (y + 1) * step - m);
                    ctx.moveTo((x + 1) * step - m, y * step + m);
                    ctx.lineTo(x * step + m, (y + 1) * step - m);
                    ctx.stroke();
                }
            }
        }
        ctx.strokeStyle = "#2b2016"; ctx.lineWidth = 5;
        for (let i = 0; i <= size; i += 1) {
            ctx.beginPath(); ctx.moveTo(i * step, 0); ctx.lineTo(i * step, 1024); ctx.stroke();
            ctx.beginPath(); ctx.moveTo(0, i * step); ctx.lineTo(1024, i * step); ctx.stroke();
        }
        const tex = new THREE.CanvasTexture(c);
        tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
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
        sun.position.set(5, 11, 5); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
        this.scene.add(sun);

        const table = new THREE.Mesh(
            new THREE.PlaneGeometry(46, 46),
            new THREE.MeshStandardMaterial({ map: this.makeWoodTexture(), roughness: 0.9 })
        );
        table.rotation.x = -Math.PI / 2; table.position.y = -0.36; table.receiveShadow = true;
        this.scene.add(table);

        const goldMat = new THREE.MeshStandardMaterial({ color: 0xe6be5c, emissive: 0x997319, emissiveIntensity: 0.85, roughness: 0.35 });
        const redMat = new THREE.MeshStandardMaterial({ color: 0xc9422e, emissive: 0x7d2115, emissiveIntensity: 0.9, roughness: 0.35 });
        for (let i = 0; i < 24; i += 1) {
            const dot = new THREE.Mesh(new THREE.SphereGeometry(0.11, 14, 10), goldMat);
            dot.visible = false; this.scene.add(dot); this.destDots.push(dot);
        }
        for (let i = 0; i < 4; i += 1) {
            const ring = new THREE.Mesh(new THREE.TorusGeometry(0.4, 0.05, 10, 28), redMat);
            ring.rotation.x = Math.PI / 2; ring.visible = false;
            this.scene.add(ring); this.captureRings.push(ring);
        }

        this.guide = new MoveGuide3D(THREE, this.scene, 24);
        this.applyCamera();
        this.resizeObserver = new ResizeObserver(() => this.handleResize());
        this.resizeObserver.observe(this.container);
    }

    buildBoardForSize(size) {
        const THREE = this.THREE;
        if (this.boardBase) this.scene.remove(this.boardBase);
        if (this.boardTop) this.scene.remove(this.boardTop);
        const cell = size === 11 ? 0.78 : 0.92;
        const gridSide = size * cell;
        this.boardBase = new THREE.Mesh(
            new THREE.BoxGeometry(gridSide + 0.65, 0.36, gridSide + 0.65),
            new THREE.MeshStandardMaterial({ color: 0x3b2d22, roughness: 0.72 })
        );
        this.boardBase.position.y = -0.18;
        this.boardBase.castShadow = true; this.boardBase.receiveShadow = true;
        this.scene.add(this.boardBase);

        this.boardTop = new THREE.Mesh(
            new THREE.PlaneGeometry(gridSide, gridSide),
            new THREE.MeshStandardMaterial({ map: this.makeBoardTexture(size), roughness: 0.75 })
        );
        this.boardTop.rotation.x = -Math.PI / 2; this.boardTop.position.y = 0.015; this.boardTop.receiveShadow = true;
        this.scene.add(this.boardTop);
    }

    makePieceMesh(piece) {
        const THREE = this.THREE;
        const g = new THREE.Group();
        const isAtt = piece.player === ATTACKER;
        const mat = new THREE.MeshStandardMaterial({
            color: isAtt ? 0x2a2626 : 0xf0e4c6, roughness: 0.42, metalness: isAtt ? 0.25 : 0.08
        });
        const accent = new THREE.MeshStandardMaterial({
            color: piece.type === "king" ? 0xe6be4c : (isAtt ? 0xb54032 : 0x56828e),
            roughness: 0.3, metalness: 0.72
        });
        if (piece.type === "king") {
            const body = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.27, 0.68, 20), mat);
            body.position.y = 0.34; body.castShadow = true; g.add(body);
            const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.19, 0.18, 12), accent);
            crown.position.y = 0.76; crown.castShadow = true; g.add(crown);
            const spike = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.22, 8), accent);
            spike.position.y = 0.96; g.add(spike);
        } else {
            const body = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.26, 0.34, 18), mat);
            body.position.y = 0.17; body.castShadow = true; g.add(body);
            const helm = new THREE.Mesh(new THREE.ConeGeometry(0.19, 0.22, 12), accent);
            helm.position.y = 0.45; helm.castShadow = true; g.add(helm);
        }
        return g;
    }

    syncPieces() {
        if (this.pieceGroup) this.scene.remove(this.pieceGroup);
        const group = new this.THREE.Group();
        const size = this.state.size;
        this.state.board.forEach((p, idx) => {
            if (!p) return;
            const m = this.makePieceMesh(p);
            const pt = cellWorld(size, idx);
            m.position.set(pt.x, 0.02, pt.z);
            m.traverse((c) => { c.userData.cell = idx; });
            group.add(m);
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
                    const pt = cellWorld(s.size, f);
                    return { x: pt.x, y: 0.05, z: pt.z };
                }));
            }
            return;
        }
        const sp = cellWorld(s.size, this.selected);
        if (this.guide) this.guide.showMovableSources([{ x: sp.x, y: 0.06, z: sp.z }]);
        moves.filter((m) => m.from === this.selected).forEach((m, i) => {
            if (i >= this.destDots.length) return;
            const pt = cellWorld(s.size, m.to);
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
        this.cam.baseAzimuth = 0;
        this.cam.azimuth = 0;
        this.applyCamera();
        this.buildBoardForSize(this.state.size);
        this.syncPieces();
        this.syncHighlights();
        this.syncHUD(this.humanSide === ATTACKER
            ? "あなたは攻撃側（襲撃軍）。王を四方から包囲しましょう。"
            : "あなたは防衛側（親衛隊）。王を" + (this.state.variant.escape === "edge" ? "盤の端" : "四隅") + "へ脱出させましょう。");
        if (this.state.turn !== this.humanSide) void this.runCom(this.comToken);
    }

    restart() { this.reset(this.variantId); }
    setVariant(id) { this.reset(id); }
    setDifficulty(id) { this.difficultyId = id; }
    setSide(side) { this.humanSide = side === "defender" ? DEFENDER : ATTACKER; this.reset(this.variantId); }

    syncHUD(message) {
        const s = this.state;
        if (!s) return;
        const att = s.board.filter((p) => p && p.player === ATTACKER).length;
        const def = s.board.filter((p) => p && p.player === DEFENDER).length;
        const turnStr = s.winner === -1
            ? "引き分けです"
            : s.winner
                ? (s.winner === this.humanSide ? "あなたの勝利です" : "相手の勝利です")
                : (s.turn === this.humanSide ? "あなたの番" : "相手の番");
        setText(this.ui.statusText, "攻撃 " + att + " / 防衛 " + def + "｜" + turnStr);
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

    pickCell(e) {
        const size = this.state.size;
        const rect = this.renderer.domElement.getBoundingClientRect();
        const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        const ny = -((e.clientY - rect.top) / rect.height) * 2 + 1;
        this.raycaster.setFromCamera(new this.THREE.Vector2(nx, ny), this.camera);
        const meshes = [];
        if (this.pieceGroup) this.pieceGroup.traverse((c) => meshes.push(c));
        const pHits = this.raycaster.intersectObjects(meshes, false);
        if (pHits.length > 0 && pHits[0].object.userData.cell !== undefined) return pHits[0].object.userData.cell;
        if (!this.boardTop) return null;
        const bHits = this.raycaster.intersectObject(this.boardTop, false);
        if (bHits.length === 0) return null;
        const p = bHits[0].point;
        const cell = size === 11 ? 0.78 : 0.92;
        const gx = Math.round(p.x / cell + (size - 1) / 2);
        const gy = Math.round((size - 1) / 2 - p.z / cell);
        if (gx < 0 || gx >= size || gy < 0 || gy >= size) return null;
        return indexOf(size, gx, gy);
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
        const fp = cellWorld(this.state.size, mv.from);
        const tp = cellWorld(this.state.size, mv.to);
        this.guide.showArc({ x: fp.x, y: 0.22, z: fp.z }, { x: tp.x, y: 0.22, z: tp.z }, { color: caps.length ? "red" : "gold" });
        caps.forEach((ci, idx) => {
            if (idx >= this.captureRings.length) return;
            const cp = cellWorld(this.state.size, ci);
            this.captureRings[idx].position.set(cp.x, 0.08, cp.z);
            this.captureRings[idx].visible = true;
        });
        if (caps.length) setText(this.ui.gameMessage, "挟み撃ちで " + caps.length + " 体捕獲できます！");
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
            const msg = this.state.winner === -1
                ? "引き分けです。"
                : this.state.winReason === "escaped"
                    ? "王が脱出しました！"
                    : this.state.winReason === "kingCaptured"
                        ? "王が捕らえられました！"
                        : "決着しました！";
            this.syncHUD(msg + (this.state.winner > 0 ? (this.state.winner === this.humanSide ? "あなたの勝利です。" : "相手の勝利です。") : ""));
            return;
        }
        this.syncHUD(caps > 0 ? caps + "体捕獲！相手の番です。" : "相手の番です。");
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
            this.syncHUD(this.state.winner === -1 ? "引き分けです。" : "敗北…" + (this.state.winReason === "escaped" ? "王に逃げられました。" : "王が捕らえられました。"));
            return;
        }
        this.syncHUD(caps > 0 ? "相手が" + caps + "体捕獲！あなたの番です。" : "あなたの番です。");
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
        this.cam.azimuth = clamp(this.cam.azimuth - dx * 0.004, -0.95, 0.95);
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
                setText(this.ui.gameMessage, p.type === "king" ? "王を選択。脱出を目指しましょう。" : "駒を選択。行き先をクリックしてください。");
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
        this.cam.distance = clamp(this.cam.distance * f, 8, 18);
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

function bindHnefataflEvents(game) {
    const ui = game.ui;
    const on = (el, type, fn) => { if (el) el.addEventListener(type, fn); };
    on(ui.variantSelect, "change", () => game.setVariant(ui.variantSelect.value));
    on(ui.difficultySelect, "change", () => game.setDifficulty(ui.difficultySelect.value));
    on(ui.sideSelect, "change", () => game.setSide(ui.sideSelect.value));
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
    const game = new HnefataflGame(ui.container, ui);
    bindHnefataflEvents(game);
    game.init().catch((err) => {
        console.error(err);
        if (ui.gameMessage) ui.gameMessage.textContent = "3D描画の初期化に失敗しました: " + err.message;
    });
}
