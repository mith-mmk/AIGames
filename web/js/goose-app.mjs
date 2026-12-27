// Game of the Goose ("Gioco dell'Oca") app: ornate Renaissance 63-space
// inward spiral board with golden goose medallions, hazards, 2 sculpted 3D
// goose pawns, and 2 clickable 6-sided ivory dice.

import { loadThree } from "./medieval-three.mjs";
import { createRng } from "./medieval-util.mjs";
import { MoveGuide3D } from "./ancient-guide.mjs";
import {
    createGame,
    GOOSE_SPACES,
    resolveTurn,
    rollTwoDice,
    SPECIAL_SPACES
} from "./goose-core.mjs";

// Build 64 exact positions: 0 (start pad outside spiral), 1..62 (CCW inward spiral), 63 (center goal)
function buildSpiralCoords() {
    const coords = new Array(64);
    const samples = [];
    const totalSteps = 1600;
    const rStart = 4.05;
    const rEnd = 0.92;
    const turns = 3.15;
    const startAngle = Math.PI * 0.78;
    let arcLen = 0;
    for (let i = 0; i <= totalSteps; i += 1) {
        const t = i / totalSteps;
        const r = rStart + (rEnd - rStart) * t;
        const ang = startAngle - t * turns * Math.PI * 2;
        const x = Math.cos(ang) * r;
        const z = Math.sin(ang) * r;
        if (i > 0) {
            const prev = samples[i - 1];
            arcLen += Math.hypot(x - prev.x, z - prev.z);
        }
        samples.push({ x, z, s: arcLen });
    }
    const totalLen = arcLen;
    for (let n = 1; n <= 62; n += 1) {
        const targetS = ((n - 1) / 62) * totalLen;
        let idx = 1;
        while (idx < samples.length && samples[idx].s < targetS) idx += 1;
        const p = samples[Math.min(idx, samples.length - 1)];
        coords[n] = { x: p.x, z: p.z };
    }
    coords[63] = { x: 0, z: 0 };
    coords[0] = { x: coords[1].x - 0.85, z: coords[1].z + 0.52 };
    return coords;
}

const SPIRAL = buildSpiralCoords();

const SPECIAL_COLORS = {
    goose: "#f2ca52",
    bridge: "#3b8c8e",
    inn: "#c7853b",
    well: "#3a5f8a",
    maze: "#6e4e85",
    prison: "#4d5259",
    death: "#8c2620",
    goal: "#f5d76e"
};

const SPECIAL_LABELS = {
    goose: "鵞",
    bridge: "橋",
    inn: "宿",
    well: "井",
    maze: "迷",
    prison: "牢",
    death: "死",
    goal: "園"
};

function pacer(ms) { return new Promise((r) => setTimeout(r, ms)); }
function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }
function setText(el, text) { if (el && text && el.textContent !== text) el.textContent = text; }

// Euler rotations placing each BoxGeometry face (+X:3, -X:4, +Y:1, -Y:6, +Z:2, -Z:5) on +Y
const DIE_FACE_ROT = {
    1: [0, 0, 0],
    2: [-Math.PI / 2, 0, 0],
    3: [0, 0, Math.PI / 2],
    4: [0, 0, -Math.PI / 2],
    5: [Math.PI / 2, 0, 0],
    6: [Math.PI, 0, 0]
};

export class GooseGame {
    constructor(container, ui) {
        if (!container) throw new TypeError("GooseGame requires a scene container");
        this.container = container;
        this.ui = ui || {};
        this.THREE = null;
        this.renderer = null;
        this.scene = null;
        this.camera = null;
        this.raycaster = null;
        this.state = null;
        this.variantId = (ui.variantSelect && ui.variantSelect.value) || "classic";
        this.humanSide = ui.sideSelect && ui.sideSelect.value === "second" ? 2 : 1;
        this.rng = createRng(636363);
        this.pawns = {};
        this.diceMeshes = [];
        this.diceAnim = null;
        this.guide = null;
        this.busy = false;
        this.comToken = 0;
        this.cam = { azimuth: 0, baseAzimuth: 0, elevation: 0.98, distance: 14.8 };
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
        const c = document.createElement("canvas");
        c.width = 512; c.height = 512;
        const ctx = c.getContext("2d");
        ctx.fillStyle = "#332418"; ctx.fillRect(0, 0, 512, 512);
        for (let p = 0; p < 4; p += 1) {
            ctx.fillStyle = p % 2 === 0 ? "#3c2a1b" : "#2d1f14";
            ctx.fillRect(0, p * 128, 512, 128);
            ctx.strokeStyle = "rgba(14,8,4,0.8)"; ctx.lineWidth = 3;
            ctx.beginPath(); ctx.moveTo(0, p * 128); ctx.lineTo(512, p * 128); ctx.stroke();
        }
        const tex = new THREE.CanvasTexture(c);
        tex.wrapS = THREE.RepeatWrapping; tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(3, 3); tex.colorSpace = THREE.SRGBColorSpace;
        return tex;
    }

    makeBoardTexture() {
        const THREE = this.THREE;
        const S = 1024;
        const c = document.createElement("canvas");
        c.width = S; c.height = S;
        const ctx = c.getContext("2d");
        const boardRadius = 4.65;
        const toPx = (v) => ((v + boardRadius) / (boardRadius * 2)) * S;

        // Warm parchment & Tuscan sage circular tabletop
        const bg = ctx.createRadialGradient(S / 2, S / 2, 40, S / 2, S / 2, S / 2);
        bg.addColorStop(0, "#f5e8c2");
        bg.addColorStop(0.75, "#e6d19e");
        bg.addColorStop(1, "#c29c60");
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, S, S);

        // Ornate Renaissance rings
        ctx.strokeStyle = "#7a5325";
        ctx.lineWidth = 10;
        ctx.beginPath();
        ctx.arc(S / 2, S / 2, S * 0.485, 0, Math.PI * 2);
        ctx.stroke();

        // Connecting spiral ribbon path
        ctx.strokeStyle = "rgba(122,83,37,0.55)";
        ctx.lineWidth = 14;
        ctx.beginPath();
        for (let n = 1; n <= 63; n += 1) {
            const p = SPIRAL[n];
            if (n === 1) ctx.moveTo(toPx(p.x), toPx(p.z));
            else ctx.lineTo(toPx(p.x), toPx(p.z));
        }
        ctx.stroke();

        // Spaces 1..63
        for (let n = 1; n <= 63; n += 1) {
            const p = SPIRAL[n];
            const cx = toPx(p.x);
            const cy = toPx(p.z);
            const isGoose = GOOSE_SPACES.includes(n);
            const sp = SPECIAL_SPACES[n] || (isGoose ? "goose" : null);
            const r = n === 63 ? 58 : 30;

            ctx.fillStyle = sp ? SPECIAL_COLORS[sp] : (n % 2 === 0 ? "#fbf2d8" : "#ecd9ac");
            ctx.beginPath();
            ctx.arc(cx, cy, r, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = n === 63 ? "#9c6d16" : "#4a3015";
            ctx.lineWidth = n === 63 ? 6 : 3;
            ctx.stroke();

            ctx.fillStyle = (sp && sp !== "goose" && sp !== "goal") ? "#fdf6e7" : "#2e1c0c";
            ctx.font = n === 63 ? "bold 28px Georgia, serif" : "bold 20px Georgia, serif";
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText(String(n), cx, sp ? cy - 8 : cy + 1);
            if (sp) {
                ctx.font = n === 63 ? "bold 20px Georgia, serif" : "bold 14px Georgia, serif";
                const lbl = n === 63 ? "庭園" : isGoose ? "鵞鳥" : SPECIAL_LABELS[sp];
                ctx.fillText(lbl, cx, cy + (n === 63 ? 20 : 12));
            }
        }

        const tex = new THREE.CanvasTexture(c);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = 4;
        return tex;
    }

    makeDieFaceMat(pips) {
        const THREE = this.THREE;
        const c = document.createElement("canvas");
        c.width = 128; c.height = 128;
        const ctx = c.getContext("2d");
        ctx.fillStyle = "#f7eed4";
        ctx.fillRect(0, 0, 128, 128);
        ctx.strokeStyle = "#8a6730"; ctx.lineWidth = 6;
        ctx.strokeRect(5, 5, 118, 118);
        const pos = {
            1: [[64, 64]],
            2: [[36, 36], [92, 92]],
            3: [[36, 36], [64, 64], [92, 92]],
            4: [[36, 36], [92, 36], [36, 92], [92, 92]],
            5: [[36, 36], [92, 36], [64, 64], [36, 92], [92, 92]],
            6: [[36, 30], [92, 30], [36, 64], [92, 64], [36, 98], [92, 98]]
        };
        ctx.fillStyle = pips === 1 ? "#b83226" : "#24190e";
        for (const [x, y] of pos[pips]) {
            ctx.beginPath(); ctx.arc(x, y, 11, 0, Math.PI * 2); ctx.fill();
        }
        const tex = new THREE.CanvasTexture(c);
        tex.colorSpace = THREE.SRGBColorSpace;
        return new THREE.MeshStandardMaterial({ map: tex, roughness: 0.35 });
    }

    buildGoosePawn(colorHex) {
        const THREE = this.THREE;
        const g = new THREE.Group();
        const bodyMat = new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.3 });
        const beakMat = new THREE.MeshStandardMaterial({ color: 0xe3a82d, roughness: 0.4 });
        const base = new THREE.Mesh(
            new THREE.CylinderGeometry(0.28, 0.32, 0.12, 20),
            new THREE.MeshStandardMaterial({ color: 0x54361d, roughness: 0.65 })
        );
        base.position.y = 0.06; base.castShadow = true;
        g.add(base);

        const body = new THREE.Mesh(new THREE.SphereGeometry(0.22, 16, 12), bodyMat);
        body.scale.set(0.9, 0.78, 1.25); body.position.set(0, 0.25, -0.02); body.castShadow = true;
        g.add(body);

        const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.09, 0.34, 12), bodyMat);
        neck.position.set(0, 0.44, 0.16); neck.rotation.x = 0.28; neck.castShadow = true;
        g.add(neck);

        const head = new THREE.Mesh(new THREE.SphereGeometry(0.095, 14, 10), bodyMat);
        head.position.set(0, 0.6, 0.22); head.castShadow = true;
        g.add(head);

        const beak = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.14, 8), beakMat);
        beak.position.set(0, 0.59, 0.34); beak.rotation.x = Math.PI / 2;
        g.add(beak);
        return g;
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

        this.scene.add(new THREE.AmbientLight(0xffe9c6, 0.66));
        this.scene.add(new THREE.HemisphereLight(0xfff1d6, 0x3b2a19, 0.56));
        const sun = new THREE.DirectionalLight(0xffe0ad, 2.0);
        sun.position.set(5, 12, 6); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
        this.scene.add(sun);

        const table = new THREE.Mesh(
            new THREE.PlaneGeometry(48, 48),
            new THREE.MeshStandardMaterial({ map: this.makeWoodTexture(), roughness: 0.9 })
        );
        table.rotation.x = -Math.PI / 2; table.position.y = -0.35; table.receiveShadow = true;
        this.scene.add(table);

        // Circular Renaissance spiral medallion board (CircleGeometry top aligns canvas XY directly with world XZ)
        const rimMat = new THREE.MeshStandardMaterial({ color: 0x6b4320, roughness: 0.58 });
        const topMat = new THREE.MeshStandardMaterial({ map: this.makeBoardTexture(), roughness: 0.52 });
        const board = new THREE.Mesh(
            new THREE.CylinderGeometry(4.65, 4.82, 0.4, 64),
            rimMat
        );
        board.position.y = -0.14; board.castShadow = true; board.receiveShadow = true;
        this.scene.add(board);

        const boardFace = new THREE.Mesh(new THREE.CircleGeometry(4.65, 64), topMat);
        boardFace.rotation.x = -Math.PI / 2;
        boardFace.position.y = 0.062;
        boardFace.receiveShadow = true;
        this.scene.add(boardFace);

        // Sculpted goose pawns
        this.pawns[1] = this.buildGoosePawn(0xf4eedc);
        this.pawns[2] = this.buildGoosePawn(0xa82a2a);
        this.scene.add(this.pawns[1]);
        this.scene.add(this.pawns[2]);

        // Velvet dice tray + 2 clickable 6-sided ivory dice
        const tray = new THREE.Mesh(
            new THREE.BoxGeometry(2.4, 0.1, 2.6),
            new THREE.MeshStandardMaterial({ color: 0x2a4538, roughness: 0.9 })
        );
        tray.position.set(6.0, -0.28, 0);
        tray.receiveShadow = true;
        tray.userData.isDie = true;
        this.scene.add(tray);

        const faceMats = [3, 4, 1, 6, 2, 5].map((p) => this.makeDieFaceMat(p));
        const dieGeo = new THREE.BoxGeometry(0.76, 0.76, 0.76);
        for (let i = 0; i < 2; i += 1) {
            const die = new THREE.Mesh(dieGeo, faceMats);
            die.position.set(6.0, 0.16, i === 0 ? -0.58 : 0.58);
            die.castShadow = true;
            die.userData.isDie = true;
            this.scene.add(die);
            this.diceMeshes.push(die);
        }

        this.guide = new MoveGuide3D(THREE, this.scene, 4);
        this.applyCamera();
        this.resizeObserver = new ResizeObserver(() => this.handleResize());
        this.resizeObserver.observe(this.container);
    }

    syncPawns() {
        const same = this.state.pos[1] === this.state.pos[2];
        for (const p of [1, 2]) {
            const pos = SPIRAL[this.state.pos[p]] || SPIRAL[0];
            const ox = same ? (p === 1 ? -0.18 : 0.18) : 0;
            const oz = same ? (p === 1 ? 0.1 : -0.1) : 0;
            this.pawns[p].position.set(pos.x + ox, this.state.pos[p] === 0 ? -0.34 : 0.06, pos.z + oz);
        }
    }

    reset(variantId) {
        this.comToken += 1;
        this.busy = false;
        this.diceAnim = null;
        this.variantId = variantId;
        this.state = createGame(this.variantId);
        if (!this.THREE || !this.scene || !this.camera) return;
        if (this.guide) this.guide.clearAll();
        this.cam.baseAzimuth = 0;
        this.cam.azimuth = 0;
        this.applyCamera();
        this.syncPawns();
        this.syncHUD(this.humanSide === 2
            ? "新しい対局です。相手（白）が先手です。"
            : "盤右の2つのサイコロ（または「サイコロを振る」）をクリックして進めましょう。");
        if (this.state.turn !== this.humanSide) void this.runCom(this.comToken);
    }

    restart() { this.reset(this.variantId); }
    setVariant(id) { this.reset(id); }
    setSide(side) { this.humanSide = side === 2 ? 2 : 1; this.reset(this.variantId); }

    syncHUD(message) {
        const s = this.state;
        if (!s) return;
        const myPos = s.pos[this.humanSide];
        const oppPos = s.pos[3 - this.humanSide];
        const mySkip = s.skip[this.humanSide];
        const turnStr = s.winner
            ? (s.winner === this.humanSide ? "あなたの勝利です" : "相手の勝利です")
            : (s.turn === this.humanSide ? (mySkip > 0 ? "お休み中" : "あなたの番") : "相手の番");
        setText(this.ui.statusText, `現在地 あなた ${myPos}/63 ・ 相手 ${oppPos}/63｜${turnStr}`);
        if (this.ui.rollButton) {
            this.ui.rollButton.disabled = Boolean(s.winner || s.turn !== this.humanSide || this.busy);
            this.ui.rollButton.textContent = (s.turn === this.humanSide && mySkip > 0) ? "お休みを消化" : "サイコロを振る";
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

    animateDice(d1, d2) {
        return new Promise((resolve) => {
            this.playTone(480, 0.08, 0.09);
            this.diceAnim = {
                start: performance.now(),
                duration: 540,
                targets: [DIE_FACE_ROT[d1], DIE_FACE_ROT[d2]],
                resolve
            };
        });
    }

    async animatePath(player, path, token) {
        if (!path || path.length < 2) return true;
        for (let i = 1; i < path.length; i += 1) {
            if (this.destroyed || token !== this.comToken) return false;
            const from = SPIRAL[path[i - 1]] || SPIRAL[0];
            const to = SPIRAL[path[i]] || SPIRAL[0];
            if (this.guide) {
                this.guide.showArc(
                    { x: from.x, y: 0.25, z: from.z },
                    { x: to.x, y: 0.25, z: to.z },
                    { color: path[i] < path[i - 1] ? "red" : "gold", arcHeight: 1.4 }
                );
            }
            this.pawns[player].position.set(to.x, to === SPIRAL[0] ? -0.34 : 0.06, to.z);
            this.playTone(path[i] < path[i - 1] ? 240 : 520 + i * 45, 0.09, 0.09);
            await pacer(360);
        }
        if (this.guide) this.guide.clearArc();
        return !this.destroyed && token === this.comToken;
    }

    async triggerRoll() {
        this.ensureAudio();
        if (this.busy || !this.state || this.state.winner || this.state.turn !== this.humanSide) return;
        const token = this.comToken;
        this.busy = true;
        if (this.state.skip[this.humanSide] > 0) {
            this.state = resolveTurn(this.state, null);
            this.busy = false;
            this.syncHUD((this.state.lastEvents.join(" ") || "お休みしました。") + " 相手の番です。");
            this.comToken += 1;
            void this.runCom(this.comToken);
            return;
        }
        const roll = rollTwoDice(this.rng);
        setText(this.ui.gameMessage, "サイコロを振っています…");
        this.syncHUD();
        await this.animateDice(roll.d1, roll.d2);
        if (this.destroyed || token !== this.comToken) return;
        const nextState = resolveTurn(this.state, roll);
        setText(this.ui.gameMessage, `${roll.d1} と ${roll.d2}（合計 ${roll.sum}）！`);
        await this.animatePath(this.humanSide, nextState.lastPath, token);
        if (this.destroyed || token !== this.comToken) return;
        this.state = nextState;
        this.busy = false;
        this.syncPawns();
        const ev = nextState.lastEvents.length ? " " + nextState.lastEvents.join("／") : "";
        if (this.state.winner) {
            this.syncHUD("63番の庭園に到着！あなたの勝利です！");
            return;
        }
        this.syncHUD(`${roll.d1}+${roll.d2}=${roll.sum}！${ev}`);
        this.comToken += 1;
        void this.runCom(this.comToken);
    }

    async runCom(token) {
        await pacer(620);
        if (this.destroyed || token !== this.comToken || !this.state || this.state.winner || this.state.turn === this.humanSide) return;
        const opp = this.state.turn;
        this.busy = true;
        if (this.state.skip[opp] > 0) {
            this.state = resolveTurn(this.state, null);
            this.busy = false;
            this.syncHUD("相手は" + (this.state.lastEvents.join(" ") || "お休み中") + "。あなたの番です。");
            return;
        }
        const roll = rollTwoDice(this.rng);
        setText(this.ui.gameMessage, "相手がサイコロを振っています…");
        await this.animateDice(roll.d1, roll.d2);
        if (this.destroyed || token !== this.comToken) return;
        const nextState = resolveTurn(this.state, roll);
        await this.animatePath(opp, nextState.lastPath, token);
        if (this.destroyed || token !== this.comToken) return;
        this.state = nextState;
        this.busy = false;
        this.syncPawns();
        const ev = nextState.lastEvents.length ? " " + nextState.lastEvents.join("／") : "";
        if (this.state.winner) {
            this.syncHUD("相手が63番の庭園に到着…敗北です。");
            return;
        }
        this.syncHUD(`相手：${roll.d1}+${roll.d2}=${roll.sum}！${ev} あなたの番です。`);
    }

    startLoop() {
        const tick = (now) => {
            if (this.destroyed) return;
            if (this.diceAnim) {
                const t = Math.min(1, (now - this.diceAnim.start) / this.diceAnim.duration);
                const ease = 1 - Math.pow(1 - t, 3);
                for (let i = 0; i < this.diceMeshes.length; i += 1) {
                    const d = this.diceMeshes[i];
                    const [rx, ry, rz] = this.diceAnim.targets[i];
                    d.position.y = 0.16 + Math.sin(t * Math.PI) * 1.45;
                    d.rotation.set(
                        (1 - ease) * Math.PI * (3 + i) + ease * rx,
                        (1 - ease) * Math.PI * 2 + ease * ry,
                        (1 - ease) * Math.PI * (2 + i) + ease * rz
                    );
                }
                if (t >= 1) {
                    const done = this.diceAnim.resolve;
                    this.diceAnim = null;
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
        const target = new this.THREE.Vector3(0.75, 0, 0);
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
        if (!this.dragging) return;
        const dx = e.clientX - this.lastX; const dy = e.clientY - this.lastY;
        this.lastX = e.clientX; this.lastY = e.clientY;
        if (Math.abs(dx) + Math.abs(dy) > 2) this.dragMoved = true;
        if (!this.dragMoved) return;
        this.cam.azimuth = clamp(this.cam.azimuth - dx * 0.004, -0.85, 0.85);
        this.cam.elevation = clamp(this.cam.elevation + dy * 0.003, 0.52, 1.38);
        this.applyCamera();
    }

    handlePointerUp(e) {
        const wasDrag = this.dragMoved;
        this.dragging = false; this.dragMoved = false;
        if (wasDrag || this.busy || !this.state || this.state.winner || this.state.turn !== this.humanSide) return;
        const rect = this.renderer.domElement.getBoundingClientRect();
        const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        const ny = -((e.clientY - rect.top) / rect.height) * 2 + 1;
        this.raycaster.setFromCamera(new this.THREE.Vector2(nx, ny), this.camera);
        const hits = this.raycaster.intersectObjects(this.diceMeshes, false);
        if (hits.length > 0) void this.triggerRoll();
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

function bindGooseEvents(game) {
    const ui = game.ui;
    const on = (el, type, fn) => { if (el) el.addEventListener(type, fn); };
    on(ui.variantSelect, "change", () => game.setVariant(ui.variantSelect.value));
    on(ui.sideSelect, "change", () => game.setSide(ui.sideSelect.value === "second" ? 2 : 1));
    on(ui.rollButton, "click", () => void game.triggerRoll());
    on(ui.restartButton, "click", () => game.restart());
    on(game.container, "pointerdown", (e) => game.handlePointerDown(e));
    on(game.container, "pointermove", (e) => game.handlePointerMove(e));
    on(game.container, "pointerup", (e) => game.handlePointerUp(e));
    on(game.container, "wheel", (e) => game.handleWheel(e));
}

const ui = {
    container: document.getElementById("scene"),
    variantSelect: document.getElementById("variantSelect"),
    sideSelect: document.getElementById("sideSelect"),
    rollButton: document.getElementById("rollButton"),
    restartButton: document.getElementById("restartButton"),
    gameMessage: document.getElementById("gameMessage"),
    statusText: document.getElementById("statusText")
};

if (ui.container) {
    const game = new GooseGame(ui.container, ui);
    bindGooseEvents(game);
    game.init().catch((err) => {
        console.error(err);
        if (ui.gameMessage) ui.gameMessage.textContent = "3D描画の初期化に失敗しました: " + err.message;
    });
}
