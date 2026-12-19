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
const TYPE_DESCRIPTIONS = {
    king: "全方向1マス（初手のみ2マス跳躍可）",
    anqa: "斜め1歩のあと縦横へ滑走",
    unicorn: "ナイト跳びのあと斜めへ滑走",
    lion: "縦横3マスまたは(3,1)へ跳躍",
    giraffe: "(3,2)へ長距離跳躍",
    cockatrice: "斜めへ何マスでも滑走",
    rook: "縦横へ何マスでも滑走",
    pawn: "前進1歩・斜め前へ獲り（最終段で昇格）"
};
const DEFAULT_PIECE_INFO = "盤上の駒にカーソルを合わせるかクリックすると、駒の名前と動きが表示されます。";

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
    pawn: [[0, 0], [0.26, 0], [0.27, 0.06], [0.18, 0.12], [0.19, 0.2], [0.11, 0.28], [0.12, 0.36], [0.0, 0.36]],
    rook: [[0, 0], [0.3, 0], [0.31, 0.08], [0.24, 0.17], [0.25, 0.52], [0.29, 0.6], [0.29, 0.68], [0.0, 0.68]],
    cockatrice: [[0, 0], [0.29, 0], [0.3, 0.08], [0.22, 0.16], [0.25, 0.38], [0.19, 0.52], [0.14, 0.58], [0.0, 0.58]],
    giraffe: [[0, 0], [0.27, 0], [0.28, 0.07], [0.2, 0.15], [0.21, 0.34], [0.15, 0.44], [0.11, 0.46], [0.0, 0.46]],
    lion: [[0, 0], [0.31, 0], [0.32, 0.08], [0.24, 0.17], [0.27, 0.38], [0.22, 0.54], [0.17, 0.62], [0.0, 0.62]],
    unicorn: [[0, 0], [0.29, 0], [0.3, 0.08], [0.22, 0.15], [0.24, 0.34], [0.19, 0.46], [0.14, 0.5], [0.0, 0.5]],
    anqa: [[0, 0], [0.29, 0], [0.3, 0.08], [0.22, 0.16], [0.25, 0.4], [0.2, 0.6], [0.14, 0.72], [0.0, 0.72]],
    king: [[0, 0], [0.33, 0], [0.34, 0.09], [0.26, 0.19], [0.29, 0.5], [0.23, 0.76], [0.21, 0.94], [0.19, 0.98], [0.0, 0.98]]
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
        this.goldMaterial = null;
        this.crimsonMaterial = null;
        this.pieceGroup = null;
        this.selected = null;
        this.hoveredCell = null;
        this.destDots = [];
        this.captureDots = [];
        this.selectedRing = null;
        this.checkRing = null;
        this.boardTop = null;
        this.diceMesh = null;
        this.diceAnim = null;
        this.cam = { azimuth: 0, elevation: 0.8, distance: 15.8 };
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
        const rim = new THREE.DirectionalLight(0xffdfba, 0.85);
        rim.position.set(-6, 9, -8);
        this.scene.add(rim);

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

        this.materials[1] = new THREE.MeshStandardMaterial({ color: 0xf0e4c8, roughness: 0.45, metalness: 0.05 });
        this.materials[2] = new THREE.MeshStandardMaterial({ color: 0x4b2d1b, roughness: 0.42, metalness: 0.1 });
        this.goldMaterial = new THREE.MeshStandardMaterial({
            color: 0xd4a438, roughness: 0.28, metalness: 0.78
        });
        this.crimsonMaterial = new THREE.MeshStandardMaterial({
            color: 0xb03024, roughness: 0.42, metalness: 0.15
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

    baseAzimuth() {
        return this.humanSide === 2 ? Math.PI : 0;
    }

    cachedGeo(key, factory) {
        let geometry = this.geometryCache.get(key);
        if (geometry) return geometry;
        geometry = factory(this.THREE);
        this.geometryCache.set(key, geometry);
        return geometry;
    }

    geometryFor(type) {
        return this.cachedGeo("lathe:" + type, (THREE) => {
            const points = PROFILES[type].map(([x, y]) => new THREE.Vector2(x, y));
            return new THREE.LatheGeometry(points, 24);
        });
    }

    addPart(parent, key, factory, material, x, y, z, rx = 0, ry = 0, rz = 0) {
        const mesh = new this.THREE.Mesh(this.cachedGeo(key, factory), material);
        mesh.position.set(x, y, z);
        if (rx || ry || rz) mesh.rotation.set(rx, ry, rz);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        parent.add(mesh);
        return mesh;
    }

    makePieceMesh(type, player) {
        const THREE = this.THREE;
        const group = new THREE.Group();
        const mat = this.materials[player];
        const gold = this.goldMaterial;
        const crimson = this.crimsonMaterial;
        const body = new THREE.Mesh(this.geometryFor(type), mat);
        body.castShadow = true;
        body.receiveShadow = true;
        group.add(body);

        const baseRadius = type === "pawn" ? 0.245 : type === "king" ? 0.315 : type === "lion" ? 0.295 : type === "rook" ? 0.285 : type === "giraffe" ? 0.26 : 0.278;
        this.addPart(
            group,
            "trim:" + baseRadius,
            (T) => new T.TorusGeometry(baseRadius, 0.022, 8, 24),
            gold,
            0, 0.06, 0, Math.PI / 2, 0, 0
        );

        if (type === "pawn") {
            this.addPart(group, "pawn:neck", (T) => new T.TorusGeometry(0.11, 0.018, 8, 18), gold, 0, 0.33, 0, Math.PI / 2);
            this.addPart(group, "pawn:head", (T) => new T.SphereGeometry(0.145, 16, 12), mat, 0, 0.44, 0);
        } else if (type === "rook") {
            this.addPart(group, "rook:collar", (T) => new T.TorusGeometry(0.285, 0.022, 8, 22), gold, 0, 0.63, 0, Math.PI / 2);
            for (let i = 0; i < 4; i += 1) {
                const angle = (i / 4) * Math.PI * 2 + Math.PI / 4;
                this.addPart(
                    group,
                    "rook:tooth",
                    (T) => new T.BoxGeometry(0.15, 0.14, 0.15),
                    mat,
                    Math.cos(angle) * 0.215, 0.74, Math.sin(angle) * 0.215,
                    0, -angle, 0
                );
            }
        } else if (type === "king") {
            this.addPart(group, "king:crown", (T) => new T.CylinderGeometry(0.25, 0.19, 0.14, 16), gold, 0, 1.03, 0);
            for (let i = 0; i < 6; i += 1) {
                const angle = (i / 6) * Math.PI * 2;
                this.addPart(
                    group,
                    "king:tip",
                    (T) => new T.SphereGeometry(0.042, 10, 8),
                    gold,
                    Math.cos(angle) * 0.23, 1.11, Math.sin(angle) * 0.23
                );
            }
            this.addPart(group, "king:crossV", (T) => new T.BoxGeometry(0.08, 0.34, 0.08), gold, 0, 1.26, 0);
            this.addPart(group, "king:crossH", (T) => new T.BoxGeometry(0.26, 0.08, 0.08), gold, 0, 1.31, 0);
        } else if (type === "anqa") {
            for (const side of [-1, 1]) {
                const wing = new THREE.Group();
                wing.position.set(side * 0.14, 0.52, 0.03);
                wing.rotation.z = side * 0.42;
                wing.rotation.y = side * 0.2;
                this.addPart(wing, "anqa:wingPanel", (T) => new T.BoxGeometry(0.36, 0.2, 0.055), mat, side * 0.14, 0.08, 0);
                this.addPart(wing, "anqa:wingOuter", (T) => new T.BoxGeometry(0.2, 0.14, 0.048), mat, side * 0.25, 0.16, 0.01, 0, 0, side * 0.22);
                this.addPart(wing, "anqa:wingEdge", (T) => new T.BoxGeometry(0.4, 0.052, 0.068), gold, side * 0.16, 0.18, 0, 0, 0, side * 0.12);
                group.add(wing);
            }
            this.addPart(group, "anqa:head", (T) => new T.SphereGeometry(0.13, 14, 12), mat, 0, 0.84, -0.05);
            this.addPart(group, "anqa:beak", (T) => new T.ConeGeometry(0.055, 0.22, 8), gold, 0, 0.83, -0.2, -Math.PI / 2 - 0.18, 0, 0);
            this.addPart(group, "anqa:crest", (T) => new T.ConeGeometry(0.048, 0.18, 8), gold, 0, 0.99, 0.02, 0.45, 0, 0);
        } else if (type === "unicorn") {
            const sculpt = new THREE.Group();
            sculpt.rotation.y = 0.55;
            this.addPart(sculpt, "uni:collar", (T) => new T.TorusGeometry(0.145, 0.02, 8, 18), gold, 0, 0.48, 0, Math.PI / 2);
            this.addPart(sculpt, "uni:neck", (T) => new T.BoxGeometry(0.17, 0.4, 0.23), mat, 0, 0.66, -0.02, -0.12, 0, 0);
            this.addPart(sculpt, "uni:snout", (T) => new T.BoxGeometry(0.14, 0.15, 0.3), mat, 0, 0.84, -0.14, 0.25, 0, 0);
            this.addPart(sculpt, "uni:mane", (T) => new T.BoxGeometry(0.06, 0.34, 0.085), gold, 0, 0.72, 0.11, -0.12, 0, 0);
            for (const side of [-1, 1]) {
                this.addPart(sculpt, "uni:ear", (T) => new T.ConeGeometry(0.036, 0.12, 6), mat, side * 0.055, 0.96, -0.04, 0.12, 0, -side * 0.12);
            }
            this.addPart(sculpt, "uni:horn", (T) => new T.ConeGeometry(0.068, 0.56, 12), gold, 0, 1.09, -0.2, -0.52, 0, 0);
            group.add(sculpt);
        } else if (type === "lion") {
            const mane = new THREE.Group();
            mane.position.set(0, 0.78, -0.01);
            mane.rotation.x = -0.22;
            this.addPart(mane, "lion:maneRing", (T) => new T.TorusGeometry(0.23, 0.055, 10, 20), gold, 0, 0, 0);
            for (let i = 0; i < 10; i += 1) {
                const angle = (i / 10) * Math.PI * 2;
                this.addPart(
                    mane,
                    "lion:spike",
                    (T) => new T.ConeGeometry(0.062, 0.16, 6),
                    gold,
                    Math.cos(angle) * 0.265, Math.sin(angle) * 0.265, 0,
                    0, 0, angle - Math.PI / 2
                );
            }
            group.add(mane);
            this.addPart(group, "lion:head", (T) => new T.SphereGeometry(0.16, 16, 12), mat, 0, 0.78, -0.04);
            this.addPart(group, "lion:snout", (T) => new T.BoxGeometry(0.13, 0.1, 0.12), mat, 0, 0.74, -0.18);
            for (const side of [-1, 1]) {
                this.addPart(group, "lion:ear", (T) => new T.ConeGeometry(0.046, 0.1, 6), mat, side * 0.11, 0.94, -0.02, 0, 0, -side * 0.25);
            }
        } else if (type === "giraffe") {
            const sculpt = new THREE.Group();
            sculpt.rotation.y = 0.55;
            this.addPart(sculpt, "gir:collar", (T) => new T.TorusGeometry(0.125, 0.022, 8, 16), gold, 0, 0.45, 0, Math.PI / 2);
            this.addPart(sculpt, "gir:neck", (T) => new T.CylinderGeometry(0.075, 0.12, 0.76, 14), mat, 0, 0.82, -0.04, -0.12, 0, 0);
            this.addPart(sculpt, "gir:band1", (T) => new T.TorusGeometry(0.105, 0.02, 8, 16), gold, 0, 0.68, -0.025, Math.PI / 2 - 0.12, 0, 0);
            this.addPart(sculpt, "gir:band2", (T) => new T.TorusGeometry(0.09, 0.018, 8, 16), gold, 0, 0.92, -0.055, Math.PI / 2 - 0.12, 0, 0);
            this.addPart(sculpt, "gir:head", (T) => new T.BoxGeometry(0.11, 0.11, 0.24), mat, 0, 1.18, -0.15, 0.12, 0, 0);
            for (const side of [-1, 1]) {
                this.addPart(sculpt, "gir:stalk", (T) => new T.CylinderGeometry(0.02, 0.02, 0.14, 8), gold, side * 0.046, 1.29, -0.09, 0.1, 0, -side * 0.22);
                this.addPart(sculpt, "gir:knob", (T) => new T.SphereGeometry(0.042, 10, 8), gold, side * 0.062, 1.36, -0.08);
            }
            group.add(sculpt);
        } else if (type === "cockatrice") {
            const sculpt = new THREE.Group();
            sculpt.rotation.y = -0.55;
            this.addPart(sculpt, "cock:neck", (T) => new T.CylinderGeometry(0.095, 0.135, 0.24, 12), mat, 0, 0.64, -0.03, 0.18, 0, 0);
            this.addPart(sculpt, "cock:head", (T) => new T.SphereGeometry(0.14, 14, 12), mat, 0, 0.74, -0.06);
            this.addPart(sculpt, "cock:comb1", (T) => new T.SphereGeometry(0.062, 10, 8), crimson, 0, 0.9, -0.12);
            this.addPart(sculpt, "cock:comb2", (T) => new T.SphereGeometry(0.072, 10, 8), crimson, 0, 0.95, -0.03);
            this.addPart(sculpt, "cock:comb3", (T) => new T.SphereGeometry(0.06, 10, 8), crimson, 0, 0.91, 0.06);
            this.addPart(sculpt, "cock:wattle", (T) => new T.SphereGeometry(0.045, 8, 8), crimson, 0, 0.66, -0.16);
            this.addPart(sculpt, "cock:beak", (T) => new T.ConeGeometry(0.05, 0.2, 8), gold, 0, 0.73, -0.22, -Math.PI / 2 - 0.1, 0, 0);
            this.addPart(sculpt, "cock:tail", (T) => new T.TorusGeometry(0.14, 0.04, 8, 16, Math.PI * 1.35), gold, 0, 0.52, 0.2, 0, Math.PI / 2, -0.6);
            this.addPart(sculpt, "cock:tailTip", (T) => new T.ConeGeometry(0.048, 0.14, 8), gold, 0, 0.62, 0.3, -0.9, 0, 0);
            group.add(sculpt);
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
        for (let i = 0; i < 64; i += 1) {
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
        this.hoveredCell = null;
        this.busy = false;
        this.diceAnim = null;
        this.state = createGame(this.variantId);
        if (!this.THREE || !this.scene || !this.camera) return;
        if (this.diceMesh) this.diceMesh.position.y = 0.62;
        this.cam.azimuth = this.baseAzimuth();
        this.applyCamera();
        this.syncPieces();
        this.syncHighlights();
        this.syncPieceInfo(null);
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
            if (piece.player === 2) mesh.rotation.y = Math.PI;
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

    syncPieceInfo(piece) {
        const active = piece || (this.selected !== null && this.state ? this.state.board[this.selected] : null);
        if (this.ui.pieceInfo) {
            if (active) {
                const sideLabel = active.player === 1 ? "先手（白）" : "後手（黒）";
                setText(this.ui.pieceInfo, sideLabel + "「" + TYPE_LABELS[active.type] + "」：" + TYPE_DESCRIPTIONS[active.type]);
            } else {
                setText(this.ui.pieceInfo, DEFAULT_PIECE_INFO);
            }
        }
        if (this.ui.pieceLegend) {
            const activeType = active ? active.type : "";
            const items = this.ui.pieceLegend.querySelectorAll("[data-piece]");
            for (const item of items) {
                item.classList.toggle("is-active", item.dataset.piece === activeType);
            }
        }
    }

    handleHover(event) {
        if (!this.THREE || !this.state) return;
        const index = this.pickCell(event);
        if (index === this.hoveredCell) return;
        this.hoveredCell = index;
        const piece = index !== null ? this.state.board[index] : null;
        this.syncPieceInfo(piece);
    }

    handlePointerLeave() {
        if (this.hoveredCell === null) return;
        this.hoveredCell = null;
        this.syncPieceInfo(null);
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
        if (!this.dragging) {
            this.handleHover(event);
            return;
        }
        const dx = event.clientX - this.lastX;
        const dy = event.clientY - this.lastY;
        this.lastX = event.clientX;
        this.lastY = event.clientY;
        if (Math.abs(dx) + Math.abs(dy) > 2) this.dragMoved = true;
        if (!this.dragMoved) return;
        const base = this.baseAzimuth();
        this.cam.azimuth = clamp(this.cam.azimuth - dx * 0.004, base - 0.95, base + 0.95);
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
            this.syncPieceInfo(piece);
            if (this.selected !== null) {
                this.playTone(540, 0.06, 0.08);
                this.setMessage("「" + TYPE_LABELS[piece.type] + "」を選択：" + TYPE_DESCRIPTIONS[piece.type]);
            } else {
                this.setMessage("「" + TYPE_LABELS[piece.type] + "」は今動かせません。");
            }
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
        if (piece) {
            this.syncPieceInfo(piece);
            this.setMessage("相手の「" + TYPE_LABELS[piece.type] + "」：" + TYPE_DESCRIPTIONS[piece.type]);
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
        this.syncPieceInfo(null);
        if (captured) this.playTone(170, 0.18, 0.16);
        else this.playTone(420, 0.07, 0.1);
        if (this.state.winner) {
            this.finishGame();
            return;
        }
        this.syncHUD(captured ? "獲りました！" : null);
        if (this.state.turn !== this.humanSide) {
            this.comToken += 1;
            void this.runCom(this.comToken);
        }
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
            const token = this.comToken;
            this.busy = true;
            this.updateControls();
            this.syncHUD("サイコロは「" + label + "」。動かせないので番を終えます…");
            await pacer(800);
            if (this.destroyed || token !== this.comToken) return;
            this.state = passDiceTurn(this.state);
            this.busy = false;
            this.syncPieces();
            this.syncHighlights();
            if (this.state.winner) {
                this.finishGame();
                return;
            }
            this.syncHUD("相手の番です。");
            this.comToken += 1;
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
            if (this.state.turn !== this.humanSide) await pacer(250);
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
    listen(game.container, "pointerleave", () => game.handlePointerLeave());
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
    statusText: document.getElementById("statusText"),
    pieceInfo: document.getElementById("pieceInfo"),
    pieceLegend: document.getElementById("pieceLegend")
};

if (ui.container) {
    const game = new GrandeAcedrexGame(ui.container, ui);
    bindGrandeEvents(game);
    game.init().catch((error) => {
        console.error(error);
        if (ui.gameMessage) ui.gameMessage.textContent = "3D描画の初期化に失敗しました: " + error.message;
    });
}