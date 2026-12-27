// Mancala app: carved African hardwood board with painted counter-clockwise flow
// arrows, 12 circular pits, 2 end stores with dynamic owner badges, step-by-step
// sowing animation, capture highlights, and MoveGuide3D hover previews.

import { loadThree } from "./medieval-three.mjs";
import { createRng } from "./medieval-util.mjs";
import { MoveGuide3D } from "./ancient-guide.mjs";
import {
    applyMove,
    chooseAiMove,
    createGame,
    legalMoves,
    P1_STORE,
    P2_STORE,
    pitsOf,
    previewMove
} from "./mancala-core.mjs";

function pitWorld(idx) {
    if (idx === P1_STORE) return { x: 4.55, z: 0 };
    if (idx === P2_STORE) return { x: -4.55, z: 0 };
    if (idx >= 0 && idx <= 5) return { x: -3.25 + idx * 1.3, z: 1.05 };
    // P2 pits 7..12 run right->left along the top row
    return { x: 3.25 - (idx - 7) * 1.3, z: -1.05 };
}

function pacer(ms) { return new Promise((r) => setTimeout(r, ms)); }
function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }
function setText(el, text) { if (el && text && el.textContent !== text) el.textContent = text; }

const SEED_COLORS = [0xe8d5a8, 0xc75c3e, 0x3b8c8e, 0xd9a843, 0x5c6ea3, 0x7b9c54];

export class MancalaGame {
    constructor(container, ui) {
        if (!container) throw new TypeError("MancalaGame requires a scene container");
        this.container = container;
        this.ui = ui || {};
        this.THREE = null;
        this.renderer = null;
        this.scene = null;
        this.camera = null;
        this.raycaster = null;
        this.state = null;
        this.variantId = (ui.variantSelect && ui.variantSelect.value) || "kalah";
        this.difficultyId = (ui.difficultySelect && ui.difficultySelect.value) || "medium";
        this.humanSide = ui.sideSelect && ui.sideSelect.value === "second" ? 2 : 1;
        this.rng = createRng(121212);
        this.pitTargets = [];
        this.pitRims = [];
        this.ownRimMat = null;
        this.oppRimMat = null;
        this.seedGroup = null;
        this.labelSprites = [];
        this.sowRing = null;
        this.captureRings = [];
        this.hoverStepDots = [];
        this.guide = null;
        this.hoveredPit = null;
        this.basePrompt = "";
        this.busy = false;
        this.cam = { azimuth: 0, baseAzimuth: 0, elevation: 0.94, distance: 12.6 };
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
        this.buildScene();
        this.reset(this.variantId);
        this.startLoop();
    }

    makeWoodTexture() {
        const THREE = this.THREE;
        const c = document.createElement("canvas");
        c.width = 512; c.height = 512;
        const ctx = c.getContext("2d");
        ctx.fillStyle = "#3a2517"; ctx.fillRect(0, 0, 512, 512);
        for (let p = 0; p < 4; p += 1) {
            ctx.fillStyle = p % 2 === 0 ? "#462e1c" : "#332013";
            ctx.fillRect(0, p * 128, 512, 128);
            ctx.strokeStyle = "rgba(18,10,4,0.78)"; ctx.lineWidth = 3;
            ctx.beginPath(); ctx.moveTo(0, p * 128); ctx.lineTo(512, p * 128); ctx.stroke();
        }
        const tex = new THREE.CanvasTexture(c);
        tex.wrapS = THREE.RepeatWrapping; tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(3, 3); tex.colorSpace = THREE.SRGBColorSpace;
        return tex;
    }

    makeBoardTexture() {
        const THREE = this.THREE;
        const W = 1024;
        const H = 512;
        const c = document.createElement("canvas");
        c.width = W;
        c.height = H;
        const ctx = c.getContext("2d");

        // Coordinate map matching BoxGeometry(10.8, 0.52, 3.65) top (+Y) face
        const px = (x) => ((x + 5.4) / 10.8) * W;
        const py = (z) => ((z + 1.825) / 3.65) * H;

        // Warm carved hardwood base + subtle horizontal grain
        const grad = ctx.createLinearGradient(0, 0, 0, H);
        grad.addColorStop(0, "#754723");
        grad.addColorStop(0.5, "#683d1d");
        grad.addColorStop(1, "#754723");
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, W, H);
        for (let y = 0; y < H; y += 6) {
            ctx.fillStyle = y % 12 === 0 ? "rgba(32,16,6,0.16)" : "rgba(255,212,150,0.05)";
            ctx.fillRect(0, y, W, 3);
        }

        // Subtle inlaid gold perimeter border
        ctx.strokeStyle = "rgba(230,190,92,0.55)";
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.roundRect(14, 14, W - 28, H - 28, 28);
        ctx.stroke();

        // Decorative center divider line between the two rows
        ctx.strokeStyle = "rgba(230,190,92,0.38)";
        ctx.lineWidth = 3;
        ctx.setLineDash([12, 10]);
        ctx.beginPath();
        ctx.moveTo(px(-3.65), py(0));
        ctx.lineTo(px(3.65), py(0));
        ctx.stroke();
        ctx.setLineDash([]);

        // Helper for bold carved golden arrows/chevrons
        const drawArrowHead = (x, y, angle, size) => {
            ctx.save();
            ctx.translate(x, y);
            ctx.rotate(angle);
            ctx.beginPath();
            ctx.moveTo(size, 0);
            ctx.lineTo(-size * 0.72, -size * 0.62);
            ctx.lineTo(-size * 0.35, 0);
            ctx.lineTo(-size * 0.72, size * 0.62);
            ctx.closePath();
            ctx.fill();
            ctx.restore();
        };

        // Draw 180-degree rotationally symmetric CCW flow arrows so both 先手 and 後攻 match
        const drawHalfFlow = () => {
            ctx.save();
            ctx.strokeStyle = "rgba(246,214,122,0.88)";
            ctx.fillStyle = "rgba(246,214,122,0.94)";
            ctx.shadowColor = "rgba(28,16,6,0.75)";
            ctx.shadowBlur = 4;

            // Long horizontal lane arrow along center-bottom (+Z) pointing right (+X)
            ctx.lineWidth = 5;
            ctx.beginPath();
            ctx.moveTo(px(-3.35), py(0.28));
            ctx.lineTo(px(3.25), py(0.28));
            ctx.stroke();
            for (const ax of [-2.2, -0.7, 0.8, 2.3, 3.35]) {
                drawArrowHead(px(ax), py(0.28), 0, 12);
            }

            // Small chevrons right between consecutive bottom pits (0->1->2->3->4->5)
            for (let i = 0; i < 5; i += 1) {
                const mx = -2.6 + i * 1.3;
                drawArrowHead(px(mx), py(1.05), 0, 10);
            }

            // Curved turn from pit 5 (+3.25, +1.05) around right end (+4.55) up to pit 7 (+3.25, -1.05)
            ctx.lineWidth = 5;
            ctx.beginPath();
            ctx.moveTo(px(3.62), py(1.44));
            ctx.quadraticCurveTo(px(4.98), py(1.52), px(5.16), py(0.05));
            ctx.quadraticCurveTo(px(5.05), py(-1.42), px(3.68), py(-1.46));
            ctx.stroke();
            // Upward arrowhead along right edge + leftward arrowhead exiting toward top row
            drawArrowHead(px(5.16), py(0.02), -Math.PI / 2, 13);
            drawArrowHead(px(3.65), py(-1.46), Math.PI, 12);
            ctx.restore();
        };

        drawHalfFlow();
        ctx.save();
        ctx.translate(W / 2, H / 2);
        ctx.rotate(Math.PI);
        ctx.translate(-W / 2, -H / 2);
        drawHalfFlow();
        ctx.restore();

        const tex = new THREE.CanvasTexture(c);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = 4;
        return tex;
    }

    makeLabelSprite(text, isStore, isOwnStore = false) {
        const THREE = this.THREE;
        const c = document.createElement("canvas");
        c.width = isStore ? 256 : 128;
        c.height = isStore ? 96 : 64;
        const tex = new THREE.CanvasTexture(c);
        tex.colorSpace = THREE.SRGBColorSpace;
        const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
        const sprite = new THREE.Sprite(mat);
        sprite.scale.set(isStore ? 1.92 : 0.85, isStore ? 0.72 : 0.42, 1);
        sprite.userData.canvas = c;
        sprite.userData.texture = tex;
        this.updateLabelSprite(sprite, text, isStore, isOwnStore);
        return sprite;
    }

    updateLabelSprite(sprite, text, isStore, isOwnStore = false) {
        const c = sprite.userData.canvas;
        const ctx = c.getContext("2d");
        ctx.clearRect(0, 0, c.width, c.height);
        if (isStore) {
            ctx.fillStyle = isOwnStore ? "rgba(38,94,68,0.94)" : "rgba(48,40,34,0.92)";
            ctx.strokeStyle = isOwnStore ? "#f0cf72" : "#9c8364";
            ctx.lineWidth = 5;
            ctx.beginPath();
            ctx.roundRect(8, 6, 240, 84, 18);
            ctx.fill();
            ctx.stroke();

            ctx.fillStyle = isOwnStore ? "#f9e7a2" : "#d8c7b0";
            ctx.font = "bold 24px Georgia, sans-serif";
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText(isOwnStore ? "あなたのストア" : "相手のストア", 128, 30);

            ctx.fillStyle = isOwnStore ? "#ffffff" : "#f0e3cf";
            ctx.font = "bold 36px Georgia, serif";
            ctx.fillText(String(text), 128, 64);
        } else {
            ctx.fillStyle = "rgba(24,18,12,0.82)";
            ctx.strokeStyle = "#d8b25c";
            ctx.lineWidth = 4;
            ctx.beginPath();
            ctx.roundRect(22, 10, 84, 44, 14);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = "#f4e7c4";
            ctx.font = "bold 32px Georgia, serif";
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText(String(text), 64, 34);
        }
        sprite.userData.texture.needsUpdate = true;
    }

    buildScene() {
        const THREE = this.THREE;
        const w = this.container.clientWidth || 800;
        const h = this.container.clientHeight || 600;
        this.renderer = new THREE.WebGLRenderer({ antialias: true });
        this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        this.renderer.setSize(w, h);
        this.renderer.shadowMap.enabled = true;
        this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
        this.container.appendChild(this.renderer.domElement);

        this.scene = new THREE.Scene();
        this.scene.background = new THREE.Color(0x1f1711);
        this.scene.fog = new THREE.FogExp2(0x1f1711, 0.008);
        this.camera = new THREE.PerspectiveCamera(42, w / h, 0.1, 120);
        this.raycaster = new THREE.Raycaster();

        this.scene.add(new THREE.AmbientLight(0xffe6c0, 0.62));
        this.scene.add(new THREE.HemisphereLight(0xffe8c6, 0x3b2a19, 0.55));
        const sun = new THREE.DirectionalLight(0xffdba4, 2.0);
        sun.position.set(5, 10, 5); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
        this.scene.add(sun);

        const table = new THREE.Mesh(
            new THREE.PlaneGeometry(46, 46),
            new THREE.MeshStandardMaterial({ map: this.makeWoodTexture(), roughness: 0.9 })
        );
        table.rotation.x = -Math.PI / 2; table.position.y = -0.5; table.receiveShadow = true;
        this.scene.add(table);

        // Carved hardwood Mancala slab with painted CCW flow arrows on top (+Y) face
        const bodyMat = new THREE.MeshStandardMaterial({ color: 0x6e4221, roughness: 0.62 });
        const topMat = new THREE.MeshStandardMaterial({ map: this.makeBoardTexture(), roughness: 0.54 });
        const bowlMat = new THREE.MeshStandardMaterial({ color: 0x2d1a0d, roughness: 0.85 });
        this.ownRimMat = new THREE.MeshStandardMaterial({ color: 0xe6be5c, roughness: 0.3, metalness: 0.68 });
        this.oppRimMat = new THREE.MeshStandardMaterial({ color: 0x785936, roughness: 0.55, metalness: 0.38 });
        const slab = new THREE.Mesh(
            new THREE.BoxGeometry(10.8, 0.52, 3.65),
            [bodyMat, bodyMat, topMat, bodyMat, bodyMat, bodyMat]
        );
        slab.position.y = -0.24; slab.castShadow = true; slab.receiveShadow = true;
        this.scene.add(slab);

        // 12 circular pits + 2 large end stores + seed count / owner badges
        for (let i = 0; i < 14; i += 1) {
            const pt = pitWorld(i);
            const isStore = i === P1_STORE || i === P2_STORE;
            if (isStore) {
                const well = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.56, 0.22, 24), bowlMat);
                well.scale.set(1, 1, 2.15); well.position.set(pt.x, -0.05, pt.z);
                well.receiveShadow = true;
                this.scene.add(well);
                const isOwn = i === (this.humanSide === 1 ? P1_STORE : P2_STORE);
                const lbl = this.makeLabelSprite("0", true, isOwn);
                lbl.position.set(pt.x * 0.96, 0.52, (this.humanSide === 1 ? -1 : 1) * 1.98);
                this.scene.add(lbl);
                this.labelSprites[i] = lbl;
            } else {
                const well = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.44, 0.2, 24), bowlMat);
                well.position.set(pt.x, -0.04, pt.z); well.receiveShadow = true;
                well.userData.pitIndex = i;
                this.scene.add(well);
                const isOwnPit = pitsOf(this.humanSide).includes(i);
                const rim = new THREE.Mesh(
                    new THREE.TorusGeometry(0.51, 0.036, 8, 28),
                    isOwnPit ? this.ownRimMat : this.oppRimMat
                );
                rim.rotation.x = Math.PI / 2; rim.position.set(pt.x, 0.03, pt.z);
                this.scene.add(rim);
                this.pitRims[i] = rim;
                this.pitTargets.push(well);

                const lbl = this.makeLabelSprite("4", false);
                lbl.position.set(pt.x, 0.46, pt.z + (i <= 5 ? 0.72 : -0.72));
                this.scene.add(lbl);
                this.labelSprites[i] = lbl;
            }
        }

        // Sowing hop ring, capture highlight rings, and hover path step dots
        const sowMat = new THREE.MeshBasicMaterial({ color: 0xffde6a, transparent: true, opacity: 0.92 });
        this.sowRing = new THREE.Mesh(new THREE.TorusGeometry(0.56, 0.055, 10, 28), sowMat);
        this.sowRing.rotation.x = Math.PI / 2;
        this.sowRing.position.y = 0.09;
        this.sowRing.visible = false;
        this.scene.add(this.sowRing);

        const capMat = new THREE.MeshBasicMaterial({ color: 0xff5a4a, transparent: true, opacity: 0.92 });
        for (let k = 0; k < 6; k += 1) {
            const ring = new THREE.Mesh(new THREE.TorusGeometry(0.57, 0.06, 10, 28), capMat);
            ring.rotation.x = Math.PI / 2;
            ring.position.y = 0.11;
            ring.visible = false;
            this.scene.add(ring);
            this.captureRings.push(ring);
        }

        const dotGeo = new THREE.SphereGeometry(0.095, 10, 8);
        const dotMat = new THREE.MeshBasicMaterial({ color: 0xffe07d, transparent: true, opacity: 0.92 });
        for (let k = 0; k < 16; k += 1) {
            const dot = new THREE.Mesh(dotGeo, dotMat);
            dot.visible = false;
            this.scene.add(dot);
            this.hoverStepDots.push(dot);
        }

        this.seedMats = SEED_COLORS.map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.25, metalness: 0.15 }));
        this.seedGeo = new THREE.SphereGeometry(0.13, 12, 10);
        this.guide = new MoveGuide3D(THREE, this.scene, 8);
        this.applyCamera();
        this.resizeObserver = new ResizeObserver(() => this.handleResize());
        this.resizeObserver.observe(this.container);
    }

    syncRimColors() {
        const ownPits = pitsOf(this.humanSide);
        for (let i = 0; i < 14; i += 1) {
            if (!this.pitRims[i]) continue;
            this.pitRims[i].material = ownPits.includes(i) ? this.ownRimMat : this.oppRimMat;
        }
    }

    clearHoverVisuals() {
        for (const dot of this.hoverStepDots) dot.visible = false;
        if (this.guide) this.guide.clearArc();
    }

    hideAnimRings() {
        if (this.sowRing) this.sowRing.visible = false;
        for (const ring of this.captureRings) ring.visible = false;
    }

    syncSeeds(pitsOverride) {
        const THREE = this.THREE;
        const pits = pitsOverride || this.state.pits;
        const ownStore = this.humanSide === 1 ? P1_STORE : P2_STORE;
        if (this.seedGroup) this.scene.remove(this.seedGroup);
        const group = new THREE.Group();
        for (let i = 0; i < 14; i += 1) {
            const count = pits[i];
            const isStore = i === P1_STORE || i === P2_STORE;
            if (this.labelSprites[i]) this.updateLabelSprite(this.labelSprites[i], count, isStore, i === ownStore);
            const pt = pitWorld(i);
            const visualCount = Math.min(count, isStore ? 28 : 16);
            for (let s = 0; s < visualCount; s += 1) {
                const seed = new THREE.Mesh(this.seedGeo, this.seedMats[(i * 7 + s * 3) % this.seedMats.length]);
                const layer = Math.floor(s / (isStore ? 8 : 5));
                const ang = (s * 2.399) + i * 0.7;
                const rad = isStore ? (0.14 + (s % 4) * 0.1) : (s % 5 === 0 ? 0.02 : 0.22);
                const sx = pt.x + Math.cos(ang) * rad;
                const sz = pt.z + Math.sin(ang) * (isStore ? rad * 2.1 : rad);
                seed.position.set(sx, 0.1 + layer * 0.16, sz);
                seed.scale.set(1.1, 0.78, 0.9);
                seed.castShadow = true;
                if (!isStore) seed.userData.pitIndex = i;
                group.add(seed);
            }
        }
        this.seedGroup = group;
        this.scene.add(group);
    }

    syncHighlights() {
        this.clearHoverVisuals();
        if (this.guide) this.guide.clearAll();
        this.hoveredPit = null;
        const s = this.state;
        if (!s || s.winner || s.turn !== this.humanSide || this.busy) return;
        const moves = legalMoves(s);
        if (this.guide) {
            this.guide.showMovableSources(moves.map((i) => {
                const pt = pitWorld(i);
                return { x: pt.x, y: 0.08, z: pt.z };
            }));
        }
    }

    syncVariantGuide() {
        if (this.variantId === "oware") {
            setText(this.ui.step1Text, "手前の穴をクリック → 両ストアを飛ばし12穴を反時計回りに種まき");
            setText(this.ui.step2Text, "最後の1粒で相手の穴を2粒か3粒にすると、手前へ連鎖して獲得！");
            setText(this.ui.step3Text, "相手の種を全滅させる獲得は無効。先に25粒集めた側の勝利！");
        } else {
            setText(this.ui.step1Text, "手前の穴をクリック → 自ストアを含め反時計回りに1粒ずつ種まき");
            setText(this.ui.step2Text, "右端「あなたのストア」に最後が落ちればもう一度あなたの番！");
            setText(this.ui.step3Text, "自分の空穴に着地すると、向かいの相手の種ごと総取り！");
        }
    }

    reset(variantId) {
        this.comToken += 1;
        this.busy = false;
        this.variantId = variantId;
        this.syncVariantGuide();
        this.state = createGame(this.variantId);
        if (!this.THREE || !this.scene || !this.camera) return;
        this.hideAnimRings();
        this.clearHoverVisuals();
        this.syncRimColors();
        const storeLabelZ = (this.humanSide === 1 ? -1 : 1) * 1.98;
        for (const storeIdx of [P1_STORE, P2_STORE]) {
            const lbl = this.labelSprites[storeIdx];
            if (lbl) {
                const pt = pitWorld(storeIdx);
                lbl.position.set(pt.x * 0.96, 0.52, storeLabelZ);
            }
        }
        this.cam.baseAzimuth = this.humanSide === 2 ? Math.PI : 0;
        this.cam.azimuth = this.cam.baseAzimuth;
        this.applyCamera();
        this.syncSeeds();
        this.syncHighlights();
        this.basePrompt = this.humanSide === 2
            ? "新しい対局です。相手が先手です。"
            : "新しい対局です。手前の金色の穴を選んで反時計回りに種をまきましょう。";
        this.syncHUD(this.basePrompt);
        if (this.state.turn !== this.humanSide) void this.runCom(this.comToken);
    }

    restart() { this.reset(this.variantId); }
    setVariant(id) { this.reset(id); }
    setDifficulty(id) { this.difficultyId = id; }
    setSide(side) { this.humanSide = side === 2 ? 2 : 1; this.reset(this.variantId); }

    syncHUD(message) {
        const s = this.state;
        if (!s) return;
        const mine = s.pits[this.humanSide === 1 ? P1_STORE : P2_STORE];
        const theirs = s.pits[this.humanSide === 1 ? P2_STORE : P1_STORE];
        const turnStr = s.winner === -1
            ? "引き分けです"
            : s.winner
                ? (s.winner === this.humanSide ? "あなたの勝利です" : "相手の勝利です")
                : (s.turn === this.humanSide ? "あなたの番" : "相手の番");
        setText(this.ui.statusText, "ストア あなた " + mine + " / 相手 " + theirs + "｜" + turnStr);
        if (message) setText(this.ui.gameMessage, message);
    }

    ensureAudio() {
        try {
            if (!this.audioCtx) {
                const AC = window.AudioContext || window.webkitAudioContext;
                if (AC) this.audioCtx = new AC();
            }
            if (this.audioCtx && this.audioCtx.state === "suspended") this.audioCtx.resume();
        } catch { this.audioCtx = null; }
    }

    playTone(freq, dur, vol) {
        if (!this.audioCtx) return;
        try {
            const osc = this.audioCtx.createOscillator(); const gain = this.audioCtx.createGain();
            osc.type = "triangle"; osc.frequency.value = freq;
            gain.gain.setValueAtTime(vol || 0.1, this.audioCtx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.001, this.audioCtx.currentTime + dur);
            osc.connect(gain); gain.connect(this.audioCtx.destination);
            osc.start(); osc.stop(this.audioCtx.currentTime + dur + 0.02);
        } catch { /* optional */ }
    }

    pickPit(e) {
        const rect = this.renderer.domElement.getBoundingClientRect();
        const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        const ny = -((e.clientY - rect.top) / rect.height) * 2 + 1;
        this.raycaster.setFromCamera(new this.THREE.Vector2(nx, ny), this.camera);
        const targets = [...this.pitTargets];
        if (this.seedGroup) this.seedGroup.traverse((c) => { if (c.userData.pitIndex !== undefined) targets.push(c); });
        const hits = this.raycaster.intersectObjects(targets, false);
        return hits.length > 0 ? hits[0].object.userData.pitIndex : null;
    }

    async animateSowing(beforePits, fromPit, steps, capturedPits, actorSide, token) {
        const temp = beforePits.slice();
        temp[fromPit] = 0;
        this.syncSeeds(temp);

        const startPt = pitWorld(fromPit);
        if (this.sowRing) {
            this.sowRing.position.set(startPt.x, 0.09, startPt.z);
            this.sowRing.scale.set(1, 1, 1);
            this.sowRing.visible = true;
        }
        await pacer(85);

        const tones = [392, 440, 494, 587, 659, 784, 880];
        const stepDelay = steps.length > 8 ? 90 : 130;
        for (let k = 0; k < steps.length; k += 1) {
            if (this.destroyed || token !== this.comToken) {
                this.hideAnimRings();
                return false;
            }
            const s = steps[k];
            temp[s] += 1;
            this.syncSeeds(temp);
            if (this.sowRing) {
                const pt = pitWorld(s);
                const isStore = s === P1_STORE || s === P2_STORE;
                this.sowRing.position.set(pt.x, 0.09, pt.z);
                this.sowRing.scale.set(isStore ? 1.12 : 1, isStore ? 2.05 : 1, 1);
                this.sowRing.visible = true;
            }
            this.playTone(tones[k % tones.length], 0.09, 0.09);
            await pacer(stepDelay);
        }
        if (this.sowRing) this.sowRing.visible = false;

        if (capturedPits && capturedPits.length > 0) {
            for (let k = 0; k < this.captureRings.length; k += 1) {
                const ring = this.captureRings[k];
                if (k < capturedPits.length) {
                    const pt = pitWorld(capturedPits[k]);
                    ring.position.set(pt.x, 0.11, pt.z);
                    ring.visible = true;
                } else {
                    ring.visible = false;
                }
            }
            this.playTone(actorSide === this.humanSide ? 840 : 220, 0.18, 0.14);
            await pacer(420);
            for (const ring of this.captureRings) ring.visible = false;
        }
        return !this.destroyed && token === this.comToken;
    }

    handleHover(e) {
        if (this.busy || !this.guide || !this.THREE || !this.state || this.state.winner || this.state.turn !== this.humanSide) return;
        const pit = this.pickPit(e);
        if (pit === this.hoveredPit) return;
        this.hoveredPit = pit;
        if (pit === null || !legalMoves(this.state).includes(pit)) {
            this.clearHoverVisuals();
            if (this.basePrompt) setText(this.ui.gameMessage, this.basePrompt);
            return;
        }
        const prev = previewMove(this.state, pit);
        if (!prev) return;

        // Show step dots along every unique pit/store visited in CCW order
        const uniqueSteps = [...new Set(prev.steps || [])];
        for (let k = 0; k < this.hoverStepDots.length; k += 1) {
            const dot = this.hoverStepDots[k];
            if (k < uniqueSteps.length) {
                const sp = pitWorld(uniqueSteps[k]);
                dot.position.set(sp.x, 0.56, sp.z);
                dot.visible = true;
            } else {
                dot.visible = false;
            }
        }

        const fp = pitWorld(prev.from); const tp = pitWorld(prev.to);
        this.guide.showArc({ x: fp.x, y: 0.28, z: fp.z }, { x: tp.x, y: 0.28, z: tp.z }, {
            color: prev.captured > 0 ? "red" : "gold",
            arcHeight: 1.4
        });
        const humanPits = pitsOf(this.humanSide);
        const oppPits = pitsOf(3 - this.humanSide);
        const ownStore = this.humanSide === 1 ? P1_STORE : P2_STORE;
        const fromLabel = "穴" + (humanPits.indexOf(pit) + 1) + "（" + this.state.pits[pit] + "粒）";
        const destLabel = prev.to === ownStore
            ? "右の「あなたのストア」"
            : (prev.to === P1_STORE || prev.to === P2_STORE)
                ? "左の「相手のストア」"
                : humanPits.includes(prev.to)
                    ? "自分の穴" + (humanPits.indexOf(prev.to) + 1)
                    : "相手の穴" + (oppPits.indexOf(prev.to) + 1);
        let msg = fromLabel + " → " + destLabel + "に着地！";
        if (prev.extraTurn) msg += "（もう一度あなたの番）";
        if (prev.captured > 0) {
            msg += " ➡ " + (this.state.variant.rules === "kalah" ? "向かいの穴ごと" : "連続で") + prev.captured + "粒獲得！";
        }
        setText(this.ui.gameMessage, msg);
    }

    handlePointerLeave() {
        this.hoveredPit = null;
        this.clearHoverVisuals();
        if (!this.busy && this.basePrompt && this.state && this.state.turn === this.humanSide && !this.state.winner) {
            setText(this.ui.gameMessage, this.basePrompt);
        }
    }

    async commitMove(pit) {
        if (this.busy || !this.state || this.state.winner || this.state.turn !== this.humanSide) return;
        const beforePits = this.state.pits.slice();
        const nextState = applyMove(this.state, pit);
        const token = this.comToken;
        this.busy = true;
        this.clearHoverVisuals();
        if (this.guide) this.guide.clearAll();
        setText(this.ui.gameMessage, "種をまいています…");

        const ok = await this.animateSowing(
            beforePits,
            pit,
            nextState.lastSteps,
            nextState.lastCapturedPits,
            this.humanSide,
            token
        );
        if (!ok || this.destroyed || token !== this.comToken) return;

        this.state = nextState;
        this.busy = false;
        this.syncSeeds();
        this.syncHighlights();
        if (this.state.winner) {
            this.syncHUD(this.state.winner === -1 ? "引き分けです！" : this.state.winner === this.humanSide ? "勝利！相手より多く種を集めました！" : "敗北…再戦しましょう。");
            return;
        }
        if (this.state.extraTurn) {
            this.basePrompt = "ストアにぴったり着地！もう一度あなたの番です。";
            this.syncHUD(this.basePrompt);
            return;
        }
        this.syncHUD(this.state.lastCapture > 0 ? this.state.lastCapture + "粒獲得！相手の番です。" : "相手の番です。");
        this.comToken += 1;
        void this.runCom(this.comToken);
    }

    async runCom(token) {
        await pacer(540);
        while (!this.destroyed && token === this.comToken && this.state && !this.state.winner && this.state.turn !== this.humanSide) {
            const mv = chooseAiMove(this.state, this.difficultyId, this.rng);
            if (mv === null) break;
            const actorSide = this.state.turn;
            const beforePits = this.state.pits.slice();
            const nextState = applyMove(this.state, mv);
            const pitNum = pitsOf(actorSide).indexOf(mv) + 1;
            this.busy = true;
            this.clearHoverVisuals();
            setText(this.ui.gameMessage, "相手が穴" + pitNum + "（" + beforePits[mv] + "粒）をまいています…");

            const ok = await this.animateSowing(
                beforePits,
                mv,
                nextState.lastSteps,
                nextState.lastCapturedPits,
                actorSide,
                token
            );
            if (!ok || this.destroyed || token !== this.comToken) return;

            this.state = nextState;
            this.busy = false;
            this.syncSeeds();
            this.syncHighlights();
            if (this.state.winner) {
                this.syncHUD(this.state.winner === -1 ? "引き分けです！" : "敗北…相手が勝利しました。");
                return;
            }
            if (this.state.extraTurn) {
                this.syncHUD("相手がストアに着地！もう一度まきます…");
                await pacer(520);
            } else {
                this.basePrompt = this.state.lastCapture > 0
                    ? "相手が" + this.state.lastCapture + "粒獲得！あなたの番です。"
                    : "あなたの番です。手前の金色の穴を選んでください。";
                this.syncHUD(this.basePrompt);
            }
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
        const t = new this.THREE.Vector3(0, 0, 0);
        const { azimuth, elevation, distance } = this.cam;
        this.camera.position.set(
            distance * Math.cos(elevation) * Math.sin(azimuth),
            distance * Math.sin(elevation),
            distance * Math.cos(elevation) * Math.cos(azimuth)
        );
        this.camera.lookAt(t);
    }

    handleResize() {
        if (!this.renderer || !this.camera) return;
        const w = this.container.clientWidth; const h = this.container.clientHeight;
        if (!w || !h) return;
        this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
        this.renderer.setSize(w, h);
    }

    handlePointerDown(e) {
        this.ensureAudio();
        this.dragging = true; this.dragMoved = false;
        this.lastX = e.clientX; this.lastY = e.clientY;
        try { this.renderer.domElement.setPointerCapture(e.pointerId); } catch { /* optional */ }
    }

    handlePointerMove(e) {
        if (!this.dragging) { this.handleHover(e); return; }
        const dx = e.clientX - this.lastX; const dy = e.clientY - this.lastY;
        this.lastX = e.clientX; this.lastY = e.clientY;
        if (Math.abs(dx) + Math.abs(dy) > 2) this.dragMoved = true;
        if (!this.dragMoved) return;
        const b = this.cam.baseAzimuth;
        this.cam.azimuth = clamp(this.cam.azimuth - dx * 0.004, b - 0.85, b + 0.85);
        this.cam.elevation = clamp(this.cam.elevation + dy * 0.003, 0.48, 1.32);
        this.applyCamera();
    }

    handlePointerUp(e) {
        const wasDrag = this.dragMoved;
        this.dragging = false; this.dragMoved = false;
        if (wasDrag || this.busy || !this.THREE || !this.state || this.state.winner || this.state.turn !== this.humanSide) return;
        const pit = this.pickPit(e);
        if (pit === null) return;
        if (legalMoves(this.state).includes(pit)) void this.commitMove(pit);
        else setText(this.ui.gameMessage, "自分の種が入っている手前の金色の穴を選んでください。");
    }

    handleWheel(e) {
        e.preventDefault();
        const f = 1 + clamp(e.deltaY, -120, 120) * 0.0009;
        this.cam.distance = clamp(this.cam.distance * f, 8.5, 18);
        this.applyCamera();
    }

    destroy() {
        this.destroyed = true; this.comToken += 1; this.busy = false;
        this.hideAnimRings();
        this.clearHoverVisuals();
        if (this.guide) this.guide.dispose();
        if (this.rafId !== null) cancelAnimationFrame(this.rafId);
        if (this.resizeObserver) this.resizeObserver.disconnect();
        if (this.renderer) this.renderer.dispose();
    }
}

function bindMancalaEvents(game) {
    const ui = game.ui;
    const on = (el, type, fn) => { if (el) el.addEventListener(type, fn); };
    on(ui.variantSelect, "change", () => game.setVariant(ui.variantSelect.value));
    on(ui.difficultySelect, "change", () => game.setDifficulty(ui.difficultySelect.value));
    on(ui.sideSelect, "change", () => game.setSide(ui.sideSelect.value === "second" ? 2 : 1));
    on(ui.restartButton, "click", () => game.restart());
    on(game.container, "pointerdown", (e) => game.handlePointerDown(e));
    on(game.container, "pointermove", (e) => game.handlePointerMove(e));
    on(game.container, "pointerup", (e) => game.handlePointerUp(e));
    on(game.container, "pointerleave", () => game.handlePointerLeave());
    on(game.container, "wheel", (e) => game.handleWheel(e));
}

const ui = {
    container: document.getElementById("scene"),
    variantSelect: document.getElementById("variantSelect"),
    difficultySelect: document.getElementById("difficultySelect"),
    sideSelect: document.getElementById("sideSelect"),
    restartButton: document.getElementById("restartButton"),
    gameMessage: document.getElementById("gameMessage"),
    statusText: document.getElementById("statusText"),
    step1Text: document.getElementById("step1Text"),
    step2Text: document.getElementById("step2Text"),
    step3Text: document.getElementById("step3Text")
};

if (ui.container) {
    const game = new MancalaGame(ui.container, ui);
    bindMancalaEvents(game);
    game.init().catch((err) => {
        console.error(err);
        if (ui.gameMessage) ui.gameMessage.textContent = "3D描画の初期化に失敗しました: " + err.message;
    });
}
