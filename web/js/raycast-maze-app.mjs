import {
    createEnemy,
    moveCircle,
    normalizeAngle,
    parseLevel,
    shotHitsEnemy,
    stepEnemy
} from "./raycast-maze-core.mjs";
import { LEVELS } from "./raycast-maze-levels.mjs";
import { RaycastMazeRenderer } from "./raycast-maze-renderer.mjs";

const PLAYER_RADIUS = 0.22;
const MOVE_SPEED = 2.7;
const TURN_SPEED = 2.5;
const WEAPON_DAMAGE = 34;
const FIRE_INTERVAL = 0.27;
const START_HP = 100;
const START_AMMO = 28;
const ENEMY_NAMES = { slime: "スライム", goblin: "ゴブリン", brute: "ブルート" };

class SoundFX {
    constructor() {
        this.ctx = null;
        this.master = null;
        this.muted = false;
    }

    ensure() {
        if (this.muted) return null;
        try {
            if (!this.ctx) {
                const AudioContextClass = window.AudioContext || window.webkitAudioContext;
                if (!AudioContextClass) return null;
                this.ctx = new AudioContextClass();
                this.master = this.ctx.createGain();
                this.master.gain.value = 0.45;
                this.master.connect(this.ctx.destination);
            }
            if (this.ctx.state === "suspended") this.ctx.resume();
            return this.ctx;
        } catch {
            return null;
        }
    }

    tone(frequency, duration, type, volume, slideTo, delay) {
        const ctx = this.ensure();
        if (!ctx || !this.master) return;
        const start = ctx.currentTime + (delay || 0);
        const oscillator = ctx.createOscillator();
        const gain = ctx.createGain();
        oscillator.type = type || "square";
        oscillator.frequency.setValueAtTime(frequency, start);
        if (slideTo) oscillator.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), start + duration);
        gain.gain.setValueAtTime(volume || 0.15, start);
        gain.gain.exponentialRampToValueAtTime(0.001, start + duration);
        oscillator.connect(gain);
        gain.connect(this.master);
        oscillator.start(start);
        oscillator.stop(start + duration + 0.02);
    }

    noise(duration, volume) {
        const ctx = this.ensure();
        if (!ctx || !this.master) return;
        const length = Math.floor(ctx.sampleRate * duration);
        const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length);
        const source = ctx.createBufferSource();
        source.buffer = buffer;
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(volume, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);
        source.connect(gain);
        gain.connect(this.master);
        source.start();
    }

    shot() { this.noise(0.13, 0.32); this.tone(170, 0.09, "sawtooth", 0.12, 55, 0); }
    dry() { this.tone(900, 0.05, "square", 0.1, null, 0); }
    hit() { this.tone(330, 0.06, "square", 0.12, null, 0); }
    enemyDown() { this.tone(220, 0.25, "sawtooth", 0.16, 40, 0); }
    pickup() { this.tone(660, 0.08, "sine", 0.16, null, 0); this.tone(990, 0.12, "sine", 0.16, null, 0.07); }
    hurt() { this.tone(110, 0.14, "sawtooth", 0.18, 60, 0); }
    clear() {
        this.tone(523, 0.12, "square", 0.14, null, 0);
        this.tone(659, 0.12, "square", 0.14, null, 0.11);
        this.tone(784, 0.2, "square", 0.16, null, 0.22);
    }
    setMuted(muted) {
        this.muted = muted;
        if (this.master) this.master.gain.value = muted ? 0 : 0.45;
        return this.muted;
    }
}

export class RaycastMazeGame {
    constructor(canvas, ui) {
        if (!canvas) throw new TypeError("RaycastMazeGame requires a canvas element");
        this.canvas = canvas;
        this.renderer = new RaycastMazeRenderer(canvas);
        this.ui = ui || {};
        this.sound = new SoundFX();
        this.keys = new Set();
        this.touch = { forward: false, left: false, right: false, fire: false };
        this.drag = null;
        this.rafId = null;
        this.lastTimestamp = null;
        this.destroyed = false;
        this.showMinimap = false;
        this.mode = "title";
        this.levelIndex = 0;
        this.score = 0;
        this.elapsed = 0;
        this.kills = 0;
        this.maxHp = START_HP;
        this.player = { x: 1.5, y: 1.5, angle: 0, hp: START_HP };
        this.ammo = START_AMMO;
        this.hasKey = false;
        this.message = "";
        this.level = null;
        this.enemies = [];
        this.pickups = [];
        this.keyItem = null;
        this.exitPoint = { x: 1.5, y: 1.5 };
        this.fireCooldown = 0;
        this.recoilTimer = 0;
        this.muzzleTimer = 0;
        this.hitMarkerTimer = 0;
        this.damageFlash = 0;
        this.moving = false;
        this.exitHintShown = false;
        this.init();
    }

    init() {
        this.stopLoop();
        this.levelIndex = 0;
        this.score = 0;
        this.elapsed = 0;
        this.kills = 0;
        this.maxHp = START_HP;
        this.player.hp = START_HP;
        this.ammo = START_AMMO;
        this.mode = "playing";
        this.loadFloor(0);
        this.message = this.level.name + "：鍵を探して出口ポータルへ進もう";
        this.syncHUD();
        this.startLoop();
    }

    loadFloor(index) {
        const level = parseLevel(LEVELS[index]);
        this.level = level;
        this.player.x = level.playerStart.x;
        this.player.y = level.playerStart.y;
        this.player.angle = level.playerStart.angle;
        this.enemies = level.enemies.map((enemy) => createEnemy(enemy.type, enemy.x, enemy.y));
        this.pickups = level.pickups.map((pickup) => Object.assign({}, pickup, { taken: false }));
        this.keyItem = Object.assign({}, level.key, { type: "key", taken: false });
        this.exitPoint = { x: level.exit.x, y: level.exit.y };
        this.hasKey = false;
        this.fireCooldown = 0;
        this.recoilTimer = 0;
        this.muzzleTimer = 0;
        this.hitMarkerTimer = 0;
        this.damageFlash = 0;
        this.moving = false;
        this.exitHintShown = false;
        this.keys.clear();
        this.touch.fire = false;
    }

    restartFloor() {
        this.player.hp = this.maxHp;
        this.ammo = Math.max(this.ammo, 16);
        this.score = Math.max(0, this.score - 300);
        this.mode = "playing";
        this.loadFloor(this.levelIndex);
        this.message = "フロアをやり直しました。鍵を探して出口へ進もう";
        this.syncHUD();
    }

    advanceFloor() {
        if (this.levelIndex >= LEVELS.length - 1) {
            this.mode = "clear";
            this.score += this.player.hp * 5;
            this.message = "全フロア制覇！おめでとう";
            this.sound.clear();
            this.syncHUD();
            return;
        }
        this.levelIndex += 1;
        this.player.hp = Math.min(this.maxHp, this.player.hp + 25);
        this.ammo += 8;
        this.loadFloor(this.levelIndex);
        this.message = this.level.name + "：鍵を探して出口ポータルへ進もう";
        this.sound.pickup();
    }

    startLoop() {
        if (this.rafId !== null) return;
        this.lastTimestamp = null;
        const tick = (timestamp) => {
            this.frame(timestamp);
            if (!this.destroyed) {
                this.rafId = requestAnimationFrame(tick);
            }
        };
        this.rafId = requestAnimationFrame(tick);
    }

    stopLoop() {
        if (this.rafId !== null) {
            cancelAnimationFrame(this.rafId);
            this.rafId = null;
        }
        this.lastTimestamp = null;
    }

    frame(timestamp) {
        if (this.destroyed) return;
        let dt = 0;
        if (this.lastTimestamp !== null) {
            dt = Math.min(0.05, Math.max(0, (timestamp - this.lastTimestamp) / 1000));
        }
        this.lastTimestamp = timestamp;
        if (this.mode === "playing") this.update(dt);
        this.renderer.draw({
            grid: this.level.grid,
            width: this.level.width,
            height: this.level.height,
            theme: this.level.theme,
            player: this.player,
            enemies: this.enemies,
            pickups: this.pickups,
            key: this.keyItem,
            exit: this.exitPoint,
            hasKey: this.hasKey,
            time: this.elapsed,
            moving: this.moving,
            weaponRecoil: Math.max(0, this.recoilTimer) / 0.16,
            muzzleTimer: this.muzzleTimer,
            hitMarkerTimer: this.hitMarkerTimer,
            damageFlash: this.damageFlash,
            showMinimap: this.showMinimap,
            mode: this.mode
        });
        this.syncHUD();
    }

    update(dt) {
        this.elapsed += dt;
        this.fireCooldown = Math.max(0, this.fireCooldown - dt);
        this.recoilTimer = Math.max(0, this.recoilTimer - dt);
        this.muzzleTimer = Math.max(0, this.muzzleTimer - dt);
        this.hitMarkerTimer = Math.max(0, this.hitMarkerTimer - dt);
        this.damageFlash = Math.max(0, this.damageFlash - dt * 1.6);
        if (this.touch.fire) this.shoot();

        const turn = (this.keys.has("ArrowLeft") || this.touch.left ? -1 : 0) +
            (this.keys.has("ArrowRight") || this.touch.right ? 1 : 0);
        if (turn !== 0) this.player.angle = normalizeAngle(this.player.angle + turn * TURN_SPEED * dt);

        const forwardInput = (this.keys.has("KeyW") || this.keys.has("ArrowUp") || this.touch.forward ? 1 : 0) -
            (this.keys.has("KeyS") || this.keys.has("ArrowDown") ? 1 : 0);
        const strafeInput = (this.keys.has("KeyD") ? 1 : 0) - (this.keys.has("KeyA") ? 1 : 0);
        const dirX = Math.cos(this.player.angle);
        const dirY = Math.sin(this.player.angle);
        const rightX = -dirY;
        const rightY = dirX;
        let moveX = dirX * forwardInput + rightX * strafeInput;
        let moveY = dirY * forwardInput + rightY * strafeInput;
        const length = Math.hypot(moveX, moveY);
        this.moving = length > 0;
        if (length > 0) {
            moveX = moveX / length * MOVE_SPEED * dt;
            moveY = moveY / length * MOVE_SPEED * dt;
            const next = moveCircle(
                this.level.grid, this.level.width, this.level.height,
                this.player, PLAYER_RADIUS, moveX, moveY
            );
            this.player.x = next.x;
            this.player.y = next.y;
        }

        const world = {
            grid: this.level.grid,
            width: this.level.width,
            height: this.level.height,
            player: this.player
        };
        this.enemies.forEach((enemy) => {
            const result = stepEnemy(enemy, world, dt);
            if (result === "attacked") {
                this.damageFlash = 0.55;
                this.sound.hurt();
                if (this.player.hp <= 0) this.die();
            }
        });
        this.separateEnemies();
        if (this.mode !== "playing") return;

        this.checkPickups();
        this.checkExit();
    }

    separateEnemies() {
        for (let i = 0; i < this.enemies.length; i++) {
            const a = this.enemies[i];
            if (a.hp <= 0) continue;
            for (let j = i + 1; j < this.enemies.length; j++) {
                const b = this.enemies[j];
                if (b.hp <= 0) continue;
                const dx = b.x - a.x;
                const dy = b.y - a.y;
                const dist = Math.hypot(dx, dy);
                const minDist = a.radius + b.radius;
                if (dist <= 0.0001 || dist >= minDist) continue;
                const push = (minDist - dist) / 2;
                const ux = dx / dist;
                const uy = dy / dist;
                a.x -= ux * push;
                a.y -= uy * push;
                b.x += ux * push;
                b.y += uy * push;
            }
        }
    }

    checkPickups() {
        if (this.keyItem && !this.keyItem.taken &&
            Math.hypot(this.keyItem.x - this.player.x, this.keyItem.y - this.player.y) < 0.5) {
            this.keyItem.taken = true;
            this.hasKey = true;
            this.score += 300;
            this.message = "鍵を入手した！出口ポータルへ進もう";
            this.sound.pickup();
        }
        this.pickups.forEach((pickup) => {
            if (pickup.taken) return;
            if (Math.hypot(pickup.x - this.player.x, pickup.y - this.player.y) >= 0.5) return;
            pickup.taken = true;
            if (pickup.type === "health") {
                this.player.hp = Math.min(this.maxHp, this.player.hp + 35);
                this.message = "体力を回復した（+35）";
            } else {
                this.ammo += 12;
                this.message = "弾薬を入手した（+12）";
            }
            this.sound.pickup();
        });
    }

    checkExit() {
        const dist = Math.hypot(this.exitPoint.x - this.player.x, this.exitPoint.y - this.player.y);
        if (dist < 0.55) {
            if (this.hasKey) {
                this.advanceFloor();
            } else if (!this.exitHintShown) {
                this.exitHintShown = true;
                this.message = "ポータルは鍵がないと開かない";
                this.sound.dry();
            }
        } else if (dist > 0.85) {
            this.exitHintShown = false;
        }
    }

    shoot() {
        if (this.mode !== "playing" || this.fireCooldown > 0) return false;
        this.sound.ensure();
        if (this.ammo <= 0) {
            this.fireCooldown = 0.2;
            this.message = "弾薬が尽きた！弾薬アイテムを探そう";
            this.sound.dry();
            return false;
        }
        this.ammo -= 1;
        this.fireCooldown = FIRE_INTERVAL;
        this.recoilTimer = 0.16;
        this.muzzleTimer = 0.07;
        this.sound.shot();

        this.enemies.forEach((enemy) => {
            if (enemy.hp <= 0) return;
            const dist = Math.hypot(enemy.x - this.player.x, enemy.y - this.player.y);
            if (dist <= 9) {
                enemy.alerted = true;
                enemy.lastSeen = { x: this.player.x, y: this.player.y };
            }
        });

        let target = null;
        let targetDist = Infinity;
        this.enemies.forEach((enemy) => {
            if (enemy.hp <= 0) return;
            if (!shotHitsEnemy(this.level.grid, this.level.width, this.level.height, this.player, enemy)) return;
            const dist = Math.hypot(enemy.x - this.player.x, enemy.y - this.player.y);
            if (dist < targetDist) {
                target = enemy;
                targetDist = dist;
            }
        });
        if (!target) return true;

        target.hp -= WEAPON_DAMAGE;
        target.hitFlash = 0.12;
        target.alerted = true;
        target.lastSeen = { x: this.player.x, y: this.player.y };
        this.hitMarkerTimer = 0.18;
        if (target.hp <= 0) {
            this.kills += 1;
            this.score += target.score;
            this.message = ENEMY_NAMES[target.type] + "を倒した（+" + target.score + "）";
            this.sound.enemyDown();
        } else {
            this.message = ENEMY_NAMES[target.type] + "に命中";
            this.sound.hit();
        }
        return true;
    }

    die() {
        if (this.mode !== "playing") return;
        this.mode = "dead";
        this.message = "力尽きた…";
        this.damageFlash = 0.7;
        this.syncHUD();
    }

    setPaused(paused) {
        if (paused && this.mode === "playing") this.mode = "paused";
        else if (!paused && this.mode === "paused") this.mode = "playing";
        this.syncHUD();
    }

    togglePause() {
        if (this.mode === "playing") this.setPaused(true);
        else if (this.mode === "paused") this.setPaused(false);
    }

    toggleMinimap() {
        this.showMinimap = !this.showMinimap;
        this.syncHUD();
        return this.showMinimap;
    }

    toggleMute() {
        const muted = this.sound.setMuted(!this.sound.muted);
        this.syncHUD();
        return muted;
    }

    setTouchControl(name, active) {
        const allowed = ["forward", "left", "right", "fire"];
        if (allowed.indexOf(name) === -1) throw new RangeError("Unknown touch control: " + name);
        this.touch[name] = Boolean(active);
        if (name === "fire" && active) this.shoot();
    }

    handleKeyDown(event) {
        if (!event || !event.code) return;
        const target = event.target;
        const tag = target && target.tagName ? target.tagName : "";
        if (tag === "SELECT" || tag === "INPUT" || tag === "TEXTAREA") return;
        const gameKeys = ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space", "KeyW", "KeyA", "KeyS", "KeyD"];
        if (gameKeys.indexOf(event.code) !== -1) event.preventDefault();
        if (event.repeat) return;
        if (event.code === "Space") {
            this.sound.ensure();
            this.shoot();
        } else if (event.code === "KeyP" || event.code === "Escape") {
            this.togglePause();
        } else if (event.code === "KeyM") {
            this.toggleMinimap();
        }
        this.keys.add(event.code);
    }

    handleKeyUp(event) {
        if (event && event.code) this.keys.delete(event.code);
    }

    handlePointerDown(event) {
        if (!event || event.button !== undefined && event.button !== 0) return;
        this.sound.ensure();
        this.drag = {
            id: event.pointerId,
            lastX: event.clientX,
            lastY: event.clientY,
            moved: 0,
            startedAt: performance.now()
        };
        try { this.canvas.setPointerCapture(event.pointerId); } catch { /* capture is optional */ }
    }

    handlePointerMove(event) {
        if (!this.drag || !event || event.pointerId !== this.drag.id) return;
        const dx = event.clientX - this.drag.lastX;
        const dy = event.clientY - this.drag.lastY;
        this.drag.lastX = event.clientX;
        this.drag.lastY = event.clientY;
        this.drag.moved += Math.abs(dx) + Math.abs(dy);
        if (this.mode === "playing") {
            this.player.angle = normalizeAngle(this.player.angle + dx * 0.005);
        }
    }

    handlePointerUp(event) {
        if (!this.drag || !event || event.pointerId !== this.drag.id) return;
        const quickTap = this.drag.moved < 8 && performance.now() - this.drag.startedAt < 350;
        this.drag = null;
        if (quickTap) this.shoot();
    }

    handlePointerCancel(event) {
        if (this.drag && event && event.pointerId === this.drag.id) this.drag = null;
    }

    setText(element, value) {
        if (element && element.textContent !== String(value)) element.textContent = String(value);
    }

    formatTime(seconds) {
        const total = Math.floor(Math.max(0, seconds));
        const minutes = Math.floor(total / 60);
        const rest = total % 60;
        return (minutes < 10 ? "0" : "") + minutes + ":" + (rest < 10 ? "0" : "") + rest;
    }

    syncHUD() {
        if (!this.level || !this.ui) return;
        this.setText(this.ui.hpText, Math.max(0, Math.round(this.player.hp)));
        if (this.ui.hpBar) {
            const ratio = Math.max(0, Math.min(1, this.player.hp / this.maxHp));
            this.ui.hpBar.style.width = Math.round(ratio * 100) + "%";
        }
        this.setText(this.ui.ammoText, this.ammo);
        this.setText(this.ui.scoreText, this.score);
        this.setText(this.ui.floorLabel, this.level.name);
        this.setText(this.ui.keyStatus, this.hasKey ? "鍵 所持中" : "鍵 未入手");
        if (this.ui.keyStatus) this.ui.keyStatus.classList.toggle("has-key", this.hasKey);
        this.setText(this.ui.timeText, this.formatTime(this.elapsed));
        this.setText(this.ui.killsText, this.kills);
        this.setText(this.ui.message, this.message);
        if (this.ui.deathOverlay) this.ui.deathOverlay.classList.toggle("hidden", this.mode !== "dead");
        if (this.ui.pauseOverlay) this.ui.pauseOverlay.classList.toggle("hidden", this.mode !== "paused");
        if (this.ui.clearOverlay) this.ui.clearOverlay.classList.toggle("hidden", this.mode !== "clear");
        if (this.ui.finalStats) {
            this.setText(
                this.ui.finalStats,
                "スコア " + this.score + "　倒した敵 " + this.kills + "　タイム " + this.formatTime(this.elapsed)
            );
        }
        if (this.ui.minimapButton) {
            this.ui.minimapButton.setAttribute("aria-pressed", this.showMinimap ? "true" : "false");
            this.setText(this.ui.minimapButton, this.showMinimap ? "ミニマップ ON" : "ミニマップ OFF");
        }
        if (this.ui.muteButton) {
            this.ui.muteButton.setAttribute("aria-pressed", this.sound.muted ? "true" : "false");
            this.setText(this.ui.muteButton, this.sound.muted ? "サウンド OFF" : "サウンド ON");
        }
        if (this.ui.pauseButton) {
            this.setText(this.ui.pauseButton, this.mode === "paused" ? "再開" : "一時停止");
        }
    }

    getSnapshot() {
        return {
            mode: this.mode,
            levelIndex: this.levelIndex,
            levelName: this.level ? this.level.name : "",
            hp: this.player.hp,
            ammo: this.ammo,
            score: this.score,
            kills: this.kills,
            hasKey: this.hasKey,
            elapsed: this.elapsed,
            player: { x: this.player.x, y: this.player.y, angle: this.player.angle },
            enemiesAlive: this.enemies.filter((enemy) => enemy.hp > 0).length
        };
    }

    destroy() {
        this.destroyed = true;
        this.stopLoop();
        this.keys.clear();
        this.drag = null;
    }
}

function onKeyDown(game, event) { game.handleKeyDown(event); }
function onKeyUp(game, event) { game.handleKeyUp(event); }
function onCanvasPointerDown(game, event) { game.handlePointerDown(event); }
function onCanvasPointerMove(game, event) { game.handlePointerMove(event); }
function onCanvasPointerUp(game, event) { game.handlePointerUp(event); }
function onCanvasPointerCancel(game, event) { game.handlePointerCancel(event); }
function onRestartClick(game) { game.init(); }
function onRestartFloorClick(game) { game.restartFloor(); }
function onPauseClick(game) { game.togglePause(); }
function onMinimapClick(game) { game.toggleMinimap(); }
function onMuteClick(game) { game.toggleMute(); }
function onTouchControlDown(game, control) { game.setTouchControl(control, true); }
function onTouchControlUp(game, control) { game.setTouchControl(control, false); }
function onVisibilityChange(game) {
    if (document.hidden) game.setPaused(true);
}

globalThis.RaycastMazeGame = RaycastMazeGame;

if (typeof document !== "undefined") {
    document.addEventListener("DOMContentLoaded", () => {
        let game = null;
        try {
            const canvas = document.getElementById("gameCanvas");
            if (!canvas) throw new Error("gameCanvas element is missing");
            const ui = {
                hpText: document.getElementById("hpText"),
                hpBar: document.getElementById("hpBar"),
                ammoText: document.getElementById("ammoText"),
                scoreText: document.getElementById("scoreText"),
                floorLabel: document.getElementById("floorLabel"),
                keyStatus: document.getElementById("keyStatus"),
                timeText: document.getElementById("timeText"),
                killsText: document.getElementById("killsText"),
                message: document.getElementById("gameMessage"),
                deathOverlay: document.getElementById("deathOverlay"),
                pauseOverlay: document.getElementById("pauseOverlay"),
                clearOverlay: document.getElementById("clearOverlay"),
                finalStats: document.getElementById("finalStats"),
                minimapButton: document.getElementById("minimapButton"),
                muteButton: document.getElementById("muteButton"),
                pauseButton: document.getElementById("pauseButton")
            };
            game = new RaycastMazeGame(canvas, ui);

            window.addEventListener("keydown", (event) => onKeyDown(game, event));
            window.addEventListener("keyup", (event) => onKeyUp(game, event));
            canvas.addEventListener("pointerdown", (event) => onCanvasPointerDown(game, event));
            canvas.addEventListener("pointermove", (event) => onCanvasPointerMove(game, event));
            canvas.addEventListener("pointerup", (event) => onCanvasPointerUp(game, event));
            canvas.addEventListener("pointercancel", (event) => onCanvasPointerCancel(game, event));

            const restartButton = document.getElementById("restartButton");
            if (restartButton) restartButton.addEventListener("click", () => onRestartClick(game));
            const restartFloorButton = document.getElementById("restartFloorButton");
            if (restartFloorButton) restartFloorButton.addEventListener("click", () => onRestartFloorClick(game));
            const restartRunButton = document.getElementById("restartRunButton");
            if (restartRunButton) restartRunButton.addEventListener("click", () => onRestartClick(game));
            if (ui.pauseButton) ui.pauseButton.addEventListener("click", () => onPauseClick(game));
            if (ui.minimapButton) ui.minimapButton.addEventListener("click", () => onMinimapClick(game));
            if (ui.muteButton) ui.muteButton.addEventListener("click", () => onMuteClick(game));

            document.querySelectorAll("[data-control]").forEach((button) => {
                const control = button.getAttribute("data-control");
                button.addEventListener("pointerdown", (event) => {
                    event.preventDefault();
                    onTouchControlDown(game, control);
                });
                button.addEventListener("pointerup", () => onTouchControlUp(game, control));
                button.addEventListener("pointerleave", () => onTouchControlUp(game, control));
                button.addEventListener("pointercancel", () => onTouchControlUp(game, control));
                button.addEventListener("contextmenu", (event) => event.preventDefault());
            });

            document.addEventListener("visibilitychange", () => onVisibilityChange(game));
            window.addEventListener("pagehide", () => { if (game) game.destroy(); });
        } catch (error) {
            console.error(error);
            const messageElement = document.getElementById("gameMessage");
            if (messageElement) {
                messageElement.textContent = "ゲームの初期化に失敗しました。ページを再読み込みしてください。";
            }
            if (game) game.destroy();
        }
    });
}
