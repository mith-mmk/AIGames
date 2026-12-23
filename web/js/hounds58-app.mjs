// 58 Holes (Hounds and Jackals) app: carved Egyptian shield-shaped palm-tree
// board with 58 peg holes + golden Goal Hole 30, sculpted Hound vs Jackal pegs,
// and 4 clickable flat throwing sticks.

import { loadThree } from "./medieval-three.mjs";
import { createRng } from "./medieval-util.mjs";
import { MoveGuide3D } from "./ancient-guide.mjs";
import {
    applyMove,
    chooseAiMove,
    countsFor,
    createGame,
    EXTRA_HOLES,
    GOAL_HOLE,
    LADDERS,
    legalMoves,
    passTurn,
    rollSticks,
    TRAPS
} from "./hounds58-core.mjs";

const GOAL_POS = { x: 0, z: -3.25 };

// Map logical step 0..28 for player 1 (left) and player 2 (right) onto the
// symmetrical shield board: 0..14 climb outer flank, 15..28 descend/curve inner
// palm-tree track leading back up to Goal Hole 29.
function holeWorld(player, step) {
    if (step === GOAL_HOLE) return GOAL_POS;
    const sign = player === 1 ? -1 : 1;
    // 0..9: inner column climbing upward (bottom -> top)
    if (step <= 9) {
        const t = step / 9;
        return { x: sign * 0.72, z: 2.95 - t * 5.35 };
    }
    // 10..19: outer arc curving downward (top -> bottom)
    if (step <= 19) {
        const t = (step - 10) / 9;
        return { x: sign * (1.75 + Math.sin(t * Math.PI) * 0.85), z: -2.5 + t * 5.4 };
    }
    // 20..28: middle return climbing back toward the golden Goal Hole
    const t = (step - 20) / 8;
    return { x: sign * (1.28 - t * 0.56), z: 2.45 - t * 4.9 };
}

function trayWorld(player, slot) {
    const sign = player === 1 ? -1 : 1;
    return { x: sign * (3.55 + (slot % 2) * 0.62), z: 1.8 - Math.floor(slot / 2) * 0.75 };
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

export class Hounds58Game {
    constructor(container, ui) {
        if (!container) throw new TypeError("Hounds58Game requires a scene container");
        this.container = container;
        this.ui = ui || {};
        this.THREE = null;
        this.renderer = null;
        this.scene = null;
        this.camera = null;
        this.raycaster = null;
        this.state = null;
        this.variantId = (ui.variantSelect && ui.variantSelect.value) || "egypt";
        this.difficultyId = (ui.difficultySelect && ui.difficultySelect.value) || "medium";
        this.humanSide = ui.sideSelect && ui.sideSelect.value === "second" ? 2 : 1;
        this.rng = createRng(585858);
        this.pegMeshes = { 1: [], 2: [] };
        this.stickMeshes = [];
        this.destRings = [];
        this.trayPads = {};
        this.guide = null;
        this.hoveredKey = null;
        this.basePrompt = "";
        this.diceAnim = null;
        this.busy = false;
        this.comToken = 0;
        this.cam = { azimuth: 0, baseAzimuth: 0, elevation: 0.96, distance: 10.8 };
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
        ctx.fillStyle = "#3c2818";
        ctx.fillRect(0, 0, 512, 512);
        for (let p = 0; p < 4; p += 1) {
            ctx.fillStyle = p % 2 === 0 ? "#46301d" : "#382416";
            ctx.fillRect(0, p * 128, 512, 128);
            ctx.strokeStyle = "rgba(18,10,4,0.75)";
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
        canvas.width = 1024;
        canvas.height = 1024;
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#d9be8d"; // carved sandstone/sycamore
        ctx.fillRect(0, 0, 1024, 1024);

        const toPx = (pt) => [512 + (pt.x / 6.6) * 1024, 512 + (pt.z / 7.8) * 1024];

        // Subtle grain & double border
        ctx.strokeStyle = "#5c3b1c";
        ctx.lineWidth = 14;
        ctx.strokeRect(20, 20, 984, 984);
        ctx.strokeStyle = "#b58b34";
        ctx.lineWidth = 5;
        ctx.strokeRect(36, 36, 952, 952);

        // Palm tree trunk motif down the center
        ctx.strokeStyle = "#6c4824";
        ctx.lineWidth = 24;
        ctx.beginPath();
        ctx.moveTo(512, 920);
        ctx.lineTo(512, 140);
        ctx.stroke();
        ctx.strokeStyle = "#48704e";
        ctx.lineWidth = 10;
        for (const a of [-2.4, -1.9, -1.2, -0.7, 0.7, 1.2, 1.9, 2.4]) {
            ctx.beginPath();
            ctx.moveTo(512, 150);
            ctx.quadraticCurveTo(512 + Math.sin(a) * 90, 90, 512 + Math.sin(a) * 145, 165 - Math.cos(a) * 40);
            ctx.stroke();
        }

        // Draw track connecting lines, ladders, traps, and hole rings
        for (const player of [1, 2]) {
            ctx.strokeStyle = player === 1 ? "rgba(70,96,130,0.45)" : "rgba(130,62,40,0.45)";
            ctx.lineWidth = 8;
            ctx.beginPath();
            for (let s = 0; s <= GOAL_HOLE; s += 1) {
                const [px, py] = toPx(holeWorld(player, s));
                if (s === 0) ctx.moveTo(px, py);
                else ctx.lineTo(px, py);
            }
            ctx.stroke();

            // Ladders (gold arcs)
            ctx.strokeStyle = "#e0b33d";
            ctx.lineWidth = 7;
            for (const [from, to] of Object.entries(LADDERS)) {
                const a = toPx(holeWorld(player, Number(from)));
                const b = toPx(holeWorld(player, to));
                ctx.beginPath();
                ctx.moveTo(a[0], a[1]);
                ctx.quadraticCurveTo((a[0] + b[0]) / 2 + (player === 1 ? -40 : 40), (a[1] + b[1]) / 2, b[0], b[1]);
                ctx.stroke();
            }
            // Traps (crimson dashed arcs)
            ctx.strokeStyle = "#b53629";
            ctx.lineWidth = 6;
            ctx.setLineDash([12, 8]);
            for (const [from, to] of Object.entries(TRAPS)) {
                const a = toPx(holeWorld(player, Number(from)));
                const b = toPx(holeWorld(player, to));
                ctx.beginPath();
                ctx.moveTo(a[0], a[1]);
                ctx.quadraticCurveTo((a[0] + b[0]) / 2 + (player === 1 ? 35 : -35), (a[1] + b[1]) / 2, b[0], b[1]);
                ctx.stroke();
            }
            ctx.setLineDash([]);

            // Holes
            for (let s = 0; s < GOAL_HOLE; s += 1) {
                const [px, py] = toPx(holeWorld(player, s));
                const isExtra = EXTRA_HOLES.includes(s);
                const isLadder = Object.prototype.hasOwnProperty.call(LADDERS, s);
                const isTrap = Object.prototype.hasOwnProperty.call(TRAPS, s);
                ctx.fillStyle = "#2b1c12";
                ctx.beginPath();
                ctx.arc(px, py, isExtra ? 18 : 14, 0, Math.PI * 2);
                ctx.fill();
                ctx.strokeStyle = isLadder ? "#e6be4c" : isTrap ? "#c9422e" : isExtra ? "#378f94" : "#704d24";
                ctx.lineWidth = (isExtra || isLadder || isTrap) ? 6 : 3;
                ctx.stroke();

                if (s === 0 || s === 9 || s === 19 || s === 28) {
                    ctx.fillStyle = "#3f2713";
                    ctx.font = "bold 20px Georgia, serif";
                    ctx.textAlign = "center";
                    ctx.textBaseline = "middle";
                    const ox = player === 1 ? -32 : 32;
                    ctx.fillText(String(s + 1), px + ox, py);
                }
            }
        }
        // Goal hole (30)
        const [gx, gy] = toPx(GOAL_POS);
        ctx.fillStyle = "#1d140c";
        ctx.beginPath();
        ctx.arc(gx, gy, 30, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "#e7c162";
        ctx.lineWidth = 9;
        ctx.stroke();
        ctx.fillStyle = "#f4df9a";
        ctx.font = "bold 24px Georgia, serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("30", gx, gy + 1);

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
        this.scene.add(new THREE.HemisphereLight(0xffe8c6, 0x3b2a19, 0.52));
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
        table.position.y = -0.36;
        table.receiveShadow = true;
        this.scene.add(table);

        const sideMat = new THREE.MeshStandardMaterial({ color: 0x4b311d, roughness: 0.72 });
        const topMat = new THREE.MeshStandardMaterial({ map: this.makeBoardTexture(), roughness: 0.65 });
        const board = new THREE.Mesh(
            new THREE.BoxGeometry(6.6, 0.32, 7.8),
            [sideMat, sideMat, topMat, sideMat, sideMat, sideMat]
        );
        board.position.y = -0.16;
        board.castShadow = true;
        board.receiveShadow = true;
        this.scene.add(board);

        // Start pads for Hound (left) and Jackal (right)
        for (const p of [1, 2]) {
            const sign = p === 1 ? -1 : 1;
            const pad = new THREE.Mesh(
                new THREE.BoxGeometry(1.5, 0.08, 2.5),
                new THREE.MeshStandardMaterial({ color: p === 1 ? 0x2d4968 : 0x5c2e22, roughness: 0.78 })
            );
            pad.position.set(sign * 3.86, -0.31, 1.05);
            pad.receiveShadow = true;
            pad.userData.trayPlayer = p;
            this.scene.add(pad);
            this.trayPads[p] = pad;
        }

        // 4 flat throwing sticks on the bottom-right side
        const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf4e8c4, roughness: 0.5 });
        const darkMat = new THREE.MeshStandardMaterial({ color: 0x3b2416, roughness: 0.75 });
        for (let i = 0; i < 4; i += 1) {
            const stick = new THREE.Mesh(
                new THREE.BoxGeometry(0.24, 0.08, 1.45),
                [darkMat, darkMat, whiteMat, darkMat, darkMat, darkMat]
            );
            const x = 3.7 + (i - 1.5) * 0.32;
            stick.position.set(x, -0.28, -2.0);
            stick.castShadow = true;
            stick.userData.baseX = x;
            stick.userData.baseZ = -2.0;
            stick.userData.stickIndex = i;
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
        for (let i = 0; i < 6; i += 1) {
            const r = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.045, 10, 28), goldMat.clone());
            r.userData.goldMat = r.material;
            r.userData.redMat = redMat;
            r.rotation.x = Math.PI / 2;
            r.position.y = 0.04;
            r.visible = false;
            this.scene.add(r);
            this.destRings.push(r);
        }

        this.guide = new MoveGuide3D(THREE, this.scene, 8);
        this.applyCamera();
        this.resizeObserver = new ResizeObserver(() => this.handleResize());
        this.resizeObserver.observe(this.container);
    }

    makePeg(player) {
        const THREE = this.THREE;
        const g = new THREE.Group();
        const mat = new THREE.MeshStandardMaterial({
            color: player === 1 ? 0xefe3c2 : 0x261d1a, roughness: 0.42, metalness: 0.1
        });
        const gold = new THREE.MeshStandardMaterial({ color: 0xd4a63a, roughness: 0.3, metalness: 0.78 });
        const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.12, 0.62, 14), mat);
        shaft.position.y = 0.31;
        shaft.castShadow = true;
        g.add(shaft);
        const collar = new THREE.Mesh(new THREE.TorusGeometry(0.115, 0.02, 8, 16), gold);
        collar.rotation.x = Math.PI / 2;
        collar.position.y = 0.54;
        g.add(collar);
        const head = new THREE.Mesh(new THREE.SphereGeometry(0.11, 14, 10), mat);
        head.position.set(0, 0.68, -0.02);
        head.castShadow = true;
        g.add(head);
        const snout = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.075, 0.2), mat);
        snout.position.set(0, 0.67, -0.14);
        snout.castShadow = true;
        g.add(snout);
        if (player === 1) {
            // Hound: floppy side ears
            for (const s of [-1, 1]) {
                const ear = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.16, 0.08), mat);
                ear.position.set(s * 0.11, 0.63, 0.02);
                ear.rotation.z = s * 0.25;
                g.add(ear);
            }
        } else {
            // Jackal: tall pointed Anubis ears
            for (const s of [-1, 1]) {
                const ear = new THREE.Mesh(new THREE.ConeGeometry(0.036, 0.2, 8), gold);
                ear.position.set(s * 0.06, 0.84, 0.02);
                g.add(ear);
            }
        }
        return g;
    }

    buildPegMeshes() {
        for (const p of [1, 2]) {
            for (const m of this.pegMeshes[p]) this.scene.remove(m);
            this.pegMeshes[p] = [];
            for (let i = 0; i < this.state.variant.pegs; i += 1) {
                const peg = this.makePeg(p);
                peg.traverse((c) => {
                    c.userData.pegPlayer = p;
                    c.userData.pegIndex = i;
                });
                this.scene.add(peg);
                this.pegMeshes[p].push(peg);
            }
        }
    }

    syncPegs() {
        for (const p of [1, 2]) {
            let traySlot = 0;
            let goalSlot = 0;
            this.state.pegs[p - 1].forEach((pos, idx) => {
                const peg = this.pegMeshes[p][idx];
                if (!peg) return;
                if (pos === -1) {
                    const pt = trayWorld(p, traySlot);
                    traySlot += 1;
                    peg.position.set(pt.x, -0.27, pt.z);
                } else if (pos === GOAL_HOLE) {
                    const a = (goalSlot / 5) * Math.PI * 2 + (p === 1 ? 0 : 0.4);
                    goalSlot += 1;
                    peg.position.set(GOAL_POS.x + Math.cos(a) * 0.22, 0.0, GOAL_POS.z + Math.sin(a) * 0.22);
                } else {
                    const pt = holeWorld(p, pos);
                    peg.position.set(pt.x, 0.0, pt.z);
                }
                peg.traverse((c) => { c.userData.pegFrom = pos; });
            });
        }
    }

    pegWorld(player, pos, idx) {
        if (pos === -1) {
            let slot = 0;
            const list = this.state.pegs[player - 1];
            for (let i = 0; i < idx; i += 1) {
                if (list[i] === -1) slot += 1;
            }
            const pt = trayWorld(player, slot);
            return { x: pt.x, y: 0.05, z: pt.z };
        }
        const pt = holeWorld(player, pos);
        return { x: pt.x, y: 0.25, z: pt.z };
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
                const pt = this.pegWorld(this.humanSide, m.from, m.pegIndex);
                return { x: pt.x, y: m.from === -1 ? -0.2 : 0.04, z: pt.z };
            }));
        }
        moves.forEach((m, i) => {
            if (i >= this.destRings.length) return;
            const ring = this.destRings[i];
            const pt = holeWorld(this.humanSide, m.to);
            ring.position.set(pt.x, 0.04, pt.z);
            ring.material = m.trap ? ring.userData.redMat : ring.userData.goldMat;
            ring.userData.move = m;
            ring.visible = true;
        });
    }

    snapSticks(sticks) {
        this.stickMeshes.forEach((m, i) => {
            const up = sticks ? sticks[i] === 1 : i % 2 === 0;
            m.position.set(m.userData.baseX, -0.28, m.userData.baseZ);
            m.rotation.set(0, (i - 1.5) * 0.08, up ? 0 : Math.PI);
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
        this.buildPegMeshes();
        this.syncPegs();
        this.snapSticks([1, 0, 1, 0]);
        this.syncHighlights();
        this.syncHUD(this.humanSide === 2
            ? "新しい対局です。猟犬（先手）から始まります。"
            : "新しい対局です。投げ棒（右）またはボタンで振ってください。");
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
            "ゴール あなた " + h.home + "/" + s.variant.pegs +
            "・相手 " + c.home + "/" + s.variant.pegs +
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
            this.syncHUD("出目は " + this.state.roll + "。進める駒がないため番を終えます…");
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
        this.basePrompt = "出目は " + this.state.roll + "。駒または光る穴に合わせると行き先が出ます。";
        this.syncHUD(this.basePrompt);
    }

    previewLabel(move) {
        const fromStr = move.from === -1 ? "控え" : (move.from + 1) + "番";
        if (move.ladder) return fromStr + " → " + (move.rawTo + 1) + "番 ➡ 梯子で" + (move.to + 1) + "番" + (move.extra ? "（再ロール）" : "");
        if (move.trap) return fromStr + " → " + (move.rawTo + 1) + "番 ➡ 落とし穴で" + (move.to + 1) + "番";
        const tags = [];
        if (move.goal) tags.push("ゴール！");
        if (move.extra) tags.push("再ロール");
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
        const pegHits = this.raycaster.intersectObjects(this.pegMeshes[this.humanSide], true);
        if (pegHits.length > 0) {
            const from = pegHits[0].object.userData.pegFrom;
            return moves.find((m) => m.from === from) || null;
        }
        const ringHits = this.raycaster.intersectObjects(this.destRings.filter((r) => r.visible), false);
        if (ringHits.length > 0 && ringHits[0].object.userData.move) {
            return ringHits[0].object.userData.move;
        }
        const pad = this.trayPads[this.humanSide];
        if (pad && this.raycaster.intersectObject(pad, false).length > 0) {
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
        const fromPt = this.pegWorld(this.humanSide, mv.from, mv.pegIndex);
        const toPt = this.pegWorld(this.humanSide, mv.to, mv.pegIndex);
        const viaPt = (mv.ladder || mv.trap) ? this.pegWorld(this.humanSide, mv.rawTo, mv.pegIndex) : null;
        this.guide.showArc(fromPt, toPt, { color: mv.trap ? "red" : "gold", viaPt, arcHeight: 1.25 });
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
        this.syncPegs();
        this.syncHighlights();
        const ev = this.state.lastEvents || [];
        if (ev.includes("ladder")) this.playTone(860, 0.14, 0.12);
        else if (ev.includes("trap")) this.playTone(190, 0.18, 0.14);
        else this.playTone(460, 0.08, 0.1);
        if (this.state.winner) {
            this.syncHUD(this.state.winner === this.humanSide
                ? "勝利！すべての駒を30番の穴へ導きました！"
                : "敗北…梯子と再ロール穴を狙いましょう。");
            return;
        }
        const notes = [];
        if (ev.includes("ladder")) notes.push("梯子で一気に前進！");
        if (ev.includes("trap")) notes.push("落とし穴で後退…");
        if (ev.includes("goal")) notes.push("ゴール到達！");
        if (this.state.extraTurn) {
            this.syncHUD((notes.join(" ") || "特別な穴です！") + " もう一度投げ棒を振れます。");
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
            this.syncPegs();
            this.syncHighlights();
            const ev = this.state.lastEvents || [];
            if (ev.includes("ladder")) this.playTone(760, 0.12, 0.1);
            else if (ev.includes("trap")) this.playTone(210, 0.15, 0.12);
            else this.playTone(360, 0.07, 0.08);
            if (this.state.winner) {
                this.syncHUD("敗北…相手がすべての駒をゴールさせました。");
                return;
            }
            if (this.state.extraTurn) {
                this.syncHUD("相手が再ロール穴に止まり、もう一度振ります…");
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
                        m.rotation.z += 0.32 + i * 0.02;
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
        this.cam.azimuth = clamp(this.cam.azimuth - dx * 0.004, -0.9, 0.9);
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
        const pegHits = this.raycaster.intersectObjects(this.pegMeshes[this.humanSide], true);
        if (pegHits.length > 0) {
            const from = pegHits[0].object.userData.pegFrom;
            const mv = moves.find((m) => m.from === from);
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
            return;
        }
        const pad = this.trayPads[this.humanSide];
        if (pad && this.raycaster.intersectObject(pad, false).length > 0) {
            const enterMove = moves.find((m) => m.from === -1);
            if (enterMove) this.commitMove(enterMove);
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

function bindHounds58Events(game) {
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
    const game = new Hounds58Game(ui.container, ui);
    bindHounds58Events(game);
    game.init().catch((err) => {
        console.error(err);
        if (ui.gameMessage) ui.gameMessage.textContent = "3D描画の初期化に失敗しました: " + err.message;
    });
}
