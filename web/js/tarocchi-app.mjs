// Tarocchi app: individual Three.js implementation of the tarot trick-taking
// game. Rules live in tarocchi-core.mjs; faces come from medieval-deck.mjs.
// This class stages the table, the talon exchange, and trick play.

import { loadThree } from "./medieval-three.mjs";
import { makeCardBackTexture, makeCardFaceTexture, SUITS } from "./medieval-deck.mjs";
import { createRng } from "./medieval-util.mjs";
import {
    applyPlay,
    autoTalon,
    chooseAiPlay,
    createGame,
    finishTalon,
    legalPlays,
    nextHand,
    talonSwap
} from "./tarocchi-core.mjs";

function pacer(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
}

function setText(element, text) {
    if (element && text && element.textContent !== text) element.textContent = text;
}

function suitLabelOf(card) {
    if (!card) return "";
    if (card.kind === "trump") return "切り札 " + card.trump;
    if (card.kind === "fool") return "愚者";
    const suit = SUITS.find((s) => s.id === card.suit);
    return (suit ? suit.label : card.suit) + card.rank;
}

export class TarocchiGame {
    constructor(container, ui) {
        if (!container) throw new TypeError("TarocchiGame requires a scene container");
        this.container = container;
        this.ui = ui || {};
        this.THREE = null;
        this.renderer = null;
        this.scene = null;
        this.camera = null;
        this.raycaster = null;
        this.state = null;
        this.variantId = (ui.variantSelect && ui.variantSelect.value) || "three";
        this.difficultyId = (ui.difficultySelect && ui.difficultySelect.value) || "medium";
        this.humanSeat = ui.sideSelect ? (Number(ui.sideSelect.value) || 0) : 0;
        this.rng = createRng(271828);
        this.faceMaterials = new Map();
        this.backMaterial = null;
        this.edgeMaterial = null;
        this.handMeshes = [];
        this.trickMeshes = [];
        this.talonMeshes = [];
        this.selectedTalonId = null;
        this.showingLastTrick = false;
        this.cam = { azimuth: 0, baseAzimuth: 0, elevation: 0.95, distance: 15 };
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

    seatLabel(seat) {
        return seat === this.humanSeat ? "あなた" : "相手" + seat;
    }

    seatAngle(seat) {
        const n = this.state ? this.state.players : 3;
        return Math.PI / 2 + seat * (Math.PI * 2 / n);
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
        sun.shadow.camera.left = -9;
        sun.shadow.camera.right = 9;
        sun.shadow.camera.top = 9;
        sun.shadow.camera.bottom = -9;
        sun.shadow.camera.far = 36;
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
            new THREE.BoxGeometry(13.8, 0.16, 10.2),
            new THREE.MeshStandardMaterial({ color: 0x1f3a30, roughness: 0.95 })
        );
        felt.position.y = -0.08;
        felt.receiveShadow = true;
        this.scene.add(felt);
        this.boardTop = felt;

        this.backMaterial = new THREE.MeshStandardMaterial({
            map: makeCardBackTexture(THREE), roughness: 0.7
        });
        this.edgeMaterial = new THREE.MeshStandardMaterial({ color: 0xd9bd8a, roughness: 0.85 });

        const maxPlayers = 4;
        this.handMeshes = [];
        for (let seat = 0; seat < maxPlayers; seat += 1) {
            this.handMeshes[seat] = [];
            for (let i = 0; i < 25; i += 1) {
                const mesh = this.makeCardMesh();
                mesh.visible = false;
                this.scene.add(mesh);
                this.handMeshes[seat].push(mesh);
            }
        }
        this.trickMeshes = [];
        for (let seat = 0; seat < maxPlayers; seat += 1) {
            const mesh = this.makeCardMesh();
            mesh.visible = false;
            this.scene.add(mesh);
            this.trickMeshes[seat] = mesh;
        }
        this.talonMeshes = [];
        for (let i = 0; i < 3; i += 1) {
            const mesh = this.makeCardMesh();
            mesh.visible = false;
            this.scene.add(mesh);
            this.talonMeshes.push(mesh);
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

    handPose(seat, slot, total) {
        // Seats sit around the table centre; card tops point to the centre.
        // Large hands use two rows (front row low, back row raised toward
        // the centre) so buried cards stay readable and clickable.
        const angle = this.seatAngle(seat);
        const dirX = Math.cos(angle);
        const dirZ = Math.sin(angle);
        const tangentX = -dirZ;
        const tangentZ = dirX;
        const isHuman = seat === this.humanSeat;
        let radius = isHuman ? 4.0 : 4.3;
        let along = 0;
        let fan = 0;
        let yLift = 0;
        if (isHuman && total > 14) {
            const frontCount = Math.ceil(total / 2);
            const backRow = slot >= frontCount;
            const inRow = backRow ? slot - frontCount : slot;
            const rowTotal = backRow ? total - frontCount : frontCount;
            const spread = Math.min(8.4, rowTotal * 0.66);
            along = rowTotal <= 1 ? 0 : -spread / 2 + inRow * (spread / (rowTotal - 1));
            fan = rowTotal <= 1 ? 0 : (inRow / (rowTotal - 1) - 0.5) * 0.4;
            radius += backRow ? -0.62 : 0.38;
            yLift = backRow ? 0.24 : 0;
        } else if (isHuman) {
            const spread = Math.min(6.4, total * 0.5);
            along = total <= 1 ? 0 : -spread / 2 + slot * (spread / (total - 1));
            fan = total > 1 ? (slot / (total - 1) - 0.5) * 0.5 : 0;
        } else {
            const spread = total * 0.03;
            along = total <= 1 ? 0 : -spread / 2 + slot * (spread / (total - 1));
        }
        return {
            x: dirX * radius + tangentX * along,
            z: dirZ * radius + tangentZ * along,
            rotY: Math.PI / 2 - angle + fan,
            yLift
        };
    }

    trickSlotPose(seat) {
        const angle = this.seatAngle(seat);
        return {
            x: Math.cos(angle) * 1.5,
            z: Math.sin(angle) * 1.5,
            rotY: Math.PI / 2 - angle
        };
    }

    syncAll(message) {
        const state = this.state;
        if (!state) return;
        const legalIds = new Set(
            state.phase === "play" && state.turn === this.humanSeat
                ? legalPlays(state).map((c) => c.id)
                : []
        );
        for (let seat = 0; seat < this.handMeshes.length; seat += 1) {
            const pool = this.handMeshes[seat];
            if (seat >= state.players) {
                pool.forEach((mesh) => { mesh.visible = false; });
                continue;
            }
            const hand = state.hands[seat];
            pool.forEach((mesh, slot) => {
                if (slot >= hand.length) {
                    mesh.visible = false;
                    return;
                }
                const card = hand[slot];
                const pose = this.handPose(seat, slot, hand.length);
                const lifted = seat === this.humanSeat && legalIds.has(card.id) ? 0.1 : 0.04;
                mesh.position.set(pose.x, lifted + (pose.yLift || 0) + slot * 0.003, pose.z);
                mesh.rotation.set(0, pose.rotY, 0);
                this.setCardFace(mesh, seat === this.humanSeat ? card : null);
                mesh.visible = true;
                mesh.traverse((child) => {
                    child.userData.cardId = seat === this.humanSeat ? card.id : null;
                });
            });
        }
        const trickToShow = state.trick.length > 0
            ? state.trick
            : (this.showingLastTrick && state.lastTrick ? state.lastTrick : []);
        this.trickMeshes.forEach((mesh, seat) => {
            const entry = trickToShow.find((e) => e.player === seat);
            if (entry && (state.phase === "play" || this.showingLastTrick)) {
                const pose = this.trickSlotPose(seat);
                mesh.position.set(pose.x, 0.07, pose.z);
                mesh.rotation.set(0, pose.rotY, 0);
                this.setCardFace(mesh, entry.card);
                mesh.visible = true;
            } else {
                mesh.visible = false;
            }
        });
        const showTalon = state.phase === "talon";
        const talonAngle = this.seatAngle(this.humanSeat);
        const talonDirX = Math.cos(talonAngle);
        const talonDirZ = Math.sin(talonAngle);
        const talonTanX = -talonDirZ;
        const talonTanZ = talonDirX;
        const talonTotal = state.talon.length;
        this.talonMeshes.forEach((mesh, i) => {
            if (showTalon && i < talonTotal) {
                const card = state.talon[i];
                const offset = (i - (talonTotal - 1) / 2) * 1.1;
                const radius = 0.95;
                mesh.position.set(
                    talonDirX * radius - talonTanX * offset,
                    this.selectedTalonId === card.id ? 0.22 : 0.07,
                    talonDirZ * radius - talonTanZ * offset
                );
                mesh.rotation.set(0, Math.PI / 2 - talonAngle + 0.06 * (i - (talonTotal - 1) / 2), 0);
                this.setCardFace(mesh, state.dealer === this.humanSeat ? card : null);
                mesh.visible = true;
                mesh.traverse((child) => { child.userData.talonId = card.id; });
            } else {
                mesh.visible = false;
            }
        });
        this.syncHUD(message);
    }

    syncHUD(message) {
        const ui = this.ui;
        const state = this.state;
        if (!state) return;
        const tricksLeft = state.variant.handSize - state.tricksWon.reduce((a, b) => a + b, 0);
        const points = state.handPoints.map((v, seat) => this.seatLabel(seat) + " " + v).join("｜");
        setText(ui.statusText,
            points + "｜場 " + state.matchScores.join("/") + "｜トリック残 " + Math.max(0, tricksLeft));
        if (ui.nextHandButton) {
            const showNext = state.phase === "handEnd" && state.winner === -2;
            ui.nextHandButton.classList.toggle("hidden", !showNext);
        }
        if (ui.talonDoneButton) {
            const showDone = state.phase === "talon" && state.dealer === this.humanSeat;
            ui.talonDoneButton.classList.toggle("hidden", !showDone);
        }
        if (message) setText(ui.gameMessage, message);
    }

    setMessage(text) {
        setText(this.ui.gameMessage, text);
    }

    afterDeal() {
        const state = this.state;
        this.selectedTalonId = null;
        if (state.phase === "talon" && state.dealer !== this.humanSeat) {
            this.state = autoTalon(state);
            this.syncAll("相手がディーラーです。" + (this.state.turn === this.humanSeat ? "あなたの番です。" : "相手の番です。"));
            if (this.state.turn !== this.humanSeat) void this.runCom(this.token);
            return;
        }
        this.syncAll(state.dealer === this.humanSeat
            ? "あなたがディーラーです。塔（タロン）のカードをクリックし、交換する手札をクリックしてください。"
            : "対局を開始しました。");
    }

    reset(variantId) {
        this.token += 1;
        this.variantId = variantId;
        this.showingLastTrick = false;
        this.state = createGame(this.variantId, this.rng);
        if (!this.THREE || !this.scene || !this.camera) return;
        if (this.humanSeat >= this.state.players) {
            this.humanSeat = 0;
            if (this.ui.sideSelect) this.ui.sideSelect.value = "0";
        }
        this.cam.baseAzimuth = Math.PI / 2 - this.seatAngle(this.humanSeat);
        this.cam.azimuth = this.cam.baseAzimuth;
        this.applyCamera();
        this.afterDeal();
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
        this.pick(event);
    }

    handleWheel(event) {
        event.preventDefault();
        const factor = 1 + clamp(event.deltaY, -120, 120) * 0.0009;
        this.cam.distance = clamp(this.cam.distance * factor, 8, 18);
        this.applyCamera();
    }

    raycastMeshes(event, meshes) {
        const THREE = this.THREE;
        const rect = this.renderer.domElement.getBoundingClientRect();
        const nx = ((event.clientX - rect.left) / rect.width) * 2 - 1;
        const ny = -((event.clientY - rect.top) / rect.height) * 2 + 1;
        this.raycaster.setFromCamera(new THREE.Vector2(nx, ny), this.camera);
        const hits = this.raycaster.intersectObjects(meshes, false);
        return hits.length > 0 ? hits[0].object : null;
    }

    pick(event) {
        const state = this.state;
        if (!state) return;
        if (state.phase === "talon" && state.dealer === this.humanSeat) {
            const talonMeshes = this.talonMeshes.filter((m) => m.visible);
            const talonHit = this.raycastMeshes(event, talonMeshes);
            if (talonHit && talonHit.userData.talonId) {
                this.selectedTalonId = talonHit.userData.talonId;
                this.playTone(700, 0.06, 0.08);
                this.syncAll("交換する手札をクリックしてください。");
                return;
            }
            if (this.selectedTalonId) {
                const handMeshes = this.handMeshes[this.humanSeat].filter((m) => m.visible);
                const handHit = this.raycastMeshes(event, handMeshes);
                if (handHit && handHit.userData.cardId) {
                    try {
                        this.state = talonSwap(this.state, this.selectedTalonId, handHit.userData.cardId);
                        this.selectedTalonId = null;
                        this.playTone(900, 0.06, 0.08);
                        this.syncAll("交換しました。続けて交換するか「塔の交換を終える」を押してください。");
                    } catch (error) {
                        this.setMessage("交換できません: " + error.message);
                    }
                }
            }
            return;
        }
        if (state.phase !== "play" || state.turn !== this.humanSeat) return;
        const handMeshes = this.handMeshes[this.humanSeat].filter((m) => m.visible);
        const hit = this.raycastMeshes(event, handMeshes);
        if (hit && hit.userData.cardId) this.handleCardPick(hit.userData.cardId);
    }

    handleTalonDone() {
        const state = this.state;
        if (!state || state.phase !== "talon" || state.dealer !== this.humanSeat) return;
        this.ensureAudio();
        this.selectedTalonId = null;
        this.state = finishTalon(state);
        this.syncAll(this.state.turn === this.humanSeat ? "あなたの番です。" : "相手の番です。");
        if (this.state.turn !== this.humanSeat) void this.runCom(this.token);
    }

    handleCardPick(cardId) {
        const state = this.state;
        if (!state || state.phase !== "play" || state.turn !== this.humanSeat) return;
        this.ensureAudio();
        const legal = legalPlays(state).some((c) => c.id === cardId);
        if (!legal) {
            const led = state.trick.find((e) => e.card.kind !== "fool");
            this.setMessage(led
                ? "同筋（" + suitLabelOf(led.card) + "）か切り札を出してください。"
                : "そのカードは出せません。");
            this.playTone(200, 0.08, 0.08);
            return;
        }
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
        if (state.trick.length === 0 && before.trick.length === state.players - 1) {
            this.showingLastTrick = true;
            this.syncAll("トリックは" + this.seatLabel(state.leader) + "が取りました。" +
                (state.turn === this.humanSeat ? "あなたの番です。" : ""));
            if (state.turn !== this.humanSeat) {
                void this.runCom(this.token, 760);
            } else {
                const token = this.token;
                pacer(760).then(() => {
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
            .map((value, seat) => this.seatLabel(seat) + " " + value + "点")
            .join("、");
        if (state.winner >= 0) {
            return "この手は終了。" + points + "。通算 " + state.matchScores.join("/") + "点で決着しました。";
        }
        if (state.winner === -1) {
            return "この手は終了。" + points + "。通算同点です。";
        }
        return "この手は終了。" + points + "。「次の手へ」で続けられます。";
    }

    finishMatch() {
        const state = this.state;
        const summary = this.handEndMessage();
        if (state.winner >= 0) {
            const youWon = state.winner === this.humanSeat;
            this.playTone(youWon ? 880 : 220, 0.22, 0.13);
            this.setMessage(summary + " 対局終了！" + (youWon ? "あなたの勝利です。" : this.seatLabel(state.winner) + "の勝利です。"));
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
            if (this.state.phase === "handEnd") {
                this.showingLastTrick = true;
                this.syncAll(this.handEndMessage());
                if (this.state.winner !== -2) this.finishMatch();
                return;
            }
            const trickDone = before.trick.length === this.state.players - 1 && this.state.trick.length === 0;
            if (trickDone) {
                this.showingLastTrick = true;
                this.syncAll("トリックは" + this.seatLabel(this.state.leader) + "が取りました。" +
                    (this.state.turn === this.humanSeat ? "あなたの番です。" : ""));
                await pacer(760);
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
        this.afterDeal();
    }

    destroy() {
        this.destroyed = true;
        this.token += 1;
        if (this.rafId !== null) cancelAnimationFrame(this.rafId);
        if (this.resizeObserver) this.resizeObserver.disconnect();
        if (this.renderer) this.renderer.dispose();
    }
}

function bindTarocchiEvents(game) {
    const ui = game.ui;
    const listen = (element, type, handler) => {
        if (element) element.addEventListener(type, handler);
    };
    listen(ui.variantSelect, "change", () => game.setVariant(ui.variantSelect.value));
    listen(ui.difficultySelect, "change", () => game.setDifficulty(ui.difficultySelect.value));
    listen(ui.sideSelect, "change", () => game.setHandicap(Number(ui.sideSelect.value) || 0));
    listen(ui.restartButton, "click", () => game.restart());
    listen(ui.nextHandButton, "click", () => game.handleNextHand());
    listen(ui.talonDoneButton, "click", () => game.handleTalonDone());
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
    talonDoneButton: document.getElementById("talonDoneButton"),
    gameMessage: document.getElementById("gameMessage"),
    statusText: document.getElementById("statusText")
};

if (ui.container) {
    const game = new TarocchiGame(ui.container, ui);
    bindTarocchiEvents(game);
    game.init().catch((error) => {
        console.error(error);
        if (ui.gameMessage) ui.gameMessage.textContent = "3D描画の初期化に失敗しました: " + error.message;
    });
}