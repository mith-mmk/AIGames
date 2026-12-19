// Tables app: individual Three.js implementation of the medieval race game.
// Rules live in tables-core.mjs; this class builds the plank board with
// triangular points, drives step-by-step human moves, and runs COM turns.

import { loadThree } from "./medieval-three.mjs";
import { createRng } from "./medieval-util.mjs";
import {
    applySubStep,
    chooseAiTurn,
    createGame,
    legalSubMoves,
    passTurn,
    pipCount,
    rollDice
} from "./tables-core.mjs";

const COM = 2;

function pacer(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function colX(col) {
    return -5.5 + col * 1.0;
}

function stackPos(index, slot) {
    const wrapped = slot % 5;
    const column = slot >= 5 ? 1 : 0;
    if (index < 12) {
        return { x: colX(index) + column * 0.3, z: 2.42 - wrapped * 0.56 };
    }
    const col = 23 - index;
    return { x: colX(col) - column * 0.3, z: -2.42 + wrapped * 0.56 };
}

export class TablesGame {
    constructor(container, ui) {
        if (!container) throw new TypeError("TablesGame requires a scene container");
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
        this.rng = createRng(112233);
        this.selected = null; // point index, "bar", or null
        this.stonePools = { 1: [], 2: [] };
        this.trayMeshes = [];
        this.diceMeshes = [];
        this.diceRest = [];
        this.destMarker = null;
        this.cam = { azimuth: 0, baseAzimuth: 0, elevation: 0.88, distance: 14.5 };
        this.dragging = false;
        this.dragMoved = false;
        this.lastX = 0;
        this.lastY = 0;
        this.rafId = null;
        this.destroyed = false;
        this.comToken = 0;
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
        this.scene.fog = new THREE.FogExp2(0x241a10, 0.006);
        this.camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 140);
        this.raycaster = new THREE.Raycaster();

        this.scene.add(new THREE.AmbientLight(0xffe2b8, 0.55));
        this.scene.add(new THREE.HemisphereLight(0xffe6b8, 0x3a2a1a, 0.5));
        const sun = new THREE.DirectionalLight(0xffd9a0, 2.1);
        sun.position.set(6, 10, 5);
        sun.castShadow = true;
        sun.shadow.mapSize.set(2048, 2048);
        sun.shadow.camera.left = -9;
        sun.shadow.camera.right = 9;
        sun.shadow.camera.top = 7;
        sun.shadow.camera.bottom = -7;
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

        const base = new THREE.Mesh(
            new THREE.BoxGeometry(14.6, 0.42, 7.4),
            new THREE.MeshStandardMaterial({ color: 0x4a2f1d, roughness: 0.75 })
        );
        base.position.y = -0.21;
        base.castShadow = true;
        base.receiveShadow = true;
        this.scene.add(base);

        const field = new THREE.Mesh(
            new THREE.PlaneGeometry(13.4, 6.6),
            new THREE.MeshStandardMaterial({ map: this.makeFieldTexture(), roughness: 0.85 })
        );
        field.rotation.x = -Math.PI / 2;
        field.position.y = 0.012;
        field.receiveShadow = true;
        this.scene.add(field);
        this.boardTop = field;

        this.buildPoints();
        this.buildTrays();
        this.buildStonePools();
        this.buildDice();
        this.buildMarkers();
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

    makeFieldTexture() {
        const THREE = this.THREE;
        const canvas = document.createElement("canvas");
        canvas.width = 1024;
        canvas.height = 512;
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#d9bd8a";
        ctx.fillRect(0, 0, 1024, 512);
        ctx.fillStyle = "rgba(160,120,60,0.12)";
        for (let i = 0; i < 600; i += 1) {
            ctx.fillRect((i * 61.7) % 1024, (i * 97.3) % 512, 2.4, 2.4);
        }
        ctx.strokeStyle = "#7a4a21";
        ctx.lineWidth = 7;
        ctx.strokeRect(10, 10, 1004, 492);
        ctx.strokeStyle = "#b8860b";
        ctx.lineWidth = 2.5;
        ctx.strokeRect(24, 24, 976, 464);
        ctx.fillStyle = "#6b4423";
        ctx.fillRect(506, 24, 12, 464);
        const texture = new THREE.CanvasTexture(canvas);
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.anisotropy = 8;
        return texture;
    }

    buildPoints() {
        const THREE = this.THREE;
        const cream = new THREE.MeshStandardMaterial({ color: 0xe8dcc0, roughness: 0.8 });
        const russet = new THREE.MeshStandardMaterial({ color: 0x9c4a34, roughness: 0.8 });
        const near = new THREE.Shape();
        near.moveTo(-0.46, 0);
        near.lineTo(0.46, 0);
        near.lineTo(0, 2.5);
        near.closePath();
        const farShape = new THREE.Shape();
        farShape.moveTo(-0.46, 0);
        farShape.lineTo(0.46, 0);
        farShape.lineTo(0, -2.5);
        farShape.closePath();
        const nearGeo = new THREE.ExtrudeGeometry(near, { depth: 0.05, bevelEnabled: false });
        const farGeo = new THREE.ExtrudeGeometry(farShape, { depth: 0.05, bevelEnabled: false });
        for (let index = 0; index < 24; index += 1) {
            const material = index % 2 === 0 ? cream : russet;
            if (index < 12) {
                const mesh = new THREE.Mesh(nearGeo, material);
                mesh.rotation.x = -Math.PI / 2;
                mesh.position.set(colX(index), 0.06, 3.05);
                mesh.receiveShadow = true;
                this.scene.add(mesh);
            } else {
                const col = 23 - index;
                const mesh = new THREE.Mesh(farGeo, material);
                mesh.rotation.x = -Math.PI / 2;
                mesh.position.set(colX(col), 0.06, -3.05);
                mesh.receiveShadow = true;
                this.scene.add(mesh);
            }
        }
    }

    buildTrays() {
        const THREE = this.THREE;
        const trayMat = new THREE.MeshStandardMaterial({ color: 0x5a3a20, roughness: 0.8 });
        this.trayMeshes = [];
        for (const zPos of [1.15, -1.15]) {
            const tray = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.14, 1.5), trayMat);
            tray.position.set(6.55, 0.07, zPos);
            tray.castShadow = true;
            tray.receiveShadow = true;
            tray.userData.zone = { type: "off", player: zPos > 0 ? 1 : 2 };
            this.scene.add(tray);
            this.trayMeshes.push(tray);
        }
    }

    makeStone(material) {
        const THREE = this.THREE;
        const profile = [
            [0.0, 0.0], [0.27, 0.0], [0.28, 0.05], [0.22, 0.10],
            [0.24, 0.15], [0.13, 0.19], [0.0, 0.20]
        ].map(([x, y]) => new THREE.Vector2(x, y));
        const body = new THREE.Mesh(new THREE.LatheGeometry(profile, 26), material);
        body.castShadow = true;
        body.receiveShadow = true;
        const group = new THREE.Group();
        group.add(body);
        const trim = new THREE.Mesh(
            new THREE.TorusGeometry(0.255, 0.022, 8, 32),
            new THREE.MeshStandardMaterial({ color: 0xb8860b, roughness: 0.3, metalness: 0.85 })
        );
        trim.rotation.x = Math.PI / 2;
        trim.position.y = 0.055;
        group.add(trim);
        return group;
    }

    buildStonePools() {
        const ivory = new this.THREE.MeshStandardMaterial({ color: 0xe8dcc0, roughness: 0.5 });
        const walnut = new this.THREE.MeshStandardMaterial({ color: 0x3d2413, roughness: 0.55 });
        for (const player of [1, COM]) {
            this.stonePools[player] = [];
            for (let i = 0; i < 15; i += 1) {
                const stone = this.makeStone(player === 1 ? ivory : walnut);
                stone.visible = false;
                this.scene.add(stone);
                this.stonePools[player].push(stone);
            }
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
        // Materials in order [+x,-x,+y,-y,+z,-z] = [3,4,1,6,2,5] (opposites sum to 7).
        const faceValues = [3, 4, 1, 6, 2, 5];
        const materials = faceValues.map((value) => new THREE.MeshStandardMaterial({
            map: this.faceTexture(value), roughness: 0.45
        }));
        this.diceMeshes = [];
        this.diceRest = [
            new THREE.Vector3(-6.45, 0.48, -0.42),
            new THREE.Vector3(-6.45, 0.48, 0.42)
        ];
        for (let i = 0; i < 2; i += 1) {
            const die = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.62, 0.62), materials);
            die.position.copy(this.diceRest[i]);
            die.castShadow = true;
            this.scene.add(die);
            this.diceMeshes.push(die);
        }
        this.snapDice([5, 2]);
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
        const until = performance.now() + 620;
        this.diceAnim = { until, values: [...values] };
        this.diceMeshes.forEach((die, i) => {
            die.position.copy(this.diceRest[i]);
            die.position.y = 0.85;
        });
    }

    buildMarkers() {
        const THREE = this.THREE;
        const gold = new THREE.MeshStandardMaterial({
            color: 0xd8b25c, emissive: 0x8a6a1c, emissiveIntensity: 0.8, roughness: 0.4
        });
        this.destMarker = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.04, 10, 36), gold);
        this.destMarker.rotation.x = Math.PI / 2;
        this.destMarker.position.y = 0.12;
        this.destMarker.visible = false;
        this.scene.add(this.destMarker);
        this.destDots = [];
        for (let i = 0; i < 4; i += 1) {
            const dot = new THREE.Mesh(new THREE.SphereGeometry(0.12, 16, 12), gold);
            dot.visible = false;
            this.scene.add(dot);
            this.destDots.push(dot);
        }
    }

    reset(variantId) {
        this.comToken += 1;
        this.variantId = variantId;
        this.selected = null;
        this.busy = false;
        this.diceAnim = null;
        this.state = createGame(this.variantId);
        if (!this.THREE || !this.scene || !this.camera) return;
        this.cam.baseAzimuth = this.humanSide === 2 ? Math.PI : 0;
        this.cam.azimuth = this.cam.baseAzimuth;
        this.applyCamera();
        if (this.diceMeshes.length > 0) this.snapDice([6, 3]);
        this.syncStones();
        this.syncHighlights();
        this.syncHUD(this.humanSide === 2
            ? "新しい対局を開始しました。相手が先手です。"
            : "新しい対局を開始しました。ダイスを振ってください。");
        this.updateButtons();
        if (this.state.turn !== this.humanSide) void this.runCom(this.comToken);
    }

    restart() {
        this.reset(this.variantId);
    }

    setVariant(variantId) {
        this.reset(variantId);
    }

    setHandicap(side) {
        this.humanSide = side === 2 ? 2 : 1;
        this.reset(this.variantId);
    }

    setDifficulty(difficultyId) {
        this.difficultyId = difficultyId;
    }

    syncStones() {
        const state = this.state;
        for (const player of [1, COM]) {
            const sign = player === 1 ? 1 : -1;
            const placements = [];
            for (let idx = 0; idx < 24; idx += 1) {
                const count = state.points[idx] * sign;
                for (let slot = 0; slot < count; slot += 1) {
                    const { x, z } = stackPos(idx, slot);
                    placements.push({ x, y: 0.05, z, zone: { type: "point", index: idx } });
                }
            }
            for (let slot = 0; slot < state.bar[player - 1]; slot += 1) {
                placements.push({
                    x: player === 1 ? -2.6 + slot * 0.56 : 2.6 - slot * 0.56,
                    y: 0.05,
                    z: player === 1 ? 0.3 : -0.3,
                    zone: { type: "bar", player }
                });
            }
            for (let slot = 0; slot < state.off[player - 1]; slot += 1) {
                placements.push({
                    x: 6.55,
                    y: 0.16 + slot * 0.185,
                    z: player === 1 ? 1.15 : -1.15,
                    zone: { type: "off", player }
                });
            }
            this.stonePools[player].forEach((stone, slot) => {
                if (slot < placements.length) {
                    const place = placements[slot];
                    stone.position.set(place.x, place.y, place.z);
                    stone.visible = true;
                    stone.traverse((child) => { child.userData.zone = place.zone; });
                } else {
                    stone.visible = false;
                }
            });
        }
    }

    syncHighlights() {
        for (const dot of this.destDots) {
            dot.visible = false;
            dot.userData.zone = null;
        }
        this.destMarker.visible = false;
        const state = this.state;
        if (!state || state.winner || state.turn !== this.humanSide || !state.dice || this.selected === null) return;
        if (this.selected === "bar") {
            const barX = this.humanSide === 1 ? -2.6 : 2.6;
            const barZ = this.humanSide === 1 ? 0.3 : -0.3;
            this.destMarker.position.set(barX, 0.12, barZ);
        } else if (typeof this.selected === "number") {
            const { x, z } = stackPos(this.selected, 0);
            this.destMarker.position.set(x + (this.selected >= 12 ? -0.1 : 0.1), 0.12, z);
        }
        this.destMarker.visible = true;
        const subs = legalSubMoves(state).filter((s) => s.from === this.selected);
        subs.forEach((sub, i) => {
            if (i >= this.destDots.length) return;
            const dot = this.destDots[i];
            let pos;
            let dotY = 0.55;
            if (sub.to === "off") {
                pos = { x: 6.55, z: this.humanSide === 1 ? 1.15 : -1.15 };
                dotY = 0.45 + state.off[this.humanSide - 1] * 0.185;
                dot.userData.zone = { type: "off", player: this.humanSide };
            } else {
                pos = stackPos(sub.to, Math.abs(state.points[sub.to]));
                dot.userData.zone = { type: "point", index: sub.to };
            }
            dot.position.set(pos.x, dotY, pos.z);
            dot.visible = true;
        });
    }

    syncHUD(message) {
        const ui = this.ui;
        const state = this.state;
        if (!state) return;
        const mine = pipCount(state, this.humanSide);
        const theirs = pipCount(state, 3 - this.humanSide);
        const diceText = state.dice ? "出目 " + state.dice.join("・") : "出目 —";
        const turnLabel = state.winner
            ? (state.winner === this.humanSide ? "あなたの勝利です" : "相手の勝利です")
            : (state.turn === this.humanSide ? "あなたの番です" : "相手の番です");
        setText(ui.statusText, "ピップ数 あなた " + mine + " / 相手 " + theirs + "｜" + diceText + "｜" + turnLabel);
        if (message) setText(ui.gameMessage, message);
        this.updateButtons();
    }

    updateButtons() {
        const ui = this.ui;
        if (!ui.rollButton) return;
        const state = this.state;
        const canRoll = !!state && !state.winner && state.turn === this.humanSide && !state.dice && !this.busy;
        ui.rollButton.disabled = !canRoll;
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

    playTone(frequency, duration, volume) {
        const ctx = this.audioCtx;
        if (!ctx) return;
        try {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = "triangle";
            osc.frequency.value = frequency;
            gain.gain.setValueAtTime(volume || 0.12, ctx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start();
            osc.stop(ctx.currentTime + duration + 0.02);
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
                        die.rotation.x += (this.rng() - 0.35) * 0.55;
                        die.rotation.y += (this.rng() - 0.5) * 0.55;
                        die.rotation.z += (this.rng() - 0.5) * 0.55;
                        die.position.y = 0.85 + Math.sin(now * 0.02) * 0.12;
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
        this.cam.azimuth = clamp(this.cam.azimuth - dx * 0.004, this.cam.baseAzimuth - 1.05, this.cam.baseAzimuth + 1.05);
        this.cam.elevation = clamp(this.cam.elevation + dy * 0.003, 0.4, 1.3);
        this.applyCamera();
    }

    handlePointerUp(event) {
        const wasDrag = this.dragMoved;
        this.dragging = false;
        this.dragMoved = false;
        if (wasDrag || !this.THREE) return;
        const zone = this.pickZone(event);
        if (zone) this.handleZonePick(zone);
    }

    handleWheel(event) {
        event.preventDefault();
        const factor = 1 + clamp(event.deltaY, -120, 120) * 0.0009;
        this.cam.distance = clamp(this.cam.distance * factor, 9, 20);
        this.applyCamera();
    }

    pickZone(event) {
        const THREE = this.THREE;
        const rect = this.renderer.domElement.getBoundingClientRect();
        const nx = ((event.clientX - rect.left) / rect.width) * 2 - 1;
        const ny = -((event.clientY - rect.top) / rect.height) * 2 + 1;
        this.raycaster.setFromCamera(new THREE.Vector2(nx, ny), this.camera);
        if (this.diceMeshes.length > 0) {
            const diceHits = this.raycaster.intersectObjects(this.diceMeshes, false);
            if (diceHits.length > 0) return { type: "dice" };
        }
        const visibleDots = this.destDots.filter((d) => d.visible && d.userData.zone);
        if (visibleDots.length > 0) {
            const dotHits = this.raycaster.intersectObjects(visibleDots, false);
            if (dotHits.length > 0) return dotHits[0].object.userData.zone;
        }
        const trayHits = this.raycaster.intersectObjects(this.trayMeshes, false);
        if (trayHits.length > 0) return { type: "off", player: this.humanSide };
        const stoneMeshes = [];
        for (const player of [1, COM]) {
            for (const stone of this.stonePools[player]) {
                if (stone.visible) stone.traverse((child) => stoneMeshes.push(child));
            }
        }
        const hits = this.raycaster.intersectObjects(stoneMeshes, false);
        if (hits.length > 0 && hits[0].object.userData.zone) {
            return hits[0].object.userData.zone;
        }
        const planeHits = this.raycaster.intersectObject(this.boardTop, false);
        if (planeHits.length === 0) return null;
        const point = planeHits[0].point;
        if (point.x > 6.0) return { type: "off", player: this.humanSide };
        if (Math.abs(point.z) < 0.8) return { type: "bar", player: this.humanSide };
        const col = clamp(Math.round(point.x + 5.5), 0, 11);
        const index = point.z >= 0 ? col : 23 - col;
        return { type: "point", index };
    }

    handleZonePick(zone) {
        const state = this.state;
        if (zone.type === "dice") {
            if (!state || state.winner || state.turn !== this.humanSide || state.dice || this.busy) return;
            void this.handleRoll();
            return;
        }
        if (!state || state.winner || state.turn !== this.humanSide || !state.dice || this.busy) return;
        const subs = legalSubMoves(state);
        if (zone.type === "bar") {
            if (state.bar[this.humanSide - 1] > 0) {
                this.selected = "bar";
                this.syncHighlights();
                this.playTone(520, 0.06, 0.08);
            }
            return;
        }
        if (zone.type === "point") {
            const index = zone.index;
            // Moving onto a point that already holds own stones (stacking)
            // is legal, so try the move before treating the click as a
            // reselection.
            if (this.selected !== null) {
                const sub = subs.find((s) => s.from === this.selected && s.to === index);
                if (sub) {
                    this.commitSub(sub);
                    return;
                }
            }
            if (signOf(this.humanSide) * state.points[index] > 0) {
                this.selected = subs.some((s) => s.from === index) ? index : null;
                this.syncHighlights();
                if (this.selected !== null) this.playTone(520, 0.06, 0.08);
                else this.setMessage("その石は動かせません。");
                return;
            }
            if (this.selected !== null) {
                this.setMessage("そこへは移動できません（残りの出目: " + (state.diceLeft || []).join("・") + "）。");
            }
            return;
        }
        if (zone.type === "off" && this.selected !== null) {
            const sub = subs.find((s) => s.from === this.selected && s.to === "off");
            if (sub) this.commitSub(sub);
        }
    }

    commitSub(sub) {
        const wasHit = sub.to !== "off" && Math.abs(this.state.points[sub.to]) === 1 && Math.sign(this.state.points[sub.to]) !== signOf(this.humanSide);
        this.state = applySubStep(this.state, sub);
        this.selected = null;
        this.syncStones();
        this.syncHighlights();
        this.playTone(wasHit ? 170 : 420, wasHit ? 0.16 : 0.07, 0.12);
        if (this.state.winner) {
            this.finishGame();
            return;
        }
        if (this.state.turn !== this.humanSide) {
            this.syncHUD("相手の番です。");
            void this.runCom(this.comToken);
        } else {
            if (!this.state.dice) {
                this.syncHUD("ダイスを振ってください。");
            } else {
                this.syncHUD(null);
            }
        }
    }

    async handleRoll() {
        const state = this.state;
        if (!state || state.winner || state.turn !== this.humanSide || state.dice || this.busy) return;
        this.ensureAudio();
        const token = this.comToken;
        this.busy = true;
        this.updateButtons();
        this.state = rollDice(state, this.rng);
        this.animateDice(this.state.dice);
        this.playTone(760, 0.08, 0.1);
        await pacer(660);
        if (this.destroyed || token !== this.comToken) return;
        if (legalSubMoves(this.state).length === 0) {
            this.syncHUD("出目 " + this.state.dice.join("・") + "。動かせる石がありません。番を終えます…");
            await pacer(700);
            if (this.destroyed || token !== this.comToken) return;
            this.state = passTurn(this.state);
            this.busy = false;
            this.syncStones();
            this.syncHighlights();
            this.syncHUD("相手の番です。");
            void this.runCom(this.comToken);
            return;
        }
        this.busy = false;
        this.syncHUD("出目 " + this.state.dice.join("・") + "。石を選んでください。");
    }

    finishGame() {
        this.syncHighlights();
        if (this.state.winner === this.humanSide) {
            this.playTone(659, 0.12, 0.12);
            this.playTone(880, 0.2, 0.12);
            this.syncHUD("勝利！全ての石を上げ切りました。");
        } else {
            this.playTone(220, 0.25, 0.12);
            this.syncHUD("敗北…布陣とヒットを見直して再戦しましょう。");
        }
    }

    async runCom(token) {
        await pacer(550);
        while (!this.destroyed && token === this.comToken && this.state && !this.state.winner && this.state.turn !== this.humanSide) {
            this.state = rollDice(this.state, this.rng);
            this.animateDice(this.state.dice);
            this.playTone(700, 0.08, 0.08);
            this.syncHUD("相手の番です（出目 " + this.state.dice.join("・") + "）。");
            await pacer(700);
            if (this.destroyed || token !== this.comToken) return;
            const sequence = chooseAiTurn(this.state, this.difficultyId, this.rng);
            if (!sequence || sequence.subs.length === 0) {
                this.state = passTurn(this.state);
                this.syncStones();
                this.syncHighlights();
                this.syncHUD("相手は動けませんでした。あなたの番です。");
                return;
            }
            for (const sub of sequence.subs) {
                if (this.destroyed || token !== this.comToken || this.state.winner) break;
                this.state = applySubStep(this.state, sub);
                this.syncStones();
                this.syncHighlights();
                this.playTone(330, 0.07, 0.07);
                await pacer(380);
            }
            if (this.destroyed || token !== this.comToken) return;
            if (this.state.winner) {
                this.finishGame();
                return;
            }
            if (this.state.turn === this.humanSide) {
                this.syncHUD("あなたの番です。ダイスを振ってください。");
                return;
            }
        }
    }

    destroy() {
        this.destroyed = true;
        this.comToken += 1;
        if (this.rafId !== null) cancelAnimationFrame(this.rafId);
        if (this.resizeObserver) this.resizeObserver.disconnect();
        if (this.renderer) this.renderer.dispose();
    }
}

function signOf(player) {
    return player === 1 ? 1 : -1;
}

function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
}

function setText(element, text) {
    if (element && text && element.textContent !== text) element.textContent = text;
}

function bindTablesEvents(game) {
    const ui = game.ui;
    const listen = (element, type, handler) => {
        if (element) element.addEventListener(type, handler);
    };
    listen(ui.variantSelect, "change", () => game.setVariant(ui.variantSelect.value));
    listen(ui.difficultySelect, "change", () => game.setDifficulty(ui.difficultySelect.value));
    listen(ui.sideSelect, "change", () => game.setHandicap(ui.sideSelect.value === "second" ? 2 : 1));
    listen(ui.restartButton, "click", () => game.restart());
    listen(ui.rollButton, "click", () => { void game.handleRoll(); });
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
    rollButton: document.getElementById("rollButton"),
    gameMessage: document.getElementById("gameMessage"),
    statusText: document.getElementById("statusText")
};

if (ui.container) {
    const game = new TablesGame(ui.container, ui);
    bindTablesEvents(game);
    game.init().catch((error) => {
        console.error(error);
        if (ui.gameMessage) ui.gameMessage.textContent = "3D描画の初期化に失敗しました: " + error.message;
    });
}