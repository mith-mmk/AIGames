import { castRay } from "./raycast-maze-core.mjs";

export const VIEW_WIDTH = 640;
export const VIEW_HEIGHT = 360;

const THEMES = {
    stone: { ceilTop: "#10131b", ceilBottom: "#2b3242", floorTop: "#4d3a24", floorBottom: "#21160c" },
    iron: { ceilTop: "#0c110e", ceilBottom: "#263129", floorTop: "#42331d", floorBottom: "#171008" },
    abyss: { ceilTop: "#090914", ceilBottom: "#1e1e38", floorTop: "#382738", floorBottom: "#150b18" }
};

function makeCanvas(width, height) {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    return canvas;
}

function seeded(seed) {
    const value = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
    return value - Math.floor(value);
}

function fillRoundedRect(ctx, x, y, width, height, radius, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.lineTo(x + width - radius, y);
    ctx.arcTo(x + width, y, x + width, y + radius, radius);
    ctx.lineTo(x + width, y + height - radius);
    ctx.arcTo(x + width, y + height, x + width - radius, y + height, radius);
    ctx.lineTo(x + radius, y + height);
    ctx.arcTo(x, y + height, x, y + height - radius, radius);
    ctx.closePath();
    ctx.fill();
}

function makeFlashVersion(source) {
    const flash = makeCanvas(source.width, source.height);
    const ctx = flash.getContext("2d");
    ctx.drawImage(source, 0, 0);
    ctx.globalCompositeOperation = "source-in";
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, flash.width, flash.height);
    return flash;
}

function createBrickTexture() {
    const canvas = makeCanvas(64, 64);
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#3b2a22";
    ctx.fillRect(0, 0, 64, 64);
    const rowHeight = 16;
    for (let row = 0; row < 4; row++) {
        const offset = row % 2 === 0 ? 0 : -16;
        for (let col = -1; col < 3; col++) {
            const x = col * 32 + offset;
            const y = row * rowHeight;
            const shade = seeded(row * 7 + col * 3 + 1);
            const r = Math.floor(118 + shade * 36);
            const g = Math.floor(70 + shade * 20);
            const b = Math.floor(54 + shade * 14);
            ctx.fillStyle = "rgb(" + r + "," + g + "," + b + ")";
            ctx.fillRect(x + 2, y + 2, 28, rowHeight - 4);
            ctx.fillStyle = "rgba(255,220,190,0.16)";
            ctx.fillRect(x + 2, y + 2, 28, 3);
            ctx.fillStyle = "rgba(0,0,0,0.22)";
            ctx.fillRect(x + 2, y + rowHeight - 5, 28, 3);
        }
    }
    return canvas;
}

function createStoneTexture() {
    const canvas = makeCanvas(64, 64);
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#232833";
    ctx.fillRect(0, 0, 64, 64);
    for (let row = 0; row < 3; row++) {
        const offset = row % 2 === 0 ? 0 : -22;
        for (let col = -1; col < 3; col++) {
            const x = col * 44 + offset;
            const y = row * 22;
            const shade = seeded(row * 13 + col * 5 + 3);
            const base = Math.floor(92 + shade * 30);
            ctx.fillStyle = "rgb(" + Math.floor(base * 0.92) + "," + Math.floor(base) + "," + Math.floor(base * 1.12) + ")";
            ctx.fillRect(x + 2, y + 2, 40, 18);
            ctx.fillStyle = "rgba(255,255,255,0.13)";
            ctx.fillRect(x + 2, y + 2, 40, 3);
        }
    }
    ctx.strokeStyle = "rgba(16,18,24,0.65)";
    ctx.lineWidth = 1;
    for (let i = 0; i < 6; i++) {
        ctx.beginPath();
        let x = seeded(i * 3 + 20) * 64;
        let y = seeded(i * 5 + 8) * 64;
        ctx.moveTo(x, y);
        for (let j = 0; j < 4; j++) {
            x += (seeded(i * 10 + j) - 0.4) * 14;
            y += (seeded(i * 7 + j + 2) - 0.4) * 14;
            ctx.lineTo(x, y);
        }
        ctx.stroke();
    }
    return canvas;
}

function drawShadow(ctx) {
    ctx.fillStyle = "rgba(0,0,0,0.35)";
    ctx.beginPath();
    ctx.ellipse(32, 58, 22, 5, 0, 0, Math.PI * 2);
    ctx.fill();
}

function createSlimeSprite() {
    const canvas = makeCanvas(64, 64);
    const ctx = canvas.getContext("2d");
    drawShadow(ctx);
    const gradient = ctx.createLinearGradient(0, 18, 0, 60);
    gradient.addColorStop(0, "#8ee695");
    gradient.addColorStop(1, "#2c7d35");
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.ellipse(32, 42, 24, 20, 0, Math.PI, Math.PI * 2);
    ctx.lineTo(56, 56);
    ctx.lineTo(8, 56);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "rgba(255,255,255,0.35)";
    ctx.beginPath();
    ctx.ellipse(24, 32, 7, 4, -0.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.beginPath(); ctx.arc(24, 40, 5, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(40, 40, 5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#10240f";
    ctx.beginPath(); ctx.arc(24, 41, 2.4, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(40, 41, 2.4, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "#10240f";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(32, 48, 5, 0.15 * Math.PI, 0.85 * Math.PI);
    ctx.stroke();
    return canvas;
}

function createGoblinSprite() {
    const canvas = makeCanvas(64, 64);
    const ctx = canvas.getContext("2d");
    drawShadow(ctx);
    ctx.fillStyle = "#6d8f43";
    ctx.beginPath();
    ctx.moveTo(16, 26); ctx.lineTo(4, 18); ctx.lineTo(18, 34); ctx.closePath(); ctx.fill();
    ctx.moveTo(48, 26); ctx.lineTo(60, 18); ctx.lineTo(46, 34); ctx.closePath(); ctx.fill();
    ctx.fillStyle = "#7fae56";
    ctx.beginPath(); ctx.arc(32, 28, 14, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#5c4a2d";
    ctx.beginPath();
    ctx.moveTo(22, 40); ctx.lineTo(42, 40); ctx.lineTo(46, 58); ctx.lineTo(18, 58); ctx.closePath(); ctx.fill();
    ctx.fillStyle = "#8a6b35";
    ctx.fillRect(21, 48, 22, 4);
    ctx.strokeStyle = "#c8ccd2";
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(46, 42); ctx.lineTo(56, 54); ctx.stroke();
    ctx.fillStyle = "#ffd23e";
    ctx.beginPath(); ctx.arc(26, 27, 2.6, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(38, 27, 2.6, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.beginPath(); ctx.arc(26, 27, 1.1, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(38, 27, 1.1, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "#24300f";
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(32, 34, 5, 0.1 * Math.PI, 0.9 * Math.PI); ctx.stroke();
    return canvas;
}

function createBruteSprite() {
    const canvas = makeCanvas(64, 64);
    const ctx = canvas.getContext("2d");
    drawShadow(ctx);
    ctx.fillStyle = "#d8cfc0";
    ctx.beginPath();
    ctx.moveTo(18, 16); ctx.quadraticCurveTo(8, 4, 4, 6); ctx.quadraticCurveTo(12, 14, 16, 22); ctx.closePath(); ctx.fill();
    ctx.moveTo(46, 16); ctx.quadraticCurveTo(56, 4, 60, 6); ctx.quadraticCurveTo(52, 14, 48, 22); ctx.closePath(); ctx.fill();
    fillRoundedRect(ctx, 12, 24, 40, 32, 10, "#5d5468");
    ctx.fillStyle = "#776b85";
    ctx.beginPath(); ctx.arc(32, 24, 14, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#e8e2d4";
    ctx.beginPath();
    ctx.moveTo(22, 34); ctx.lineTo(27, 34); ctx.lineTo(24, 42); ctx.closePath(); ctx.fill();
    ctx.beginPath();
    ctx.moveTo(37, 34); ctx.lineTo(42, 34); ctx.lineTo(40, 42); ctx.closePath(); ctx.fill();
    ctx.fillStyle = "#ff5040";
    ctx.beginPath(); ctx.arc(27, 24, 2.6, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(37, 24, 2.6, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#3d3648";
    ctx.fillRect(16, 48, 10, 8);
    ctx.fillRect(38, 48, 10, 8);
    ctx.strokeStyle = "#2b2433";
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(24, 44); ctx.lineTo(40, 44); ctx.stroke();
    return canvas;
}

function createHealthSprite() {
    const canvas = makeCanvas(64, 64);
    const ctx = canvas.getContext("2d");
    drawShadow(ctx);
    fillRoundedRect(ctx, 16, 22, 32, 28, 4, "#e8e8e2");
    ctx.fillStyle = "#d92c2c";
    ctx.fillRect(28, 28, 8, 16);
    ctx.fillRect(24, 32, 16, 8);
    return canvas;
}

function createAmmoSprite() {
    const canvas = makeCanvas(64, 64);
    const ctx = canvas.getContext("2d");
    drawShadow(ctx);
    fillRoundedRect(ctx, 14, 30, 36, 22, 3, "#6b4d26");
    ctx.fillStyle = "#d9a84e";
    for (let i = 0; i < 4; i++) {
        const x = 20 + i * 8;
        ctx.fillRect(x, 18, 5, 14);
        ctx.beginPath();
        ctx.moveTo(x, 18); ctx.lineTo(x + 2.5, 12); ctx.lineTo(x + 5, 18); ctx.closePath(); ctx.fill();
    }
    ctx.fillStyle = "#3c2a12";
    ctx.fillRect(14, 38, 36, 4);
    return canvas;
}

function createKeySprite() {
    const canvas = makeCanvas(64, 64);
    const ctx = canvas.getContext("2d");
    drawShadow(ctx);
    ctx.strokeStyle = "#f2c33d";
    ctx.lineWidth = 6;
    ctx.beginPath(); ctx.arc(24, 26, 10, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(31, 33); ctx.lineTo(50, 52); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(43, 45); ctx.lineTo(52, 44); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(48, 50); ctx.lineTo(56, 49); ctx.stroke();
    ctx.strokeStyle = "rgba(255,255,255,0.55)";
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(24, 26, 10, Math.PI * 1.1, Math.PI * 1.5); ctx.stroke();
    return canvas;
}

function createExitSprite() {
    const canvas = makeCanvas(64, 64);
    const ctx = canvas.getContext("2d");
    drawShadow(ctx);
    const gradient = ctx.createRadialGradient(32, 32, 4, 32, 32, 28);
    gradient.addColorStop(0, "#c9f7ff");
    gradient.addColorStop(0.45, "#35b6d9");
    gradient.addColorStop(1, "#123a63");
    ctx.fillStyle = gradient;
    ctx.beginPath(); ctx.arc(32, 32, 26, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.75)";
    ctx.lineWidth = 2;
    for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.arc(32, 32, 8 + i * 6, i * 1.3, i * 1.3 + Math.PI * 1.2);
        ctx.stroke();
    }
    ctx.fillStyle = "#ffffff";
    for (let i = 0; i < 6; i++) {
        const angle = seeded(i + 4) * Math.PI * 2;
        const radius = 10 + seeded(i + 9) * 14;
        ctx.beginPath();
        ctx.arc(32 + Math.cos(angle) * radius, 32 + Math.sin(angle) * radius, 1.6, 0, Math.PI * 2);
        ctx.fill();
    }
    return canvas;
}

export class RaycastMazeRenderer {
    constructor(canvas) {
        if (!canvas || typeof canvas.getContext !== "function") {
            throw new TypeError("RaycastMazeRenderer requires a canvas element");
        }
        this.canvas = canvas;
        this.ctx = canvas.getContext("2d");
        if (!this.ctx) throw new Error("Failed to acquire a 2d rendering context");
        canvas.width = VIEW_WIDTH;
        canvas.height = VIEW_HEIGHT;
        this.zBuffer = new Float32Array(VIEW_WIDTH);
        this.wallTextures = { 1: createBrickTexture(), 2: createStoneTexture() };
        this.enemySprites = {
            slime: createSlimeSprite(),
            goblin: createGoblinSprite(),
            brute: createBruteSprite()
        };
        this.enemyFlashSprites = {
            slime: makeFlashVersion(this.enemySprites.slime),
            goblin: makeFlashVersion(this.enemySprites.goblin),
            brute: makeFlashVersion(this.enemySprites.brute)
        };
        this.pickupSprites = {
            health: createHealthSprite(),
            ammo: createAmmoSprite(),
            key: createKeySprite()
        };
        this.exitSprite = createExitSprite();
        this.gradientTheme = "";
        this.ceilingGradient = null;
        this.floorGradient = null;
    }

    ensureGradients(themeName) {
        if (this.gradientTheme === themeName) return;
        const theme = THEMES[themeName] || THEMES.stone;
        this.gradientTheme = themeName;
        this.ceilingGradient = this.ctx.createLinearGradient(0, 0, 0, VIEW_HEIGHT / 2);
        this.ceilingGradient.addColorStop(0, theme.ceilTop);
        this.ceilingGradient.addColorStop(1, theme.ceilBottom);
        this.floorGradient = this.ctx.createLinearGradient(0, VIEW_HEIGHT / 2, 0, VIEW_HEIGHT);
        this.floorGradient.addColorStop(0, theme.floorTop);
        this.floorGradient.addColorStop(1, theme.floorBottom);
    }

    draw(state) {
        const ctx = this.ctx;
        this.ensureGradients(state.theme || "stone");
        ctx.fillStyle = this.ceilingGradient;
        ctx.fillRect(0, 0, VIEW_WIDTH, VIEW_HEIGHT / 2);
        ctx.fillStyle = this.floorGradient;
        ctx.fillRect(0, VIEW_HEIGHT / 2, VIEW_WIDTH, VIEW_HEIGHT / 2);

        const player = state.player;
        const dirX = Math.cos(player.angle);
        const dirY = Math.sin(player.angle);
        const planeX = -dirY * 0.66;
        const planeY = dirX * 0.66;

        for (let x = 0; x < VIEW_WIDTH; x++) {
            const cameraX = 2 * x / VIEW_WIDTH - 1;
            const rayDirX = dirX + planeX * cameraX;
            const rayDirY = dirY + planeY * cameraX;
            const hit = castRay(state.grid, state.width, state.height, player.x, player.y, rayDirX, rayDirY, 24);
            this.zBuffer[x] = hit.dist;
            const lineHeight = VIEW_HEIGHT / Math.max(hit.dist, 0.05);
            const drawStart = Math.max(0, VIEW_HEIGHT / 2 - lineHeight / 2);
            const drawEnd = Math.min(VIEW_HEIGHT, VIEW_HEIGHT / 2 + lineHeight / 2);
            const columnHeight = drawEnd - drawStart;
            if (!hit.hit) continue;
            const texture = this.wallTextures[hit.wallType] || this.wallTextures[1];
            let texX = Math.floor(hit.u * 63);
            if (hit.side === 0 && rayDirX > 0) texX = 63 - texX;
            if (hit.side === 1 && rayDirY < 0) texX = 63 - texX;
            ctx.drawImage(texture, texX, 0, 1, 64, x, drawStart, 1, columnHeight);
            if (hit.side === 1) {
                ctx.fillStyle = "rgba(0,0,0,0.28)";
                ctx.fillRect(x, drawStart, 1, columnHeight);
            }
            const fog = Math.min(0.72, Math.max(0, (hit.dist - 2) / 22));
            if (fog > 0.01) {
                ctx.fillStyle = "rgba(5,7,12," + fog.toFixed(3) + ")";
                ctx.fillRect(x, drawStart, 1, columnHeight);
            }
        }

        this.drawSprites(state, dirX, dirY, planeX, planeY);
        this.drawWeapon(state);
        this.drawCrosshair(state);

        if (state.damageFlash > 0) {
            ctx.fillStyle = "rgba(185,18,18," + (state.damageFlash * 0.4).toFixed(3) + ")";
            ctx.fillRect(0, 0, VIEW_WIDTH, VIEW_HEIGHT);
        }
        if (player.hp <= 30 && state.mode === "playing") {
            const pulse = 0.1 + 0.05 * Math.sin(state.time * 5);
            ctx.fillStyle = "rgba(160,10,10," + pulse.toFixed(3) + ")";
            ctx.fillRect(0, 0, VIEW_WIDTH, VIEW_HEIGHT);
        }
        if (state.showMinimap) this.drawMinimap(state);
    }

    collectSprites(state) {
        const sprites = [];
        state.enemies.forEach((enemy) => {
            if (enemy.hp <= 0) return;
            const scale = enemy.type === "brute" ? 1.4 : enemy.type === "goblin" ? 1.05 : 0.9;
            sprites.push({
                kind: "enemy", ref: enemy, x: enemy.x, y: enemy.y, scale,
                texture: enemy.hitFlash > 0 ? this.enemyFlashSprites[enemy.type] : this.enemySprites[enemy.type]
            });
        });
        state.pickups.forEach((pickup) => {
            if (pickup.taken) return;
            sprites.push({
                kind: "pickup", ref: pickup, x: pickup.x, y: pickup.y,
                scale: 0.5, texture: this.pickupSprites[pickup.type]
            });
        });
        if (state.key && !state.key.taken) {
            sprites.push({
                kind: "key", ref: state.key, x: state.key.x, y: state.key.y,
                scale: 0.55, texture: this.pickupSprites.key
            });
        }
        sprites.push({
            kind: "exit", ref: state.exit, x: state.exit.x, y: state.exit.y,
            scale: 1.3, texture: this.exitSprite
        });
        return sprites;
    }

    drawSprites(state, dirX, dirY, planeX, planeY) {
        const ctx = this.ctx;
        const player = state.player;
        const invDet = 1 / (planeX * dirY - dirX * planeY);
        const projected = [];
        this.collectSprites(state).forEach((sprite) => {
            const relX = sprite.x - player.x;
            const relY = sprite.y - player.y;
            const transformX = invDet * (dirY * relX - dirX * relY);
            const transformY = invDet * (-planeY * relX + planeX * relY);
            if (transformY <= 0.12) return;
            const screenX = (VIEW_WIDTH / 2) * (1 + transformX / transformY);
            const fullHeight = Math.abs(VIEW_HEIGHT / transformY);
            const spriteHeight = fullHeight * sprite.scale;
            const spriteWidth = spriteHeight * (sprite.texture.width / sprite.texture.height);
            const groundY = VIEW_HEIGHT / 2 + fullHeight / 2;
            projected.push(Object.assign({}, sprite, {
                depth: transformY,
                screenX,
                spriteWidth,
                spriteHeight,
                drawY: groundY - spriteHeight
            }));
        });
        projected.sort((a, b) => b.depth - a.depth);

        projected.forEach((sprite) => {
            const halfWidth = sprite.spriteWidth / 2;
            const startX = Math.max(0, Math.floor(sprite.screenX - halfWidth));
            const endX = Math.min(VIEW_WIDTH - 1, Math.ceil(sprite.screenX + halfWidth));
            for (let stripe = startX; stripe <= endX; stripe++) {
                if (sprite.depth >= this.zBuffer[stripe]) continue;
                const texX = Math.floor((stripe - (sprite.screenX - halfWidth)) * sprite.texture.width / sprite.spriteWidth);
                if (texX < 0 || texX >= sprite.texture.width) continue;
                ctx.drawImage(sprite.texture, texX, 0, 1, sprite.texture.height, stripe, sprite.drawY, 1, sprite.spriteHeight);
            }
            sprite.visibleStart = startX;
            sprite.visibleEnd = endX;
            sprite.drawn = startX <= endX;
        });

        projected.forEach((sprite) => {
            if (!sprite.drawn) return;
            const centerColumn = Math.max(0, Math.min(VIEW_WIDTH - 1, Math.floor(sprite.screenX)));
            if (sprite.depth >= this.zBuffer[centerColumn]) return;
            if (sprite.kind === "enemy" && sprite.ref.hp < sprite.ref.maxHp) {
                const barWidth = Math.min(58, sprite.spriteWidth * 0.75);
                const barX = sprite.screenX - barWidth / 2;
                const barY = sprite.drawY - 9;
                ctx.fillStyle = "rgba(0,0,0,0.65)";
                ctx.fillRect(barX, barY, barWidth, 5);
                ctx.fillStyle = "#e5484d";
                ctx.fillRect(barX + 1, barY + 1, (barWidth - 2) * Math.max(0, sprite.ref.hp / sprite.ref.maxHp), 3);
            }
            if (sprite.kind === "exit" && !state.hasKey) {
                const lockX = sprite.screenX;
                const lockY = sprite.drawY + sprite.spriteHeight * 0.36;
                ctx.fillStyle = "#8f97a3";
                ctx.beginPath(); ctx.arc(lockX, lockY, 11, 0, Math.PI * 2); ctx.fill();
                ctx.fillStyle = "#20242c";
                ctx.beginPath(); ctx.arc(lockX, lockY - 2, 3, 0, Math.PI * 2); ctx.fill();
                ctx.fillRect(lockX - 2, lockY - 1, 4, 7);
            }
        });
    }

    drawWeapon(state) {
        const ctx = this.ctx;
        const bobY = state.moving ? Math.sin(state.time * 9) * 4 : 0;
        const recoil = (state.weaponRecoil || 0) * 20;
        ctx.save();
        ctx.translate(VIEW_WIDTH / 2, VIEW_HEIGHT + bobY + recoil);
        ctx.fillStyle = "#4a3520";
        ctx.beginPath();
        ctx.moveTo(-54, 0); ctx.lineTo(-30, -66); ctx.lineTo(30, -66); ctx.lineTo(54, 0); ctx.closePath(); ctx.fill();
        fillRoundedRect(ctx, -52, -24, 30, 24, 8, "#c98d5f");
        fillRoundedRect(ctx, 22, -26, 30, 24, 8, "#b57a4e");
        ctx.fillStyle = "#2b2f38";
        ctx.beginPath();
        ctx.moveTo(-32, -60); ctx.lineTo(32, -60); ctx.lineTo(23, -128); ctx.lineTo(-23, -128); ctx.closePath(); ctx.fill();
        ctx.fillStyle = "#454e5e";
        ctx.fillRect(-23, -122, 11, 52);
        ctx.fillStyle = "#15171c";
        ctx.fillRect(-10, -160, 20, 38);
        ctx.fillRect(-4, -172, 8, 14);
        if (state.muzzleTimer > 0) {
            ctx.fillStyle = "#ffd23e";
            ctx.beginPath();
            for (let i = 0; i < 16; i++) {
                const angle = i * Math.PI / 8;
                const radius = i % 2 === 0 ? 34 : 15;
                const x = Math.cos(angle) * radius;
                const y = -164 + Math.sin(angle) * radius;
                if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
            }
            ctx.closePath();
            ctx.fill();
            ctx.fillStyle = "#fff3b0";
            ctx.beginPath(); ctx.arc(0, -164, 9, 0, Math.PI * 2); ctx.fill();
        }
        ctx.restore();
    }

    drawCrosshair(state) {
        const ctx = this.ctx;
        const cx = VIEW_WIDTH / 2;
        const cy = VIEW_HEIGHT / 2;
        ctx.strokeStyle = "rgba(255,255,255,0.85)";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(cx - 12, cy); ctx.lineTo(cx - 4, cy);
        ctx.moveTo(cx + 4, cy); ctx.lineTo(cx + 12, cy);
        ctx.moveTo(cx, cy - 12); ctx.lineTo(cx, cy - 4);
        ctx.moveTo(cx, cy + 4); ctx.lineTo(cx, cy + 12);
        ctx.stroke();
        if (state.hitMarkerTimer > 0) {
            ctx.strokeStyle = "rgba(255,70,60," + Math.min(1, state.hitMarkerTimer * 5).toFixed(3) + ")";
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.moveTo(cx - 10, cy - 10); ctx.lineTo(cx - 4, cy - 4);
            ctx.moveTo(cx + 10, cy - 10); ctx.lineTo(cx + 4, cy - 4);
            ctx.moveTo(cx - 10, cy + 10); ctx.lineTo(cx - 4, cy + 4);
            ctx.moveTo(cx + 10, cy + 10); ctx.lineTo(cx + 4, cy + 4);
            ctx.stroke();
        }
    }

    drawMinimap(state) {
        const ctx = this.ctx;
        const cell = Math.max(5, Math.floor(124 / Math.max(state.width, state.height)));
        const panelW = cell * state.width;
        const panelH = cell * state.height;
        const originX = VIEW_WIDTH - panelW - 18;
        const originY = 10;
        ctx.fillStyle = "rgba(0,0,0,0.58)";
        ctx.fillRect(originX - 5, originY - 5, panelW + 10, panelH + 10);
        for (let y = 0; y < state.height; y++) {
            for (let x = 0; x < state.width; x++) {
                const type = state.grid[y][x];
                if (type === 0) continue;
                ctx.fillStyle = type === 2 ? "#5a6d84" : "#8a6a52";
                ctx.fillRect(originX + x * cell, originY + y * cell, cell, cell);
            }
        }
        const pulse = 0.55 + 0.35 * Math.sin(state.time * 4);
        ctx.fillStyle = "rgba(53,182,217," + pulse.toFixed(3) + ")";
        ctx.fillRect(originX + Math.floor(state.exit.x) * cell + 1, originY + Math.floor(state.exit.y) * cell + 1, cell - 2, cell - 2);
        if (state.key && !state.key.taken) {
            ctx.fillStyle = "#f2c33d";
            ctx.beginPath(); ctx.arc(originX + state.key.x * cell, originY + state.key.y * cell, 3, 0, Math.PI * 2); ctx.fill();
        }
        ctx.fillStyle = "#e5484d";
        state.enemies.forEach((enemy) => {
            if (enemy.hp <= 0) return;
            ctx.beginPath(); ctx.arc(originX + enemy.x * cell, originY + enemy.y * cell, 2.5, 0, Math.PI * 2); ctx.fill();
        });
        const px = originX + state.player.x * cell;
        const py = originY + state.player.y * cell;
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px + Math.cos(state.player.angle) * cell * 1.6, py + Math.sin(state.player.angle) * cell * 1.6);
        ctx.stroke();
        ctx.fillStyle = "#ffffff";
        ctx.beginPath(); ctx.arc(px, py, 3, 0, Math.PI * 2); ctx.fill();
    }
}
