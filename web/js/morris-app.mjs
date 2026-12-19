// Nine Men's Morris app: individual Three.js scene, picking, turns, and COM.
// The pure game rules live in morris-core.mjs; this class only renders and
// forwards input, following the repository pattern (external bind function).

import { loadThree } from "./medieval-three.mjs";
import { createRng } from "./medieval-util.mjs";
import {
    applyAction,
    chooseAiMove,
    countPieces,
    createGame,
    legalActions
} from "./morris-core.mjs";

const HUMAN = 1;
const COM = 2;
const BOARD_PLANE = 7.3;
const PLOT = 804;
const PLOT_MARGIN = 110;
const SPAN = BOARD_PLANE * (PLOT / 1024);

function pointWorld(boardDef, index) {
    const [gx, gy] = boardDef.points[index];
    return {
        x: (gx / 6 - 0.5) * SPAN,
        z: (0.5 - gy / 6) * SPAN
    };
}

function pacer(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

export class MorrisGame {
    constructor(container, ui) {
        if (!container) throw new TypeError("MorrisGame requires a scene container");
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
        this.rng = createRng(98765);
        this.selected = null;
        this.piecePools = { 1: [], 2: [] };
        this.pointMeshes = [];
        this.boardTop = null;
        this.selectedRing = null;
        this.destDots = [];
        this.removeRings = [];
        this.cam = { azimuth: 0, elevation: 0.98, distance: 11.5 };
        this.dragging = false;
        this.dragMoved = false;
        this.lastX = 0;
        this.lastY = 0;
        this.rafId = null;
        this.destroyed = false;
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
        this.scene.fog = new THREE.FogExp2(0x241a10, 0.008);
        this.camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 120);
        this.raycaster = new THREE.Raycaster();

        const ambient = new THREE.AmbientLight(0xffe2b8, 0.55);
        this.scene.add(ambient);
        const hemi = new THREE.HemisphereLight(0xffe6b8, 0x3a2a1a, 0.5);
        this.scene.add(hemi);
        const sun = new THREE.DirectionalLight(0xffd9a0, 2.1);
        sun.position.set(5, 9, 4);
        sun.castShadow = true;
        sun.shadow.mapSize.set(2048, 2048);
        sun.shadow.camera.left = -7;
        sun.shadow.camera.right = 7;
        sun.shadow.camera.top = 7;
        sun.shadow.camera.bottom = -7;
        sun.shadow.camera.far = 30;
        this.scene.add(sun);
        const candle = new THREE.PointLight(0xffb45e, 18, 22, 1.8);
        candle.position.set(-4.5, 3.2, 3.5);
        this.scene.add(candle);

        const table = new THREE.Mesh(
            new THREE.PlaneGeometry(46, 46),
            new THREE.MeshStandardMaterial({ map: this.makeWoodTexture(), roughness: 0.9, metalness: 0.0 })
        );
        table.rotation.x = -Math.PI / 2;
        table.position.y = -0.42;
        table.receiveShadow = true;
        this.scene.add(table);

        const base = new THREE.Mesh(
            new THREE.BoxGeometry(BOARD_PLANE + 0.9, 0.42, BOARD_PLANE + 0.9),
            new THREE.MeshStandardMaterial({ color: 0x4a2f1d, roughness: 0.75 })
        );
        base.position.y = -0.21;
        base.castShadow = true;
        base.receiveShadow = true;
        this.scene.add(base);

        this.boardTop = new THREE.Mesh(
            new THREE.PlaneGeometry(BOARD_PLANE, BOARD_PLANE),
            new THREE.MeshStandardMaterial({ map: this.makeBoardTexture(), roughness: 0.85 })
        );
        this.boardTop.rotation.x = -Math.PI / 2;
        this.boardTop.position.y = 0.01;
        this.boardTop.receiveShadow = true;
        this.scene.add(this.boardTop);

        this.buildPointMeshes();
        this.buildPiecePools();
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
        const boardDef = this.state ? this.state.boardDef : null;
        const canvas = document.createElement("canvas");
        canvas.width = 1024;
        canvas.height = 1024;
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#e6cf9e";
        ctx.fillRect(0, 0, 1024, 1024);
        ctx.fillStyle = "rgba(160,120,60,0.10)";
        for (let i = 0; i < 500; i += 1) {
            ctx.fillRect((i * 61.7) % 1024, (i * 97.3) % 1024, 2.4, 2.4);
        }
        ctx.strokeStyle = "#7a4a21";
        ctx.lineWidth = 8;
        ctx.strokeRect(20, 20, 984, 984);
        ctx.strokeStyle = "#b8860b";
        ctx.lineWidth = 3;
        ctx.strokeRect(36, 36, 952, 952);
        if (boardDef) {
            const toPx = (gx, gy) => [
                PLOT_MARGIN + (gx / 6) * PLOT,
                PLOT_MARGIN + ((6 - gy) / 6) * PLOT
            ];
            ctx.strokeStyle = "#5a3418";
            ctx.lineWidth = 11;
            ctx.lineCap = "round";
            const seen = new Set();
            boardDef.points.forEach((point, index) => {
                for (const next of boardDef.adjacency[index]) {
                    const key = Math.min(index, next) + "-" + Math.max(index, next);
                    if (seen.has(key)) continue;
                    seen.add(key);
                    const [x1, y1] = toPx(point[0], point[1]);
                    const [x2, y2] = toPx(boardDef.points[next][0], boardDef.points[next][1]);
                    ctx.beginPath();
                    ctx.moveTo(x1, y1);
                    ctx.lineTo(x2, y2);
                    ctx.stroke();
                }
            });
            ctx.fillStyle = "#8a6a3b";
            for (const point of boardDef.points) {
                const [px, py] = toPx(point[0], point[1]);
                ctx.beginPath();
                ctx.arc(px, py, 17, 0, Math.PI * 2);
                ctx.fill();
                ctx.strokeStyle = "#5a3418";
                ctx.lineWidth = 4;
                ctx.stroke();
            }
        }
        const texture = new THREE.CanvasTexture(canvas);
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.anisotropy = 8;
        return texture;
    }

    buildPointMeshes() {
        const THREE = this.THREE;
        const def = this.state.boardDef;
        const brass = new THREE.MeshStandardMaterial({ color: 0xb8860b, roughness: 0.35, metalness: 0.8 });
        this.pointMeshes = def.points.map((point, index) => {
            const { x, z } = pointWorld(def, index);
            const mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.105, 0.05, 20), brass);
            mesh.position.set(x, 0.035, z);
            mesh.userData.point = index;
            mesh.receiveShadow = true;
            this.scene.add(mesh);
            return mesh;
        });
    }

    makeTurnedPiece(material) {
        const THREE = this.THREE;
        const profile = [
            [0.0, 0.0], [0.30, 0.0], [0.31, 0.06], [0.24, 0.12],
            [0.27, 0.24], [0.20, 0.36], [0.22, 0.44], [0.12, 0.52], [0.0, 0.55]
        ].map(([x, y]) => new THREE.Vector2(x, y));
        const body = new THREE.Mesh(new THREE.LatheGeometry(profile, 28), material);
        body.castShadow = true;
        body.receiveShadow = true;
        const group = new THREE.Group();
        group.add(body);
        const trim = new THREE.Mesh(
            new THREE.TorusGeometry(0.285, 0.028, 10, 32),
            new THREE.MeshStandardMaterial({ color: 0xb8860b, roughness: 0.3, metalness: 0.85 })
        );
        trim.rotation.x = Math.PI / 2;
        trim.position.y = 0.09;
        trim.castShadow = true;
        group.add(trim);
        return group;
    }

    buildPiecePools() {
        const THREE = this.THREE;
        const ivory = new THREE.MeshStandardMaterial({ color: 0xe8dcc0, roughness: 0.55 });
        const walnut = new THREE.MeshStandardMaterial({ color: 0x3d2413, roughness: 0.6 });
        for (const player of [HUMAN, COM]) {
            const material = player === HUMAN ? ivory : walnut;
            this.piecePools[player] = [];
            for (let i = 0; i < 9; i += 1) {
                const piece = this.makeTurnedPiece(material);
                piece.visible = false;
                this.scene.add(piece);
                this.piecePools[player].push(piece);
            }
        }
    }

    buildHighlights() {
        const THREE = this.THREE;
        const gold = new THREE.MeshStandardMaterial({
            color: 0xd8b25c, emissive: 0x8a6a1c, emissiveIntensity: 0.7, roughness: 0.4
        });
        this.selectedRing = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.045, 10, 40), gold);
        this.selectedRing.rotation.x = Math.PI / 2;
        this.selectedRing.position.y = 0.06;
        this.selectedRing.visible = false;
        this.scene.add(this.selectedRing);
        this.destDots = [];
        for (let i = 0; i < 24; i += 1) {
            const dot = new THREE.Mesh(new THREE.SphereGeometry(0.11, 16, 12), gold);
            dot.visible = false;
            this.scene.add(dot);
            this.destDots.push(dot);
        }
        const red = new THREE.MeshStandardMaterial({
            color: 0xc0392b, emissive: 0x7a1f16, emissiveIntensity: 0.8, roughness: 0.4
        });
        this.removeRings = [];
        for (let i = 0; i < 9; i += 1) {
            const ring = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.045, 10, 40), red);
            ring.rotation.x = Math.PI / 2;
            ring.position.y = 0.06;
            ring.visible = false;
            this.scene.add(ring);
            this.removeRings.push(ring);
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

    reset(variantId) {
        this.comToken += 1;
        this.variantId = variantId;
        this.selected = null;
        this.state = createGame(this.variantId);
        if (!this.THREE || !this.scene || !this.camera) return;
        if (this.boardTop) {
            const fresh = this.makeBoardTexture();
            this.boardTop.material.map = fresh;
            this.boardTop.material.needsUpdate = true;
        }
        this.rebuildPointMeshes();
        this.syncPieces();
        this.syncHighlights();
        this.syncHUD(this.humanSide === 2
            ? "新しい対局を開始しました。相手が先手です。"
            : "新しい対局を開始しました。あなたの番です。");
        if (this.state.turn !== this.humanSide) {
            this.comToken += 1;
            void this.runCom(this.comToken);
        }
    }

    rebuildPointMeshes() {
        for (const mesh of this.pointMeshes) {
            this.scene.remove(mesh);
            mesh.geometry.dispose();
        }
        this.buildPointMeshes();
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
        const state = this.state;
        for (const player of [HUMAN, COM]) {
            const occupied = [];
            state.board.forEach((cell, index) => {
                if (cell === player) occupied.push(index);
            });
            this.piecePools[player].forEach((piece, slot) => {
                if (slot < occupied.length) {
                    const index = occupied[slot];
                    const { x, z } = pointWorld(state.boardDef, index);
                    piece.position.set(x, 0.02, z);
                    piece.visible = true;
                    piece.traverse((child) => { child.userData.point = index; });
                } else {
                    piece.visible = false;
                }
            });
        }
    }

    syncHighlights() {
        for (const dot of this.destDots) dot.visible = false;
        for (const ring of this.removeRings) ring.visible = false;
        this.selectedRing.visible = false;
        const state = this.state;
        if (!state || state.winner) return;
        if (state.awaitingRemoval && state.turn === this.humanSide) {
            const targets = legalActions(state);
            targets.forEach((action, i) => {
                if (i >= this.removeRings.length) return;
                const { x, z } = pointWorld(state.boardDef, action.to);
                const ring = this.removeRings[i];
                ring.position.set(x, 0.06, z);
                ring.visible = true;
            });
            return;
        }
        if (this.selected !== null && state.turn === this.humanSide && !state.awaitingRemoval) {
            const { x, z } = pointWorld(state.boardDef, this.selected);
            this.selectedRing.position.set(x, 0.06, z);
            this.selectedRing.visible = true;
            const dests = legalActions(state)
                .filter((a) => a.kind === "move" && a.from === this.selected)
                .map((a) => a.to);
            dests.forEach((to, i) => {
                if (i >= this.destDots.length) return;
                const dest = pointWorld(state.boardDef, to);
                const dot = this.destDots[i];
                dot.position.set(dest.x, 0.3, dest.z);
                dot.visible = true;
            });
        }
    }

    syncHUD(message) {
        const ui = this.ui;
        const state = this.state;
        if (!state) return;
        const comSide = 3 - this.humanSide;
        const humanCount = countPieces(state.board, this.humanSide);
        const comCount = countPieces(state.board, comSide);
        const phase = state.hand[this.humanSide - 1] > 0 ? "配置" : (state.variant.flying && humanCount === 3 ? "飛び" : "移動");
        setText(ui.statusText,
            "盤上 あなた " + humanCount + " / 相手 " + comCount +
            "｜手駒 あなた " + state.hand[this.humanSide - 1] + " / 相手 " + state.hand[comSide - 1] +
            "｜局面 " + phase);
        if (message) setText(ui.gameMessage, message);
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
            // Sound is decorative; ignore failures.
        }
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
        this.cam.azimuth = clamp(this.cam.azimuth - dx * 0.004, -1.15, 1.15);
        this.cam.elevation = clamp(this.cam.elevation + dy * 0.003, 0.42, 1.3);
        this.applyCamera();
    }

    handlePointerUp(event) {
        const wasDrag = this.dragMoved;
        this.dragging = false;
        this.dragMoved = false;
        if (wasDrag || !this.THREE) return;
        const index = this.pickPoint(event);
        if (index !== null) this.handlePointPick(index);
    }

    handleWheel(event) {
        event.preventDefault();
        const factor = 1 + clamp(event.deltaY, -120, 120) * 0.0009;
        this.cam.distance = clamp(this.cam.distance * factor, 7, 16);
        this.applyCamera();
    }

    pickPoint(event) {
        const THREE = this.THREE;
        const rect = this.renderer.domElement.getBoundingClientRect();
        const nx = ((event.clientX - rect.left) / rect.width) * 2 - 1;
        const ny = -((event.clientY - rect.top) / rect.height) * 2 + 1;
        this.raycaster.setFromCamera(new THREE.Vector2(nx, ny), this.camera);
        const pieceMeshes = [];
        for (const player of [HUMAN, COM]) {
            for (const piece of this.piecePools[player]) {
                if (piece.visible) piece.traverse((child) => pieceMeshes.push(child));
            }
        }
        const pieceHits = this.raycaster.intersectObjects(pieceMeshes, false);
        if (pieceHits.length > 0 && pieceHits[0].object.userData.point !== undefined) {
            return pieceHits[0].object.userData.point;
        }
        const planeHits = this.raycaster.intersectObject(this.boardTop, false);
        if (planeHits.length === 0) return null;
        const point = planeHits[0].point;
        let best = null;
        let bestDist = 0.6;
        this.state.boardDef.points.forEach((unused, index) => {
            const { x, z } = pointWorld(this.state.boardDef, index);
            const d = Math.hypot(point.x - x, point.z - z);
            if (d < bestDist) {
                bestDist = d;
                best = index;
            }
        });
        return best;
    }

    handlePointPick(index) {
        const state = this.state;
        if (!state || state.winner || state.turn !== this.humanSide) return;
        this.ensureAudio();
        if (state.awaitingRemoval) {
            const action = legalActions(state).find((a) => a.kind === "remove" && a.to === index);
            if (!action) {
                this.setMessage("取れる相手の駒（赤い輪）をクリックしてください。");
                return;
            }
            this.commitAction(action, "相手の駒を取りました。");
            return;
        }
        if (state.hand[this.humanSide - 1] > 0) {
            if (state.board[index] !== 0) {
                this.setMessage("空きの点をクリックしてください。");
                return;
            }
            this.commitAction({ kind: "place", to: index }, null);
            return;
        }
        if (state.board[index] === this.humanSide) {
            this.selected = index;
            this.syncHighlights();
            this.playTone(520, 0.06, 0.08);
            return;
        }
        if (this.selected !== null && state.board[index] === 0) {
            const action = legalActions(state).find((a) => a.kind === "move" && a.from === this.selected && a.to === index);
            if (action) {
                this.commitAction(action, null);
                return;
            }
            this.setMessage("その点へは移動できません。");
            return;
        }
        this.selected = null;
        this.syncHighlights();
    }

    commitAction(action, message) {
        const before = this.state;
        this.state = applyAction(before, action);
        this.selected = null;
        this.syncPieces();
        this.syncHighlights();
        if (action.kind === "remove") this.playTone(180, 0.16, 0.16);
        else if (this.state.awaitingRemoval && this.state.turn === this.humanSide) this.playTone(880, 0.12, 0.12);
        else this.playTone(420, 0.07, 0.1);
        if (this.state.winner) {
            this.finishGame();
            return;
        }
        if (this.state.awaitingRemoval && this.state.turn === this.humanSide) {
            this.syncHUD(message || "ミル！相手の駒を1つ取ってください。");
            return;
        }
        this.syncHUD(message || null);
        if (this.state.turn !== this.humanSide) {
            this.comToken += 1;
            void this.runCom(this.comToken);
        }
    }

    finishGame() {
        const winner = this.state.winner;
        this.syncHighlights();
        if (winner === -1) {
            this.playTone(392, 0.16, 0.1);
            this.syncHUD("引き分けです（千日手または手数制限）。");
        } else if (winner === this.humanSide) {
            this.playTone(659, 0.12, 0.12);
            this.playTone(880, 0.2, 0.12);
            this.syncHUD("勝利！相手の駒を制しました。もう一局どうぞ。");
        } else {
            this.playTone(220, 0.25, 0.12);
            this.syncHUD("敗北…相手の流れを断ち切れませんでした。");
        }
    }

    async runCom(token) {
        await pacer(450);
        while (!this.destroyed && token === this.comToken && this.state && !this.state.winner && this.state.turn !== this.humanSide) {
            this.setMessage("相手が考え中…");
            const action = chooseAiMove(this.state, this.difficultyId, this.rng);
            if (!action) break;
            this.state = applyAction(this.state, action);
            this.syncPieces();
            this.syncHighlights();
            if (action.kind === "remove") this.playTone(160, 0.16, 0.14);
            else this.playTone(330, 0.07, 0.08);
            if (this.state.winner) {
                this.finishGame();
                return;
            }
            if (this.state.awaitingRemoval && this.state.turn !== this.humanSide) {
                this.syncHUD("相手がミルを作りました…");
                await pacer(420);
                continue;
            }
            this.syncHUD("あなたの番です。");
            await pacer(120);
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

function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
}

function setText(element, text) {
    if (element && text && element.textContent !== text) element.textContent = text;
}

function bindMorrisEvents(game) {
    const ui = game.ui;
    const listen = (element, type, handler) => {
        if (element) element.addEventListener(type, handler);
    };
    listen(ui.variantSelect, "change", () => game.setVariant(ui.variantSelect.value));
    listen(ui.difficultySelect, "change", () => game.setDifficulty(ui.difficultySelect.value));
    listen(ui.sideSelect, "change", () => game.setHandicap(ui.sideSelect.value === "second" ? 2 : 1));
    listen(ui.restartButton, "click", () => game.restart());
    if (game.renderer === null && game.container) {
        game.container.addEventListener("pointerdown", (event) => game.handlePointerDown(event));
    }
    listen(game.container, "pointermove", (event) => game.handlePointerMove(event));
    listen(game.container, "pointerup", (event) => game.handlePointerUp(event));
    listen(game.container, "wheel", (event) => game.handleWheel(event), );
}

const ui = {
    container: document.getElementById("scene"),
    variantSelect: document.getElementById("variantSelect"),
    difficultySelect: document.getElementById("difficultySelect"),
    sideSelect: document.getElementById("sideSelect"),
    restartButton: document.getElementById("restartButton"),
    gameMessage: document.getElementById("gameMessage"),
    statusText: document.getElementById("statusText")
};

if (ui.container) {
    const game = new MorrisGame(ui.container, ui);
    bindMorrisEvents(game);
    game.init().catch((error) => {
        console.error(error);
        if (ui.gameMessage) ui.gameMessage.textContent = "3D描画の初期化に失敗しました: " + error.message;
    });
}
