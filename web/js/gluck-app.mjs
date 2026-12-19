// Gluck app: individual Three.js implementation of the three-dice duel.
// Rules live in gluck-core.mjs; this class stages antes, dice rolls,
// the human reroll choice, and settlement against the COM opponent.

import { loadThree } from "./medieval-three.mjs";
import { createRng } from "./medieval-util.mjs";
import {
    canAffordReroll,
    compareHands,
    comRerollDecision,
    createGame,
    evaluateHand,
    playerReroll,
    rollAll,
    settleRound,
    startRound
} from "./gluck-core.mjs";

function pacer(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

const DIE_REST_Y = 0.32;
const PLAYER_DICE_SPOTS = [
    { x: -1.7, z: 1.35 }, { x: -0.85, z: 1.5 }, { x: 0.0, z: 1.35 }
];
const COM_DICE_SPOTS = [
    { x: 0.0, z: -1.35 }, { x: 0.85, z: -1.5 }, { x: 1.7, z: -1.35 }
];

export class GluckGame {
    constructor(container, ui) {
        if (!container) throw new TypeError("GluckGame requires a scene container");
        this.container = container;
        this.ui = ui || {};
        this.THREE = null;
        this.renderer = null;
        this.scene = null;
        this.camera = null;
        this.raycaster = null;
        this.state = null;
        this.variantId = (ui.variantSelect && ui.variantSelect.value) || "reroll";
        this.difficultyId = (ui.difficultySelect && ui.difficultySelect.value) || "medium";
        this.rng = createRng(778899);
        this.diceMeshes = { player: [], com: [] };
        this.chipStacks = { player: null, com: null };
        this.selectedDie = null;
        this.selectedRing = null;
        this.cam = { azimuth: 0, elevation: 0.85, distance: 10.5 };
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
            new THREE.CircleGeometry(3.1, 48),
            new THREE.MeshStandardMaterial({ color: 0x274434, roughness: 0.95 })
        );
        felt.rotation.x = -Math.PI / 2;
        felt.scale.set(1.25, 1, 1);
        felt.position.y = 0.01;
        felt.receiveShadow = true;
        this.scene.add(felt);

        this.buildChipStacks();
        this.buildDice();
        this.buildSelectionRing();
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
            player: { x: -3.8, z: 2.0, color: 0xe8dcc0 },
            com: { x: 3.8, z: -2.0, color: 0x3d2413 }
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
        const spots = { player: PLAYER_DICE_SPOTS, com: COM_DICE_SPOTS };
        for (const side of ["player", "com"]) {
            this.diceMeshes[side] = spots[side].map((spot, index) => {
                const die = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.58, 0.58), materials);
                die.position.set(spot.x, DIE_REST_Y, spot.z);
                die.castShadow = true;
                die.userData.side = side;
                die.userData.dieIndex = index;
                this.scene.add(die);
                return die;
            });
        }
        this.snapDice({ player: [6, 6, 6], com: [1, 2, 3] });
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

    snapDice(dice, onlySide, onlyIndex) {
        const index = Number.isInteger(onlyIndex) ? onlyIndex : null;
        for (const side of ["player", "com"]) {
            if (onlySide && side !== onlySide) continue;
            const values = dice[side];
            if (!values) continue;
            values.forEach((value, i) => {
                if (index !== null && i !== index) return;
                const die = this.diceMeshes[side][i];
                if (!die) return;
                die.quaternion.copy(this.faceQuaternion(value));
                die.position.y = DIE_REST_Y;
            });
        }
    }

    animateDice(values, onlySide, onlyIndex) {
        const index = Number.isInteger(onlyIndex) ? onlyIndex : null;
        this.diceAnim = { until: performance.now() + 560, values, onlySide: onlySide || null, onlyIndex: index };
        for (const side of ["player", "com"]) {
            if (onlySide && side !== onlySide) continue;
            this.diceMeshes[side].forEach((die, i) => {
                if (index !== null && i !== index) return;
                die.position.y = 0.75;
            });
        }
    }

    buildSelectionRing() {
        const THREE = this.THREE;
        this.selectedRing = new THREE.Mesh(
            new THREE.TorusGeometry(0.48, 0.045, 10, 36),
            new THREE.MeshStandardMaterial({
                color: 0xd8b25c, emissive: 0x8a6a1c, emissiveIntensity: 0.9, roughness: 0.4
            })
        );
        this.selectedRing.rotation.x = Math.PI / 2;
        this.selectedRing.position.y = 0.08;
        this.selectedRing.visible = false;
        this.scene.add(this.selectedRing);
    }

    syncChips() {
        for (const side of ["player", "com"]) {
            const stack = this.chipStacks[side];
            if (!stack) continue;
            const balance = Math.max(0, this.state.stacks[side]);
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
        this.selectedDie = null;
        this.state = createGame(this.variantId);
        if (!this.THREE || !this.scene || !this.camera) return;
        this.snapDice({ player: [6, 6, 6], com: [1, 2, 3] });
        this.syncChips();
        this.syncSelectionRing();
        this.syncHUD("新しい対局です。賭け金を選んでください。所持金は両者100です。");
        this.updateControls();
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

    syncSelectionRing() {
        if (!this.selectedRing) return;
        if (this.selectedDie === null || !this.state || this.state.phase !== "rerollPlayer") {
            this.selectedRing.visible = false;
            return;
        }
        const spot = PLAYER_DICE_SPOTS[this.selectedDie];
        this.selectedRing.position.set(spot.x, 0.08, spot.z);
        this.selectedRing.visible = true;
    }

    syncHUD(message) {
        const ui = this.ui;
        const state = this.state;
        if (!state) return;
        const parts = [
            "所持金 あなた " + state.stacks.player + " / 相手 " + state.stacks.com,
            "ポット " + state.pot
        ];
        if (state.dice.player) {
            parts.push("あなた " + state.dice.player.join("-") + "（" + evaluateHand(state.dice.player).label + "）");
        }
        if (state.dice.com) {
            parts.push("相手 " + state.dice.com.join("-") + "（" + evaluateHand(state.dice.com).label + "）");
        }
        setText(ui.statusText, parts.join("｜"));
        if (message) setText(ui.gameMessage, message);
        this.updateControls();
    }

    updateControls() {
        const ui = this.ui;
        const state = this.state;
        const showAnte = !!state && !state.winner && state.phase === "bet" && !this.busy;
        const showReroll = !!state && !state.winner && state.phase === "rerollPlayer" && !this.busy;
        if (ui.anteRow) {
            ui.anteRow.classList.toggle("hidden", !showAnte);
            ui.anteRow.querySelectorAll("button").forEach((button) => {
                const amount = Number(button.dataset.ante);
                button.disabled = !showAnte || amount > Math.min(state.stacks.player, state.stacks.com);
            });
        }
        if (ui.rerollRow) {
            ui.rerollRow.classList.toggle("hidden", !showReroll);
            if (ui.rerollButton) {
                ui.rerollButton.disabled = !showReroll || this.selectedDie === null || !canAffordReroll(state, "player");
            }
            if (ui.rerollPassButton) ui.rerollPassButton.disabled = !showReroll;
        }
        this.syncSelectionRing();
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
                    for (const side of ["player", "com"]) {
                        if (this.diceAnim.onlySide && side !== this.diceAnim.onlySide) continue;
                        this.diceMeshes[side].forEach((die, i) => {
                            if (this.diceAnim.onlyIndex !== null && i !== this.diceAnim.onlyIndex) return;
                            die.rotation.x += (this.rng() - 0.35) * 0.6;
                            die.rotation.y += (this.rng() - 0.5) * 0.6;
                            die.rotation.z += (this.rng() - 0.5) * 0.6;
                            die.position.y = 0.75 + Math.abs(Math.sin(now * 0.03)) * 0.22;
                        });
                    }
                } else {
                    this.snapDice(this.diceAnim.values, this.diceAnim.onlySide, this.diceAnim.onlyIndex);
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
        if (wasDrag || !this.THREE) return;
        this.pickDie(event);
    }

    handleWheel(event) {
        event.preventDefault();
        const factor = 1 + clamp(event.deltaY, -120, 120) * 0.0009;
        this.cam.distance = clamp(this.cam.distance * factor, 7, 16);
        this.applyCamera();
    }

    pickDie(event) {
        const state = this.state;
        if (!state || state.phase !== "rerollPlayer" || this.busy) return;
        const THREE = this.THREE;
        const rect = this.renderer.domElement.getBoundingClientRect();
        const nx = ((event.clientX - rect.left) / rect.width) * 2 - 1;
        const ny = -((event.clientY - rect.top) / rect.height) * 2 + 1;
        this.raycaster.setFromCamera(new THREE.Vector2(nx, ny), this.camera);
        const hits = this.raycaster.intersectObjects(this.diceMeshes.player, false);
        if (hits.length > 0) {
            const clickedIndex = hits[0].object.userData.dieIndex;
            if (this.selectedDie === clickedIndex && canAffordReroll(state, "player")) {
                void this.handlePlayerReroll();
                return;
            }
            this.selectedDie = clickedIndex;
            this.playTone(700, 0.06, 0.1);
            this.syncSelectionRing();
            this.updateControls();
            if (canAffordReroll(state, "player")) {
                this.setMessage("もう一度このサイコロをクリックするか、ボタンで振り直せます。");
            }
        }
    }

    async handleAnte(amount) {
        const state = this.state;
        if (!state || state.winner || state.phase !== "bet" || this.busy) return;
        this.ensureAudio();
        const token = this.token;
        this.busy = true;
        this.updateControls();
        this.state = startRound(state, amount);
        this.syncChips();
        this.syncHUD("賭け金 " + this.state.ante + "。サイコロを振ります…");
        await pacer(350);
        if (this.destroyed || token !== this.token) return;
        this.state = rollAll(this.state, this.rng);
        this.animateDice(this.state.dice, null);
        this.playTone(980, 0.05, 0.1, 0);
        this.playTone(820, 0.05, 0.09, 0.14);
        this.playTone(900, 0.05, 0.09, 0.28);
        await pacer(620);
        if (this.destroyed || token !== this.token) return;
        this.busy = false;
        this.selectedDie = null;
        if (this.state.phase === "rerollPlayer") {
            this.syncHUD("振り直す目を選ぶか、パスしてください。" + (canAffordReroll(this.state, "player") ? "追加賭け金は " + this.state.ante + " です。" : "追加賭け金を払えません。"));
        } else {
            this.syncHUD("出目が揃いました。勝敗を判定します…");
            void this.finishRound(token);
            return;
        }
        this.updateControls();
        this.syncSelectionRing();
    }

    async handlePlayerReroll() {
        const state = this.state;
        if (!state || state.phase !== "rerollPlayer" || this.busy || this.selectedDie === null) return;
        if (!canAffordReroll(state, "player")) {
            this.setMessage("追加賭け金を払えません。パスしてください。");
            return;
        }
        const token = this.token;
        const dieIndex = this.selectedDie;
        this.busy = true;
        this.updateControls();
        this.state = playerReroll(state, dieIndex, this.rng);
        this.selectedDie = null;
        this.syncChips();
        this.animateDice(this.state.dice, "player", dieIndex);
        this.setMessage("選択したサイコロを振り直しています…");
        this.playTone(760, 0.06, 0.1);
        await pacer(620);
        if (this.destroyed || token !== this.token) return;
        this.busy = false;
        this.syncHUD("相手が振り直しを考えています…");
        void this.finishRound(token);
    }

    async handlePlayerPass() {
        const state = this.state;
        if (!state || state.phase !== "rerollPlayer" || this.busy) return;
        const token = this.token;
        this.busy = true;
        this.updateControls();
        this.state = playerReroll(state, null, this.rng);
        this.selectedDie = null;
        this.busy = false;
        this.syncHUD("相手が振り直しを考えています…");
        void this.finishRound(token);
    }

    async finishRound(token) {
        await pacer(620);
        if (this.destroyed || token !== this.token || !this.state) return;
        if (this.state.phase === "rerollCom") {
            this.state = comRerollDecision(this.state, this.difficultyId, this.rng);
            const comRerollIndex = this.state.lastReroll ? this.state.lastReroll.com : null;
            if (comRerollIndex !== null) {
                this.syncChips();
                this.animateDice(this.state.dice, "com", comRerollIndex);
                this.playTone(700, 0.06, 0.09);
                await pacer(620);
                if (this.destroyed || token !== this.token) return;
                this.syncHUD("相手がサイコロを振り直しました…");
                await pacer(500);
                if (this.destroyed || token !== this.token) return;
            }
        }
        if (this.state.phase !== "showdown") return;
        const playerHand = evaluateHand(this.state.dice.player);
        const comHand = evaluateHand(this.state.dice.com);
        const cmp = compareHands(this.state.dice.player, this.state.dice.com);
        this.state = settleRound(this.state);
        this.syncChips();
        this.syncSelectionRing();
        if (this.state.winner) {
            const youWon = this.state.winner === "player";
            this.playTone(youWon ? 880 : 220, 0.22, 0.13);
            this.syncHUD(playerHand.label + " 対 " + comHand.label + "。対局終了！" + (youWon ? "あなたの勝利です。" : "相手の勝利です。"));
            return;
        }
        if (cmp === 0) {
            this.playTone(440, 0.14, 0.1);
            this.syncHUD("同点でした。賭け金は返還されます。次の賭け金を選んでください。");
        } else if (cmp > 0) {
            this.playTone(880, 0.16, 0.12);
            this.syncHUD(playerHand.label + "！あなたの勝利です。");
        } else {
            this.playTone(240, 0.18, 0.12);
            this.syncHUD("相手の" + comHand.label + "で敗北です。");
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

function bindGluckEvents(game) {
    const ui = game.ui;
    const listen = (element, type, handler) => {
        if (element) element.addEventListener(type, handler);
    };
    listen(ui.variantSelect, "change", () => game.setVariant(ui.variantSelect.value));
    listen(ui.difficultySelect, "change", () => game.setDifficulty(ui.difficultySelect.value));
    listen(ui.restartButton, "click", () => game.restart());
    listen(ui.rerollButton, "click", () => { void game.handlePlayerReroll(); });
    listen(ui.rerollPassButton, "click", () => { void game.handlePlayerPass(); });
    if (ui.anteRow) {
        ui.anteRow.querySelectorAll("button").forEach((button) => {
            button.addEventListener("click", () => { void game.handleAnte(Number(button.dataset.ante)); });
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
    restartButton: document.getElementById("restartButton"),
    anteRow: document.getElementById("anteRow"),
    rerollRow: document.getElementById("rerollRow"),
    rerollButton: document.getElementById("rerollButton"),
    rerollPassButton: uuidSafe("rerollPassButton"),
    gameMessage: document.getElementById("gameMessage"),
    statusText: document.getElementById("statusText")
};

function uuidSafe(id) {
    return document.getElementById(id);
}

if (ui.container) {
    const game = new GluckGame(ui.container, ui);
    bindGluckEvents(game);
    game.init().catch((error) => {
        console.error(error);
        if (ui.gameMessage) ui.gameMessage.textContent = "3D描画の初期化に失敗しました: " + error.message;
    });
}