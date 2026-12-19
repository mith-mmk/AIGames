// Hazard app: individual Three.js implementation of the medieval dice game.
// Rules live in hazard-core.mjs; this class stages the bets, main choice,
// dice throws, and role passes between the player and the COM bank.

import { loadThree } from "./medieval-three.mjs";
import { createRng } from "./medieval-util.mjs";
import {
    applyThrow,
    chooseMain,
    comDecide,
    createGame,
    placeStake
} from "./hazard-core.mjs";

function pacer(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

export class HazardGame {
    constructor(container, ui) {
        if (!container) throw new TypeError("HazardGame requires a scene container");
        this.container = container;
        this.ui = ui || {};
        this.THREE = null;
        this.renderer = null;
        this.scene = null;
        this.camera = null;
        this.raycaster = null;
        this.state = null;
        this.variantId = (ui.variantSelect && ui.variantSelect.value) || "traditional";
        this.difficultyId = (ui.difficultySelect && ui.difficultySelect.value) || "medium";
        this.playerIsCaster = !(ui.roleSelect && ui.roleSelect.value === "banker");
        this.rng = createRng(445566);
        this.diceMeshes = [];
        this.diceRest = [];
        this.chipStacks = { player: null, com: null };
        this.cam = { azimuth: 0, elevation: 0.85, distance: 9.5 };
        this.dragging = false;
        this.dragMoved = false;
        this.lastX = 0;
        this.lastY = 0;
        this.rafId = null;
        this.destroyed = false;
        this.token = 0;
        this.busy = false;
        this.diceAnim = null;
        this.audioCtx = null;
        this.resizeObserver = null;
    }

    async init() {
        const THREE = await loadThree();
        this.THREE = THREE;
        this.state = createGame(this.variantId);
        this.buildScene();
        this.reset(this.variantId);
        this.startLoop();
    }

    buildScene() {
        const THREE = this.THREE;
        const width = this.container.clientWidth || 800;
        const height = this.container.clientHeight || 600;
        this.renderer = new THREE.WebGLRenderer({ antialias: true });
        this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        this.renderer.setSize(width, height);
        this.renderer.shadowMap.enabled = true;
        this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
        this.container.appendChild(this.renderer.domElement);

        this.scene = new THREE.Scene();
        this.scene.background = new THREE.Color(0x241a10);
        this.scene.fog = new THREE.FogExp2(0x241a10, 0.01);
        this.camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 120);
        this.raycaster = new THREE.Raycaster();

        this.scene.add(new THREE.AmbientLight(0xffe2b8, 0.55));
        this.scene.add(new THREE.HemisphereLight(0xffe6b8, 0x3a2a1a, 0.5));
        const sun = new THREE.DirectionalLight(0xffd9a0, 2.1);
        sun.position.set(5, 9, 4);
        sun.castShadow = true;
        sun.shadow.mapSize.set(2048, 2048);
        sun.shadow.camera.left = -8;
        sun.shadow.camera.right = 8;
        sun.shadow.camera.top = 8;
        sun.shadow.camera.bottom = -8;
        sun.shadow.camera.far = 30;
        this.scene.add(sun);
        const candle = new THREE.PointLight(0xffb45e, 20, 24, 1.8);
        candle.position.set(-4.5, 3.2, 3.5);
        this.scene.add(candle);

        const table = new THREE.Mesh(
            new THREE.PlaneGeometry(46, 46),
            new THREE.MeshStandardMaterial({ map: this.makeWoodTexture(), roughness: 0.9 })
        );
        table.rotation.x = -Math.PI / 2;
        table.position.y = -0.42;
        table.receiveShadow = true;
        this.scene.add(table);

        const felt = new THREE.Mesh(
            new THREE.CircleGeometry(2.6, 48),
            new THREE.MeshStandardMaterial({ color: 0x274434, roughness: 0.95 })
        );
        felt.rotation.x = -Math.PI / 2;
        felt.position.y = 0.01;
        felt.receiveShadow = true;
        this.scene.add(felt);
        const feltRing = new THREE.Mesh(
            new THREE.TorusGeometry(2.6, 0.045, 10, 64),
            new THREE.MeshStandardMaterial({ color: 0xb8860b, roughness: 0.35, metalness: 0.85 })
        );
        feltRing.rotation.x = Math.PI / 2;
        feltRing.position.y = 0.03;
        this.scene.add(feltRing);

        this.buildChipStacks();
        this.buildDice();
        this.applyCamera();
        this.resizeObserver = new ResizeObserver(() => this.handleResize());
        this.resizeObserver.observe(this.container);
    }

    makeWoodTexture() {
        const THREE = this.THREE;
        const canvas = document.createElement("canvas");
        canvas.width = 512;
        canvas.height = 512;
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#4a2f1d";
        ctx.fillRect(0, 0, 512, 512);
        const plank = 512 / 4;
        for (let p = 0; p < 4; p += 1) {
            ctx.fillStyle = p % 2 === 0 ? "#52351f" : "#46301d";
            ctx.fillRect(0, p * plank, 512, plank);
            ctx.strokeStyle = "rgba(20,12,6,0.8)";
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.moveTo(0, p * plank);
            ctx.lineTo(512, p * plank);
            ctx.stroke();
            ctx.strokeStyle = "rgba(122,84,48,0.35)";
            ctx.lineWidth = 1.5;
            for (let g = 0; g < 9; g += 1) {
                const y = p * plank + 12 + g * 13 + (g % 3) * 4;
                ctx.beginPath();
                ctx.moveTo(0, y);
                ctx.bezierCurveTo(150, y + 5, 330, y - 5, 512, y + 3);
                ctx.stroke();
            }
        }
        const texture = new THREE.CanvasTexture(canvas);
        texture.wrapS = THREE.RepeatWrapping;
        texture.wrapT = THREE.RepeatWrapping;
        texture.repeat.set(3, 3);
        texture.colorSpace = THREE.SRGBColorSpace;
        return texture;
    }

    buildChipStacks() {
        const THREE = this.THREE;
        const spots = {
            player: { x: -3.6, z: 1.7, color: 0xe8dcc0 },
            com: { x: 3.6, z: 1.7, color: 0x3d2413 }
        };
        for (const side of ["player", "com"]) {
            const spot = spots[side];
            const group = new THREE.Group();
            const body = new THREE.Mesh(
                new THREE.CylinderGeometry(0.55, 0.58, 1, 28),
                new THREE.MeshStandardMaterial({ color: spot.color, roughness: 0.5 })
            );
            body.castShadow = true;
            body.receiveShadow = true;
            group.add(body);
            const rim = new THREE.Mesh(
                new THREE.TorusGeometry(0.56, 0.04, 10, 36),
                new THREE.MeshStandardMaterial({ color: 0xb8860b, roughness: 0.3, metalness: 0.85 })
            );
            rim.rotation.x = Math.PI / 2;
            group.add(rim);
            group.position.set(spot.x, 0, spot.z);
            this.scene.add(group);
            this.chipStacks[side] = { group, body, rim };
        }
    }

    faceTexture(value) {
        const THREE = this.THREE;
        const canvas = document.createElement("canvas");
        canvas.width = 128;
        canvas.height = 128;
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#e8dcc0";
        ctx.fillRect(0, 0, 128, 128);
        ctx.fillStyle = "#4a2f1d";
        const pip = (x, y) => {
            ctx.beginPath();
            ctx.arc(x, y, 11, 0, Math.PI * 2);
            ctx.fill();
        };
        const c = 64;
        const o = 32;
        if (value === 1) pip(c, c);
        if (value === 2) { pip(c - o, c - o); pip(c + o, c + o); }
        if (value === 3) { pip(c - o, c - o); pip(c, c); pip(c + o, c + o); }
        if (value === 4) { pip(c - o, c - o); pip(c + o, c - o); pip(c - o, c + o); pip(c + o, c + o); }
        if (value === 5) { pip(c - o, c - o); pip(c + o, c - o); pip(c, c); pip(c - o, c + o); pip(c + o, c + o); }
        if (value === 6) { pip(c - o, c - o); pip(c + o, c - o); pip(c - o, c); pip(c + o, c); pip(c - o, c + o); pip(c + o, c + o); }
        const texture = new THREE.CanvasTexture(canvas);
        texture.colorSpace = THREE.SRGBColorSpace;
        return texture;
    }

    buildDice() {
        const THREE = this.THREE;
        const faceValues = [3, 4, 1, 6, 2, 5];
        const materials = faceValues.map((value) => new THREE.MeshStandardMaterial({
            map: this.faceTexture(value), roughness: 0.45
        }));
        this.diceMeshes = [];
        this.diceRest = [
            new THREE.Vector3(-0.55, 0.34, 0),
            new THREE.Vector3(0.55, 0.34, 0)
        ];
        for (let i = 0; i < 2; i += 1) {
            const die = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.62, 0.62), materials);
            die.position.copy(this.diceRest[i]);
            die.castShadow = true;
            this.scene.add(die);
            this.diceMeshes.push(die);
        }
        this.snapDice([6, 3]);
    }

    faceQuaternion(value) {
        const THREE = this.THREE;
        const normals = {
            1: [0, 1, 0], 6: [0, -1, 0], 3: [1, 0, 0],
            4: [-1, 0, 0], 2: [0, 0, 1], 5: [0, 0, -1]
        };
        const n = normals[value] || [0, 1, 0];
        const q = new THREE.Quaternion().setFromUnitVectors(
            new THREE.Vector3(n[0], n[1], n[2]).normalize(),
            new THREE.Vector3(0, 1, 0)
        );
        const yaw = new THREE.Quaternion().setFromAxisAngle(
            new THREE.Vector3(0, 1, 0), this.rng() * Math.PI * 2
        );
        return yaw.multiply(q);
    }

    snapDice(values) {
        values.forEach((value, i) => {
            const die = this.diceMeshes[i];
            if (!die) return;
            die.quaternion.copy(this.faceQuaternion(value));
            die.position.copy(this.diceRest[i]);
        });
    }

    animateDice(values) {
        this.diceAnim = { until: performance.now() + 560, values: [...values] };
        this.diceMeshes.forEach((die, i) => {
            die.position.copy(this.diceRest[i]);
            die.position.y = 0.75;
        });
    }

    syncChips() {
        for (const side of ["player", "com"]) {
            const stack = this.chipStacks[side];
            if (!stack) continue;
            const balance = Math.max(0, this.state.balances[side]);
            const height = 0.18 + Math.min(balance, 200) * 0.006;
            stack.body.scale.y = height;
            stack.body.position.y = height / 2;
            stack.rim.position.y = height;
        }
    }

    reset(variantId) {
        this.token += 1;
        this.variantId = variantId;
        this.busy = false;
        this.diceAnim = null;
        this.state = createGame(this.variantId);
        this.state.caster = this.playerIsCaster ? "player" : "com";
        if (!this.THREE || !this.scene || !this.camera) return;
        this.snapDice([6, 3]);
        this.syncChips();
        this.syncHUD(this.playerIsCaster
            ? "新しい対局を開始しました。あなたがキャスターです。"
            : "新しい対局を開始しました。あなたがバンカーです。相手が投げます。");
        this.updateControls();
        void this.advance(this.token);
    }

    restart() {
        this.reset(this.variantId);
    }

    setVariant(variantId) {
        this.reset(variantId);
    }

    setDifficulty(difficultyId) {
        this.difficultyId = difficultyId;
    }

    setRole(playerIsCaster) {
        this.playerIsCaster = playerIsCaster;
        this.reset(this.variantId);
    }

    syncHUD(message) {
        const ui = this.ui;
        const state = this.state;
        if (!state) return;
        const casterLabel = state.caster === "player" ? "キャスター：あなた" : "キャスター：相手（COM）";
        let info = "";
        if (state.variant.traditional) {
            if (state.main !== null) info += "メイン " + state.main + " ";
            if (state.chance !== null) info += "チャンス " + state.chance + " ";
        } else if (state.point !== null) {
            info += "ポイント " + state.point + " ";
        }
        if (state.stake > 0) info += "賭け金 " + state.stake;
        setText(ui.statusText,
            "所持金 あなた " + state.balances.player + " / 相手 " + state.balances.com +
            "｜" + casterLabel + (info ? "｜" + info : ""));
        if (message) setText(ui.gameMessage, message);
    }

    updateControls() {
        const ui = this.ui;
        const state = this.state;
        const showStakes = !!state && !state.winner && state.phase === "bet" && state.caster === "player" && !this.busy;
        const showMains = !!state && !state.winner && state.phase === "mainChoice" && !this.busy;
        const showRoll = !!state && !state.winner && state.phase === "rolling" && state.caster === "player" && !this.busy;
        if (ui.stakeRow) ui.stakeRow.classList.toggle("hidden", !showStakes);
        if (ui.mainRow) ui.mainRow.classList.toggle("hidden", !showMains);
        if (ui.rollButton) ui.rollButton.disabled = !showRoll;
        if (ui.stakeRow) {
            const cap = state ? Math.min(state.balances.player, state.balances.com) : 0;
            const buttons = [...ui.stakeRow.querySelectorAll("button")];
            buttons.forEach((button, idx) => {
                if (!button.dataset.baseStake) {
                    button.dataset.baseStake = button.dataset.stake || "5";
                    button.dataset.baseLabel = button.textContent || button.dataset.baseStake;
                }
                if (showStakes && cap > 0 && cap < 5 && idx === 0) {
                    button.dataset.stake = String(cap);
                    button.textContent = "全額 (" + cap + ")";
                    button.disabled = false;
                } else {
                    button.dataset.stake = button.dataset.baseStake;
                    button.textContent = button.dataset.baseLabel;
                    button.disabled = !showStakes || Number(button.dataset.stake) > cap;
                }
            });
        }
    }

    setMessage(text) {
        setText(this.ui.gameMessage, text);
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

    playTone(frequency, duration, volume, delay) {
        const ctx = this.audioCtx;
        if (!ctx) return;
        try {
            const start = ctx.currentTime + (delay || 0);
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = "triangle";
            osc.frequency.value = frequency;
            gain.gain.setValueAtTime(volume || 0.12, start);
            gain.gain.exponentialRampToValueAtTime(0.001, start + duration);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start(start);
            osc.stop(start + duration + 0.02);
        } catch {
            // Decorative sound only.
        }
    }

    startLoop() {
        const tick = () => {
            if (this.destroyed) return;
            if (this.diceAnim) {
                const now = performance.now();
                if (now < this.diceAnim.until) {
                    for (const die of this.diceMeshes) {
                        die.rotation.x += (this.rng() - 0.35) * 0.6;
                        die.rotation.y += (this.rng() - 0.5) * 0.6;
                        die.rotation.z += (this.rng() - 0.5) * 0.6;
                        die.position.y = 0.75 + Math.abs(Math.sin(now * 0.03)) * 0.25;
                    }
                } else {
                    this.snapDice(this.diceAnim.values);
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
        const THREE = this.THREE;
        const target = new THREE.Vector3(0, 0.2, 0);
        const { azimuth, elevation, distance } = this.cam;
        const x = target.x + distance * Math.cos(elevation) * Math.sin(azimuth);
        const y = target.y + distance * Math.sin(elevation);
        const z = target.z + distance * Math.cos(elevation) * Math.cos(azimuth);
        this.camera.position.set(x, y, z);
        this.camera.lookAt(target);
    }

    handleResize() {
        if (!this.renderer || !this.camera) return;
        const width = this.container.clientWidth;
        const height = this.container.clientHeight;
        if (!width || !height) return;
        this.camera.aspect = width / height;
        this.camera.updateProjectionMatrix();
        this.renderer.setSize(width, height);
    }

    handlePointerDown(event) {
        this.ensureAudio();
        this.dragging = true;
        this.dragMoved = false;
        this.lastX = event.clientX;
        this.lastY = event.clientY;
        try {
            this.renderer.domElement.setPointerCapture(event.pointerId);
        } catch {
            // Capture is optional.
        }
    }

    handlePointerMove(event) {
        if (!this.dragging) return;
        const dx = event.clientX - this.lastX;
        const dy = event.clientY - this.lastY;
        this.lastX = event.clientX;
        this.lastY = event.clientY;
        if (Math.abs(dx) + Math.abs(dy) > 2) this.dragMoved = true;
        if (!this.dragMoved) return;
        this.cam.azimuth = clamp(this.cam.azimuth - dx * 0.004, -1.0, 1.0);
        this.cam.elevation = clamp(this.cam.elevation + dy * 0.003, 0.42, 1.3);
        this.applyCamera();
    }

    handlePointerUp(event) {
        const wasDrag = this.dragMoved;
        this.dragging = false;
        this.dragMoved = false;
        if (wasDrag || !this.THREE || !this.raycaster || this.diceMeshes.length === 0) return;
        const THREE = this.THREE;
        const rect = this.renderer.domElement.getBoundingClientRect();
        const nx = ((event.clientX - rect.left) / rect.width) * 2 - 1;
        const ny = -((event.clientY - rect.top) / rect.height) * 2 + 1;
        this.raycaster.setFromCamera(new THREE.Vector2(nx, ny), this.camera);
        const hits = this.raycaster.intersectObjects(this.diceMeshes, false);
        if (hits.length === 0) return;
        const state = this.state;
        if (state && !state.winner && state.phase === "rolling" && state.caster === "player" && !this.busy) {
            this.ensureAudio();
            void this.doThrow(this.token);
        }
    }

    handleWheel(event) {
        event.preventDefault();
        const factor = 1 + clamp(event.deltaY, -120, 120) * 0.0009;
        this.cam.distance = clamp(this.cam.distance * factor, 6.5, 15);
        this.applyCamera();
    }

    handleStake(amount) {
        const state = this.state;
        if (!state || state.winner || state.phase !== "bet" || state.caster !== "player" || this.busy) return;
        this.ensureAudio();
        this.state = placeStake(state, amount);
        this.playTone(880, 0.07, 0.1);
        this.syncChips();
        if (this.state.variant.traditional) {
            this.syncHUD("賭け金 " + this.state.stake + "。メイン（5〜9）を選んでください。");
        } else {
            this.syncHUD("賭け金 " + this.state.stake + "。ダイスを振ってください。");
        }
        this.updateControls();
    }

    handleMain(main) {
        const state = this.state;
        if (!state || state.winner || state.phase !== "mainChoice" || this.busy) return;
        this.ensureAudio();
        this.state = chooseMain(state, main);
        this.playTone(660, 0.08, 0.1);
        this.syncHUD("メインは " + main + "。ダイスを振ってください。");
        this.updateControls();
    }

    async doThrow(token) {
        if (this.destroyed || token !== this.token || this.busy) return;
        this.busy = true;
        this.updateControls();
        const before = this.state;
        const after = applyThrow(before, this.rng);
        this.state = after;
        this.animateDice(after.lastThrow || [1, 1]);
        this.playTone(980, 0.05, 0.1, 0);
        this.playTone(760, 0.05, 0.09, 0.12);
        this.playTone(880, 0.05, 0.09, 0.24);
        await pacer(620);
        if (this.destroyed || token !== this.token) return;
        this.busy = false;
        this.syncChips();
        this.announceThrow(before, after);
        this.updateControls();
        if (!after.winner) {
            await pacer(450);
            if (!this.destroyed && token === this.token) void this.advance(token);
        }
    }

    announceThrow(before, after) {
        const total = (after.lastThrow || [0, 0]).reduce((a, b) => a + b, 0);
        const who = before.caster === "player" ? "あなた" : "相手";
        const diceText = "出目 " + (after.lastThrow || []).join("・") + "（合計" + total + "）";
        if (after.winner) {
            const youWon = after.winner === "player";
            this.playTone(youWon ? 880 : 220, 0.22, 0.13);
            this.syncHUD(diceText + "。対局終了！所持金 あなた " + after.balances.player + " / 相手 " + after.balances.com + "。" + (youWon ? "あなたの勝利です。" : "相手の勝利です。"));
            return;
        }
        if (after.lastOutcome === "win" || after.lastOutcome === "lose") {
            const casterWon = after.lastOutcome === "win";
            const youBenefit = (before.caster === "player") === casterWon;
            this.playTone(youBenefit ? 880 : 220, 0.18, 0.12);
            const roleNote = after.caster !== before.caster
                ? (after.caster === "player" ? "キャスターはあなたに交代しました。" : "キャスターは相手に交代しました。")
                : "";
            this.syncHUD(diceText + "。" + who + (casterWon ? "の勝利！" : "の敗北。") + roleNote);
            return;
        }
        if (after.lastOutcome === "chance") {
            this.syncHUD(diceText + "。チャンスは " + after.chance + "！もう一度振ります。");
        } else if (after.lastOutcome === "point") {
            this.syncHUD(diceText + "。ポイントは " + after.point + "。もう一度振ります。");
        } else {
            this.syncHUD(diceText + "。どちらでもありません。もう一度振ります。");
        }
    }

    async advance(token) {
        const state = this.state;
        if (!state || state.winner || this.busy || token !== this.token) {
            this.updateControls();
            return;
        }
        if (state.phase === "bet" && state.caster === "com") {
            this.busy = true;
            this.updateControls();
            await pacer(650);
            if (this.destroyed || token !== this.token) return;
            const decision = comDecide(this.state, this.difficultyId, this.rng);
            this.state = placeStake(this.state, decision.stake);
            if (this.state.variant.traditional) {
                this.state = chooseMain(this.state, decision.main);
            }
            this.busy = false;
            this.syncChips();
            this.syncHUD("相手がキャスターです。賭け金 " + this.state.stake +
                (this.state.main !== null ? "、メイン " + this.state.main + "。" : "。"));
            this.updateControls();
            await pacer(550);
            if (!this.destroyed && token === this.token) void this.advance(token);
            return;
        }
        if (state.phase === "rolling" && state.caster === "com") {
            await pacer(750);
            if (!this.destroyed && token === this.token && this.state.phase === "rolling") {
                void this.doThrow(token);
            }
            return;
        }
        this.updateControls();
    }

    destroy() {
        this.destroyed = true;
        this.token += 1;
        if (this.rafId !== null) cancelAnimationFrame(this.rafId);
        if (this.resizeObserver) this.resizeObserver.disconnect();
        if (this.renderer) this.renderer.dispose();
    }
}

function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
}

function setText(element, text) {
    if (element && text && element.textContent !== text) element.textContent = text;
}

function bindHazardEvents(game) {
    const ui = game.ui;
    const listen = (element, type, handler) => {
        if (element) element.addEventListener(type, handler);
    };
    listen(ui.variantSelect, "change", () => game.setVariant(ui.variantSelect.value));
    listen(ui.roleSelect, "change", () => game.setRole(ui.roleSelect.value !== "banker"));
    listen(ui.difficultySelect, "change", () => game.setDifficulty(ui.difficultySelect.value));
    listen(ui.restartButton, "click", () => game.restart());
    listen(ui.rollButton, "click", () => { void game.doThrow(game.token); });
    if (ui.stakeRow) {
        ui.stakeRow.querySelectorAll("button").forEach((button) => {
            button.addEventListener("click", () => game.handleStake(Number(button.dataset.stake)));
        });
    }
    if (ui.mainRow) {
        ui.mainRow.querySelectorAll("button").forEach((button) => {
            button.addEventListener("click", () => game.handleMain(Number(button.dataset.main)));
        });
    }
    listen(game.container, "pointerdown", (event) => game.handlePointerDown(event));
    listen(game.container, "pointermove", (event) => game.handlePointerMove(event));
    listen(game.container, "pointerup", (event) => game.handlePointerUp(event));
    listen(game.container, "wheel", (event) => game.handleWheel(event));
}

const ui = {
    container: document.getElementById("scene"),
    variantSelect: document.getElementById("variantSelect"),
    difficultySelect: document.getElementById("difficultySelect"),
    roleSelect: document.getElementById("roleSelect"),
    restartButton: document.getElementById("restartButton"),
    rollButton: document.getElementById("rollButton"),
    stakeRow: document.getElementById("stakeRow"),
    mainRow: document.getElementById("mainRow"),
    gameMessage: document.getElementById("gameMessage"),
    statusText: document.getElementById("statusText")
};

if (ui.container) {
    const game = new HazardGame(ui.container, ui);
    bindHazardEvents(game);
    game.init().catch((error) => {
        console.error(error);
        if (ui.gameMessage) ui.gameMessage.textContent = "3D描画の初期化に失敗しました: " + error.message;
    });
}