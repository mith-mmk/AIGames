// Senet app: Egyptian faience-blue and sandstone 3x10 boustrophedon game box
// with hieroglyph special Houses (15, 26, 27, 28, 29, 30), ivory spool vs
// lapis-ebony cone pieces, and 4 clickable flat throwing sticks.

import { loadThree } from "./medieval-three.mjs";
import { createRng } from "./medieval-util.mjs";
import { MoveGuide3D } from "./ancient-guide.mjs";
import {
    applyMove,
    BOARD_SIZE,
    chooseAiMove,
    createGame,
    HOUSE_BEAUTY,
    HOUSE_HORUS,
    HOUSE_REBIRTH,
    HOUSE_THREE,
    HOUSE_TWO,
    HOUSE_WATER,
    legalMoves,
    passTurn,
    rollSticks
} from "./senet-core.mjs";

const CELL = 0.96;

// 3x10 S-track (row 0 L->R, row 1 R->L, row 2 L->R)
function squareGrid(sq) {
    const row = Math.floor(sq / 10);
    const col = row === 1 ? 9 - (sq % 10) : (sq % 10);
    return { col, row };
}

function squareWorld(sq) {
    const { col, row } = squareGrid(sq);
    return { x: (col - 4.5) * CELL, z: (row - 1) * CELL };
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

export class SenetGame {
    constructor(container, ui) {
        if (!container) throw new TypeError("SenetGame requires a scene container");
        this.container = container;
        this.ui = ui || {};
        this.THREE = null;
        this.renderer = null;
        this.scene = null;
        this.camera = null;
        this.raycaster = null;
        this.state = null;
        this.variantId = (ui.variantSelect && ui.variantSelect.value) || "kendall";
        this.difficultyId = (ui.difficultySelect && ui.difficultySelect.value) || "medium";
        this.humanSide = ui.sideSelect && ui.sideSelect.value === "second" ? 2 : 1;
        this.rng = createRng(303030);
        this.piecePools = { 1: [], 2: [] };
        this.stickMeshes = [];
        this.destRings = [];
        this.guide = null;
        this.hoveredKey = null;
        this.basePrompt = "";
        this.diceAnim = null;
        this.busy = false;
        this.comToken = 0;
        this.cam = { azimuth: 0, baseAzimuth: 0, elevation: 0.96, distance: 10.6 };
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

    makeBoardTexture() {
        const THREE = this.THREE;
        const canvas = document.createElement("canvas");
        canvas.width = 1280;
        canvas.height = 384;
        const ctx = canvas.getContext("2d");
        const cw = 128;
        const ch = 128;
        for (let sq = 0; sq < BOARD_SIZE; sq += 1) {
            const { col, row } = squareGrid(sq);
            const x = col * cw;
            const y = row * ch;
            const light = (col + row) % 2 === 0;
            if (sq === HOUSE_WATER) ctx.fillStyle = "#1d5b7a";
            else if (sq === HOUSE_BEAUTY) ctx.fillStyle = "#c99c38";
            else if (sq === HOUSE_REBIRTH) ctx.fillStyle = "#2b7a78";
            else if (sq >= HOUSE_THREE) ctx.fillStyle = "#d9b45b";
            else ctx.fillStyle = light ? "#ead7b0" : "#cfa971";
            ctx.fillRect(x, y, cw, ch);
            ctx.strokeStyle = "#243b5e";
            ctx.lineWidth = 6;
            ctx.strokeRect(x + 3, y + 3, cw - 6, ch - 6);

            // Small square number
            ctx.fillStyle = sq === HOUSE_WATER ? "#d7f0fa" : "rgba(42,29,18,0.52)";
            ctx.font = "bold 16px Georgia, serif";
            ctx.textAlign = "left";
            ctx.textBaseline = "top";
            ctx.fillText(String(sq + 1), x + 10, y + 8);

            // Subtle S-track direction arrows
            ctx.fillStyle = sq === HOUSE_WATER ? "rgba(188,234,255,0.65)" : "rgba(42,29,18,0.34)";
            ctx.font = "bold 20px Georgia, serif";
            ctx.textAlign = "right";
            ctx.textBaseline = "bottom";
            if (sq === 9 || sq === 19) ctx.fillText("↓", x + cw - 10, y + ch - 6);
            else if (row === 1 && sq < 19) ctx.fillText("←", x + cw - 10, y + ch - 6);
            else if (row !== 1 && sq < 29) ctx.fillText("→", x + cw - 10, y + ch - 6);

            // Hieroglyphic motifs on special houses
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            if (sq === HOUSE_REBIRTH) {
                ctx.fillStyle = "#f4e6c2";
                ctx.font = "bold 52px Georgia, serif";
                ctx.fillText("☥", x + cw / 2, y + ch / 2 + 4);
            } else if (sq === HOUSE_BEAUTY) {
                ctx.fillStyle = "#2a1b10";
                ctx.font = "bold 30px Georgia, serif";
                ctx.fillText("美", x + cw / 2, y + ch / 2 + 6);
            } else if (sq === HOUSE_WATER) {
                ctx.strokeStyle = "#bceaff";
                ctx.lineWidth = 5;
                for (let w = 0; w < 3; w += 1) {
                    const wy = y + 44 + w * 22;
                    ctx.beginPath();
                    for (let k = 0; k <= 6; k += 1) {
                        const wx = x + 18 + k * 15;
                        const yy = wy + (k % 2 === 0 ? -6 : 6);
                        if (k === 0) ctx.moveTo(wx, yy);
                        else ctx.lineTo(wx, yy);
                    }
                    ctx.stroke();
                }
            } else if (sq === HOUSE_THREE) {
                ctx.fillStyle = "#2a1b10";
                ctx.font = "bold 30px Georgia, serif";
                ctx.fillText("III", x + cw / 2, y + ch / 2 + 6);
            } else if (sq === HOUSE_TWO) {
                ctx.fillStyle = "#2a1b10";
                ctx.font = "bold 30px Georgia, serif";
                ctx.fillText("II", x + cw / 2, y + ch / 2 + 6);
            } else if (sq === HOUSE_HORUS) {
                ctx.fillStyle = "#2a1b10";
                ctx.font = "bold 46px Georgia, serif";
                ctx.fillText("☉", x + cw / 2, y + ch / 2 + 4);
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
        this.scene.add(sun);

        const table = new THREE.Mesh(
            new THREE.PlaneGeometry(46, 46),
            new THREE.MeshStandardMaterial({ map: this.makeWoodTexture(), roughness: 0.9 })
        );
        table.rotation.x = -Math.PI / 2;
        table.position.y = -0.58;
        table.receiveShadow = true;
        this.scene.add(table);

        // Tall Senet game box with faience-blue sides
        const boxSide = new THREE.MeshStandardMaterial({ color: 0x1c4f69, roughness: 0.52, metalness: 0.1 });
        const boxTop = new THREE.MeshStandardMaterial({ map: this.makeBoardTexture(), roughness: 0.6 });
        const box = new THREE.Mesh(
            new THREE.BoxGeometry(10 * CELL + 0.14, 0.56, 3 * CELL + 0.14),
            [boxSide, boxSide, boxTop, boxSide, boxSide, boxSide]
        );
        box.position.y = -0.28;
        box.castShadow = true;
        box.receiveShadow = true;
        this.scene.add(box);

        // 4 flat throwing sticks in front of the box
        const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf4e8c4, roughness: 0.5 });
        const darkMat = new THREE.MeshStandardMaterial({ color: 0x3b2416, roughness: 0.75 });
        for (let i = 0; i < 4; i += 1) {
            const stick = new THREE.Mesh(
                new THREE.BoxGeometry(1.65, 0.08, 0.24),
                [darkMat, darkMat, whiteMat, darkMat, darkMat, darkMat]
            );
            const z = 2.35 + (i - 1.5) * 0.34;
            stick.position.set(0, -0.52, z);
            stick.castShadow = true;
            stick.userData.baseX = 0;
            stick.userData.baseZ = z;
            this.scene.add(stick);
            this.stickMeshes.push(stick);
        }

        // Highlights
        const goldMat = new THREE.MeshStandardMaterial({
            color: 0xe6be5c, emissive: 0x997319, emissiveIntensity: 0.85, roughness: 0.35
        });
        const redMat = new THREE.MeshStandardMaterial({
            color: 0xc9422e, emissive: 0x7d2115, emissiveIntensity: 0.9, roughness: 0.35
        });
        this.destRings = [];
        for (let i = 0; i < 8; i += 1) {
            const r = new THREE.Mesh(new THREE.TorusGeometry(0.4, 0.048, 10, 32), goldMat.clone());
            r.userData.goldMat = r.material;
            r.userData.redMat = redMat;
            r.rotation.x = Math.PI / 2;
            r.position.y = 0.05;
            r.visible = false;
            this.scene.add(r);
            this.destRings.push(r);
        }

        this.guide = new MoveGuide3D(THREE, this.scene, 10);
        this.applyCamera();
        this.resizeObserver = new ResizeObserver(() => this.handleResize());
        this.resizeObserver.observe(this.container);
    }

    makePiece(player) {
        const THREE = this.THREE;
        const mat = new THREE.MeshStandardMaterial({
            color: player === 1 ? 0xf0e3c0 : 0x1d314d, roughness: 0.42, metalness: 0.1
        });
        const gold = new THREE.MeshStandardMaterial({ color: 0xd9b04c, roughness: 0.3, metalness: 0.75 });
        const g = new THREE.Group();
        if (player === 1) {
            // Spool piece
            const pts = [[0, 0], [0.28, 0], [0.29, 0.08], [0.16, 0.25], [0.27, 0.46], [0.26, 0.54], [0, 0.54]]
                .map(([x, y]) => new THREE.Vector2(x, y));
            const lathe = new THREE.Mesh(new THREE.LatheGeometry(pts, 22), mat);
            lathe.castShadow = true;
            g.add(lathe);
            const band = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.022, 8, 20), gold);
            band.rotation.x = Math.PI / 2;
            band.position.y = 0.25;
            g.add(band);
        } else {
            // Cone piece
            const pts = [[0, 0], [0.29, 0], [0.3, 0.08], [0.2, 0.42], [0.06, 0.62], [0, 0.66]]
                .map(([x, y]) => new THREE.Vector2(x, y));
            const lathe = new THREE.Mesh(new THREE.LatheGeometry(pts, 22), mat);
            lathe.castShadow = true;
            g.add(lathe);
            const cap = new THREE.Mesh(new THREE.SphereGeometry(0.08, 12, 10), gold);
            cap.position.y = 0.68;
            g.add(cap);
        }
        return g;
    }

    buildPieces() {
        for (const p of [1, 2]) {
            for (const m of this.piecePools[p]) this.scene.remove(m);
            this.piecePools[p] = [];
            for (let i = 0; i < this.state.variant.pieces; i += 1) {
                const mesh = this.makePiece(p);
                this.scene.add(mesh);
                this.piecePools[p].push(mesh);
            }
        }
    }

    syncPieces() {
        for (const p of [1, 2]) {
            let slot = 0;
            this.state.board.forEach((owner, sq) => {
                if (owner !== p) return;
                const mesh = this.piecePools[p][slot];
                slot += 1;
                if (!mesh) return;
                const pt = squareWorld(sq);
                mesh.position.set(pt.x, 0.0, pt.z);
                mesh.visible = true;
                mesh.traverse((c) => { c.userData.square = sq; });
            });
            for (let k = slot; k < this.piecePools[p].length; k += 1) {
                this.piecePools[p][k].visible = false;
            }
        }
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
                const pt = squareWorld(m.from);
                return { x: pt.x, y: 0.05, z: pt.z };
            }));
        }
        moves.forEach((m, i) => {
            if (i >= this.destRings.length) return;
            const ring = this.destRings[i];
            const pt = m.bearOff
                ? { x: squareWorld(HOUSE_HORUS).x + 0.9, z: squareWorld(HOUSE_HORUS).z }
                : squareWorld(m.to);
            ring.position.set(pt.x, 0.05, pt.z);
            ring.material = (m.water || m.swap) ? ring.userData.redMat : ring.userData.goldMat;
            ring.userData.move = m;
            ring.visible = true;
        });
    }

    snapSticks(sticks) {
        this.stickMeshes.forEach((m, i) => {
            const up = sticks ? sticks[i] === 1 : i % 2 === 0;
            m.position.set(m.userData.baseX, -0.52, m.userData.baseZ);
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
            ? "新しい対局です。糸巻き（先手）から始まります。"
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
        const h = s.borneOff[this.humanSide - 1];
        const c = s.borneOff[2 - this.humanSide];
        const rollStr = s.roll !== null ? "｜出目 " + s.roll : "";
        const turnStr = s.winner
            ? (s.winner === this.humanSide ? "あなたの勝利です" : "相手の勝利です")
            : (s.turn === this.humanSide ? "あなたの番" : "相手の番");
        setText(
            this.ui.statusText,
            "ゴール あなた " + h + "/" + s.variant.pieces +
            "・相手 " + c + "/" + s.variant.pieces + rollStr + "｜" + turnStr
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
        this.syncHighlights();
        const backNote = moves[0].dir === -1 ? "（後退のみ）" : "";
        this.basePrompt = "出目は " + this.state.roll + backNote + "。駒または光るマスに合わせると行き先が出ます。";
        this.syncHUD(this.basePrompt);
    }

    previewLabel(move) {
        const fromStr = (move.from + 1) + "番";
        if (move.bearOff) return fromStr + " → 盤外へ上がり！";
        if (move.water) return fromStr + " → 27番（水の家 ➡ 再生の家へ戻される！）";
        const tags = [];
        if (move.dir === -1) tags.push("後退");
        if (move.swap) tags.push("入れ替え！");
        if (move.to === HOUSE_BEAUTY) tags.push("美の家・安全");
        if (move.to === HOUSE_REBIRTH) tags.push("再生の家・安全");
        return fromStr + " → " + (move.to + 1) + "番" + (tags.length ? "（" + tags.join("・") + "）" : "");
    }

    resolveHoverMove(e) {
        const s = this.state;
        if (!s || s.winner || s.turn !== this.humanSide || s.roll === null || this.busy || !this.THREE) return null;
        const rect = this.renderer.domElement.getBoundingClientRect();
        const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        const ny = -((e.clientY - rect.top) / rect.height) * 2 + 1;
        this.raycaster.setFromCamera(new this.THREE.Vector2(nx, ny), this.camera);
        const moves = legalMoves(s);
        const pieceHits = this.raycaster.intersectObjects(this.piecePools[this.humanSide].filter((m) => m.visible), true);
        if (pieceHits.length > 0) {
            const sq = pieceHits[0].object.userData.square;
            return moves.find((m) => m.from === sq) || null;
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
        const f = squareWorld(mv.from);
        const fromPt = { x: f.x, y: 0.25, z: f.z };
        if (mv.water) {
            const w = squareWorld(HOUSE_WATER);
            const r = squareWorld(HOUSE_REBIRTH);
            this.guide.showArc(fromPt, { x: r.x, y: 0.2, z: r.z }, {
                color: "red",
                viaPt: { x: w.x, y: 0.22, z: w.z },
                arcHeight: 1.25
            });
        } else {
            const t = mv.bearOff
                ? { x: squareWorld(HOUSE_HORUS).x + 0.9, z: squareWorld(HOUSE_HORUS).z }
                : squareWorld(mv.to);
            this.guide.showArc(fromPt, { x: t.x, y: 0.2, z: t.z }, { color: mv.swap ? "red" : "gold" });
        }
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
        if (ev.includes("water")) this.playTone(170, 0.2, 0.15);
        else if (ev.includes("swap")) this.playTone(540, 0.12, 0.12);
        else this.playTone(460, 0.08, 0.1);
        if (this.state.winner) {
            this.syncHUD(this.state.winner === this.humanSide
                ? "勝利！すべての駒が太陽神の家を越えました！"
                : "敗北…2枚並びの守護と美の家を活かしましょう。");
            return;
        }
        const notes = [];
        if (ev.includes("water")) notes.push("水の家に落ち、再生の家へ戻されました！");
        if (ev.includes("swap")) notes.push("相手と位置を入れ替えました！");
        if (ev.includes("bearOff")) notes.push("盤外へ上がりました！");
        if (this.state.extraTurn) {
            this.syncHUD((notes.join(" ") || "移動しました。") + " もう一度投げ棒を振れます！");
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
            const ev = this.state.lastEvents || [];
            if (ev.includes("water")) this.playTone(190, 0.18, 0.12);
            else if (ev.includes("swap")) this.playTone(420, 0.1, 0.1);
            else this.playTone(350, 0.07, 0.08);
            if (this.state.winner) {
                this.syncHUD("敗北…相手が先に上がり切りました。");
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
                        m.position.y = -0.52 + lift;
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
        const t = new this.THREE.Vector3(0, 0, 0.25);
        const { azimuth, elevation, distance } = this.cam;
        this.camera.position.set(
            distance * Math.cos(elevation) * Math.sin(azimuth),
            distance * Math.sin(elevation),
            distance * Math.cos(elevation) * Math.cos(azimuth) + 0.25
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
        this.cam.azimuth = clamp(this.cam.azimuth - dx * 0.004, -0.85, 0.85);
        this.cam.elevation = clamp(this.cam.elevation + dy * 0.003, 0.48, 1.32);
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
        const pieceHits = this.raycaster.intersectObjects(this.piecePools[this.humanSide].filter((m) => m.visible), true);
        if (pieceHits.length > 0) {
            const sq = pieceHits[0].object.userData.square;
            const mv = moves.find((m) => m.from === sq);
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
        this.cam.distance = clamp(this.cam.distance * f, 7.5, 16);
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

void BOARD_SIZE;

function bindSenetEvents(game) {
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
    const game = new SenetGame(ui.container, ui);
    bindSenetEvents(game);
    game.init().catch((err) => {
        console.error(err);
        if (ui.gameMessage) ui.gameMessage.textContent = "3D描画の初期化に失敗しました: " + err.message;
    });
}
