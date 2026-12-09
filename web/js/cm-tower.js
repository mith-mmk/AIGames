(function () {
    "use strict";

    var LOGICAL_WIDTH = 960;
    var LOGICAL_HEIGHT = 600;
    var STORAGE_BEST_WAVE_KEY = "cm_tower_best_wave_v1";
    var STORAGE_CLEARED_STAGES_KEY = "cm_tower_cleared_stages_v1";

    var FAIL_QUOTES_TOO_STRONG = [
        "数字を見て！！ そっちの方がデカい！！",
        "なんで突っ込んだの！？ CMのヘタクソプレイ！？",
        "無謀すぎる…！ 1+1からやり直そう！",
        "画面の向こうの視聴者がイライラしてるぞ！"
    ];
    var FAIL_QUOTES_EQUAL = [
        "同じ数字は相打ちで負けなんだよなぁ…！",
        "1だけ足りない！ あと1あれば勝てたのに！",
        "引き分けは勇者の負けルールです！"
    ];
    var FAIL_QUOTES_TRAP = [
        "パワーが0以下になって消滅した…！",
        "計算ミス！ マイナスを踏む順番が逆だ！",
        "毒と呪いのコンボで勇者が蒸発した！"
    ];
    var PANIC_BUBBLES = [
        "数字見て！！",
        "無理無理無理！",
        "それ絶対負けるやつ！",
        "やめとけって！"
    ];
    var CONFIDENT_BUBBLES = [
        "いけるっしょ！",
        "いただきまーす！",
        "楽勝ムード！",
        "よし、突撃！"
    ];

    function getCore() {
        if (!globalThis.TowerHeroCore) {
            throw new Error("TowerHeroCore is not loaded");
        }
        return globalThis.TowerHeroCore;
    }

    function pickRandom(arr) {
        return arr[Math.floor(Math.random() * arr.length)];
    }

    function lerp(a, b, t) {
        return a + (b - a) * t;
    }

    function easeOutBack(t) {
        var c1 = 1.70158;
        var c3 = c1 + 1;
        return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
    }

    function drawRoundedRect(ctx, x, y, w, h, r) {
        var radius = Math.min(r, w / 2, h / 2);
        ctx.beginPath();
        ctx.moveTo(x + radius, y);
        ctx.lineTo(x + w - radius, y);
        ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
        ctx.lineTo(x + w, y + h - radius);
        ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
        ctx.lineTo(x + radius, y + h);
        ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
        ctx.lineTo(x, y + radius);
        ctx.quadraticCurveTo(x, y, x + radius, y);
        ctx.closePath();
    }

    class TowerAudio {
        constructor() {
            this.muted = false;
            this.ctx = null;
        }

        ensureContext() {
            if (this.muted) return null;
            if (!this.ctx) {
                var AudioCtx = globalThis.AudioContext || globalThis.webkitAudioContext;
                if (!AudioCtx) return null;
                try {
                    this.ctx = new AudioCtx();
                } catch (_err) {
                    return null;
                }
            }
            if (this.ctx && this.ctx.state === "suspended") {
                this.ctx.resume().catch(function () {});
            }
            return this.ctx;
        }

        playTone(freq, endFreq, duration, type, volume, delay) {
            var ctx = this.ensureContext();
            if (!ctx) return;
            try {
                var now = ctx.currentTime + (delay || 0);
                var osc = ctx.createOscillator();
                var gain = ctx.createGain();
                osc.type = type || "triangle";
                osc.frequency.setValueAtTime(freq, now);
                if (endFreq !== null && endFreq !== undefined) {
                    osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
                }
                gain.gain.setValueAtTime(volume || 0.12, now);
                gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
                osc.connect(gain);
                gain.connect(ctx.destination);
                osc.start(now);
                osc.stop(now + duration + 0.02);
            } catch (_err) {
                // Ignore audio errors on restricted environments
            }
        }

        playSlash() {
            this.playTone(520, 160, 0.12, "sawtooth", 0.11, 0);
            this.playTone(680, 920, 0.14, "triangle", 0.10, 0.05);
        }

        playPowerUp() {
            this.playTone(440, 880, 0.16, "sine", 0.11, 0);
            this.playTone(660, 1100, 0.18, "triangle", 0.09, 0.07);
        }

        playKey() {
            this.playTone(880, 1320, 0.12, "sine", 0.12, 0);
            this.playTone(1320, 1760, 0.18, "sine", 0.10, 0.09);
        }

        playTowerMerge() {
            this.playTone(330, 440, 0.14, "triangle", 0.12, 0);
            this.playTone(440, 660, 0.14, "triangle", 0.12, 0.10);
            this.playTone(660, 880, 0.22, "triangle", 0.12, 0.20);
        }

        playFail() {
            this.playTone(300, 110, 0.28, "sawtooth", 0.13, 0);
            this.playTone(180, 75, 0.32, "square", 0.09, 0.12);
        }

        playClear() {
            var notes = [523.25, 659.25, 783.99, 1046.5];
            for (var i = 0; i < notes.length; i++) {
                this.playTone(notes[i], notes[i] * 1.02, 0.22, "triangle", 0.12, i * 0.09);
            }
        }

        toggleMute() {
            this.muted = !this.muted;
            return this.muted;
        }
    }

    class TowerHeroGame {
        constructor(canvas, ui, options) {
            if (!canvas || typeof canvas.getContext !== "function") {
                throw new TypeError("TowerHeroGame requires a valid canvas element");
            }
            this.canvas = canvas;
            this.ctx = canvas.getContext("2d");
            if (!this.ctx) {
                throw new Error("Failed to acquire 2d rendering context");
            }

            this.ui = ui || {};
            this.core = getCore();
            this.audio = new TowerAudio();

            var opts = options || {};
            this.mode = opts.mode === "endless" ? "endless" : "stages";
            this.stageIndex = Number.isInteger(opts.stageIndex) ? opts.stageIndex : 0;
            this.endlessWave = Number.isInteger(opts.endlessWave) && opts.endlessWave >= 1 ? opts.endlessWave : 1;
            this.bestEndlessWave = this.loadBestWave();
            this.clearedStages = this.loadClearedStages();

            this.state = null;
            this.history = [];
            this.movesCount = 0;
            this.status = "playing"; // "playing" | "animating" | "lost" | "cleared"
            this.message = "";
            this.hintFloorId = null;
            this.hintTimer = 0;
            this.failInfo = null;

            this.drag = {
                active: false,
                pointerId: null,
                x: 0,
                y: 0,
                hoverFloorId: null,
                bubbleText: ""
            };
            this.hoverFloorId = null;

            this.layout = {
                heroTower: null,
                towers: [],
                floorRects: Object.create(null)
            };

            this.anim = null;
            this.popups = [];
            this.confetti = [];
            this.shakeTime = 0;
            this.shakeIntensity = 0;
            this.elapsed = 0;
            this.lastTimestamp = 0;
            this.rafId = null;

            this.configureCanvasSize();
            this.init();
        }

        configureCanvasSize() {
            var dpr = Math.min(2, Math.max(1, globalThis.devicePixelRatio || 1));
            this.dpr = dpr;
            this.canvas.width = LOGICAL_WIDTH * dpr;
            this.canvas.height = LOGICAL_HEIGHT * dpr;
        }

        loadBestWave() {
            try {
                var raw = globalThis.localStorage ? globalThis.localStorage.getItem(STORAGE_BEST_WAVE_KEY) : null;
                var val = Number(raw);
                return Number.isFinite(val) && val >= 1 ? Math.floor(val) : 1;
            } catch (_err) {
                return 1;
            }
        }

        saveBestWave(wave) {
            if (wave > this.bestEndlessWave) {
                this.bestEndlessWave = wave;
            }
            try {
                if (globalThis.localStorage) {
                    globalThis.localStorage.setItem(STORAGE_BEST_WAVE_KEY, String(this.bestEndlessWave));
                }
            } catch (_err) {
                // Ignore storage quota / privacy errors
            }
        }

        loadClearedStages() {
            try {
                var raw = globalThis.localStorage ? globalThis.localStorage.getItem(STORAGE_CLEARED_STAGES_KEY) : null;
                var parsed = raw ? JSON.parse(raw) : [];
                return Array.isArray(parsed) ? parsed : [];
            } catch (_err) {
                return [];
            }
        }

        saveClearedStage(stageNumber) {
            if (this.clearedStages.indexOf(stageNumber) === -1) {
                this.clearedStages.push(stageNumber);
            }
            try {
                if (globalThis.localStorage) {
                    globalThis.localStorage.setItem(STORAGE_CLEARED_STAGES_KEY, JSON.stringify(this.clearedStages));
                }
            } catch (_err) {
                // Ignore storage errors
            }
        }

        init(options) {
            if (options) {
                if (options.mode === "stages" || options.mode === "endless") {
                    this.mode = options.mode;
                }
                if (Number.isInteger(options.stageIndex)) {
                    this.stageIndex = options.stageIndex;
                }
                if (Number.isInteger(options.endlessWave) && options.endlessWave >= 1) {
                    this.endlessWave = options.endlessWave;
                }
            }

            if (this.mode === "endless") {
                this.state = this.core.generateEndlessStage(this.endlessWave);
            } else {
                this.state = this.core.getStage(this.stageIndex);
            }

            this.history = [];
            this.movesCount = 0;
            this.status = "playing";
            this.failInfo = null;
            this.hintFloorId = null;
            this.hintTimer = 0;
            this.anim = null;
            this.popups = [];
            this.confetti = [];
            this.shakeTime = 0;
            this.drag.active = false;
            this.drag.hoverFloorId = null;
            this.drag.bubbleText = "";
            this.hoverFloorId = null;
            this.message = this.state.subtitle || "勇者をドラッグするか部屋をクリックして攻略しよう！";

            this.computeLayout();
            this.syncUI();
            this.startLoop();
        }

        startLoop() {
            if (this.rafId !== null) return;
            var self = this;
            this.lastTimestamp = performance.now();
            var tick = function (now) {
                var dt = Math.min(0.05, Math.max(0.001, (now - self.lastTimestamp) / 1000));
                self.lastTimestamp = now;
                self.update(dt);
                self.render();
                self.rafId = globalThis.requestAnimationFrame(tick);
            };
            this.rafId = globalThis.requestAnimationFrame(tick);
        }

        destroy() {
            if (this.rafId !== null) {
                globalThis.cancelAnimationFrame(this.rafId);
                this.rafId = null;
            }
        }

        computeLayout() {
            var towers = this.state.towers;
            var towerCount = towers.length;
            var heroTowerX = 48;
            var heroTowerW = 156;
            var groundY = 534;

            var mergedBonus = this.state.mergedTowerIds.length;
            var heroFloors = 1 + mergedBonus;
            var heroFloorH = 92;
            var heroTowerH = heroFloors * heroFloorH;
            var heroTowerY = groundY - heroTowerH;

            this.layout.heroTower = {
                x: heroTowerX,
                y: heroTowerY,
                w: heroTowerW,
                h: heroTowerH,
                heroX: heroTowerX + heroTowerW / 2,
                heroY: groundY - 46
            };

            var areaLeft = 248;
            var areaRight = LOGICAL_WIDTH - 36;
            var areaW = areaRight - areaLeft;
            var gap = towerCount === 3 ? 22 : 34;
            var maxTowerW = towerCount === 1 ? 300 : (towerCount === 2 ? 270 : 210);
            var towerW = Math.min(maxTowerW, Math.floor((areaW - gap * (towerCount - 1)) / towerCount));
            var totalUsedW = towerW * towerCount + gap * (towerCount - 1);
            var startX = areaLeft + Math.floor((areaW - totalUsedW) / 2);

            this.layout.towers = [];
            this.layout.floorRects = Object.create(null);

            for (var t = 0; t < towerCount; t++) {
                var tower = towers[t];
                var floors = tower.floors;
                var floorCount = floors.length;
                var floorH = floorCount >= 5 ? 72 : (floorCount === 4 ? 86 : 100);
                var tx = startX + t * (towerW + gap);
                var totalH = floorCount * floorH;
                var topY = groundY - totalH;

                var towerLayout = {
                    id: tower.id,
                    name: tower.name,
                    x: tx,
                    y: topY,
                    w: towerW,
                    h: totalH,
                    merged: this.state.mergedTowerIds.indexOf(tower.id) !== -1,
                    hasBoss: floors.some(function (fl) { return fl.isBoss; }),
                    floors: []
                };

                for (var f = 0; f < floorCount; f++) {
                    var fl = floors[f];
                    var fy = groundY - (f + 1) * floorH;
                    var rect = {
                        id: fl.id,
                        towerId: tower.id,
                        x: tx + 8,
                        y: fy + 5,
                        w: towerW - 16,
                        h: floorH - 10,
                        cx: tx + towerW / 2,
                        cy: fy + floorH / 2
                    };
                    towerLayout.floors.push(rect);
                    this.layout.floorRects[fl.id] = rect;
                }
                this.layout.towers.push(towerLayout);
            }
        }

        getCanvasPoint(event) {
            var rect = this.canvas.getBoundingClientRect();
            if (!rect.width || !rect.height) return { x: 0, y: 0 };
            return {
                x: ((event.clientX - rect.left) / rect.width) * LOGICAL_WIDTH,
                y: ((event.clientY - rect.top) / rect.height) * LOGICAL_HEIGHT
            };
        }

        hitTestFloor(x, y) {
            var ids = Object.keys(this.layout.floorRects);
            for (var i = 0; i < ids.length; i++) {
                var r = this.layout.floorRects[ids[i]];
                if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) {
                    return r.id;
                }
            }
            return null;
        }

        isPointNearHero(x, y) {
            var ht = this.layout.heroTower;
            if (!ht) return false;
            return x >= ht.x - 16 && x <= ht.x + ht.w + 16 && y >= ht.y - 40 && y <= ht.y + ht.h + 16;
        }

        evaluateHoverReaction(floorId) {
            if (!floorId) return { mood: "normal", bubble: "" };
            var entry = this.core.findFloorEntry(this.state, floorId);
            if (!entry || entry.floor.cleared) return { mood: "normal", bubble: "" };
            if (!this.core.isFloorUnlocked(this.state, entry.floor)) {
                return { mood: "normal", bubble: "カギが必要！" };
            }
            // Subtle hint via hero facial expression only (never leak exact outcome or final number)
            var first = entry.floor.entities[0];
            if (!first) return { mood: "normal", bubble: "" };
            if (first.type === "enemy" && this.state.heroPower <= first.power) {
                return { mood: "panic", bubble: pickRandom(PANIC_BUBBLES) };
            }
            if (first.type === "item" && first.op === "-" && this.state.heroPower - first.value <= 0) {
                return { mood: "panic", bubble: "それはヤバい！" };
            }
            return { mood: "confident", bubble: pickRandom(CONFIDENT_BUBBLES) };
        }

        handlePointerDown(event) {
            this.audio.ensureContext();
            if (this.status !== "playing") return;

            var pt = this.getCanvasPoint(event);
            var hitId = this.hitTestFloor(pt.x, pt.y);

            if (this.isPointNearHero(pt.x, pt.y)) {
                this.drag.active = true;
                this.drag.pointerId = event.pointerId;
                this.drag.x = pt.x;
                this.drag.y = pt.y;
                this.drag.hoverFloorId = null;
                this.drag.bubbleText = "どこに行く？";
                if (this.canvas.setPointerCapture && event.pointerId !== undefined) {
                    try { this.canvas.setPointerCapture(event.pointerId); } catch (_e) {}
                }
                return;
            }

            if (hitId) {
                this.attemptEnterFloor(hitId);
            }
        }

        handlePointerMove(event) {
            var pt = this.getCanvasPoint(event);
            var hitId = this.hitTestFloor(pt.x, pt.y);

            if (this.drag.active) {
                this.drag.x = pt.x;
                this.drag.y = pt.y;
                if (hitId !== this.drag.hoverFloorId) {
                    this.drag.hoverFloorId = hitId;
                    var reaction = this.evaluateHoverReaction(hitId);
                    this.drag.bubbleText = reaction.bubble;
                }
                return;
            }

            if (this.status === "playing") {
                this.hoverFloorId = hitId;
                this.canvas.style.cursor = (hitId || this.isPointNearHero(pt.x, pt.y)) ? "pointer" : "default";
            } else {
                this.hoverFloorId = null;
                this.canvas.style.cursor = "default";
            }
        }

        handlePointerUp(event) {
            if (!this.drag.active) return;
            var pt = this.getCanvasPoint(event);
            var hitId = this.hitTestFloor(pt.x, pt.y);
            this.drag.active = false;
            this.drag.pointerId = null;
            this.drag.hoverFloorId = null;
            this.drag.bubbleText = "";

            if (hitId && this.status === "playing") {
                this.attemptEnterFloor(hitId);
            }
        }

        attemptEnterFloor(floorId) {
            if (this.status !== "playing") return;
            var entry = this.core.findFloorEntry(this.state, floorId);
            if (!entry || entry.floor.cleared) return;

            if (!this.core.isFloorUnlocked(this.state, entry.floor)) {
                this.audio.playFail();
                this.shakeTime = 0.22;
                this.shakeIntensity = 5;
                if (entry.floor.requiresClearOthers) {
                    this.message = "他の部屋をすべて制圧するとボス部屋の封印が解ける！";
                } else {
                    this.message = "カギがかかっている！ 鍵を持つ敵を先に倒そう。";
                }
                this.syncUI();
                return;
            }

            this.hintFloorId = null;
            var prevSnapshot = this.core.cloneState(this.state);
            var result = this.core.resolveFloor(this.state, floorId);

            this.history.push({
                state: prevSnapshot,
                movesCount: this.movesCount
            });
            this.movesCount++;

            var rect = this.layout.floorRects[floorId];
            var ht = this.layout.heroTower;

            this.status = "animating";
            this.anim = {
                phase: "jump", // "jump" -> "steps" -> "return" -> "merge"
                timer: 0,
                duration: 0.28,
                floorId: floorId,
                result: result,
                stepIndex: 0,
                stepResolved: false,
                startX: ht.heroX,
                startY: ht.heroY,
                targetX: rect.cx,
                targetY: rect.cy,
                heroX: ht.heroX,
                heroY: ht.heroY,
                displayPower: this.state.heroPower
            };

            this.syncUI();
        }

        spawnPopup(x, y, text, color) {
            this.popups.push({
                x: x,
                y: y,
                text: text,
                color: color || "#ffd43b",
                life: 0.95,
                maxLife: 0.95
            });
        }

        spawnConfetti(count) {
            var colors = ["#ff595e", "#ffca3a", "#8ac926", "#1982c4", "#6a4c93", "#ff85a1"];
            for (var i = 0; i < count; i++) {
                this.confetti.push({
                    x: Math.random() * LOGICAL_WIDTH,
                    y: -20 - Math.random() * 140,
                    vx: (Math.random() - 0.5) * 160,
                    vy: 140 + Math.random() * 200,
                    size: 6 + Math.random() * 6,
                    rot: Math.random() * Math.PI * 2,
                    vrot: (Math.random() - 0.5) * 8,
                    color: colors[i % colors.length]
                });
            }
        }

        update(dt) {
            this.elapsed += dt;

            if (this.hintTimer > 0) {
                this.hintTimer = Math.max(0, this.hintTimer - dt);
                if (this.hintTimer === 0) {
                    this.hintFloorId = null;
                }
            }

            if (this.shakeTime > 0) {
                this.shakeTime = Math.max(0, this.shakeTime - dt);
            }

            for (var i = this.popups.length - 1; i >= 0; i--) {
                var p = this.popups[i];
                p.y -= 44 * dt;
                p.life -= dt;
                if (p.life <= 0) {
                    this.popups.splice(i, 1);
                }
            }

            for (var c = this.confetti.length - 1; c >= 0; c--) {
                var cf = this.confetti[c];
                cf.x += cf.vx * dt;
                cf.y += cf.vy * dt;
                cf.rot += cf.vrot * dt;
                if (cf.y > LOGICAL_HEIGHT + 40) {
                    this.confetti.splice(c, 1);
                }
            }

            if (this.anim) {
                this.updateAnimation(dt);
            }
        }

        updateAnimation(dt) {
            var a = this.anim;
            a.timer += dt;

            if (a.phase === "jump") {
                var t = Math.min(1, a.timer / a.duration);
                a.heroX = lerp(a.startX, a.targetX, t);
                a.heroY = lerp(a.startY, a.targetY, t) - Math.sin(t * Math.PI) * 58;
                if (t >= 1) {
                    a.phase = "steps";
                    a.timer = 0;
                    a.duration = 0.36;
                    a.stepIndex = 0;
                    a.stepResolved = false;
                }
                return;
            }

            if (a.phase === "steps") {
                var step = a.result.steps[a.stepIndex];
                if (!a.stepResolved) {
                    a.stepResolved = true;
                    if (step.won) {
                        if (step.entity.type === "enemy") {
                            this.audio.playSlash();
                            this.shakeTime = 0.14;
                            this.shakeIntensity = 6;
                            this.spawnPopup(a.targetX, a.targetY - 24, "+" + step.delta, "#40c057");
                        } else {
                            this.audio.playPowerUp();
                            var label = step.entity.op === "*" ? ("×" + step.entity.value)
                                : step.entity.op === "/" ? ("÷" + step.entity.value)
                                : (step.entity.op + step.entity.value);
                            var col = (step.entity.op === "-" || step.entity.op === "/") ? "#ff6b6b" : "#339af0";
                            this.spawnPopup(a.targetX, a.targetY - 24, label, col);
                        }
                        a.displayPower = step.afterPower;
                    } else {
                        this.audio.playFail();
                        this.shakeTime = 0.38;
                        this.shakeIntensity = 12;
                        a.displayPower = 0;
                        this.finishLoseAnimation(a.result);
                        return;
                    }
                }

                if (a.timer >= a.duration) {
                    a.stepIndex++;
                    if (a.stepIndex < a.result.steps.length) {
                        a.timer = 0;
                        a.stepResolved = false;
                    } else {
                        a.phase = "return";
                        a.timer = 0;
                        a.duration = 0.25;
                    }
                }
                return;
            }

            if (a.phase === "return") {
                var rt = Math.min(1, a.timer / a.duration);
                a.heroX = lerp(a.targetX, a.startX, rt);
                a.heroY = lerp(a.targetY, a.startY, rt) - Math.sin(rt * Math.PI) * 34;
                if (rt >= 1) {
                    this.finalizeWinStep(a.result);
                }
            }
        }

        finishLoseAnimation(result) {
            this.anim = null;
            this.status = "lost";

            var quote = "";
            if (result.failReason === "equal") {
                quote = pickRandom(FAIL_QUOTES_EQUAL);
            } else if (result.failReason === "trap_zero") {
                quote = pickRandom(FAIL_QUOTES_TRAP);
            } else {
                quote = pickRandom(FAIL_QUOTES_TOO_STRONG);
            }

            this.failInfo = {
                reason: result.failReason,
                quote: quote
            };
            this.message = "FAIL!! " + quote + "（「1手戻す」で復帰できます）";
            this.syncUI();
        }

        finalizeWinStep(result) {
            this.state = result.nextState;
            this.anim = null;
            this.computeLayout();

            if (result.grantedKey) {
                this.audio.playKey();
                this.spawnPopup(this.layout.heroTower.heroX, this.layout.heroTower.heroY - 50, "KEY GET!", "#ffd43b");
            }
            if (result.mergedTowerId) {
                this.audio.playTowerMerge();
                this.spawnConfetti(28);
                this.spawnPopup(this.layout.heroTower.heroX, this.layout.heroTower.y - 20, "TOWER MERGED!", "#4dabf7");
            }

            if (result.clearedStage) {
                this.status = "cleared";
                this.audio.playClear();
                this.spawnConfetti(70);
                if (this.mode === "stages") {
                    this.saveClearedStage(this.stageIndex + 1);
                    this.message = "STAGE CLEAR!! 姫を救出した！";
                } else {
                    this.saveBestWave(this.endlessWave);
                    this.message = "WAVE " + this.endlessWave + " CLEAR!! 次のWAVEへ進もう！";
                }
            } else {
                this.status = "playing";
                if (result.mergedTowerId) {
                    this.message = "タワー制圧！ 勇者の塔と合体した！";
                } else if (result.grantedKey) {
                    this.message = "カギを手に入れた！ 施錠された部屋が開いたぞ！";
                } else {
                    this.message = "ナイス勝利！ 次はどこへ行く？";
                }
            }
            this.syncUI();
        }

        undo() {
            if (this.status === "animating" || this.history.length === 0) return;
            var prev = this.history.pop();
            this.state = prev.state;
            this.movesCount = prev.movesCount;
            this.status = "playing";
            this.failInfo = null;
            this.hintFloorId = null;
            this.computeLayout();
            this.message = "1手戻しました。気を取り直して行こう！";
            this.syncUI();
        }

        retry() {
            this.init();
        }

        showHint() {
            if (this.status !== "playing") return;
            var solved = this.core.solveStage(this.state, 15000);
            if (solved.solvable && solved.solution.length > 0) {
                this.hintFloorId = solved.solution[0];
                this.hintTimer = 4.5;
                this.audio.playKey();
                this.message = "ヒント：光っている部屋に突撃してみよう！";
            } else {
                this.hintFloorId = null;
                this.audio.playFail();
                this.message = "おっと！ この状態からは詰みかも…「1手戻す」を試そう！";
            }
            this.syncUI();
        }

        nextStage() {
            if (this.mode === "endless") {
                this.endlessWave++;
                this.saveBestWave(this.endlessWave);
                this.init();
                return;
            }
            if (this.stageIndex + 1 < this.core.getStageCount()) {
                this.stageIndex++;
                this.init();
            } else {
                this.mode = "endless";
                this.endlessWave = 1;
                this.init();
            }
        }

        setMode(mode) {
            this.mode = mode === "endless" ? "endless" : "stages";
            this.init();
        }

        setStage(stageIndex) {
            this.mode = "stages";
            this.stageIndex = Math.max(0, Math.min(this.core.getStageCount() - 1, stageIndex));
            this.init();
        }

        toggleMute() {
            var muted = this.audio.toggleMute();
            this.syncUI();
            return muted;
        }

        syncUI() {
            var u = this.ui;
            if (u.stageTitle) {
                u.stageTitle.textContent = this.state.name;
            }
            if (u.powerValue) {
                u.powerValue.textContent = String(this.anim ? this.anim.displayPower : this.state.heroPower);
            }
            if (u.movesValue) {
                u.movesValue.textContent = String(this.movesCount);
            }
            if (u.bestWaveValue) {
                u.bestWaveValue.textContent = "WAVE " + this.bestEndlessWave;
            }
            if (u.message) {
                u.message.textContent = this.message;
            }
            if (u.undoButton) {
                u.undoButton.disabled = this.status === "animating" || this.history.length === 0;
            }
            if (u.hintButton) {
                u.hintButton.disabled = this.status !== "playing";
            }
            if (u.nextButton) {
                u.nextButton.hidden = this.status !== "cleared";
                if (this.mode === "endless") {
                    u.nextButton.textContent = "次のWAVEへ →";
                } else if (this.stageIndex + 1 < this.core.getStageCount()) {
                    u.nextButton.textContent = "次のステージへ →";
                } else {
                    u.nextButton.textContent = "エンドレスへ挑戦 →";
                }
            }
            if (u.modeSelect) {
                u.modeSelect.value = this.mode;
            }
            if (u.stageSelect) {
                u.stageSelect.disabled = this.mode === "endless";
                u.stageSelect.value = String(this.stageIndex);
            }
            if (u.muteButton) {
                u.muteButton.textContent = this.audio.muted ? "🔇 音OFF" : "🔊 音ON";
            }
        }

        render() {
            var ctx = this.ctx;
            ctx.save();
            ctx.scale(this.dpr, this.dpr);

            if (this.shakeTime > 0) {
                var sx = (Math.random() - 0.5) * this.shakeIntensity * 2;
                var sy = (Math.random() - 0.5) * this.shakeIntensity * 2;
                ctx.translate(sx, sy);
            }

            this.drawBackground(ctx);
            this.drawHeroTower(ctx);
            this.drawEnemyTowers(ctx);
            this.drawActiveHero(ctx);
            this.drawPopups(ctx);
            this.drawConfetti(ctx);
            this.drawOverlayBanner(ctx);

            ctx.restore();
        }

        drawBackground(ctx) {
            var sky = ctx.createLinearGradient(0, 0, 0, LOGICAL_HEIGHT);
            sky.addColorStop(0, "#6ec6ff");
            sky.addColorStop(0.75, "#c5eaff");
            sky.addColorStop(1, "#e8f8ff");
            ctx.fillStyle = sky;
            ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);

            // Drifting clouds
            ctx.fillStyle = "rgba(255,255,255,0.85)";
            for (var i = 0; i < 4; i++) {
                var cx = ((i * 270 + this.elapsed * (10 + i * 3)) % (LOGICAL_WIDTH + 160)) - 80;
                var cy = 65 + (i % 2) * 48;
                ctx.beginPath();
                ctx.arc(cx, cy, 26, 0, Math.PI * 2);
                ctx.arc(cx + 24, cy - 8, 30, 0, Math.PI * 2);
                ctx.arc(cx + 52, cy, 24, 0, Math.PI * 2);
                ctx.fill();
            }

            // Distant hills
            ctx.fillStyle = "#8ce99a";
            ctx.beginPath();
            ctx.ellipse(220, 540, 280, 95, 0, 0, Math.PI * 2);
            ctx.ellipse(720, 545, 320, 105, 0, 0, Math.PI * 2);
            ctx.fill();

            // Ground
            ctx.fillStyle = "#51cf66";
            ctx.fillRect(0, 534, LOGICAL_WIDTH, 66);
            ctx.fillStyle = "#40c057";
            ctx.fillRect(0, 534, LOGICAL_WIDTH, 8);
        }

        drawHeroTower(ctx) {
            var ht = this.layout.heroTower;
            // Stone body
            ctx.fillStyle = "#dee2e6";
            ctx.strokeStyle = "#495057";
            ctx.lineWidth = 3;
            drawRoundedRect(ctx, ht.x, ht.y, ht.w, ht.h, 8);
            ctx.fill();
            ctx.stroke();

            // Brick lines
            ctx.strokeStyle = "rgba(73,80,87,0.22)";
            ctx.lineWidth = 1.5;
            for (var y = ht.y + 30; y < ht.y + ht.h; y += 30) {
                ctx.beginPath();
                ctx.moveTo(ht.x + 8, y);
                ctx.lineTo(ht.x + ht.w - 8, y);
                ctx.stroke();
            }

            // Blue castle roof
            ctx.fillStyle = "#228be6";
            ctx.strokeStyle = "#1864ab";
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.moveTo(ht.x - 14, ht.y + 4);
            ctx.lineTo(ht.x + ht.w / 2, ht.y - 54);
            ctx.lineTo(ht.x + ht.w + 14, ht.y + 4);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();

            // Flag
            ctx.fillStyle = "#ffd43b";
            ctx.fillRect(ht.x + ht.w / 2 - 2, ht.y - 78, 4, 24);
            ctx.beginPath();
            ctx.moveTo(ht.x + ht.w / 2 + 2, ht.y - 78);
            ctx.lineTo(ht.x + ht.w / 2 + 28, ht.y - 69);
            ctx.lineTo(ht.x + ht.w / 2 + 2, ht.y - 60);
            ctx.closePath();
            ctx.fill();

            // Label
            ctx.fillStyle = "#1864ab";
            ctx.font = "bold 14px sans-serif";
            ctx.textAlign = "center";
            ctx.fillText("勇者タワー", ht.x + ht.w / 2, 560);
        }

        drawEnemyTowers(ctx) {
            var unlockedIds = this.core.getUnlockedFloorIds(this.state);

            for (var t = 0; t < this.layout.towers.length; t++) {
                var tw = this.layout.towers[t];
                ctx.save();
                if (tw.merged) {
                    ctx.globalAlpha = 0.42;
                }

                // Tower outer wall
                ctx.fillStyle = tw.merged ? "#d0ebff" : "#adb5bd";
                ctx.strokeStyle = tw.merged ? "#339af0" : "#343a40";
                ctx.lineWidth = 3;
                drawRoundedRect(ctx, tw.x, tw.y, tw.w, tw.h, 8);
                ctx.fill();
                ctx.stroke();

                // Roof
                ctx.fillStyle = tw.hasBoss ? "#9c36b5" : "#e03131";
                ctx.strokeStyle = "#212529";
                ctx.lineWidth = 3;
                ctx.beginPath();
                ctx.moveTo(tw.x - 10, tw.y + 4);
                ctx.lineTo(tw.x + tw.w / 2, tw.y - 44);
                ctx.lineTo(tw.x + tw.w + 10, tw.y + 4);
                ctx.closePath();
                ctx.fill();
                ctx.stroke();

                // Tower name
                ctx.fillStyle = "#212529";
                ctx.font = "bold 14px sans-serif";
                ctx.textAlign = "center";
                ctx.fillText(tw.name, tw.x + tw.w / 2, 560);

                // Floors
                for (var f = 0; f < tw.floors.length; f++) {
                    var rect = tw.floors[f];
                    var entry = this.core.findFloorEntry(this.state, rect.id);
                    var fl = entry.floor;
                    var isUnlocked = unlockedIds.indexOf(fl.id) !== -1;
                    var isTarget = (this.drag.active && this.drag.hoverFloorId === fl.id) ||
                                   (!this.drag.active && this.hoverFloorId === fl.id);
                    var isHint = this.hintFloorId === fl.id;

                    this.drawFloorRoom(ctx, rect, fl, isUnlocked, isTarget, isHint);
                }
                ctx.restore();
            }
        }

        drawFloorRoom(ctx, rect, fl, isUnlocked, isTarget, isHint) {
            ctx.save();
            // Room background
            if (fl.cleared) {
                ctx.fillStyle = "#e9ecef";
            } else if (fl.isBoss) {
                ctx.fillStyle = "#fff0f6";
            } else {
                ctx.fillStyle = "#fff9db";
            }

            drawRoundedRect(ctx, rect.x, rect.y, rect.w, rect.h, 8);
            ctx.fill();

            if (isHint && !fl.cleared) {
                var pulse = 0.5 + 0.5 * Math.sin(this.elapsed * 8);
                ctx.strokeStyle = "#fcc419";
                ctx.lineWidth = 4 + pulse * 3;
                ctx.stroke();
            } else if (isTarget && !fl.cleared) {
                ctx.strokeStyle = "#339af0";
                ctx.lineWidth = 4;
                ctx.stroke();
            } else {
                ctx.strokeStyle = "#495057";
                ctx.lineWidth = 2;
                ctx.stroke();
            }

            if (fl.cleared) {
                ctx.fillStyle = "#868e96";
                ctx.font = "bold 15px sans-serif";
                ctx.textAlign = "center";
                ctx.fillText("CLEARED!", rect.cx, rect.cy + 5);
                ctx.restore();
                return;
            }

            // Draw entities inside room
            var count = fl.entities.length;
            var spacing = rect.w / (count + 1);
            for (var i = 0; i < count; i++) {
                var ex = rect.x + spacing * (i + 1) - (fl.hasPrincess ? 14 : 0);
                var ey = rect.cy + 6;
                var ent = fl.entities[i];
                if (ent.type === "enemy") {
                    this.drawEnemy(ctx, ex, ey, ent.kind, ent.power);
                } else {
                    this.drawItem(ctx, ex, ey, ent);
                }
                if (i < count - 1) {
                    ctx.fillStyle = "#495057";
                    ctx.font = "bold 16px sans-serif";
                    ctx.textAlign = "center";
                    ctx.fillText("▶", rect.x + spacing * (i + 1.5), ey + 4);
                }
            }

            if (fl.hasPrincess) {
                this.drawPrincess(ctx, rect.x + rect.w - 30, rect.cy + 8);
            }

            if (fl.grantsKey) {
                ctx.fillStyle = "#ffd43b";
                ctx.strokeStyle = "#212529";
                ctx.lineWidth = 1.5;
                ctx.font = "bold 12px sans-serif";
                ctx.textAlign = "left";
                ctx.fillText("🔑", rect.x + 6, rect.y + 16);
            }

            // Lock overlay
            if (!isUnlocked) {
                ctx.fillStyle = "rgba(33, 37, 41, 0.45)";
                drawRoundedRect(ctx, rect.x, rect.y, rect.w, rect.h, 8);
                ctx.fill();

                ctx.fillStyle = "#ffffff";
                ctx.font = "bold 13px sans-serif";
                ctx.textAlign = "center";
                var lockMsg = fl.requiresClearOthers ? "🔒 他を全滅で解放" : "🔒 カギが必要";
                ctx.fillText(lockMsg, rect.cx, rect.cy + 5);
            }

            if (isHint && isUnlocked) {
                ctx.fillStyle = "#e67700";
                ctx.font = "bold 13px sans-serif";
                ctx.textAlign = "center";
                ctx.fillText("▼ ここだ！", rect.cx, rect.y - 4);
            }

            ctx.restore();
        }

        drawEnemy(ctx, x, y, kind, power) {
            ctx.save();
            var colorMap = {
                slime: "#51cf66",
                goblin: "#82c91e",
                skeleton: "#f1f3f5",
                orc: "#9775fa",
                dragon: "#ff6b6b",
                boss: "#ae3ec9"
            };
            var bodyColor = colorMap[kind] || "#ff6b6b";
            var radius = kind === "boss" || kind === "dragon" ? 20 : 16;

            // Body
            ctx.fillStyle = bodyColor;
            ctx.strokeStyle = "#212529";
            ctx.lineWidth = 2.5;
            ctx.beginPath();
            ctx.arc(x, y, radius, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();

            // Horns for boss/dragon/orc
            if (kind === "boss" || kind === "dragon" || kind === "orc") {
                ctx.fillStyle = "#ffd43b";
                ctx.beginPath();
                ctx.moveTo(x - radius + 4, y - radius + 6);
                ctx.lineTo(x - radius - 3, y - radius - 8);
                ctx.lineTo(x - 4, y - radius + 2);
                ctx.fill();
                ctx.beginPath();
                ctx.moveTo(x + radius - 4, y - radius + 6);
                ctx.lineTo(x + radius + 3, y - radius - 8);
                ctx.lineTo(x + 4, y - radius + 2);
                ctx.fill();
            }

            // Angry eyes
            ctx.fillStyle = "#212529";
            ctx.beginPath();
            ctx.arc(x - 5, y - 3, 2.5, 0, Math.PI * 2);
            ctx.arc(x + 5, y - 3, 2.5, 0, Math.PI * 2);
            ctx.fill();

            // Red power badge
            ctx.fillStyle = "#e03131";
            ctx.strokeStyle = "#ffffff";
            ctx.lineWidth = 2;
            drawRoundedRect(ctx, x - 22, y - radius - 22, 44, 19, 6);
            ctx.fill();
            ctx.stroke();

            ctx.fillStyle = "#ffffff";
            ctx.font = "bold 13px sans-serif";
            ctx.textAlign = "center";
            ctx.fillText(String(power), x, y - radius - 8);
            ctx.restore();
        }

        drawItem(ctx, x, y, ent) {
            ctx.save();
            var isBad = ent.op === "-" || ent.op === "/";
            var bg = isBad ? "#7048e8" : "#228be6";
            var label = ent.op === "*" ? ("×" + ent.value)
                      : ent.op === "/" ? ("÷" + ent.value)
                      : (ent.op + ent.value);

            ctx.fillStyle = bg;
            ctx.strokeStyle = "#ffffff";
            ctx.lineWidth = 2.5;
            drawRoundedRect(ctx, x - 24, y - 16, 48, 32, 10);
            ctx.fill();
            ctx.stroke();

            ctx.fillStyle = "#ffffff";
            ctx.font = "bold 16px sans-serif";
            ctx.textAlign = "center";
            ctx.fillText(label, x, y + 6);
            ctx.restore();
        }

        drawPrincess(ctx, x, y) {
            ctx.save();
            // Dress
            ctx.fillStyle = "#f06595";
            ctx.strokeStyle = "#212529";
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(x, y - 6);
            ctx.lineTo(x - 12, y + 18);
            ctx.lineTo(x + 12, y + 18);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();

            // Head
            ctx.fillStyle = "#ffe8cc";
            ctx.beginPath();
            ctx.arc(x, y - 12, 9, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();

            // Crown
            ctx.fillStyle = "#ffd43b";
            ctx.beginPath();
            ctx.moveTo(x - 6, y - 20);
            ctx.lineTo(x - 3, y - 27);
            ctx.lineTo(x, y - 21);
            ctx.lineTo(x + 3, y - 27);
            ctx.lineTo(x + 6, y - 20);
            ctx.closePath();
            ctx.fill();
            ctx.restore();
        }

        drawActiveHero(ctx) {
            var ht = this.layout.heroTower;
            var hx = ht.heroX;
            var hy = ht.heroY;
            var mood = "normal";
            var bubble = "";
            var power = this.state.heroPower;

            if (this.anim) {
                hx = this.anim.heroX;
                hy = this.anim.heroY;
                power = this.anim.displayPower;
                mood = "confident";
            } else if (this.drag.active) {
                hx = this.drag.x;
                hy = this.drag.y;
                var reaction = this.evaluateHoverReaction(this.drag.hoverFloorId);
                mood = reaction.mood;
                bubble = this.drag.bubbleText;
            } else if (this.status === "lost") {
                mood = "ko";
                power = 0;
            } else if (this.status === "cleared") {
                mood = "victory";
            } else if (this.hoverFloorId) {
                var hoverReaction = this.evaluateHoverReaction(this.hoverFloorId);
                mood = hoverReaction.mood;
                bubble = hoverReaction.bubble;
            }

            ctx.save();
            if (mood === "panic") {
                hx += Math.sin(this.elapsed * 45) * 3;
            }
            if (mood === "ko") {
                ctx.translate(hx, hy + 14);
                ctx.rotate(-0.45);
                ctx.translate(-hx, -(hy + 14));
            }

            // Blue cape
            ctx.fillStyle = "#1c7ed6";
            ctx.beginPath();
            ctx.moveTo(hx - 14, hy - 4);
            ctx.lineTo(hx - 22, hy + 22);
            ctx.lineTo(hx + 22, hy + 22);
            ctx.lineTo(hx + 14, hy - 4);
            ctx.closePath();
            ctx.fill();

            // Body & Helmet
            ctx.fillStyle = "#ffe8cc";
            ctx.strokeStyle = "#212529";
            ctx.lineWidth = 2.5;
            ctx.beginPath();
            ctx.arc(hx, hy - 8, 16, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();

            ctx.fillStyle = "#adb5bd";
            ctx.beginPath();
            ctx.arc(hx, hy - 12, 16, Math.PI, 0);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();

            // Eyes by mood
            ctx.fillStyle = "#212529";
            if (mood === "ko") {
                ctx.font = "bold 12px sans-serif";
                ctx.textAlign = "center";
                ctx.fillText("×  ×", hx, hy - 4);
            } else if (mood === "panic") {
                ctx.fillStyle = "#ffffff";
                ctx.beginPath();
                ctx.arc(hx - 5, hy - 6, 4, 0, Math.PI * 2);
                ctx.arc(hx + 5, hy - 6, 4, 0, Math.PI * 2);
                ctx.fill();
                ctx.fillStyle = "#212529";
                ctx.beginPath();
                ctx.arc(hx - 5, hy - 6, 1.5, 0, Math.PI * 2);
                ctx.arc(hx + 5, hy - 6, 1.5, 0, Math.PI * 2);
                ctx.fill();
                // Sweat drop
                ctx.fillStyle = "#4dabf7";
                ctx.beginPath();
                ctx.arc(hx + 18, hy - 14, 4, 0, Math.PI * 2);
                ctx.fill();
            } else {
                ctx.beginPath();
                ctx.arc(hx - 5, hy - 6, 2.5, 0, Math.PI * 2);
                ctx.arc(hx + 5, hy - 6, 2.5, 0, Math.PI * 2);
                ctx.fill();
            }

            // Sword
            ctx.fillStyle = "#ffd43b";
            ctx.strokeStyle = "#212529";
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(hx + 16, hy + 6);
            ctx.lineTo(hx + 28, hy - 14);
            ctx.lineTo(hx + 22, hy + 10);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();

            // Blue power badge
            ctx.fillStyle = mood === "panic" ? "#fd7e14" : "#228be6";
            ctx.strokeStyle = "#ffffff";
            ctx.lineWidth = 2.5;
            drawRoundedRect(ctx, hx - 26, hy - 48, 52, 22, 7);
            ctx.fill();
            ctx.stroke();

            ctx.fillStyle = "#ffffff";
            ctx.font = "bold 14px sans-serif";
            ctx.textAlign = "center";
            ctx.fillText(String(power), hx, hy - 32);

            // Speech bubble
            if (bubble) {
                var bw = Math.max(96, bubble.length * 14 + 22);
                var bx = Math.max(12, Math.min(LOGICAL_WIDTH - bw - 12, hx - bw / 2));
                var by = hy - 86;
                ctx.fillStyle = "#ffffff";
                ctx.strokeStyle = "#212529";
                ctx.lineWidth = 2;
                drawRoundedRect(ctx, bx, by, bw, 28, 10);
                ctx.fill();
                ctx.stroke();

                ctx.fillStyle = mood === "panic" ? "#e03131" : "#1864ab";
                ctx.font = "bold 13px sans-serif";
                ctx.fillText(bubble, bx + bw / 2, by + 19);
            }

            ctx.restore();
        }

        drawPopups(ctx) {
            for (var i = 0; i < this.popups.length; i++) {
                var p = this.popups[i];
                ctx.save();
                ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
                ctx.font = "900 22px sans-serif";
                ctx.textAlign = "center";
                ctx.strokeStyle = "#212529";
                ctx.lineWidth = 4;
                ctx.strokeText(p.text, p.x, p.y);
                ctx.fillStyle = p.color;
                ctx.fillText(p.text, p.x, p.y);
                ctx.restore();
            }
        }

        drawConfetti(ctx) {
            for (var i = 0; i < this.confetti.length; i++) {
                var cf = this.confetti[i];
                ctx.save();
                ctx.translate(cf.x, cf.y);
                ctx.rotate(cf.rot);
                ctx.fillStyle = cf.color;
                ctx.fillRect(-cf.size / 2, -cf.size / 4, cf.size, cf.size / 2);
                ctx.restore();
            }
        }

        drawOverlayBanner(ctx) {
            if (this.status === "lost") {
                ctx.save();
                ctx.fillStyle = "rgba(0,0,0,0.28)";
                ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);

                ctx.translate(LOGICAL_WIDTH / 2, LOGICAL_HEIGHT / 2 - 20);
                ctx.rotate(-0.08);
                ctx.fillStyle = "#e03131";
                ctx.strokeStyle = "#ffffff";
                ctx.lineWidth = 8;
                drawRoundedRect(ctx, -155, -52, 310, 104, 16);
                ctx.fill();
                ctx.stroke();

                ctx.fillStyle = "#ffffff";
                ctx.font = "900 54px sans-serif";
                ctx.textAlign = "center";
                ctx.fillText("FAIL!!", 0, 18);
                ctx.restore();
            } else if (this.status === "cleared") {
                ctx.save();
                ctx.fillStyle = "rgba(255, 255, 255, 0.16)";
                ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);

                ctx.translate(LOGICAL_WIDTH / 2, 118);
                ctx.fillStyle = "#ffd43b";
                ctx.strokeStyle = "#e67700";
                ctx.lineWidth = 6;
                drawRoundedRect(ctx, -210, -42, 420, 84, 18);
                ctx.fill();
                ctx.stroke();

                ctx.fillStyle = "#212529";
                ctx.font = "900 38px sans-serif";
                ctx.textAlign = "center";
                ctx.fillText("STAGE CLEAR!!", 0, 13);
                ctx.restore();
            }
        }
    }

    // External event handlers per AGENTS.md
    function onCanvasPointerDown(game, event) {
        game.handlePointerDown(event);
    }

    function onCanvasPointerMove(game, event) {
        game.handlePointerMove(event);
    }

    function onCanvasPointerUp(game, event) {
        game.handlePointerUp(event);
    }

    function onUndoClick(game) {
        game.undo();
    }

    function onRetryClick(game) {
        game.retry();
    }

    function onHintClick(game) {
        game.showHint();
    }

    function onNextClick(game) {
        game.nextStage();
    }

    function onMuteClick(game) {
        game.toggleMute();
    }

    function onModeChange(game, modeSelect) {
        if (modeSelect) {
            game.setMode(modeSelect.value);
        }
    }

    function onStageChange(game, stageSelect) {
        if (stageSelect) {
            game.setStage(Number(stageSelect.value));
        }
    }

    function onKeyDown(game, event) {
        if (event.target && (event.target.tagName === "INPUT" || event.target.tagName === "SELECT" || event.target.tagName === "TEXTAREA")) {
            return;
        }
        var key = event.key.toLowerCase();
        if (key === "z" || key === "backspace") {
            event.preventDefault();
            game.undo();
        } else if (key === "r") {
            event.preventDefault();
            game.retry();
        } else if (key === "h") {
            event.preventDefault();
            game.showHint();
        } else if (key === "m") {
            event.preventDefault();
            game.toggleMute();
        } else if ((key === "enter" || key === " ") && game.status === "cleared") {
            event.preventDefault();
            game.nextStage();
        }
    }

    globalThis.TowerHeroGame = TowerHeroGame;

    if (typeof document !== "undefined") {
        document.addEventListener("DOMContentLoaded", function () {
            try {
                var canvas = document.getElementById("towerCanvas");
                if (!canvas) {
                    throw new Error("towerCanvas element is missing");
                }
                var ui = {
                    stageTitle: document.getElementById("stageTitle"),
                    powerValue: document.getElementById("powerValue"),
                    movesValue: document.getElementById("movesValue"),
                    bestWaveValue: document.getElementById("bestWaveValue"),
                    message: document.getElementById("gameMessage"),
                    undoButton: document.getElementById("undoButton"),
                    retryButton: document.getElementById("retryButton"),
                    hintButton: document.getElementById("hintButton"),
                    nextButton: document.getElementById("nextButton"),
                    muteButton: document.getElementById("muteButton"),
                    modeSelect: document.getElementById("modeSelect"),
                    stageSelect: document.getElementById("stageSelect")
                };

                var core = getCore();
                if (ui.stageSelect) {
                    ui.stageSelect.innerHTML = "";
                    for (var i = 0; i < core.getStageCount(); i++) {
                        var st = core.getStage(i);
                        var opt = document.createElement("option");
                        opt.value = String(i);
                        opt.textContent = st.name;
                        ui.stageSelect.appendChild(opt);
                    }
                }

                var game = new TowerHeroGame(canvas, ui, {
                    mode: ui.modeSelect ? ui.modeSelect.value : "stages",
                    stageIndex: ui.stageSelect ? Number(ui.stageSelect.value) : 0
                });

                canvas.addEventListener("pointerdown", function (e) { onCanvasPointerDown(game, e); });
                canvas.addEventListener("pointermove", function (e) { onCanvasPointerMove(game, e); });
                canvas.addEventListener("pointerup", function (e) { onCanvasPointerUp(game, e); });
                canvas.addEventListener("pointercancel", function (e) { onCanvasPointerUp(game, e); });

                if (ui.undoButton) ui.undoButton.addEventListener("click", function () { onUndoClick(game); });
                if (ui.retryButton) ui.retryButton.addEventListener("click", function () { onRetryClick(game); });
                if (ui.hintButton) ui.hintButton.addEventListener("click", function () { onHintClick(game); });
                if (ui.nextButton) ui.nextButton.addEventListener("click", function () { onNextClick(game); });
                if (ui.muteButton) ui.muteButton.addEventListener("click", function () { onMuteClick(game); });
                if (ui.modeSelect) ui.modeSelect.addEventListener("change", function () { onModeChange(game, ui.modeSelect); });
                if (ui.stageSelect) ui.stageSelect.addEventListener("change", function () { onStageChange(game, ui.stageSelect); });

                document.addEventListener("keydown", function (e) { onKeyDown(game, e); });
                window.addEventListener("pagehide", function () { game.destroy(); });
            } catch (error) {
                console.error(error);
                var msgEl = document.getElementById("gameMessage");
                if (msgEl) {
                    msgEl.textContent = "ゲームの初期化に失敗しました。ページを再読み込みしてください。";
                }
            }
        });
    }
})();
