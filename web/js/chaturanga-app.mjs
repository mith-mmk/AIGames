// Chaturanga app: carved Indian sandalwood 8x8 Ashtapada board with cross-marked
// sacred squares, distinct 3D piece silhouettes, piece info bar, and MoveGuide3D.

import { loadThree } from "./medieval-three.mjs";
import { createRng } from "./medieval-util.mjs";
import { MoveGuide3D } from "./ancient-guide.mjs";
import {
    applyMove,
    chooseAiMove,
    createGame,
    indexOf,
    isInCheck,
    legalMoves,
    SIZE
} from "./chaturanga-core.mjs";

const CELL = 0.98;
const LABELS = {
    raja: "ラージャ（王）", mantri: "マントリ（大臣）", gaja: "ガジャ（戦象）",
    ashva: "アシュヴァ（騎兵）", ratha: "ラタ（戦車）", padati: "パダティ（歩兵）"
};
const DESCS = {
    raja: "全方向1歩", mantri: "斜め1歩", gaja: "斜め2マス跳躍（駒越え可）",
    ashva: "ナイト跳び", ratha: "縦横滑走", padati: "前1歩・斜め前捕獲（最終段で大臣に昇格）"
};

function cellWorld(index) {
    const x = index % SIZE;
    const y = Math.floor(index / SIZE);
    return { x: (x - (SIZE - 1) / 2) * CELL, z: ((SIZE - 1) / 2 - y) * CELL };
}

function pacer(ms) { return new Promise((r) => setTimeout(r, ms)); }
function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }
function setText(el, text) { if (el && text && el.textContent !== text) el.textContent = text; }

export class ChaturangaGame {
    constructor(container, ui) {
        if (!container) throw new TypeError("ChaturangaGame requires a scene container");
        this.container = container;
        this.ui = ui || {};
        this.THREE = null;
        this.renderer = null;
        this.scene = null;
        this.camera = null;
        this.raycaster = null;
        this.state = null;
        this.variantId = (ui.variantSelect && ui.variantSelect.value) || "classical";
        this.difficultyId = (ui.difficultySelect && ui.difficultySelect.value) || "medium";
        this.humanSide = ui.sideSelect && ui.sideSelect.value === "second" ? 2 : 1;
        this.rng = createRng(90909);
        this.pieceGroup = null;
        this.boardTop = null;
        this.selected = null;
        this.destDots = [];
        this.checkRing = null;
        this.guide = null;
        this.hoveredCell = null;
        this.cam = { azimuth: 0, baseAzimuth: 0, elevation: 0.9, distance: 12.0 };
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
            ctx.fillStyle = p % 2 === 0 ? "#452d1c" : "#342114";
            ctx.fillRect(0, p * 128, 512, 128);
            ctx.strokeStyle = "rgba(18,10,4,0.8)"; ctx.lineWidth = 3;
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
        // Authentic uncheckered sandalwood Ashtapada with cross-marked squares
        ctx.fillStyle = "#dec38f"; ctx.fillRect(0, 0, 1024, 1024);
        const crosses = new Set(["0,0", "0,7", "7,0", "7,7", "3,0", "4,0", "3,7", "4,7", "0,3", "0,4", "7,3", "7,4", "3,3", "3,4", "4,3", "4,4"]);
        for (let y = 0; y < SIZE; y += 1) {
            for (let x = 0; x < SIZE; x += 1) {
                if ((x + y) % 2 === 1) {
                    ctx.fillStyle = "rgba(148,102,52,0.18)";
                    ctx.fillRect(x * step, y * step, step, step);
                }
                if (crosses.has(x + "," + y)) {
                    ctx.strokeStyle = "#8a3622"; ctx.lineWidth = 5;
                    const m = 14;
                    ctx.beginPath();
                    ctx.moveTo(x * step + m, y * step + m);
                    ctx.lineTo((x + 1) * step - m, (y + 1) * step - m);
                    ctx.moveTo((x + 1) * step - m, y * step + m);
                    ctx.lineTo(x * step + m, (y + 1) * step - m);
                    ctx.stroke();
                }
            }
        }
        ctx.strokeStyle = "#693e1e"; ctx.lineWidth = 6;
        for (let i = 0; i <= SIZE; i += 1) {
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
        sun.position.set(5, 10, 5); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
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
            new THREE.MeshStandardMaterial({ color: 0x563218, roughness: 0.72 })
        );
        base.position.y = -0.18; base.castShadow = true; base.receiveShadow = true;
        this.scene.add(base);

        this.boardTop = new THREE.Mesh(
            new THREE.PlaneGeometry(gridSide, gridSide),
            new THREE.MeshStandardMaterial({ map: this.makeBoardTexture(), roughness: 0.7 })
        );
        this.boardTop.rotation.x = -Math.PI / 2; this.boardTop.position.y = 0.015; this.boardTop.receiveShadow = true;
        this.scene.add(this.boardTop);

        const goldMat = new THREE.MeshStandardMaterial({ color: 0xe6be5c, emissive: 0x997319, emissiveIntensity: 0.85, roughness: 0.35 });
        const redMat = new THREE.MeshStandardMaterial({ color: 0xc9422e, emissive: 0x7d2115, emissiveIntensity: 0.9, roughness: 0.35 });
        this.checkRing = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.055, 10, 32), redMat);
        this.checkRing.rotation.x = Math.PI / 2; this.checkRing.position.y = 0.08; this.checkRing.visible = false;
        this.scene.add(this.checkRing);
        for (let i = 0; i < 18; i += 1) {
            const dot = new THREE.Mesh(new THREE.SphereGeometry(0.11, 14, 10), goldMat);
            dot.visible = false; this.scene.add(dot); this.destDots.push(dot);
        }

        this.guide = new MoveGuide3D(THREE, this.scene, 16);
        this.applyCamera();
        this.resizeObserver = new ResizeObserver(() => this.handleResize());
        this.resizeObserver.observe(this.container);
    }

    makePieceMesh(piece) {
        const THREE = this.THREE;
        const g = new THREE.Group();
        const mat = new THREE.MeshStandardMaterial({
            color: piece.player === 1 ? 0xf3e6c6 : 0x6f2319, roughness: 0.44, metalness: 0.08
        });
        const gold = new THREE.MeshStandardMaterial({ color: 0xdcb040, roughness: 0.28, metalness: 0.78 });
        const base = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.31, 0.14, 20), mat);
        base.position.y = 0.07; base.castShadow = true; g.add(base);
        const rim = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.02, 8, 20), gold);
        rim.rotation.x = Math.PI / 2; rim.position.y = 0.09; g.add(rim);

        if (piece.type === "raja") {
            const body = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.25, 0.65, 18), mat);
            body.position.y = 0.45; body.castShadow = true; g.add(body);
            const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.18, 0.18, 12), gold);
            crown.position.y = 0.86; crown.castShadow = true; g.add(crown);
            const finial = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.24, 10), gold);
            finial.position.y = 1.07; g.add(finial);
        } else if (piece.type === "mantri") {
            const body = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.23, 0.52, 18), mat);
            body.position.y = 0.4; body.castShadow = true; g.add(body);
            const lotus = new THREE.Mesh(new THREE.OctahedronGeometry(0.14, 0), gold);
            lotus.position.y = 0.76; lotus.castShadow = true; g.add(lotus);
        } else if (piece.type === "gaja") {
            const body = new THREE.Mesh(new THREE.CylinderGeometry(0.23, 0.25, 0.42, 16), mat);
            body.position.y = 0.35; body.castShadow = true; g.add(body);
            for (const s of [-1, 1]) {
                const tusk = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.28, 8), gold);
                tusk.position.set(s * 0.12, 0.52, -0.2); tusk.rotation.x = -0.9; g.add(tusk);
                const ear = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.2, 0.18), mat);
                ear.position.set(s * 0.25, 0.54, 0); g.add(ear);
            }
            const head = new THREE.Mesh(new THREE.SphereGeometry(0.18, 14, 10), mat);
            head.position.y = 0.58; g.add(head);
        } else if (piece.type === "ashva") {
            const neck = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.46, 0.24), mat);
            neck.position.set(0, 0.38, 0.02); neck.rotation.x = -0.2; neck.castShadow = true; g.add(neck);
            const snout = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.15, 0.3), mat);
            snout.position.set(0, 0.62, -0.1); snout.rotation.x = 0.25; snout.castShadow = true; g.add(snout);
            const mane = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.36, 0.08), gold);
            mane.position.set(0, 0.46, 0.15); g.add(mane);
        } else if (piece.type === "ratha") {
            const cab = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.36, 0.38), mat);
            cab.position.y = 0.32; cab.castShadow = true; g.add(cab);
            const top = new THREE.Mesh(new THREE.TorusGeometry(0.21, 0.036, 8, 16), gold);
            top.rotation.x = Math.PI / 2; top.position.y = 0.52; g.add(top);
            for (const s of [-1, 1]) {
                const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.06, 14), gold);
                wheel.rotation.z = Math.PI / 2; wheel.position.set(s * 0.22, 0.22, 0); g.add(wheel);
            }
        } else {
            const body = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.2, 0.26, 14), mat);
            body.position.y = 0.26; body.castShadow = true; g.add(body);
            const head = new THREE.Mesh(new THREE.SphereGeometry(0.12, 12, 10), mat);
            head.position.y = 0.44; head.castShadow = true; g.add(head);
        }
        return g;
    }

    syncPieces() {
        if (this.pieceGroup) this.scene.remove(this.pieceGroup);
        const group = new this.THREE.Group();
        this.state.board.forEach((p, i) => {
            if (!p) return;
            const mesh = this.makePieceMesh(p);
            const pt = cellWorld(i);
            mesh.position.set(pt.x, 0.02, pt.z);
            if (p.player === 2) mesh.rotation.y = Math.PI;
            mesh.traverse((c) => { c.userData.cell = i; });
            group.add(mesh);
        });
        this.pieceGroup = group;
        this.scene.add(group);
    }

    syncHighlights() {
        for (const d of this.destDots) d.visible = false;
        this.checkRing.visible = false;
        if (this.guide) this.guide.clearAll();
        const s = this.state;
        if (!s) return;
        if (!s.winner && isInCheck(s, s.turn)) {
            const ri = s.board.findIndex((p) => p && p.player === s.turn && p.type === "raja");
            if (ri >= 0) {
                const rp = cellWorld(ri);
                this.checkRing.position.set(rp.x, 0.08, rp.z);
                this.checkRing.visible = true;
            }
        }
        if (s.winner || s.turn !== this.humanSide || this.selected === null) return;
        const sp = cellWorld(this.selected);
        if (this.guide) this.guide.showMovableSources([{ x: sp.x, y: 0.06, z: sp.z }]);
        legalMoves(s).filter((m) => m.from === this.selected).forEach((m, i) => {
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
        this.syncHUD(this.humanSide === 2 ? "新しい対局です。相手が先手です。" : "新しい対局です。駒を選んでください。");
        if (this.state.turn !== this.humanSide) void this.runCom(this.comToken);
    }

    restart() { this.reset(this.variantId); }
    setVariant(id) { this.reset(id); }
    setDifficulty(id) { this.difficultyId = id; }
    setSide(side) { this.humanSide = side === 2 ? 2 : 1; this.reset(this.variantId); }

    syncHUD(message) {
        const s = this.state;
        if (!s) return;
        const chk = !s.winner && isInCheck(s, s.turn) ? "（王手！）" : "";
        const turnStr = s.winner === -1
            ? "引き分けです"
            : s.winner
                ? (s.winner === this.humanSide ? "あなたの勝利です" : "相手の勝利です")
                : (s.turn === this.humanSide ? "あなたの番" : "相手の番");
        setText(this.ui.statusText, turnStr + chk);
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
        if (!this.THREE || !this.state) return;
        const cell = this.pickCell(e);
        if (cell === this.hoveredCell) return;
        this.hoveredCell = cell;
        const piece = cell !== null ? this.state.board[cell] : null;
        if (this.ui.pieceInfo) {
            setText(this.ui.pieceInfo, piece
                ? (piece.player === 1 ? "象牙 " : "紅檀 ") + LABELS[piece.type] + "：" + DESCS[piece.type]
                : "盤上の駒にカーソルを合わせると名前と動きが表示されます。");
        }
        if (!this.guide || this.selected === null || this.state.winner || this.state.turn !== this.humanSide) return;
        const mv = cell !== null ? legalMoves(this.state).find((m) => m.from === this.selected && m.to === cell) : null;
        if (!mv) { this.guide.clearArc(); return; }
        const fp = cellWorld(mv.from); const tp = cellWorld(mv.to);
        const cap = !!this.state.board[mv.to];
        this.guide.showArc({ x: fp.x, y: 0.25, z: fp.z }, { x: tp.x, y: 0.25, z: tp.z }, { color: cap ? "red" : "gold" });
    }

    handlePointerLeave() {
        this.hoveredCell = null;
        if (this.guide) this.guide.clearArc();
    }

    commitMove(move) {
        const cap = this.state.board[move.to];
        this.state = applyMove(this.state, move);
        this.selected = null;
        this.syncPieces();
        this.syncHighlights();
        if (cap) this.playTone(180, 0.16, 0.15);
        else this.playTone(440, 0.07, 0.1);
        if (this.state.winner) {
            this.syncHUD(this.state.winner === -1 ? "引き分けです。" : this.state.winner === this.humanSide ? "勝利！" + (this.state.winReason === "bareKing" ? "（裸王勝ち）" : "（詰み）") : "敗北…");
            return;
        }
        this.syncHUD(cap ? "駒を取りました。相手の番です。" : "相手の番です。");
        this.comToken += 1;
        void this.runCom(this.comToken);
    }

    async runCom(token) {
        await pacer(520);
        if (this.destroyed || token !== this.comToken || !this.state || this.state.winner || this.state.turn === this.humanSide) return;
        const mv = chooseAiMove(this.state, this.difficultyId, this.rng);
        if (!mv) return;
        const cap = this.state.board[mv.to];
        this.state = applyMove(this.state, mv);
        this.syncPieces();
        this.syncHighlights();
        if (cap) this.playTone(165, 0.15, 0.13);
        else this.playTone(340, 0.07, 0.08);
        if (this.state.winner) {
            this.syncHUD(this.state.winner === -1 ? "引き分けです。" : "敗北…相手が勝利しました。");
            return;
        }
        this.syncHUD("あなたの番です。");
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
        this.cam.elevation = clamp(this.cam.elevation + dy * 0.003, 0.45, 1.32);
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
                setText(this.ui.gameMessage, LABELS[p.type] + "：" + DESCS[p.type]);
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

function bindChaturangaEvents(game) {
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
    pieceInfo: document.getElementById("pieceInfo"),
    gameMessage: document.getElementById("gameMessage"),
    statusText: document.getElementById("statusText")
};

if (ui.container) {
    const game = new ChaturangaGame(ui.container, ui);
    bindChaturangaEvents(game);
    game.init().catch((err) => {
        console.error(err);
        if (ui.gameMessage) ui.gameMessage.textContent = "3D描画の初期化に失敗しました: " + err.message;
    });
}
