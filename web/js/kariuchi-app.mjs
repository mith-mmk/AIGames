// Kariuchi app: carved Japanese hinoki 5x5 perimeter board with vermilion
// bonus seals, safe entry corners, lacquered round tokens, 4 clickable 3D
// wooden throwing sticks, and MoveGuide3D hover preview arcs.

import { loadThree } from "./medieval-three.mjs";
import { createRng } from "./medieval-util.mjs";
import { MoveGuide3D } from "./ancient-guide.mjs";
import {
    applyMove,
    boardSquare,
    BONUS_SQUARES,
    chooseAiMove,
    countsFor,
    createGame,
    legalMoves,
    rollKariSticks,
    SAFE_SQUARES,
    TRACK_LENGTH
} from "./kariuchi-core.mjs";

const CELL = 1.24;

// 16 perimeter squares indexed 0..15 counter-clockwise on a 5x5 grid
const SQUARE_COORDS = [
    [-2, 2], [-1, 2], [0, 2], [1, 2], [2, 2],
    [2, 1], [2, 0], [2, -1], [2, -2],
    [1, -2], [0, -2], [-1, -2], [-2, -2],
    [-2, -1], [-2, 0], [-2, 1]
];

function squareWorld(sq) {
    const [col, row] = SQUARE_COORDS[sq];
    return { x: col * CELL, z: row * CELL };
}

function waitingWorld(player, slot) {
    const z = player === 1 ? 4.02 : -4.02;
    return { x: -2.6 + slot * 0.78, z };
}

function homeWorld(player, slot) {
    const z = player === 1 ? 4.02 : -4.02;
    return { x: 1.05 + slot * 0.62, z };
}

function pacer(ms) { return new Promise((r) => setTimeout(r, ms)); }
function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }
function setText(el, text) { if (el && text && el.textContent !== text) el.textContent = text; }

export class KariuchiGame {
    constructor(container, ui) {
        if (!container) throw new TypeError("KariuchiGame requires a scene container");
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
        this.rng = createRng(314159);
        this.tokenMeshes = { 1: [], 2: [] };
        this.stickMeshes = [];
        this.stickAnim = null;
        this.guide = null;
        this.hoveredIdx = null;
        this.basePrompt = "";
        this.busy = false;
        this.comToken = 0;
        this.cam = { azimuth: 0, baseAzimuth: 0, elevation: 0.96, distance: 15.2 };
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

    makeTatamiTexture() {
        const THREE = this.THREE;
        const c = document.createElement("canvas");
        c.width = 512; c.height = 512;
        const ctx = c.getContext("2d");
        ctx.fillStyle = "#33261a";
        ctx.fillRect(0, 0, 512, 512);
        for (let y = 0; y < 512; y += 8) {
            ctx.fillStyle = y % 16 === 0 ? "rgba(255,228,176,0.04)" : "rgba(15,10,5,0.22)";
            ctx.fillRect(0, y, 512, 4);
        }
        const tex = new THREE.CanvasTexture(c);
        tex.wrapS = THREE.RepeatWrapping; tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(4, 4); tex.colorSpace = THREE.SRGBColorSpace;
        return tex;
    }

    makeBoardTexture() {
        const THREE = this.THREE;
        const S = 1024;
        const c = document.createElement("canvas");
        c.width = S; c.height = S;
        const ctx = c.getContext("2d");

        // Warm hinoki wood base
        const grad = ctx.createRadialGradient(S / 2, S / 2, 120, S / 2, S / 2, 720);
        grad.addColorStop(0, "#d7b47d");
        grad.addColorStop(1, "#b48a52");
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, S, S);
        for (let y = 0; y < S; y += 6) {
            ctx.fillStyle = y % 12 === 0 ? "rgba(92,58,24,0.1)" : "rgba(255,240,206,0.08)";
            ctx.fillRect(0, y, S, 3);
        }

        const boardSize = 7.2;
        const toPx = (v) => ((v + boardSize / 2) / boardSize) * S;
        const cellPx = (CELL / boardSize) * S;

        // Carved inner courtyard
        const innerSize = cellPx * 3 - 26;
        ctx.fillStyle = "#5c3f26";
        ctx.fillRect(S / 2 - innerSize / 2, S / 2 - innerSize / 2, innerSize, innerSize);
        ctx.strokeStyle = "#d9b35d";
        ctx.lineWidth = 6;
        ctx.strokeRect(S / 2 - innerSize / 2 + 10, S / 2 - innerSize / 2 + 10, innerSize - 20, innerSize - 20);

        // Central crest & CCW circular arrow guide
        ctx.save();
        ctx.translate(S / 2, S / 2);
        ctx.strokeStyle = "rgba(235,200,115,0.75)";
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.arc(0, 0, 128, 0.25, Math.PI * 1.85, false);
        ctx.stroke();
        // CCW arrowhead markers at 4 sides of circle
        for (const ang of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
            ctx.save();
            ctx.rotate(ang);
            ctx.fillStyle = "#f2cf78";
            ctx.beginPath();
            ctx.moveTo(128, -14);
            ctx.lineTo(116, 10);
            ctx.lineTo(140, 10);
            ctx.closePath();
            ctx.fill();
            ctx.restore();
        }
        ctx.fillStyle = "#f2dfb0";
        ctx.font = "bold 46px Georgia, serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("かりうち", 0, -10);
        ctx.font = "26px Georgia, serif";
        ctx.fillStyle = "#e0c079";
        ctx.fillText("反時計回り", 0, 34);
        ctx.restore();

        // Draw 16 perimeter squares
        for (let sq = 0; sq < 16; sq += 1) {
            const pt = squareWorld(sq);
            const cx = toPx(pt.x);
            const cy = toPx(pt.z);
            const isSafe = SAFE_SQUARES.includes(sq);
            const isBonus = BONUS_SQUARES.includes(sq);

            ctx.fillStyle = isBonus ? "#f0c9ad" : isSafe ? "#e8dec0" : "#e2c693";
            ctx.fillRect(cx - cellPx / 2 + 4, cy - cellPx / 2 + 4, cellPx - 8, cellPx - 8);
            ctx.strokeStyle = "#3a2514";
            ctx.lineWidth = 6;
            ctx.strokeRect(cx - cellPx / 2 + 4, cy - cellPx / 2 + 4, cellPx - 8, cellPx - 8);

            if (isBonus) {
                // Vermilion crest seal
                ctx.strokeStyle = "#b83226";
                ctx.lineWidth = 6;
                ctx.beginPath();
                ctx.arc(cx, cy, cellPx * 0.34, 0, Math.PI * 2);
                ctx.stroke();
                ctx.fillStyle = "#b83226";
                ctx.font = "bold 28px Georgia, serif";
                ctx.textAlign = "center";
                ctx.textBaseline = "middle";
                ctx.fillText("朱印", cx, cy - 16);
                ctx.font = "bold 20px Georgia, serif";
                ctx.fillText("もう1回", cx, cy + 18);
            } else if (isSafe) {
                // Gold/indigo entry safe seal
                ctx.strokeStyle = sq === 0 ? "#b83226" : "#22242c";
                ctx.lineWidth = 5;
                ctx.beginPath();
                ctx.arc(cx, cy, cellPx * 0.34, 0, Math.PI * 2);
                ctx.stroke();
                ctx.fillStyle = sq === 0 ? "#9e271c" : "#1f222a";
                ctx.font = "bold 26px Georgia, serif";
                ctx.textAlign = "center";
                ctx.textBaseline = "middle";
                ctx.fillText("安全", cx, cy - 14);
                ctx.font = "bold 20px Georgia, serif";
                ctx.fillText(sq === 0 ? "朱入口" : "黒入口", cx, cy + 18);
            } else {
                // Subtle dot center mark
                ctx.fillStyle = "rgba(80,50,24,0.32)";
                ctx.beginPath();
                ctx.arc(cx, cy, 10, 0, Math.PI * 2);
                ctx.fill();
            }
        }

        const tex = new THREE.CanvasTexture(c);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = 4;
        return tex;
    }

    makeStickMaterials() {
        const THREE = this.THREE;
        const sideMat = new THREE.MeshStandardMaterial({ color: 0xb9935b, roughness: 0.65 });
        const topMat = new THREE.MeshStandardMaterial({ color: 0xf1deb2, roughness: 0.48 });
        const botMat = new THREE.MeshStandardMaterial({ color: 0x1b1918, roughness: 0.38 });
        return [sideMat, sideMat, topMat, botMat, sideMat, sideMat];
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

        this.scene.add(new THREE.AmbientLight(0xffe9c7, 0.66));
        this.scene.add(new THREE.HemisphereLight(0xfff0d4, 0x3b2a19, 0.56));
        const sun = new THREE.DirectionalLight(0xffe0ad, 2.0);
        sun.position.set(5, 11, 6); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
        this.scene.add(sun);

        const table = new THREE.Mesh(
            new THREE.PlaneGeometry(46, 46),
            new THREE.MeshStandardMaterial({ map: this.makeTatamiTexture(), roughness: 0.92 })
        );
        table.rotation.x = -Math.PI / 2; table.position.y = -0.35; table.receiveShadow = true;
        this.scene.add(table);

        const sideMat = new THREE.MeshStandardMaterial({ color: 0x7a5632, roughness: 0.62 });
        const topMat = new THREE.MeshStandardMaterial({ map: this.makeBoardTexture(), roughness: 0.55 });
        const board = new THREE.Mesh(
            new THREE.BoxGeometry(7.2, 0.42, 7.2),
            [sideMat, sideMat, topMat, sideMat, sideMat, sideMat]
        );
        board.position.y = -0.14; board.castShadow = true; board.receiveShadow = true;
        this.scene.add(board);

        // Woven mat & 4 clickable 3D kari sticks to the right of the board
        const matMesh = new THREE.Mesh(
            new THREE.BoxGeometry(2.15, 0.08, 3.2),
            new THREE.MeshStandardMaterial({ color: 0x453528, roughness: 0.9 })
        );
        matMesh.position.set(5.15, -0.3, 0);
        matMesh.receiveShadow = true;
        matMesh.userData.isStick = true;
        this.scene.add(matMesh);

        const stickGeo = new THREE.BoxGeometry(0.24, 0.11, 1.85);
        const stickMats = this.makeStickMaterials();
        for (let i = 0; i < 4; i += 1) {
            const stick = new THREE.Mesh(stickGeo, stickMats);
            stick.position.set(4.55 + i * 0.4, -0.14, 0);
            stick.castShadow = true;
            stick.userData.isStick = true;
            this.scene.add(stick);
            this.stickMeshes.push(stick);
        }

        // Token materials
        this.p1Mat = new THREE.MeshStandardMaterial({ color: 0xc93b2b, roughness: 0.28, metalness: 0.12 });
        this.p2Mat = new THREE.MeshStandardMaterial({ color: 0x222024, roughness: 0.28, metalness: 0.25 });
        this.goldTrim = new THREE.MeshStandardMaterial({ color: 0xe6be5c, roughness: 0.3, metalness: 0.7 });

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
            const count = this.state.variant.pieces;
            for (let i = 0; i < count; i += 1) {
                const grp = new THREE.Group();
                const disc = new THREE.Mesh(
                    new THREE.CylinderGeometry(0.32, 0.35, 0.16, 24),
                    p === 1 ? this.p1Mat : this.p2Mat
                );
                disc.castShadow = true;
                disc.userData.player = p;
                disc.userData.pieceIdx = i;
                grp.add(disc);

                const ring = new THREE.Mesh(
                    new THREE.TorusGeometry(0.28, 0.025, 8, 24),
                    this.goldTrim
                );
                ring.rotation.x = Math.PI / 2;
                ring.position.y = 0.085;
                grp.add(ring);

                this.scene.add(grp);
                this.tokenMeshes[p].push(grp);
            }
        }
    }

    pieceWorld(player, pieceIdx, step) {
        if (step === -1) return waitingWorld(player, pieceIdx);
        if (step >= TRACK_LENGTH) return homeWorld(player, pieceIdx);
        const sq = boardSquare(player, step);
        return squareWorld(sq);
    }

    syncTokens() {
        const occupancy = new Map();
        for (const p of [1, 2]) {
            this.state.pieces[p].forEach((step, idx) => {
                const mesh = this.tokenMeshes[p][idx];
                if (!mesh) return;
                if (step === -1) {
                    const pt = waitingWorld(p, idx);
                    mesh.position.set(pt.x, -0.24, pt.z);
                } else if (step >= TRACK_LENGTH) {
                    const pt = homeWorld(p, idx);
                    mesh.position.set(pt.x, -0.24, pt.z);
                } else {
                    const sq = boardSquare(p, step);
                    const key = sq;
                    const count = occupancy.get(key) || 0;
                    occupancy.set(key, count + 1);
                    const base = squareWorld(sq);
                    const ox = (count % 2 === 1 ? 0.16 : count > 0 ? -0.16 : 0);
                    const oz = count >= 2 ? 0.14 : 0;
                    mesh.position.set(base.x + ox, 0.15 + Math.floor(count / 2) * 0.18, base.z + oz);
                }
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
            return { x: p.x, y: m.fromStep === -1 ? -0.15 : 0.12, z: p.z };
        });
        if (this.guide) this.guide.showMovableSources(pts);
    }

    reset(variantId) {
        this.comToken += 1;
        this.busy = false;
        this.stickAnim = null;
        this.variantId = variantId;
        this.state = createGame(this.variantId);
        if (!this.THREE || !this.scene || !this.camera) return;
        this.cam.baseAzimuth = this.humanSide === 2 ? Math.PI : 0;
        this.cam.azimuth = this.cam.baseAzimuth;
        this.applyCamera();
        this.ensureTokenMeshes();
        this.syncTokens();
        this.syncHighlights();
        this.basePrompt = this.humanSide === 2
            ? "新しい対局です。相手（朱）が先手です。"
            : "右の4本の棒（または「棒を振る」）をクリックして振りましょう。";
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
        setText(this.ui.statusText, `上がり あなた ${mine.home}/${s.variant.pieces} ・ 相手 ${theirs.home}/${s.variant.pieces}｜${turnStr}${rollStr}`);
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
            gain.gain.setValueAtTime(vol || 0.1, this.audioCtx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.001, this.audioCtx.currentTime + dur);
            osc.connect(gain); gain.connect(this.audioCtx.destination);
            osc.start(); osc.stop(this.audioCtx.currentTime + dur + 0.02);
        } catch { /* optional */ }
    }

    animateSticks(sticks) {
        return new Promise((resolve) => {
            this.playTone(540, 0.08, 0.09);
            this.stickAnim = {
                start: performance.now(),
                duration: 520,
                targets: sticks.map((v) => (v ? 0 : Math.PI)),
                resolve
            };
        });
    }

    async triggerRoll() {
        this.ensureAudio();
        if (this.busy || !this.state || this.state.winner || this.state.turn !== this.humanSide || this.state.roll) return;
        this.busy = true;
        const roll = rollKariSticks(this.rng);
        setText(this.ui.gameMessage, "4本の棒を振っています…");
        this.syncHUD();
        await this.animateSticks(roll.sticks);
        if (this.destroyed) return;
        this.state = { ...this.state, roll };
        this.busy = false;
        this.syncHighlights();
        this.basePrompt = roll.name + "が出ました！光る駒を選んでください。";
        this.syncHUD(this.basePrompt);
    }

    pickObject(e) {
        const rect = this.renderer.domElement.getBoundingClientRect();
        const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        const ny = -((e.clientY - rect.top) / rect.height) * 2 + 1;
        this.raycaster.setFromCamera(new this.THREE.Vector2(nx, ny), this.camera);
        const targets = [...this.stickMeshes];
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
            { color: mv.captures.length > 0 ? "red" : "gold", arcHeight: 1.5 }
        );
        const notes = [];
        if (mv.isFinish) notes.push("上がり！");
        if (mv.captures.length > 0) notes.push("相手駒を取って振り出しへ！");
        if (mv.isBonus) notes.push("朱印角でもう1回！");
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
        this.playTone(mv.captures.length > 0 ? 780 : mv.isBonus ? 660 : 480, 0.12, 0.12);
        if (this.state.winner) {
            this.syncHUD(this.state.winner === this.humanSide ? "勝利！すべての駒が上がりました！" : "敗北…相手の駒が先に上がりました。");
            return;
        }
        if (this.state.turn === this.humanSide) {
            this.basePrompt = (this.state.lastEvent || "もう一度！") + " 棒をクリックして振ってください。";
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
            const roll = rollKariSticks(this.rng);
            this.busy = true;
            setText(this.ui.gameMessage, "相手が棒を振っています…");
            await this.animateSticks(roll.sticks);
            if (this.destroyed || token !== this.comToken) return;
            this.state = { ...this.state, roll };
            this.syncHUD("相手は" + roll.name + "を出しました。");
            await pacer(420);
            if (this.destroyed || token !== this.comToken) return;
            const mv = chooseAiMove(this.state, this.difficultyId, this.rng);
            this.busy = false;
            if (!mv) break;
            this.state = applyMove(this.state, mv);
            this.syncTokens();
            this.playTone(mv.captures.length > 0 ? 220 : 340, 0.1, 0.09);
            if (this.state.winner) {
                this.syncHUD("敗北…相手がすべての駒を上げました。");
                return;
            }
            if (this.state.turn !== this.humanSide) {
                this.syncHUD("相手が" + (this.state.lastEvent || "もう一度振ります") + "…");
                await pacer(520);
            } else {
                this.basePrompt = (this.state.lastEvent ? "相手：" + this.state.lastEvent + " " : "") + "あなたの番です。棒を振ってください。";
                this.syncHUD(this.basePrompt);
                this.syncHighlights();
            }
        }
    }

    startLoop() {
        const tick = (now) => {
            if (this.destroyed) return;
            if (this.stickAnim) {
                const t = Math.min(1, (now - this.stickAnim.start) / this.stickAnim.duration);
                const ease = 1 - Math.pow(1 - t, 3);
                for (let i = 0; i < this.stickMeshes.length; i += 1) {
                    const s = this.stickMeshes[i];
                    const hop = Math.sin(t * Math.PI) * 1.15;
                    s.position.y = -0.14 + hop;
                    s.rotation.z = (1 - ease) * Math.PI * (3 + i * 0.5) + ease * this.stickAnim.targets[i];
                    s.rotation.x = Math.sin(t * Math.PI) * (i % 2 === 0 ? 0.3 : -0.25);
                }
                if (t >= 1) {
                    const done = this.stickAnim.resolve;
                    this.stickAnim = null;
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
        const target = new this.THREE.Vector3(this.humanSide === 2 ? -0.55 : 0.55, 0, 0);
        const { azimuth, elevation, distance } = this.cam;
        this.camera.position.set(
            target.x + distance * Math.cos(elevation) * Math.sin(azimuth),
            distance * Math.sin(elevation),
            target.z + distance * Math.cos(elevation) * Math.cos(azimuth)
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
        this.cam.elevation = clamp(this.cam.elevation + dy * 0.003, 0.5, 1.35);
        this.applyCamera();
    }

    handlePointerUp(e) {
        const wasDrag = this.dragMoved;
        this.dragging = false; this.dragMoved = false;
        if (wasDrag || this.busy || !this.state || this.state.winner || this.state.turn !== this.humanSide) return;
        const hits = this.pickObject(e);
        if (hits.length === 0) return;
        if (!this.state.roll) {
            if (hits.some((h) => h.object.userData.isStick)) void this.triggerRoll();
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
        this.cam.distance = clamp(this.cam.distance * f, 8.5, 19);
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

function bindKariuchiEvents(game) {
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
    const game = new KariuchiGame(ui.container, ui);
    bindKariuchiEvents(game);
    game.init().catch((err) => {
        console.error(err);
        if (ui.gameMessage) ui.gameMessage.textContent = "3D描画の初期化に失敗しました: " + err.message;
    });
}
