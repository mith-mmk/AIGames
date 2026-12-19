// Grande Acedrex app: individual Three.js implementation of the 12x12 great
// chess. Rules live in grandeacedrex-core.mjs; this class builds the board,
// the historical piece silhouettes, and the optional dice-turn variant.

import { loadThree } from "./medieval-three.mjs";
import { createRng } from "./medieval-util.mjs";
import {
    applyMove,
    chooseAiMove,
    createGame,
    indexOf,
    isInCheck,
    legalMoves,
    passDiceTurn,
    rollDiceType
} from "./grandeacedrex-core.mjs";

const SIZE = 12;
const CELL = 0.95;
const TYPE_LABELS = {
    king: "王", anqa: "アンカ", unicorn: "ユニコーン", rook: "ルーク",
    lion: "ライオン", cockatrice: "コカトリス", giraffe: "ジラフ", pawn: "ポーン"
};

function pacer(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
}

function setText(element, text) {
    if (element && text && element.textContent !== text) element.textContent = text;
}

function cellWorld(index) {
    const x = index % SIZE;
    const y = Math.floor(index / SIZE);
    return { x: (x - (SIZE - 1) / 2) * CELL, z: ((SIZE - 1) / 2 - y) * CELL };
}

const PROFILES = {
    pawn: [[0, 0], [0.26, 0], [0.27, 0.07], [0.19, 0.14], [0.21, 0.22], [0.14, 0.3], [0.16, 0.36], [0.0, 0.42]],
    rook: [[0, 0], [0.3, 0], [0.31, 0.09], [0.25, 0.18], [0.27, 0.5], [0.31, 0.58], [0.31, 0.68], [0.0, 0.68]],
    cockatrice: [[0, 0], [0.28, 0], [0.29, 0.08], [0.21, 0.16], [0.24, 0.4], [0.18, 0.62], [0.2, 0.78], [0.07, 0.98], [0.0, 1.06]],
    giraffe: [[0, 0], [0.27, 0], [0.28, 0.08], [0.2, 0.16], [0.22, 0.45], [0.13, 0.62], [0.15, 0.85], [0.1, 1.02], [0.0, 1.1]],
    lion: [[0, 0], [0.3, 0], [0.31, 0.09], [0.23, 0.18], [0.26, 0.42], [0.2, 0.58], [0.24, 0.72], [0.13, 0.84], [0.0, 0.9]],
    unicorn: [[0, 0], [0.28, 0], [0.29, 0.08], [0.21, 0.16], [0.24, 0.42], [0.18, 0.6], [0.2, 0.76], [0.09, 0.94], [0.0, 1.0]],
    anqa: [[0, 0], [0.28, 0], [0.29, 0.08], [0.21, 0.16], [0.24, 0.4], [0.18, 0.58], [0.2, 0.72], [0.1, 0.88], [0.0, 0.96]],
    king: [[0, 0], [0.32, 0], [0.33, 0.1], [0.25, 0.2], [0.28, 0.55], [0.21, 0.78], [0.24, 0.95], [0.14, 1.12], [0.0, 1.18]]
};

export class GrandeAcedrexGame {
    constructor(container, ui) {
        if (!container) throw new TypeError("GrandeAcedrexGame requires a scene container");
        this.container = container;
        this.ui = ui || {};
        this.THREE = null;
        this.renderer = null;
        this.scene = null;
        this.camera = null;
        this.raycaster = null;
        this.state = null;
        this.variantId = (ui.variantSelect && ui.variantSelect.value) || "open";
        this.difficultyId = (ui.difficultySelect && ui.difficultySelect.value) || "medium";
        this.humanSide = ui.sideSelect && ui.sideSelect.value === "second" ? 2 : 1;
        this.rng = createRng(606060);
        this.geometryCache = new Map();
        this.materials = {};
        this.pieceGroup = null;
        this.selected = null;
        this.destDots = [];
        this.captureDots = [];
        this.selectedRing = null;
        this.checkRing = null;
        this.boardTop = null;
        this.diceMesh = null;
        this.diceAnim = null;
        this.cam = { azimuth: 0, elevation: 0.9, distance: 14.5 };
        this.dragging = false;
        this.dragMoved = false;
        this.lastX = 0;
        this.lastY = 0;
        this.rafId = null;
        this.destroyed = false;
        this.busy = false;
        this.comToken = 0;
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
        this.camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 160);
        this.raycaster = new THREE.Raycaster();

        this.scene.add(new THREE.AmbientLight(0xffe2b8, 0.55));
        this.scene.add(new THREE.HemisphereLight(0xffe6b8, 0x3a2a1a, 0.5));
        const sun = new THREE.DirectionalLight(0xffd9a0, 2.1);
        sun.position.set(6, 11, 5);
        sun.castShadow = true;
        sun.shadow.mapSize.set(2048, 2048);
        sun.shadow.camera.left = -10;
        sun.shadow.camera.right = 10;
        sun.shadow.camera.top = 10;
        sun.shadow.camera.bottom = -10;
        sun.shadow.camera.far = 36;
        this.scene.add(sun);
        const candle = new THREE.PointLight(0xffb45e, 20, 26, 1.8);
        candle.position.set(-5, 3.4, 4);
        this.scene.add(candle);

        const table = new THREE.Mesh(
            new THREE.PlaneGeometry(60, 60),
            new THREE.MeshStandardMaterial({ map: this.makeWoodTexture(), roughness: 0.9 })
        );
        table.rotation.x = -Math.PI / 2;
        table.position.y = -0.42;
        table.receiveShadow = true;
        this.scene.add(table);

        const boardSide = SIZE * CELL + 0.9;
        const base = new THREE.Mesh(
            new THREE.BoxGeometry(boardSide, 0.42, boardSide),
            new THREE.MeshStandardMaterial({ color: 0x4a2f1d, roughness: 0.75 })
        );
        base.position.y = -0.21;
        base.castShadow = true;
        base.receiveShadow = true;
        this.scene.add(base);

        this.boardTop = new THREE.Mesh(
            new THREE.PlaneGeometry(boardSide - 0.5, boardSide - 0.5),
            new THREE.MeshStandardMaterial({ map: this.makeBoardTexture(), roughness: 0.85 })
        );
        this.boardTop.rotation.x = -Math.PI / 2;
        this.boardTop.position.y = 0.015;
        this.boardTop.receiveShadow = true;
        this.scene.add(this.boardTop);

        const dieGeo = new THREE.OctahedronGeometry(0.62, 0);
        const dieMat = new THREE.MeshStandardMaterial({ color: 0xecdcb2, roughness: 0.4, metalness: 0.15 });
        this.diceMesh = new THREE.Mesh(dieGeo, dieMat);
        const dieEdges = new THREE.LineSegments(
            new THREE.EdgesGeometry(dieGeo),
            new THREE.LineBasicMaterial({ color: 0x8a6a1c })
        );
        this.diceMesh.add(dieEdges);
        this.diceMesh.position.set(-boardSide / 2 - 1.25, 0.62, 0);
        this.diceMesh.castShadow = true;
        this.diceMesh.visible = false;
        this.scene.add(this.diceMesh);

        this.materials[1] = new THREE.MeshStandardMaterial({ color: 0xe8dcc0, roughness: 0.55 });
        this.materials[2] = new THREE.MeshStandardMaterial({ color: 0x3d2413, roughness: 0.6 });
        this.goldMaterial = new THREE.MeshStandardMaterial({
            color: 0xb8860b, roughness: 0.3, metalness: 0.85
        });

        this.buildHighlights();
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

    makeBoardTexture() {
        const THREE = this.THREE;
        const canvas = document.createElement("canvas");
        canvas.width = 1024;
        canvas.height = 1024;
        const ctx = canvas.getContext("2d");
        const cell = 1024 / SIZE;
        for (let y = 0; y < SIZE; y += 1) {
            for (let x = 0; x < SIZE; x += 1) {
                ctx.fillStyle = (x + y) % 2 === 0 ? "#e6cf9e" : "#b99a68";
                ctx.fillRect(x * cell, y * cell, cell, cell);
            }
        }
        ctx.fillStyle = "rgba(160,120,60,0.10)";
        for (let i = 0; i < 700; i += 1) {
            ctx.fillRect((i * 61.7) % 1024, (i * 97.3) % 1024, 2.4, 2.4);
        }
        ctx.strokeStyle = "#7a4a21";
        ctx.lineWidth = 8;
        ctx.strokeRect(4, 4, 1016, 1016);
        ctx.lineWidth = 2;
        for (let i = 1; i < SIZE; i += 1) {
            ctx.beginPath(); ctx.moveTo(i * cell, 0); ctx.lineTo(i * cell, 1024); ctx.stroke();
            ctx.beginPath(); ctx.moveTo(0, i * cell); ctx.lineTo(1024, i * cell); ctx.stroke();
        }
        const texture = new THREE.CanvasTexture(canvas);
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.anisotropy = 8;
        return texture;
    }

    geometryFor(type) {
        let geometry = this.geometryCache.get(type);
        if (geometry) return geometry;
        const THREE = this.THREE;
        const points = PROFILES[type].map(([x, y]) => new THREE.Vector2(x, y));
        geometry = new THREE.LatheGeometry(points, 26);
        this.geometryCache.set(type, geometry);
        return geometry;
    }

    makePieceMesh(type, player) {
        const THREE = this.THREE;
        const group = new THREE.Group();
        const body = new THREE.Mesh(this.geometryFor(type), this.materials[player]);
        body.castShadow = true;
        body.receiveShadow = true;
        group.add(body);
        const trim = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.024, 8, 28), this.goldMaterial);
        trim.rotation.x = Math.PI / 2;
        trim.position.y = 0.09;
        group.add(trim);
        if (type === "king") {
            const crossV = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.34, 0.07), this.goldMaterial);
            crossV.position.y = 1.32;
            const crossH = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.07, 0.07), this.goldMaterial);
            crossH.position.y = 1.36;
            group.add(crossV);
            group.add(crossH);
        } else if (type === "rook") {
            for (let i = 0; i < 4; i += 1) {
                const tooth = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.11, 0.13), this.materials[player]);
                const angle = (i / 4) * Math.PI * 2 + Math.PI / 4;
                tooth.position.set(Math.cos(angle) * 0.24, 0.73, Math.sin(angle) * 0.24);
                tooth.castShadow = true;
                group.add(tooth);
            }
        } else if (type === "unicorn" || type === "anqa") {
            const horn = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.42, 12), this.goldMaterial);
            horn.position.set(0.13, type === "unicorn" ? 1.12 : 1.0, 0);
            horn.rotation.z = type === "unicorn" ? -0.35 : -0.9;
            horn.castShadow = true;
            group.add(horn);
        } else if (type === "lion" || type === "giraffe" || type === "cockatrice") {
            const ball = new THREE.Mesh(new THREE.SphereGeometry(0.11, 16, 12), this.goldMaterial);
            const topY = type === "giraffe" ? 1.14 : type === "lion" ? 0.94 : 1.1;
            ball.position.y = topY;
            ball.castShadow = true;
            group.add(ball);
        }
        return group;
    }

    buildHighlights() {
        const THREE = this.THREE;
        const gold = new THREE.MeshStandardMaterial({
            color: 0xd8b25c, emissive: 0x8a6a1c, emissiveIntensity: 0.8, roughness: 0.4
        });
        const red = new THREE.MeshStandardMaterial({
            color: 0xc0392b, emissive: 0x7a1f16, emissiveIntensity: 0.9, roughness: 0.4
        });
        this.selectedRing = new THREE.Mesh(new THREE.TorusGeometry(0.44, 0.045, 10, 40), gold);
        this.selectedRing.rotation.x = Math.PI / 2;
        this.selectedRing.position.y = 0.07;
        this.selectedRing.visible = false;
        this.scene.add(this.selectedRing);
        this.checkRing = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.05, 10, 40), red);
        this.checkRing.rotation.x = Math.PI / 2;
        this.checkRing.position.y = 0.07;
        this.checkRing.visible = false;
        this.scene.add(this.checkRing);
        this.destDots = [];
        this.captureDots = [];
        for (let i = 0; i < 48; i += 1) {
            const step = new THREE.Mesh(new THREE.SphereGeometry(0.11, 16, 12), gold);
            step.visible = false;
            this.scene.add(step);
            this.destDots.push(step);
            const jump = new THREE.Mesh(new THREE.SphereGeometry(0.13, 16, 12), red);
            jump.visible = false;
            this.scene.add(jump);
            this.captureDots.push(jump);
        }
    }

    reset(variantId) {
        this.comToken += 1;
        this.variantId = variantId;
        this.selected = null;
        this.state = createGame(this.variantId);
        this.syncPieces();
        this.syncHighlights();
        this.syncHUD(this.humanSide === 2
            ? "新しい対局を開始しました。相手が先手です。"
            : "新しい対局を開始しました。あなたの番です。");
        if (this.state.turn !== this.humanSide) void this.runCom(this.comToken);
        this.updateControls();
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

    syncPieces() {
        if (this.pieceGroup) this.scene.remove(this.pieceGroup);
        const group = new this.THREE.Group();
        this.state.board.forEach((piece, index) => {
            if (!piece) return;
            const mesh = this.makePieceMesh(piece.type, piece.player);
            const { x, z } = cellWorld(index);
            mesh.position.set(x, 0.03, z);
            mesh.traverse((child) => { child.userData.cell = index; });
            group.add(mesh);
        });
        this.pieceGroup = group;
        this.scene.add(group);
    }

    syncHighlights() {
        for (const dot of this.destDots) dot.visible = false;
        for (const dot of this.captureDots) dot.visible = false;
        this.selectedRing.visible = false;
        this.checkRing.visible = false;
        const state = this.state;
        if (!state) return;
        const turnPlayer = state.turn;
        const checkedPlayer = isInCheck(state, turnPlayer) ? turnPlayer : 0;
        const kingPlayer = checkedPlayer || (state.winner ? 0 : 0);
        void kingPlayer;
        if (checkedPlayer) {
            const kingAt = state.board.findIndex((p) => p && p.type === "king" && p.player === checkedPlayer);
            if (kingAt >= 0) {
                const pos = cellWorld(kingAt);
                this.checkRing.position.set(pos.x, 0.07, pos.z);
                this.checkRing.visible = true;
            }
        }
        if (state.winner || state.turn !== this.humanSide || this.selected === null) return;
        const selPos = cellWorld(this.selected);
        this.selectedRing.position.set(selPos.x, 0.07, selPos.z);
        this.selectedRing.visible = true;
        const moves = legalMoves(state).filter((m) => m.from === this.selected);
        let stepIndex = 0;
        let jumpIndex = 0;
        for (const move of moves) {
            const dest = cellWorld(move.to);
            if (state.board[move.to]) {
                if (jumpIndex >= this.captureDots.length) continue;
                const dot = this.captureDots[jumpIndex];
                jumpIndex += 1;
                dot.position.set(dest.x, 0.32, dest.z);
                dot.visible = true;
            } else {
                if (stepIndex >= this.destDots.length) continue;
                const dot = this.destDots[stepIndex];
                stepIndex += 1;
                dot.position.set(dest.x, 0.3, dest.z);
                dot.visible = true;
            }
        }
    }

    syncHUD(message) {
        const ui = this.ui;
        const state = this.state;
        if (!state) return;
        const diceText = state.variant.dice
            ? (state.diceType ? "サイコロ：" + TYPE_LABELS[state.diceType] : "サイコロ未定")
            : "";
        const checkText = !state.winner && isInCheck(state, state.turn)
            ? (state.turn === this.humanSide ? "（王手がかかっています！）" : "（相手の王に王手！）")
            : "";
        const turnLabel = state.winner === -1
            ? "引き分けです"
            : state.winner
                ? (state.winner === this.humanSide ? "あなたの勝利です" : "相手の勝利です")
                : (state.turn === this.humanSide ? "あなたの番です" : "相手の番です");
        setText(ui.statusText, (diceText ? diceText + "｜" : "") + turnLabel + checkText);
        if (message) setText(ui.gameMessage, message);
        this.updateControls();
    }

    updateControls() {
        const ui = this.ui;
        const state = this.state;
        if (this.diceMesh) this.diceMesh.visible = !!(state && state.variant.dice);
        if (!ui.diceButton) return;
        const show = !!state && state.variant.dice && !state.winner &&
            state.turn === this.humanSide && !state.diceType && !this.busy;
        ui.diceButton.disabled = !show;
        ui.diceButton.classList.toggle("hidden", !state || !state.variant.dice);
    }

    animateDice() {
        this.diceAnim = { until: performance.now() + 520 };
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
            if (this.diceAnim && this.diceMesh) {
                const remain = this.diceAnim.until - performance.now();
                if (remain > 0) {
                    const t = remain / 520;
                    this.diceMesh.rotation.x += 0.28;
                    this.diceMesh.rotation.y += 0.34;
                    this.diceMesh.position.y = 0.62 + Math.sin(t * Math.PI) * 0.9;
                } else {
                    this.diceMesh.position.y = 0.62;
                    this.diceAnim = null;
                }
            }
            this.renderer.render(this.scene, this.camera);
            this.rafId = requestAnimationFrame(tick);
        };
        this.rafId = requestAnimationFrame(tick);
    }

    applyCamera() {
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
        this.cam.azimuth = clamp(this.cam.azimuth - dx * 0.004, -0.95, 0.95);
        this.cam.elevation = clamp(this.cam.elevation + dy * 0.003, 0.42, 1.3);
        this.applyCamera();
    }

    handlePointerUp(event) {
        const wasDrag = this.dragMoved;
        this.dragging = false;
        this.dragMoved = false;
        if (wasDrag || !this.THREE) return;
        if (this.diceMesh && this.diceMesh.visible) {
            const THREE = this.THREE;
            const rect = this.renderer.domElement.getBoundingClientRect();
            const nx = ((event.clientX - rect.left) / rect.width) * 2 - 1;
            const ny = -((event.clientY - rect.top) / rect.height) * 2 + 1;
            this.raycaster.setFromCamera(new THREE.Vector2(nx, ny), this.camera);
            if (this.raycaster.intersectObject(this.diceMesh, false).length > 0) {
                void this.handleDiceRoll();
                return;
            }
        }
        const index = this.pickCell(event);
        if (index !== null) this.handleCellPick(index);
    }

    handleWheel(event) {
        event.preventDefault();
        const factor = 1 + clamp(event.deltaY, -120, 120) * 0.0009;
        this.cam.distance = clamp(this.cam.distance * factor, 9, 20);
        this.applyCamera();
    }

    pickCell(event) {
        const THREE = this.THREE;
        const rect = this.renderer.domElement.getBoundingClientRect();
        const nx = ((event.clientX - rect.left) / rect.width) * 2 - 1;
        const ny = -((event.clientY - rect.top) / rect.height) * 2 + 1;
        this.raycaster.setFromCamera(new THREE.Vector2(nx, ny), this.camera);
        const meshes = [];
        if (this.pieceGroup) this.pieceGroup.traverse((child) => meshes.push(child));
        const hits = this.raycaster.intersectObjects(meshes, false);
        if (hits.length > 0 && hits[0].object.userData.cell !== undefined) {
            return hits[0].object.userData.cell;
        }
        const planeHits = this.raycaster.intersectObject(this.boardTop, false);
        if (planeHits.length === 0) return null;
        const point = planeHits[0].point;
        const gx = Math.round(point.x / CELL + (SIZE - 1) / 2);
        const gy = Math.round((SIZE - 1) / 2 - point.z / CELL);
        if (gx < 0 || gx >= SIZE || gy < 0 || gy >= SIZE) return null;
        return indexOf(gx, gy);
    }

    handleCellPick(index) {
        const state = this.state;
        if (!state || state.winner || state.turn !== this.humanSide || this.busy) return;
        this.ensureAudio();
        if (state.variant.dice && !state.diceType) {
            this.setMessage("まず「サイコロを振る」を押してください。");
            return;
        }
        const piece = state.board[index];
        const moves = legalMoves(state);
        if (piece && piece.player === this.humanSide) {
            this.selected = moves.some((m) => m.from === index) ? index : null;
            this.syncHighlights();
            if (this.selected !== null) this.playTone(540, 0.06, 0.08);
            else this.setMessage("その駒は動かせません。");
            return;
        }
        if (this.selected !== null) {
            const move = moves.find((m) => m.from === this.selected && m.to === index);
            if (move) {
                this.commitMove(move);
                return;
            }
            this.setMessage("そのマスへは移動できません。");
            return;
        }
        this.setMessage("自分の駒をクリックして選んでください。");
    }

    commitMove(move) {
        const captured = this.state.board[move.to];
        this.state = applyMove(this.state, move);
        this.selected = null;
        this.syncPieces();
        this.syncHighlights();
        if (captured) this.playTone(170, 0.18, 0.16);
        else this.playTone(420, 0.07, 0.1);
        if (this.state.winner) {
            this.finishGame();
            return;
        }
        this.syncHUD(captured ? "獲りました！" : null);
        if (this.state.turn !== this.humanSide) void this.runCom(this.comToken);
    }

    finishGame() {
        this.syncHighlights();
        if (this.state.winner === -1) {
            this.playTone(440, 0.18, 0.1);
            this.syncHUD("引き分けです（千日手）。もう一局どうぞ。");
            return;
        }
        if (this.state.winner === this.humanSide) {
            this.playTone(659, 0.12, 0.12);
            this.playTone(880, 0.2, 0.12);
            this.syncHUD("勝利！詰み（またはステイルメイト）です。");
        } else {
            this.playTone(220, 0.25, 0.12);
            this.syncHUD("敗北…キングの逃げ道を断つ布陣を学びましょう。");
        }
    }

    async handleDiceRoll() {
        const state = this.state;
        if (!state || state.winner || state.turn !== this.humanSide || state.diceType || this.busy) return;
        this.ensureAudio();
        this.state = rollDiceType(state, this.rng);
        this.animateDice();
        this.playTone(760, 0.08, 0.1);
        const label = TYPE_LABELS[this.state.diceType] || this.state.diceType;
        if (legalMoves(this.state).length === 0) {
            this.syncHUD("サイコロは「" + label + "」。動かせないので番を終えます…");
            await pacer(800);
            if (this.destroyed) return;
            this.state = passDiceTurn(this.state);
            this.syncPieces();
            this.syncHighlights();
            if (this.state.winner) {
                this.finishGame();
                return;
            }
            this.syncHUD("相手の番です。");
            void this.runCom(this.comToken);
            return;
        }
        this.syncHUD("サイコロは「" + label + "」。その駒だけ動かせます。");
        this.selected = null;
        this.syncHighlights();
    }

    async runCom(token) {
        await pacer(550);
        while (!this.destroyed && token === this.comToken && this.state && !this.state.winner && this.state.turn !== this.humanSide) {
            if (this.state.variant.dice && !this.state.diceType) {
                this.state = rollDiceType(this.state, this.rng);
                this.animateDice();
                this.syncHUD("相手のサイコロは「" + (TYPE_LABELS[this.state.diceType] || this.state.diceType) + "」…");
                await pacer(600);
                if (this.destroyed || token !== this.comToken) return;
                if (legalMoves(this.state).length === 0) {
                    this.state = passDiceTurn(this.state);
                    this.syncPieces();
                    this.syncHighlights();
                    if (this.state.winner) {
                        this.finishGame();
                        return;
                    }
                    this.syncHUD("相手は動けませんでした。あなたの番です。");
                    return;
                }
            }
            this.setMessage("相手が考え中…");
            const move = chooseAiMove(this.state, this.difficultyId, this.rng);
            if (!move) break;
            const captured = this.state.board[move.to];
            this.state = applyMove(this.state, move);
            this.selected = null;
            this.syncPieces();
            this.syncHighlights();
            if (captured) this.playTone(160, 0.18, 0.14);
            else this.playTone(330, 0.07, 0.08);
            if (this.state.winner) {
                this.finishGame();
                return;
            }
            this.syncHUD(this.state.variant.dice
                ? "あなたの番です。サイコロを振ってください。"
                : "あなたの番です。");
            await pacer(250);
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

function bindGrandeEvents(game) {
    const ui = game.ui;
    const listen = (element, type, handler) => {
        if (element) element.addEventListener(type, handler);
    };
    listen(ui.variantSelect, "change", () => game.setVariant(ui.variantSelect.value));
    listen(ui.difficultySelect, "change", () => game.setDifficulty(ui.difficultySelect.value));
    listen(ui.sideSelect, "change", () => game.setHandicap(ui.sideSelect.value === "second" ? 2 : 1));
    listen(ui.restartButton, "click", () => game.restart());
    listen(ui.diceButton, "click", () => { void game.handleDiceRoll(); });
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
    diceButton: document.getElementById("diceButton"),
    gameMessage: document.getElementById("gameMessage"),
    statusText: document.getElementById("statusText")
};

if (ui.container) {
    const game = new GrandeAcedrexGame(ui.container, ui);
    bindGrandeEvents(game);
    game.init().catch((error) => {
        console.error(error);
        if (ui.gameMessage) ui.gameMessage.textContent = "3D描画の初期化に失敗しました: " + error.message;
    });
}