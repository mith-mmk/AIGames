// Carne app: individual Three.js implementation of the medieval Spanish
// trick-taking game. Rules live in carne-core.mjs; card faces are painted
// by medieval-deck.mjs. This class stages the table, hands, and tricks.

import { loadThree } from "./medieval-three.mjs";
import { makeCardBackTexture, makeCardFaceTexture, SUITS } from "./medieval-deck.mjs";
import { createRng } from "./medieval-util.mjs";
import {
    applyPlay,
    chooseAiPlay,
    createGame,
    legalPlays,
    nextHand
} from "./carne-core.mjs";

const SEAT_LABELS = ["南", "西", "北", "東"];
const TRICK_SLOTS = [
    { x: 0, z: 1.35, rotY: 0 },
    { x: -1.45, z: 0, rotY: -Math.PI / 2 },
    { x: 0, z: -1.35, rotY: Math.PI },
    { x: 1.45, z: 0, rotY: Math.PI / 2 }
];

function pacer(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
}

function setText(element, text) {
    if (element && text && element.textContent !== text) element.textContent = text;
}

export class CarneGame {
    constructor(container, ui) {
        if (!container) throw new TypeError("CarneGame requires a scene container");
        this.container = container;
        this.ui = ui || {};
        this.THREE = null;
        this.renderer = null;
        this.scene = null;
        this.camera = null;
        this.raycaster = null;
        this.state = null;
        this.variantId = (ui.variantSelect && ui.variantSelect.value) || "trump";
        this.difficultyId = (ui.difficultySelect && ui.difficultySelect.value) || "medium";
        this.humanSeat = ui.sideSelect ? (Number(ui.sideSelect.value) || 0) : 0;
        this.rng = createRng(31415);
        this.faceMaterials = new Map();
        this.backMaterial = null;
        this.edgeMaterial = null;
        this.handMeshes = [[], [], [], []]; // per seat, max 11
        this.trickMeshes = [null, null, null, null];
        this.trumpMesh = null;
        this.stockMeshes = [];
        this.showingLastTrick = false;
        this.cam = { azimuth: 0, baseAzimuth: 0, elevation: 0.92, distance: 11.5 };
        this.dragging = false;
        this.dragMoved = false;
        this.lastX = 0;
        this.lastY = 0;
        this.rafId = null;
        this.destroyed = false;
        this.token = 0;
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
        this.scene.fog = new THREE.FogExp2(0x241a10, 0.008);
        this.camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 140);
        this.raycaster = new THREE.Raycaster();

        this.scene.add(new THREE.AmbientLight(0xffe2b8, 0.55));
        this.scene.add(new THREE.HemisphereLight(0xffe6b8, 0x3a2a1a, 0.5));
        const sun = new THREE.DirectionalLight(0xffd9a0, 2.1);
        sun.position.set(5, 10, 5);
        sun.castShadow = true;
        sun.shadow.mapSize.set(2048, 2048);
        sun.shadow.camera.left = -8;
        sun.shadow.camera.right = 8;
        sun.shadow.camera.top = 8;
        sun.shadow.camera.bottom = -8;
        sun.shadow.camera.far = 34;
        this.scene.add(sun);
        const candle = new THREE.PointLight(0xffb45e, 20, 26, 1.8);
        candle.position.set(-5, 3.4, 4);
        this.scene.add(candle);

        const table = new THREE.Mesh(
            new THREE.PlaneGeometry(52, 52),
            new THREE.MeshStandardMaterial({ map: this.makeWoodTexture(), roughness: 0.9 })
        );
        table.rotation.x = -Math.PI / 2;
        table.position.y = -0.42;
        table.receiveShadow = true;
        this.scene.add(table);

        const felt = new THREE.Mesh(
            new THREE.BoxGeometry(13.4, 0.16, 8.6),
            new THREE.MeshStandardMaterial({ color: 0x274434, roughness: 0.95 })
        );
        felt.position.y = -0.08;
        felt.receiveShadow = true;
        this.scene.add(felt);
        this.boardTop = felt;

        this.backMaterial = new THREE.MeshStandardMaterial({
            map: makeCardBackTexture(THREE), roughness: 0.7
        });
        this.edgeMaterial = new THREE.MeshStandardMaterial({ color: 0xd9bd8a, roughness: 0.85 });

        for (let seat = 0; seat < 4; seat += 1) {
            this.handMeshes[seat] = [];
            for (let i = 0; i < 11; i += 1) {
                const mesh = this.makeCardMesh();
                mesh.visible = false;
                this.scene.add(mesh);
                this.handMeshes[seat].push(mesh);
            }
        }
        for (let seat = 0; seat < 4; seat += 1) {
            const mesh = this.makeCardMesh();
            mesh.visible = false;
            this.scene.add(mesh);
            this.trickMeshes[seat] = mesh;
        }
        this.trumpMesh = this.makeCardMesh();
        this.trumpMesh.visible = false;
        this.scene.add(this.trumpMesh);
        this.stockMeshes = [];
        for (let i = 0; i < 4; i += 1) {
            const mesh = this.makeCardMesh();
            mesh.position.set(3.15 + i * 0.02, 0.05 + i * 0.045, -1.45);
            mesh.rotation.y = 0.08;
            this.setCardFace(mesh, null);
            this.scene.add(mesh);
            this.stockMeshes.push(mesh);
        }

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

    faceMaterial(card) {
        if (!card) return this.backMaterial;
        let material = this.faceMaterials.get(card.id);
        if (!material) {
            material = new this.THREE.MeshStandardMaterial({
                map: makeCardFaceTexture(this.THREE, card), roughness: 0.65
            });
            this.faceMaterials.set(card.id, material);
        }
        return material;
    }

    makeCardMesh() {
        const THREE = this.THREE;
        const mesh = new THREE.Mesh(
            new THREE.BoxGeometry(0.95, 0.035, 1.42),
            [this.edgeMaterial, this.edgeMaterial, this.backMaterial, this.backMaterial, this.edgeMaterial, this.edgeMaterial]
        );
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        return mesh;
    }

    setCardFace(mesh, card) {
        mesh.material[2] = card ? this.faceMaterial(card) : this.backMaterial;
        mesh.material[3] = this.backMaterial;
        mesh.material.needsUpdate = true;
    }

    handSlotPose(seat, slot, total) {
        const spread = Math.min(6.4, total * 0.62);
        const along = total <= 1 ? 0 : -spread / 2 + slot * (spread / (total - 1));
        const fan = total <= 1 ? 0 : (slot / (total - 1) - 0.5) * 0.5;
        if (seat === 0) return { x: along, z: 3.05, rotY: -fan };
        if (seat === 2) return { x: -along, z: -3.05, rotY: Math.PI - fan };
        if (seat === 1) return { x: -4.9, z: along, rotY: -Math.PI / 2 - fan };
        return { x: 4.9, z: -along, rotY: Math.PI / 2 - fan };
    }

    syncAll(message) {
        const state = this.state;
        if (!state) return;
        const legalIds = new Set(
            state.phase === "play" && state.turn === this.humanSeat
                ? legalPlays(state).map((c) => c.id)
                : []
        );
        for (let seat = 0; seat < 4; seat += 1) {
            const hand = state.hands[seat];
            this.handMeshes[seat].forEach((mesh, slot) => {
                if (slot >= hand.length) {
                    mesh.visible = false;
                    return;
                }
                const card = hand[slot];
                const pose = this.handSlotPose(seat, slot, hand.length);
                const lifted = seat === this.humanSeat && legalIds.has(card.id) ? 0.09 : 0.03;
                mesh.position.set(pose.x, lifted + slot * 0.004, pose.z);
                mesh.rotation.set(0, pose.rotY, 0);
                this.setCardFace(mesh, seat === this.humanSeat ? card : null);
                mesh.visible = true;
                mesh.traverse((child) => { child.userData.cardId = seat === this.humanSeat ? card.id : null; });
            });
        }
        const trickToShow = state.trick.length > 0
            ? state.trick
            : (this.showingLastTrick && state.lastTrick ? state.lastTrick : []);
        for (let seat = 0; seat < 4; seat += 1) {
            const mesh = this.trickMeshes[seat];
            const entry = trickToShow.find((e) => e.player === seat);
            if (entry && (state.phase === "play" || this.showingLastTrick)) {
                const slot = TRICK_SLOTS[seat];
                mesh.position.set(slot.x, 0.06, slot.z);
                mesh.rotation.set(0, slot.rotY, 0);
                this.setCardFace(mesh, entry.card);
                mesh.visible = true;
            } else {
                mesh.visible = false;
            }
        }
        if (state.variant.trump && state.stock.length > 0 && state.phase === "play") {
            this.trumpMesh.position.set(2.05, 0.05, -1.45);
            this.trumpMesh.rotation.set(0, 0.08, 0);
            this.setCardFace(this.trumpMesh, state.stock[0]);
            this.trumpMesh.visible = true;
        } else {
            this.trumpMesh.visible = false;
        }
        this.stockMeshes.forEach((mesh, i) => {
            mesh.visible = state.phase === "play" && i < state.stock.length;
        });
        this.syncHUD(message);
    }

    syncHUD(message) {
        const ui = this.ui;
        const state = this.state;
        if (!state) return;
        const trumpLabel = state.variant.trump && state.trumpSuit
            ? "切り札 " + (SUITS.find((s) => s.id === state.trumpSuit) || {}).label
            : "切り札なし";
        const points = state.handPoints
            .map((value, seat) => SEAT_LABELS[seat] + " " + value)
            .join("｜");
        setText(ui.statusText,
            points + "｜場 " + state.matchScores.join("/") +
            "｜" + trumpLabel + "｜トリック残 " + (11 - state.tricksPlayed));
        if (ui.nextHandButton) {
            const showNext = state.phase === "handEnd" && state.winner === -2;
            ui.nextHandButton.classList.toggle("hidden", !showNext);
        }
        if (message) setText(ui.gameMessage, message);
    }

    setMessage(text) {
        setText(this.ui.gameMessage, text);
    }

    reset(variantId) {
        this.token += 1;
        this.variantId = variantId;
        this.showingLastTrick = false;
        this.state = createGame(this.variantId, this.rng);
        if (!this.THREE || !this.scene || !this.camera) return;
        const bases = { 0: 0, 1: -Math.PI / 2, 2: Math.PI, 3: Math.PI / 2 };
        this.cam.baseAzimuth = bases[this.humanSeat] || 0;
        this.cam.azimuth = this.cam.baseAzimuth;
        this.cam.distance = (this.humanSeat === 1 || this.humanSeat === 3) ? 15.2 : 11.5;
        this.applyCamera();
        const leader = this.state.turn;
        this.syncAll(leader === this.humanSeat ? "新しい対局です。あなたの番です。" : "相手の番から始まります。");
        if (leader !== this.humanSeat) void this.runCom(this.token);
    }

    restart() {
        this.reset(this.variantId);
    }

    setVariant(variantId) {
        this.reset(variantId);
    }

    setHandicap(seat) {
        this.humanSeat = seat;
        this.reset(this.variantId);
    }

    setDifficulty(difficultyId) {
        this.difficultyId = difficultyId;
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
            osc.type = "square";
            osc.frequency.setValueAtTime(frequency, start);
            osc.frequency.exponentialRampToValueAtTime(Math.max(60, frequency * 0.4), start + duration);
            gain.gain.setValueAtTime(volume || 0.08, start);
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
            this.renderer.render(this.scene, this.camera);
            this.rafId = requestAnimationFrame(tick);
        };
        this.rafId = requestAnimationFrame(tick);
    }

    applyCamera() {
        if (!this.THREE || !this.camera) return;
        const THREE = this.THREE;
        const target = new THREE.Vector3(0, 0.1, 0);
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
        this.cam.azimuth = clamp(this.cam.azimuth - dx * 0.004, this.cam.baseAzimuth - 1.05, this.cam.baseAzimuth + 1.05);
        this.cam.elevation = clamp(this.cam.elevation + dy * 0.003, 0.42, 1.3);
        this.applyCamera();
    }

    handlePointerUp(event) {
        const wasDrag = this.dragMoved;
        this.dragging = false;
        this.dragMoved = false;
        if (wasDrag || !this.THREE) return;
        const cardId = this.pickCard(event);
        if (cardId) this.handleCardPick(cardId);
    }

    handleWheel(event) {
        event.preventDefault();
        const factor = 1 + clamp(event.deltaY, -120, 120) * 0.0009;
        this.cam.distance = clamp(this.cam.distance * factor, 8, 18);
        this.applyCamera();
    }

    pickCard(event) {
        const THREE = this.THREE;
        const rect = this.renderer.domElement.getBoundingClientRect();
        const nx = ((event.clientX - rect.left) / rect.width) * 2 - 1;
        const ny = -((event.clientY - rect.top) / rect.height) * 2 + 1;
        this.raycaster.setFromCamera(new THREE.Vector2(nx, ny), this.camera);
        const meshes = [];
        for (const mesh of this.handMeshes[this.humanSeat]) {
            if (mesh.visible) meshes.push(mesh);
        }
        const hits = this.raycaster.intersectObjects(meshes, false);
        if (hits.length > 0) return hits[0].object.userData.cardId || null;
        return null;
    }

    handleCardPick(cardId) {
        const state = this.state;
        if (!state || state.phase !== "play" || state.turn !== this.humanSeat) return;
        this.ensureAudio();
        const legal = legalPlays(state).some((c) => c.id === cardId);
        if (!legal) {
            const led = state.trick[0];
            this.setMessage(led
                ? "同筋（" + suitLabel(led.card.suit) + "）でなければなりません。"
                : "そのカードは出せません。");
            this.playTone(200, 0.08, 0.08);
            return;
        }
        this.commitPlay(cardId);
    }

    commitPlay(cardId) {
        this.token += 1;
        const before = this.state;
        this.state = applyPlay(before, cardId);
        this.playTone(900, 0.06, 0.08);
        this.afterPlay(before);
    }

    afterPlay(before) {
        const state = this.state;
        if (state.phase === "handEnd") {
            this.showingLastTrick = true;
            this.syncAll(this.handEndMessage());
            if (state.winner !== -2) this.finishMatch();
            return;
        }
        if (before.trick.length === 3 && state.trick.length === 0) {
            const winnerSeat = state.leader;
            this.showingLastTrick = true;
            this.syncAll("トリックは" + SEAT_LABELS[winnerSeat] + "が取りました。" +
                (state.turn === this.humanSeat ? "あなたの番です。" : ""));
            if (state.turn !== this.humanSeat) {
                void this.runCom(this.token, 750);
            } else {
                const token = this.token;
                pacer(750).then(() => {
                    if (this.destroyed || token !== this.token || !this.showingLastTrick) return;
                    if (this.state.trick.length === 0 && this.state.phase === "play") {
                        this.showingLastTrick = false;
                        this.syncAll(null);
                    }
                });
            }
            return;
        }
        this.showingLastTrick = false;
        this.syncAll(state.turn === this.humanSeat ? "あなたの番です。" : null);
        if (state.turn !== this.humanSeat) void this.runCom(this.token, 600);
    }

    handEndMessage() {
        const state = this.state;
        const points = state.handPoints
            .map((value, seat) => SEAT_LABELS[seat] + " " + value + "点")
            .join("、");
        if (state.winner >= 0) {
            return "この手は終了。" + points + "。通算 " + state.matchScores.join("/") + "点で決着しました。";
        }
        if (state.winner === -1) {
            return "この手は終了。" + points + "。通算同点で引き分けです。";
        }
        return "この手は終了。" + points + "。「次の手へ」で続けられます。";
    }

    finishMatch() {
        const state = this.state;
        const summary = this.handEndMessage();
        if (state.winner >= 0) {
            const youWon = state.winner === this.humanSeat;
            this.playTone(youWon ? 880 : 220, 0.22, 0.13);
            this.setMessage(summary + " 対局終了！" + (youWon ? "あなたの勝利です。" : SEAT_LABELS[state.winner] + "の勝利です。"));
        } else {
            this.setMessage(summary + " 対局終了！同点の引き分けです。");
        }
    }

    async runCom(token, delayMs) {
        await pacer(delayMs || 620);
        if (this.destroyed || token !== this.token) return;
        this.showingLastTrick = false;
        while (!this.destroyed && token === this.token && this.state && this.state.phase === "play" && this.state.turn !== this.humanSeat) {
            const cardId = chooseAiPlay(this.state, this.difficultyId, this.rng);
            if (!cardId) break;
            const before = this.state;
            this.state = applyPlay(this.state, cardId);
            this.playTone(600, 0.05, 0.06);
            const trickDone = before.trick.length === 3 && this.state.trick.length === 0;
            if (this.state.phase === "handEnd") {
                this.showingLastTrick = true;
                this.syncAll(this.handEndMessage());
                if (this.state.winner !== -2) this.finishMatch();
                return;
            }
            if (trickDone) {
                this.showingLastTrick = true;
                this.syncAll("トリックは" + SEAT_LABELS[this.state.leader] + "が取りました。" +
                    (this.state.turn === this.humanSeat ? "あなたの番です。" : ""));
                await pacer(750);
                if (this.destroyed || token !== this.token) return;
                this.showingLastTrick = false;
            } else {
                this.showingLastTrick = false;
                this.syncAll(null);
                await pacer(520);
            }
        }
        if (!this.destroyed && token === this.token && this.state && this.state.phase === "play" && this.state.turn === this.humanSeat) {
            this.syncAll("あなたの番です。");
        }
    }

    handleNextHand() {
        const state = this.state;
        if (!state || state.phase !== "handEnd" || state.winner !== -2) return;
        this.ensureAudio();
        this.showingLastTrick = false;
        this.state = nextHand(state, this.rng);
        this.syncAll("新しい手です。" + (this.state.turn === this.humanSeat ? "あなたの番です。" : "相手の番です。"));
        if (this.state.turn !== this.humanSeat) void this.runCom(this.token, 500);
    }

    destroy() {
        this.destroyed = true;
        this.token += 1;
        if (this.rafId !== null) cancelAnimationFrame(this.rafId);
        if (this.resizeObserver) this.resizeObserver.disconnect();
        if (this.renderer) this.renderer.dispose();
    }
}

function suitLabel(suitId) {
    const suit = SUITS.find((s) => s.id === suitId);
    return suit ? suit.label : suitId;
}

function bindCarneEvents(game) {
    const ui = game.ui;
    const listen = (element, type, handler) => {
        if (element) element.addEventListener(type, handler);
    };
    listen(ui.variantSelect, "change", () => game.setVariant(ui.variantSelect.value));
    listen(ui.difficultySelect, "change", () => game.setDifficulty(ui.difficultySelect.value));
    listen(ui.sideSelect, "change", () => game.setHandicap(Number(ui.sideSelect.value) || 0));
    listen(ui.restartButton, "click", () => game.restart());
    listen(ui.nextHandButton, "click", () => game.handleNextHand());
    listen(game.container, "pointerdown", (event) => game.handlePointerDown(event));
    listen(game.container, "pointermove", (event) => game.handlePointerMove(event));
    listen(game.container, "pointerup", (event) => game.handlePointerUp(event));
    listen(game.container, "wheel", (event) => game.handleWheel(event));
}

const ui = {
    container: document.getElementById("scene"),
    variantSelect: document.getElementById("variantSelect"),
    difficultySelect: document.getElementById("difficultySelect"),
    sideSelect: document.getElementById("sideSelect"),
    restartButton: document.getElementById("restartButton"),
    nextHandButton: document.getElementById("nextHandButton"),
    gameMessage: document.getElementById("gameMessage"),
    statusText: document.getElementById("statusText")
};

if (ui.container) {
    const game = new CarneGame(ui.container, ui);
    bindCarneEvents(game);
    game.init().catch((error) => {
        console.error(error);
        if (ui.gameMessage) ui.gameMessage.textContent = "3D描画の初期化に失敗しました: " + error.message;
    });
}