// Rithmomachia app: individual Three.js implementation of the battle of
// numbers. Rules live in rithmomachia-core.mjs; this class builds the 8x16
// board, shapes pieces by number type, and drives the relation captures.

import { loadThree } from "./medieval-three.mjs";
import { createRng } from "./medieval-util.mjs";
import {
    BOARD_H,
    BOARD_W,
    applyAction,
    chooseAiMove,
    createGame,
    legalActions,
    pieceById
} from "./rithmomachia-core.mjs";

const HUMAN = 1;
const CELL = 0.92;
const METHOD_LABELS = {
    meeting: "出会い（同数）",
    assault: "襲撃（倍数）",
    ambuscade: "待ち伏せ（合計）",
    siege: "包囲"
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

function cellWorld(x, y) {
    return { x: (x - (BOARD_W - 1) / 2) * CELL, z: ((BOARD_H - 1) / 2 - y) * CELL };
}

export class RithmomachiaGame {
    constructor(container, ui) {
        if (!container) throw new TypeError("RithmomachiaGame requires a scene container");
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
        this.rng = createRng(161803);
        this.pieceGroup = null;
        this.pieceMeshes = new Map();
        this.labelCache = new Map();
        this.layerLabelCache = new Map();
        this.geoCache = new Map();
        this.selectedA = null;
        this.selectedB = null;
        this.destDots = [];
        this.captureRings = [];
        this.selectedRing = null;
        this.boardTop = null;
        this.cam = { azimuth: 0, elevation: 0.9, distance: 20 };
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
        this.scene.fog = new THREE.FogExp2(0x241a10, 0.005);
        this.camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 160);
        this.raycaster = new THREE.Raycaster();

        this.scene.add(new THREE.AmbientLight(0xffe2b8, 0.55));
        this.scene.add(new THREE.HemisphereLight(0xffe6b8, 0x3a2a1a, 0.5));
        const sun = new THREE.DirectionalLight(0xffd9a0, 2.1);
        sun.position.set(6, 12, 5);
        sun.castShadow = true;
        sun.shadow.mapSize.set(2048, 2048);
        sun.shadow.camera.left = -10;
        sun.shadow.camera.right = 10;
        sun.shadow.camera.top = 12;
        sun.shadow.camera.bottom = -12;
        sun.shadow.camera.far = 40;
        this.scene.add(sun);
        const candle = new THREE.PointLight(0xffb45e, 22, 28, 1.8);
        candle.position.set(-5, 3.6, 5);
        this.scene.add(candle);

        const table = new THREE.Mesh(
            new THREE.PlaneGeometry(60, 60),
            new THREE.MeshStandardMaterial({ map: this.makeWoodTexture(), roughness: 0.9 })
        );
        table.rotation.x = -Math.PI / 2;
        table.position.y = -0.42;
        table.receiveShadow = true;
        this.scene.add(table);

        const boardW = BOARD_W * CELL + 0.9;
        const boardH = BOARD_H * CELL + 0.9;
        const base = new THREE.Mesh(
            new THREE.BoxGeometry(boardW, 0.42, boardH),
            new THREE.MeshStandardMaterial({ color: 0x4a2f1d, roughness: 0.75 })
        );
        base.position.y = -0.21;
        base.castShadow = true;
        base.receiveShadow = true;
        this.scene.add(base);

        this.boardTop = new THREE.Mesh(
            new THREE.PlaneGeometry(boardW - 0.5, boardH - 0.5),
            new THREE.MeshStandardMaterial({ map: this.makeBoardTexture(), roughness: 0.85 })
        );
        this.boardTop.rotation.x = -Math.PI / 2;
        this.boardTop.position.y = 0.015;
        this.boardTop.receiveShadow = true;
        this.scene.add(this.boardTop);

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
        canvas.width = 512;
        canvas.height = 1024;
        const ctx = canvas.getContext("2d");
        const cw = canvas.width / BOARD_W;
        const ch = canvas.height / BOARD_H;
        for (let y = 0; y < BOARD_H; y += 1) {
            for (let x = 0; x < BOARD_W; x += 1) {
                ctx.fillStyle = (x + y) % 2 === 0 ? "#e6cf9e" : "#cbb27e";
                ctx.fillRect(x * cw, y * ch, cw, ch);
            }
        }
        ctx.fillStyle = "rgba(160,120,60,0.10)";
        for (let i = 0; i < 700; i += 1) {
            ctx.fillRect((i * 61.7) % 512, (i * 97.3) % 1024, 2.2, 2.2);
        }
        ctx.strokeStyle = "#7a4a21";
        ctx.lineWidth = 7;
        ctx.strokeRect(4, 4, 504, 1016);
        ctx.lineWidth = 2;
        for (let x = 1; x < BOARD_W; x += 1) {
            ctx.beginPath(); ctx.moveTo(x * cw, 0); ctx.lineTo(x * cw, 1024); ctx.stroke();
        }
        for (let y = 1; y < BOARD_H; y += 1) {
            ctx.beginPath(); ctx.moveTo(0, y * ch); ctx.lineTo(512, y * ch); ctx.stroke();
        }
        ctx.strokeStyle = "rgba(122,74,33,0.65)";
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.moveTo(0, 512);
        ctx.lineTo(512, 512);
        ctx.stroke();
        const texture = new THREE.CanvasTexture(canvas);
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.anisotropy = 8;
        return texture;
    }

    labelTexture(value) {
        let texture = this.labelCache.get(value);
        if (texture) return texture;
        const THREE = this.THREE;
        const canvas = document.createElement("canvas");
        canvas.width = 128;
        canvas.height = 128;
        const ctx = canvas.getContext("2d");
        ctx.clearRect(0, 0, 128, 128);
        ctx.beginPath();
        ctx.arc(64, 64, 60, 0, Math.PI * 2);
        ctx.fillStyle = "#ecdcb2";
        ctx.fill();
        ctx.lineWidth = 5;
        ctx.strokeStyle = "#7a4a21";
        ctx.stroke();
        ctx.fillStyle = "#3a2314";
        ctx.font = "700 " + (value >= 100 ? 44 : value >= 10 ? 58 : 64) + "px Georgia, 'Times New Roman', serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(String(value), 64, 68);
        texture = new THREE.CanvasTexture(canvas);
        texture.colorSpace = THREE.SRGBColorSpace;
        this.labelCache.set(value, texture);
        return texture;
    }

    layerLabelTexture(shape, value) {
        const key = shape + ":" + value;
        let texture = this.layerLabelCache.get(key);
        if (texture) return texture;
        const THREE = this.THREE;
        const canvas = document.createElement("canvas");
        canvas.width = 160;
        canvas.height = 88;
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#ecdcb2";
        ctx.fillRect(2, 2, 156, 84);
        ctx.strokeStyle = "#7a4a21";
        ctx.lineWidth = 4;
        ctx.strokeRect(4, 4, 152, 80);
        ctx.fillStyle = "#8a6a3b";
        ctx.beginPath();
        if (shape === "round") {
            ctx.arc(34, 44, 15, 0, Math.PI * 2);
        } else if (shape === "square") {
            ctx.rect(20, 30, 28, 28);
        } else {
            ctx.moveTo(18, 58);
            ctx.lineTo(50, 58);
            ctx.lineTo(34, 28);
            ctx.closePath();
        }
        ctx.fill();
        ctx.fillStyle = "#3a2314";
        ctx.font = "700 44px Georgia, 'Times New Roman', serif";
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillText(String(value), 58, 47);
        texture = new THREE.CanvasTexture(canvas);
        texture.colorSpace = THREE.SRGBColorSpace;
        this.layerLabelCache.set(key, texture);
        return texture;
    }

    shapeGeometry(shape, scale) {
        const THREE = this.THREE;
        const key = shape + ":" + scale.toFixed(2);
        let geometry = this.geoCache.get(key);
        if (geometry) return geometry;
        if (shape === "round") {
            geometry = new THREE.CylinderGeometry(0.34 * scale, 0.37 * scale, 0.16, 26);
        } else if (shape === "square") {
            geometry = new THREE.BoxGeometry(0.56 * scale, 0.20, 0.56 * scale);
        } else {
            const tri = new THREE.Shape();
            tri.moveTo(-0.34 * scale, -0.26 * scale);
            tri.lineTo(0.34 * scale, -0.26 * scale);
            tri.lineTo(0, 0.30 * scale);
            tri.closePath();
            geometry = new THREE.ExtrudeGeometry(tri, { depth: 0.18, bevelEnabled: false });
            geometry.rotateX(-Math.PI / 2);
        }
        this.geoCache.set(key, geometry);
        return geometry;
    }

    buildPieceMeshes() {
        const THREE = this.THREE;
        if (this.pieceGroup) {
            this.scene.remove(this.pieceGroup);
        }
        this.pieceGroup = new THREE.Group();
        this.pieceMeshes = new Map();
        for (const piece of this.state.pieces) {
            const group = new THREE.Group();
            const material = new THREE.MeshStandardMaterial({ roughness: 0.55 });
            const trimMaterial = new THREE.MeshStandardMaterial({
                color: 0xb8860b, roughness: 0.3, metalness: 0.85
            });
            let topY = 0.2;
            if (piece.shape === "pyramid") {
                const parts = [...(piece.parts || [])].sort((a, b) => b.value - a.value);
                let y = 0;
                parts.forEach((part, index) => {
                    const scale = Math.max(0.45, 1.05 - index * 0.12);
                    const mesh = new THREE.Mesh(this.shapeGeometry(part.shape, scale), material);
                    mesh.position.y = y + 0.09;
                    mesh.castShadow = true;
                    mesh.receiveShadow = true;
                    mesh.userData.pieceId = piece.id;
                    group.add(mesh);
                    const frontZ = part.shape === "round" ? 0.37 * scale
                        : part.shape === "square" ? 0.30 * scale : 0.28 * scale;
                    const layerLabel = new THREE.Mesh(
                        new THREE.PlaneGeometry(0.44, 0.24),
                        new THREE.MeshBasicMaterial({ map: this.layerLabelTexture(part.shape, part.value), transparent: true })
                    );
                    layerLabel.rotation.x = -0.62;
                    layerLabel.position.set(0, y + 0.1, frontZ);
                    layerLabel.userData.pieceId = piece.id;
                    group.add(layerLabel);
                    y += 0.17;
                });
                const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.44, 0.48, 0.09, 28), trimMaterial);
                plate.position.y = y + 0.05;
                plate.castShadow = true;
                plate.userData.pieceId = piece.id;
                group.add(plate);
                topY = y + 0.12;
            } else {
                const mesh = new THREE.Mesh(this.shapeGeometry(piece.shape, 1), material);
                mesh.position.y = 0.1;
                mesh.castShadow = true;
                mesh.receiveShadow = true;
                mesh.userData.pieceId = piece.id;
                group.add(mesh);
                const base = new THREE.Mesh(this.shapeGeometry("round", 1.12), material);
                base.position.y = 0.03;
                base.scale.y = 0.5;
                base.castShadow = true;
                base.userData.pieceId = piece.id;
                group.add(base);
                topY = 0.22;
            }
            const labelSize = piece.shape === "triangle" ? 0.52 : piece.shape === "pyramid" ? 0.9 : 0.62;
            const labelY = piece.shape === "pyramid" ? topY + 0.01
                : piece.shape === "triangle" ? 0.31
                : piece.shape === "square" ? 0.23 : 0.21;
            const label = new THREE.Mesh(
                new THREE.PlaneGeometry(labelSize, labelSize),
                new THREE.MeshBasicMaterial({ map: this.labelTexture(piece.value), transparent: true })
            );
            label.rotation.x = -Math.PI / 2;
            label.position.y = labelY;
            label.userData.pieceId = piece.id;
            group.add(label);
            const { x, z } = cellWorld(piece.x, piece.y);
            group.position.set(x, 0.03, z);
            group.userData.bodyMaterial = material;
            group.userData.trimMaterial = trimMaterial;
            this.pieceGroup.add(group);
            this.pieceMeshes.set(piece.id, group);
        }
        this.scene.add(this.pieceGroup);
    }

    buildHighlights() {
        const THREE = this.THREE;
        const gold = new THREE.MeshStandardMaterial({
            color: 0xd8b25c, emissive: 0x8a6a1c, emissiveIntensity: 0.8, roughness: 0.4
        });
        const red = new THREE.MeshStandardMaterial({
            color: 0xc0392b, emissive: 0x7a1f16, emissiveIntensity: 0.9, roughness: 0.4
        });
        this.selectedRing = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.045, 10, 40), gold);
        this.selectedRing.rotation.x = Math.PI / 2;
        this.selectedRing.position.y = 0.07;
        this.selectedRing.visible = false;
        this.scene.add(this.selectedRing);
        this.destDots = [];
        for (let i = 0; i < 12; i += 1) {
            const dot = new THREE.Mesh(new THREE.SphereGeometry(0.11, 16, 12), gold);
            dot.visible = false;
            this.scene.add(dot);
            this.destDots.push(dot);
        }
        this.captureRings = [];
        for (let i = 0; i < 10; i += 1) {
            const ring = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.045, 10, 40), red);
            ring.rotation.x = Math.PI / 2;
            ring.position.y = 0.07;
            ring.visible = false;
            this.scene.add(ring);
            this.captureRings.push(ring);
        }
    }

    reset(variantId) {
        this.comToken += 1;
        this.variantId = variantId;
        this.selectedA = null;
        this.selectedB = null;
        this.state = createGame(this.variantId);
        this.buildPieceMeshes();
        this.syncPieces();
        this.syncHighlights();
        this.syncHUD(this.humanSide === 2
            ? "新しい対局を開始しました。相手が先手です。"
            : "新しい対局を開始しました。あなたの番です。");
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

    syncPieces() {
        const ivory = new this.THREE.Color(0xe8dcc0);
        const walnut = new this.THREE.Color(0x3d2413);
        for (const piece of this.state.pieces) {
            const group = this.pieceMeshes.get(piece.id);
            if (!group) continue;
            const { x, z } = cellWorld(piece.x, piece.y);
            group.position.set(x, 0.03, z);
            group.userData.bodyMaterial.color.copy(piece.owner === HUMAN ? ivory : walnut);
        }
    }

    currentRelevantActions() {
        const state = this.state;
        if (!state || state.winner || state.turn !== this.humanSide) return [];
        let actions = legalActions(state);
        if (this.selectedA !== null && this.selectedB === null) {
            actions = actions.filter((a) =>
                (a.kind === "move" && a.pieceId === this.selectedA) ||
                (a.kind === "capture" && a.pieceId === this.selectedA) ||
                (a.kind === "capture" && a.method === "ambuscade" && (a.pieceId === this.selectedA || a.partnerId === this.selectedA)));
            return actions;
        }
        if (this.selectedA !== null && this.selectedB !== null) {
            return actions.filter((a) =>
                a.kind === "capture" && a.method === "ambuscade" &&
                ((a.pieceId === this.selectedA && a.partnerId === this.selectedB) ||
                    (a.pieceId === this.selectedB && a.partnerId === this.selectedA)));
        }
        return [];
    }

    syncHighlights() {
        for (const dot of this.destDots) dot.visible = false;
        for (const ring of this.captureRings) ring.visible = false;
        this.selectedRing.visible = false;
        const state = this.state;
        if (!state || state.winner || state.turn !== this.humanSide || this.selectedA === null) return;
        const selectedPiece = pieceById(state, this.selectedA);
        if (!selectedPiece) return;
        const selPos = cellWorld(selectedPiece.x, selectedPiece.y);
        this.selectedRing.position.set(selPos.x, 0.07, selPos.z);
        this.selectedRing.visible = true;
        const actions = this.currentRelevantActions();
        let dotIndex = 0;
        let ringIndex = 0;
        const seenDest = new Set();
        const seenVictim = new Set();
        for (const action of actions) {
            if (action.kind === "move") {
                const key = action.to.x + "," + action.to.y;
                if (seenDest.has(key)) continue;
                seenDest.add(key);
                if (dotIndex >= this.destDots.length) continue;
                const pos = cellWorld(action.to.x, action.to.y);
                const dot = this.destDots[dotIndex];
                dotIndex += 1;
                dot.position.set(pos.x, 0.3, pos.z);
                dot.visible = true;
            } else if (action.kind === "capture") {
                if (seenVictim.has(action.targetId)) continue;
                seenVictim.add(action.targetId);
                if (ringIndex >= this.captureRings.length) continue;
                const victim = pieceById(state, action.targetId);
                if (!victim) continue;
                const pos = cellWorld(victim.x, victim.y);
                const ring = this.captureRings[ringIndex];
                ringIndex += 1;
                ring.position.set(pos.x, 0.07, pos.z);
                ring.visible = true;
            }
        }
        if (this.selectedB === null) {
            for (const action of actions) {
                if (action.kind !== "capture" || action.method !== "ambuscade") continue;
                const partnerId = action.pieceId === this.selectedA ? action.partnerId : action.pieceId;
                if (partnerId === null || partnerId === undefined) continue;
                const partner = pieceById(state, partnerId);
                if (!partner) continue;
                if (ringIndex >= this.captureRings.length) break;
                const pos = cellWorld(partner.x, partner.y);
                const ring = this.captureRings[ringIndex];
                ringIndex += 1;
                ring.position.set(pos.x, 0.07, pos.z);
                ring.visible = true;
            }
        }
    }

    syncHUD(message) {
        const ui = this.ui;
        const state = this.state;
        if (!state) return;
        const mine = state.pieces.filter((p) => p.owner === this.humanSide).length;
        const theirs = state.pieces.filter((p) => p.owner !== this.humanSide).length;
        const turnLabel = state.winner
            ? (state.winner === this.humanSide ? "あなたの勝利です" : "相手の勝利です")
            : (state.turn === this.humanSide ? "あなたの番です" : "相手の番です");
        setText(ui.statusText,
            "駒数 あなた " + mine + " / 相手 " + theirs +
            "｜捕獲 あなた " + state.captures[0] + "（値" + state.capturedValue[0] + "） / 相手 " + state.captures[1] + "（値" + state.capturedValue[1] + "）" +
            "｜" + turnLabel);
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
        this.cam.azimuth = clamp(this.cam.azimuth - dx * 0.004, -0.85, 0.85);
        this.cam.elevation = clamp(this.cam.elevation + dy * 0.003, 0.42, 1.3);
        this.applyCamera();
    }

    handlePointerUp(event) {
        const wasDrag = this.dragMoved;
        this.dragging = false;
        this.dragMoved = false;
        if (wasDrag || !this.THREE) return;
        const pick = this.pickCell(event);
        if (pick) this.handleCellPick(pick);
    }

    handleWheel(event) {
        event.preventDefault();
        const factor = 1 + clamp(event.deltaY, -120, 120) * 0.0009;
        this.cam.distance = clamp(this.cam.distance * factor, 10, 24);
        this.applyCamera();
    }

    pickCell(event) {
        const THREE = this.THREE;
        const rect = this.renderer.domElement.getBoundingClientRect();
        const nx = ((event.clientX - rect.left) / rect.width) * 2 - 1;
        const ny = -((event.clientY - rect.top) / rect.height) * 2 + 1;
        this.raycaster.setFromCamera(new THREE.Vector2(nx, ny), this.camera);
        const meshes = [];
        for (const group of this.pieceMeshes.values()) {
            group.traverse((child) => meshes.push(child));
        }
        const pieceHits = this.raycaster.intersectObjects(meshes, false);
        if (pieceHits.length > 0 && pieceHits[0].object.userData.pieceId !== undefined) {
            const piece = pieceById(this.state, pieceHits[0].object.userData.pieceId);
            if (piece) return { x: piece.x, y: piece.y, pieceId: piece.id };
        }
        const planeHits = this.raycaster.intersectObject(this.boardTop, false);
        if (planeHits.length === 0) return null;
        const point = planeHits[0].point;
        const gx = Math.round(point.x / CELL + (BOARD_W - 1) / 2);
        const gy = Math.round((BOARD_H - 1) / 2 - point.z / CELL);
        if (gx < 0 || gx >= BOARD_W || gy < 0 || gy >= BOARD_H) return null;
        const occupant = this.state.pieces.find((p) => p.x === gx && p.y === gy);
        return { x: gx, y: gy, pieceId: occupant ? occupant.id : null };
    }

    handleCellPick(pick) {
        const state = this.state;
        if (!state || state.winner || state.turn !== this.humanSide) return;
        this.ensureAudio();
        const actions = legalActions(state);
        const clickedPiece = pick.pieceId !== null ? pieceById(state, pick.pieceId) : null;

        if (this.selectedB !== null) {
            const ambuscade = actions.find((a) =>
                a.kind === "capture" && a.method === "ambuscade" &&
                a.targetId === pick.pieceId &&
                ((a.pieceId === this.selectedA && a.partnerId === this.selectedB) ||
                    (a.pieceId === this.selectedB && a.partnerId === this.selectedA)));
            if (ambuscade) {
                this.commitAction(ambuscade);
                return;
            }
            this.selectedA = null;
            this.selectedB = null;
            this.syncHighlights();
            if (clickedPiece && clickedPiece.owner === this.humanSide) this.selectPiece(clickedPiece.id);
            return;
        }

        if (clickedPiece && clickedPiece.owner === this.humanSide) {
            if (this.selectedA !== null && clickedPiece.id !== this.selectedA) {
                const partnerAction = actions.find((a) =>
                    a.kind === "capture" && a.method === "ambuscade" &&
                    ((a.pieceId === this.selectedA && a.partnerId === clickedPiece.id) ||
                        (a.pieceId === clickedPiece.id && a.partnerId === this.selectedA)));
                if (partnerAction) {
                    this.selectedB = clickedPiece.id;
                    this.syncHighlights();
                    this.playTone(620, 0.06, 0.08);
                    this.setMessage("獲る相手の駒（赤い輪）をクリックしてください。");
                    return;
                }
            }
            this.selectPiece(clickedPiece.id);
            return;
        }

        if (this.selectedA !== null) {
            const move = actions.find((a) =>
                a.kind === "move" && a.pieceId === this.selectedA && a.to.x === pick.x && a.to.y === pick.y);
            if (move) {
                this.commitAction(move);
                return;
            }
            const capture = actions.find((a) =>
                a.kind === "capture" && a.pieceId === this.selectedA && a.targetId === pick.pieceId);
            if (capture) {
                this.commitAction(capture);
                return;
            }
            this.setMessage(clickedPiece
                ? "その駒は獲れません（数と位置の関係を確認してください）。"
                : "そのマスへは移動できません。");
            this.playTone(200, 0.08, 0.08);
            return;
        }
        this.setMessage("自分の駒をクリックして選んでください。");
    }

    selectPiece(pieceId) {
        this.selectedA = pieceId;
        this.selectedB = null;
        this.syncHighlights();
        this.playTone(540, 0.06, 0.08);
        const piece = pieceById(this.state, pieceId);
        if (piece && piece.shape === "pyramid") {
            const shapeJa = { round: "丸", triangle: "三角", square: "四角" };
            const desc = [...piece.parts].sort((a, b) => b.value - a.value)
                .map((part) => shapeJa[part.shape] + part.value).join("＋");
            this.setMessage("ピラミッド" + piece.value + "（" + desc + "）を選択。金の点＝移動先、赤い輪＝獲れる相手です。");
        } else if (piece) {
            this.setMessage("駒 " + piece.value + " を選択。金の点＝移動先、赤い輪＝獲れる相手です。");
        }
    }

    commitAction(action) {
        const before = this.state;
        this.state = applyAction(before, action);
        this.selectedA = null;
        this.selectedB = null;
        this.syncPieces();
        this.syncHighlights();
        if (action.kind === "capture") this.playTone(170, 0.18, 0.16);
        else this.playTone(420, 0.07, 0.1);
        if (this.state.winner) {
            this.finishGame();
            return;
        }
        let message = null;
        if (action.kind === "capture") {
            message = METHOD_LABELS[action.method] + "で獲りました！獲った駒はあなたの駒になります。";
        }
        if (this.state.lastAction && this.state.lastAction.kind === "capture" && this.state.lastAction.method === "siege") {
            message = (message ? message + " " : "") + "包囲（囲み）でも1個獲りました。";
        }
        this.syncHUD(message);
        if (this.state.turn !== this.humanSide) void this.runCom(this.comToken);
    }

    finishGame() {
        this.syncHighlights();
        if (this.state.winner === -1) {
            this.playTone(392, 0.16, 0.1);
            this.syncHUD("引き分けです（千日手または手数制限）。");
        } else if (this.state.winner === this.humanSide) {
            this.playTone(659, 0.12, 0.12);
            this.playTone(880, 0.2, 0.12);
            this.syncHUD("勝利！数の調和を制しました。");
        } else {
            this.playTone(220, 0.25, 0.12);
            this.syncHUD("敗北…布石と捕獲の関係を見直して再戦しましょう。");
        }
    }

    async runCom(token) {
        await pacer(550);
        while (!this.destroyed && token === this.comToken && this.state && !this.state.winner && this.state.turn !== this.humanSide) {
            this.setMessage("相手が考え中…");
            const action = chooseAiMove(this.state, this.difficultyId, this.rng);
            if (!action) break;
            this.state = applyAction(this.state, action);
            this.selectedA = null;
            this.selectedB = null;
            this.syncPieces();
            this.syncHighlights();
            if (action.kind === "capture") this.playTone(160, 0.18, 0.14);
            else this.playTone(330, 0.07, 0.08);
            if (this.state.winner) {
                this.finishGame();
                return;
            }
            let message = "あなたの番です。";
            if (action.kind === "capture") {
                message = "相手が" + (METHOD_LABELS[action.method] || "捕獲") + "で1個獲りました。";
            }
            this.syncHUD(message);
            await pacer(300);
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

function bindRithmomachiaEvents(game) {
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
    const game = new RithmomachiaGame(ui.container, ui);
    bindRithmomachiaEvents(game);
    game.init().catch((error) => {
        console.error(error);
        if (ui.gameMessage) ui.gameMessage.textContent = "3D描画の初期化に失敗しました: " + error.message;
    });
}