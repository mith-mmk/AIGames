// Alquerque app: individual Three.js implementation on the 5x5 lattice.
// Rules live in alquerque-core.mjs; this class renders, picks, and drives COM.

import { loadThree } from "./medieval-three.mjs";
import { createRng } from "./medieval-util.mjs";
import {
    applyMove,
    chooseAiMove,
    countPieces,
    createGame,
    legalMoves
} from "./alquerque-core.mjs";

const COM = 2;
const PLANE = 7.0;
const PLOT = 800;
const MARGIN = 112;
const STEP_WORLD = PLANE * (PLOT / 1024) / 4;

function worldOf(index) {
    const gx = index % 5;
    const gy = Math.floor(index / 5);
    return { x: (gx - 2) * STEP_WORLD, z: (gy - 2) * STEP_WORLD };
}

function pacer(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

export class AlquerqueGame {
    constructor(container, ui) {
        if (!container) throw new TypeError("AlquerqueGame requires a scene container");
        this.container = container;
        this.ui = ui || {};
        this.THREE = null;
        this.renderer = null;
        this.scene = null;
        this.camera = null;
        this.raycaster = null;
        this.state = null;
        this.variantId = (ui.variantSelect && ui.variantSelect.value) || "mandatory";
        this.difficultyId = (ui.difficultySelect && ui.difficultySelect.value) || "medium";
        this.humanSide = ui.sideSelect && ui.sideSelect.value === "second" ? 2 : 1;
        this.rng = createRng(13579);
        this.selected = null;
        this.piecePools = { 1: [], 2: [] };
        this.boardTop = null;
        this.selectedRing = null;
        this.destDots = [];
        this.captureDots = [];
        this.cam = { azimuth: 0, baseAzimuth: 0, elevation: 0.95, distance: 10.5 };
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

        this.scene.add(new THREE.AmbientLight(0xffe2b8, 0.55));
        this.scene.add(new THREE.HemisphereLight(0xffe6b8, 0x3a2a1a, 0.5));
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
            new THREE.MeshStandardMaterial({ map: this.makeWoodTexture(), roughness: 0.9 })
        );
        table.rotation.x = -Math.PI / 2;
        table.position.y = -0.42;
        table.receiveShadow = true;
        this.scene.add(table);

        const base = new THREE.Mesh(
            new THREE.BoxGeometry(PLANE + 0.8, 0.42, PLANE + 0.8),
            new THREE.MeshStandardMaterial({ color: 0x4a2f1d, roughness: 0.75 })
        );
        base.position.y = -0.21;
        base.castShadow = true;
        base.receiveShadow = true;
        this.scene.add(base);

        this.boardTop = new THREE.Mesh(
            new THREE.PlaneGeometry(PLANE, PLANE),
            new THREE.MeshStandardMaterial({ map: this.makeBoardTexture(), roughness: 0.85 })
        );
        this.boardTop.rotation.x = -Math.PI / 2;
        this.boardTop.position.y = 0.015;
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
        const toPx = (gx, gy) => [MARGIN + gx * (PLOT / 4), MARGIN + gy * (PLOT / 4)];
        ctx.strokeStyle = "#5a3418";
        ctx.lineWidth = 10;
        ctx.lineCap = "round";
        for (let y = 0; y < 5; y += 1) {
            for (let x = 0; x < 5; x += 1) {
                const [px, py] = toPx(x, y);
                if (x < 4) {
                    const [nx, ny] = toPx(x + 1, y);
                    ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(nx, ny); ctx.stroke();
                }
                if (y < 4) {
                    const [nx, ny] = toPx(x, y + 1);
                    ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(nx, ny); ctx.stroke();
                }
                if ((x + y) % 2 === 0) {
                    for (const [dx, dy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
                        const nx = x + dx;
                        const ny = y + dy;
                        if (nx < 0 || nx > 4 || ny < 0 || ny > 4) continue;
                        const [tx, ty] = toPx(nx, ny);
                        ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(tx, ty); ctx.stroke();
                    }
                }
            }
        }
        for (let y = 0; y < 5; y += 1) {
            for (let x = 0; x < 5; x += 1) {
                const [px, py] = toPx(x, y);
                ctx.fillStyle = "#8a6a3b";
                ctx.beginPath();
                ctx.arc(px, py, 15, 0, Math.PI * 2);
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
        const brass = new THREE.MeshStandardMaterial({ color: 0xb8860b, roughness: 0.35, metalness: 0.8 });
        for (let index = 0; index < 25; index += 1) {
            const { x, z } = worldOf(index);
            const mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.105, 0.05, 20), brass);
            mesh.position.set(x, 0.04, z);
            mesh.receiveShadow = true;
            this.scene.add(mesh);
        }
    }

    makeDiscPiece(material) {
        const THREE = this.THREE;
        const profile = [
            [0.0, 0.0], [0.34, 0.0], [0.35, 0.07], [0.26, 0.13],
            [0.28, 0.20], [0.20, 0.27], [0.22, 0.32], [0.13, 0.38], [0.0, 0.40]
        ].map(([x, y]) => new THREE.Vector2(x, y));
        const body = new THREE.Mesh(new THREE.LatheGeometry(profile, 28), material);
        body.castShadow = true;
        body.receiveShadow = true;
        const group = new THREE.Group();
        group.add(body);
        const trim = new THREE.Mesh(
            new THREE.TorusGeometry(0.325, 0.026, 10, 36),
            new THREE.MeshStandardMaterial({ color: 0xb8860b, roughness: 0.3, metalness: 0.85 })
        );
        trim.rotation.x = Math.PI / 2;
        trim.position.y = 0.075;
        trim.castShadow = true;
        group.add(trim);
        return group;
    }

    buildPiecePools() {
        const THREE = this.THREE;
        const ivory = new THREE.MeshStandardMaterial({ color: 0xe8dcc0, roughness: 0.55 });
        const walnut = new THREE.MeshStandardMaterial({ color: 0x3d2413, roughness: 0.6 });
        for (const player of [1, COM]) {
            this.piecePools[player] = [];
            for (let i = 0; i < 12; i += 1) {
                const piece = this.makeDiscPiece(player === 1 ? ivory : walnut);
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
        const red = new THREE.MeshStandardMaterial({
            color: 0xe0653a, emissive: 0x8a3418, emissiveIntensity: 0.9, roughness: 0.4
        });
        this.selectedRing = new THREE.Mesh(new THREE.TorusGeometry(0.44, 0.045, 10, 40), gold);
        this.selectedRing.rotation.x = Math.PI / 2;
        this.selectedRing.position.y = 0.06;
        this.selectedRing.visible = false;
        this.scene.add(this.selectedRing);
        this.destDots = [];
        this.captureDots = [];
        for (let i = 0; i < 25; i += 1) {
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
        if (!this.THREE || !this.scene || !this.camera) return;
        this.cam.baseAzimuth = this.humanSide === 2 ? Math.PI : 0;
        this.cam.azimuth = this.cam.baseAzimuth;
        this.applyCamera();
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
        for (const player of [1, COM]) {
            const occupied = [];
            state.board.forEach((cell, index) => {
                if (cell === player) occupied.push(index);
            });
            this.piecePools[player].forEach((piece, slot) => {
                if (slot < occupied.length) {
                    const index = occupied[slot];
                    const { x, z } = worldOf(index);
                    piece.position.set(x, 0.03, z);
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
        for (const dot of this.captureDots) dot.visible = false;
        this.selectedRing.visible = false;
        const state = this.state;
        if (!state || state.winner || state.turn !== this.humanSide || this.selected === null) return;
        const sel = worldOf(this.selected);
        this.selectedRing.position.set(sel.x, 0.06, sel.z);
        this.selectedRing.visible = true;
        const moves = legalMoves(state).filter((m) => m.from === this.selected);
        let stepIndex = 0;
        let jumpIndex = 0;
        const seenCapture = new Set();
        const seenStep = new Set();
        for (const move of moves) {
            const dest = worldOf(move.to);
            if (move.captured.length > 0) {
                if (seenCapture.has(move.to) || jumpIndex >= this.captureDots.length) continue;
                seenCapture.add(move.to);
                const dot = this.captureDots[jumpIndex];
                jumpIndex += 1;
                dot.position.set(dest.x, 0.32, dest.z);
                dot.visible = true;
            } else {
                if (seenStep.has(move.to) || stepIndex >= this.destDots.length) continue;
                seenStep.add(move.to);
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
        const mine = countPieces(state.board, this.humanSide);
        const theirs = countPieces(state.board, 3 - this.humanSide);
        const turnLabel = state.winner === -1
            ? "引き分け"
            : state.winner
                ? (state.winner === this.humanSide ? "あなたの勝利〇" : "相手の勝利×")
                : (state.turn === this.humanSide ? "あなたの番です" : "相手の番です");
        setText(ui.statusText, "駒数 あなた " + mine + " / 相手 " + theirs + "｜" + turnLabel);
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
        for (const player of [1, COM]) {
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
        let bestDist = 0.65;
        for (let index = 0; index < 25; index += 1) {
            const { x, z } = worldOf(index);
            const d = Math.hypot(point.x - x, point.z - z);
            if (d < bestDist) {
                bestDist = d;
                best = index;
            }
        }
        return best;
    }

    handlePointPick(index) {
        const state = this.state;
        if (!state || state.winner || state.turn !== this.humanSide) return;
        this.ensureAudio();
        if (state.board[index] === this.humanSide) {
            if (this.selected === index) {
                const loopMoves = legalMoves(state)
                    .filter((m) => m.from === index && m.to === index && m.captured.length > 0)
                    .sort((a, b) => b.captured.length - a.captured.length);
                if (loopMoves[0]) {
                    this.commitMove(loopMoves[0]);
                    return;
                }
            }
            this.selected = index;
            this.syncHighlights();
            this.playTone(520, 0.06, 0.08);
            const moves = legalMoves(state).filter((m) => m.from === index);
            if (moves.some((m) => m.captured.length > 0)) {
                this.setMessage("跳躍で獲れます（赤い点）。");
            }
            return;
        }
        if (this.selected !== null) {
            const matching = legalMoves(state)
                .filter((m) => m.from === this.selected && m.to === index)
                .sort((a, b) => b.captured.length - a.captured.length);
            const move = matching[0];
            if (move) {
                this.commitMove(move);
                return;
            }
            this.setMessage("その点へは進めません。");
            return;
        }
        this.selected = null;
        this.syncHighlights();
    }

    commitMove(move) {
        this.state = applyMove(this.state, move);
        this.selected = null;
        this.syncPieces();
        this.syncHighlights();
        if (move.captured.length > 0) this.playTone(170, 0.18, 0.16);
        else this.playTone(420, 0.07, 0.1);
        if (this.state.winner) {
            this.finishGame();
            return;
        }
        this.syncHUD(null);
        if (this.state.turn !== this.humanSide) {
            this.comToken += 1;
            void this.runCom(this.comToken);
        }
    }

    finishGame() {
        this.syncHighlights();
        if (this.state.winner === -1) {
            this.playTone(392, 0.16, 0.1);
            this.syncHUD("引き分けです（千日手または手数制限）。");
        } else if (this.state.winner === this.humanSide) {
            this.playTone(659, 0.12, 0.12);
            this.playTone(880, 0.2, 0.12);
            this.syncHUD("勝利！相手を制しました。");
        } else {
            this.playTone(220, 0.25, 0.12);
            this.syncHUD("敗北…跳躍の連鎖を見逃さないようにしましょう。");
        }
    }

    async runCom(token) {
        await pacer(500);
        while (!this.destroyed && token === this.comToken && this.state && !this.state.winner && this.state.turn !== this.humanSide) {
            this.setMessage("相手が考え中…");
            const move = chooseAiMove(this.state, this.difficultyId, this.rng);
            if (!move) break;
            this.state = applyMove(this.state, move);
            this.selected = null;
            this.syncPieces();
            this.syncHighlights();
            if (move.captured.length > 0) this.playTone(160, 0.18, 0.14);
            else this.playTone(330, 0.07, 0.08);
            if (this.state.winner) {
                this.finishGame();
                return;
            }
            this.syncHUD("あなたの番です。");
            await pacer(180);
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

function bindAlquerqueEvents(game) {
    const ui = game.ui;
    const listen = (element, type, handler) => {
        if (element) element.addEventListener(type, handler);
    };
    listen(ui.variantSelect, "change", () => game.setVariant(ui.variantSelect.value));
    listen(ui.difficultySelect, "change", () => game.setDifficulty(ui.difficultySelect.value));
    listen(ui.sideSelect, "change", () => game.setHandicap(ui.sideSelect.value === "second" ? 2 : 1));
    listen(ui.restartButton, "click", () => game.restart());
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
    gameMessage: document.getElementById("gameMessage"),
    statusText: document.getElementById("statusText")
};

if (ui.container) {
    const game = new AlquerqueGame(ui.container, ui);
    bindAlquerqueEvents(game);
    game.init().catch((error) => {
        console.error(error);
        if (ui.gameMessage) ui.gameMessage.textContent = "3D描画の初期化に失敗しました: " + error.message;
    });
}