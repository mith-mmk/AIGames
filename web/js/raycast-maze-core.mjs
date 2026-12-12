const TWO_PI = Math.PI * 2;

export const ENEMY_TYPES = {
    slime: {
        hp: 30, speed: 1.7, damage: 8, radius: 0.32,
        attackRange: 1.05, attackInterval: 0.9, sightRange: 9, score: 100
    },
    goblin: {
        hp: 60, speed: 2.25, damage: 14, radius: 0.34,
        attackRange: 1.15, attackInterval: 1.1, sightRange: 10, score: 250
    },
    brute: {
        hp: 170, speed: 1.3, damage: 26, radius: 0.44,
        attackRange: 1.3, attackInterval: 1.5, sightRange: 10, score: 600
    }
};

export function normalizeAngle(angle) {
    let result = angle % TWO_PI;
    if (result > Math.PI) result -= TWO_PI;
    if (result < -Math.PI) result += TWO_PI;
    return result;
}

export function angleDifference(a, b) {
    return normalizeAngle(a - b);
}

export function isWallCell(grid, width, height, cellX, cellY) {
    if (cellX < 0 || cellY < 0 || cellX >= width || cellY >= height) return true;
    return grid[cellY][cellX] > 0;
}

function validateGrid(grid, width, height) {
    if (!Array.isArray(grid) || grid.length !== height) {
        throw new TypeError("Grid height mismatch");
    }
    grid.forEach((row) => {
        if (!Array.isArray(row) || row.length !== width) {
            throw new TypeError("Grid width mismatch");
        }
    });
}

export function parseLevel(definition) {
    if (!definition || !Array.isArray(definition.map) || definition.map.length === 0) {
        throw new TypeError("Level definition requires a non-empty map");
    }
    const rows = definition.map;
    const height = rows.length;
    const width = rows[0].length;
    if (width === 0) throw new TypeError("Level map rows must not be empty");

    const grid = [];
    let playerStart = null;
    let key = null;
    let exit = null;
    const enemies = [];
    const pickups = [];

    for (let y = 0; y < height; y++) {
        if (rows[y].length !== width) {
            throw new Error("Level row " + y + " has length " + rows[y].length + ", expected " + width);
        }
        const row = [];
        for (let x = 0; x < width; x++) {
            const ch = rows[y][x];
            const onBorder = x === 0 || y === 0 || x === width - 1 || y === height - 1;
            if (onBorder && ch !== "#" && ch !== "%") {
                throw new Error("Level border must be wall at " + x + "," + y);
            }
            if (ch === "#" || ch === "%") {
                row.push(ch === "#" ? 1 : 2);
            } else if (ch === "." || ch === "P" || ch === "K" || ch === "X" ||
                       ch === "s" || ch === "g" || ch === "b" || ch === "h" || ch === "a") {
                row.push(0);
                const center = { x: x + 0.5, y: y + 0.5 };
                if (ch === "P") {
                    if (playerStart) throw new Error("Level has multiple player starts");
                    playerStart = center;
                } else if (ch === "K") {
                    if (key) throw new Error("Level has multiple keys");
                    key = center;
                } else if (ch === "X") {
                    if (exit) throw new Error("Level has multiple exits");
                    exit = center;
                } else if (ch === "s" || ch === "g" || ch === "b") {
                    const type = ch === "s" ? "slime" : ch === "g" ? "goblin" : "brute";
                    enemies.push(Object.assign({ type }, center));
                } else if (ch === "h" || ch === "a") {
                    pickups.push(Object.assign({ type: ch === "h" ? "health" : "ammo" }, center));
                }
            } else {
                throw new Error("Unknown level symbol '" + ch + "' at " + x + "," + y);
            }
        }
        grid.push(row);
    }

    if (!playerStart) throw new Error("Level has no player start");
    if (!key) throw new Error("Level has no key");
    if (!exit) throw new Error("Level has no exit");

    const reachable = reachableCells(grid, width, height, Math.floor(playerStart.x), Math.floor(playerStart.y));
    const targets = [["key", key], ["exit", exit]];
    enemies.forEach((enemy) => targets.push(["enemy " + enemy.type, enemy]));
    pickups.forEach((pickup) => targets.push(["pickup " + pickup.type, pickup]));
    targets.forEach(([label, point]) => {
        const cx = Math.floor(point.x);
        const cy = Math.floor(point.y);
        if (!reachable.has(cy * width + cx)) {
            throw new Error("Unreachable " + label + " at " + cx + "," + cy);
        }
    });

    const startCellX = Math.floor(playerStart.x);
    const startCellY = Math.floor(playerStart.y);
    const facing = [[1, 0, 0], [0, 1, Math.PI / 2], [-1, 0, Math.PI], [0, -1, -Math.PI / 2]];
    let startAngle = 0;
    for (const [dx, dy, angle] of facing) {
        if (!isWallCell(grid, width, height, startCellX + dx, startCellY + dy)) {
            startAngle = angle;
            break;
        }
    }

    return {
        name: definition.name || definition.id || "Level",
        theme: definition.theme || "stone",
        width,
        height,
        grid,
        playerStart: { x: playerStart.x, y: playerStart.y, angle: startAngle },
        key,
        exit,
        enemies,
        pickups
    };
}

export function reachableCells(grid, width, height, startX, startY) {
    validateGrid(grid, width, height);
    const seen = new Set();
    if (isWallCell(grid, width, height, startX, startY)) return seen;
    const queue = [[startX, startY]];
    seen.add(startY * width + startX);
    for (let head = 0; head < queue.length; head++) {
        const [cx, cy] = queue[head];
        const neighbors = [[cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]];
        for (const [nx, ny] of neighbors) {
            const idx = ny * width + nx;
            if (!seen.has(idx) && !isWallCell(grid, width, height, nx, ny)) {
                seen.add(idx);
                queue.push([nx, ny]);
            }
        }
    }
    return seen;
}

export function castRay(grid, width, height, originX, originY, dirX, dirY, maxDistance) {
    validateGrid(grid, width, height);
    const limit = maxDistance === undefined ? 32 : maxDistance;
    let mapX = Math.floor(originX);
    let mapY = Math.floor(originY);
    const deltaDistX = dirX === 0 ? 1e30 : Math.abs(1 / dirX);
    const deltaDistY = dirY === 0 ? 1e30 : Math.abs(1 / dirY);
    const stepX = dirX < 0 ? -1 : 1;
    const stepY = dirY < 0 ? -1 : 1;
    let sideDistX = dirX < 0 ? (originX - mapX) * deltaDistX : (mapX + 1 - originX) * deltaDistX;
    let sideDistY = dirY < 0 ? (originY - mapY) * deltaDistY : (mapY + 1 - originY) * deltaDistY;
    let side = 0;
    let dist = 0;
    const maxSteps = width * 2 + height * 2 + 16;
    for (let step = 0; step < maxSteps; step++) {
        if (sideDistX < sideDistY) {
            sideDistX += deltaDistX;
            mapX += stepX;
            dist = sideDistX - deltaDistX;
            side = 0;
        } else {
            sideDistY += deltaDistY;
            mapY += stepY;
            dist = sideDistY - deltaDistY;
            side = 1;
        }
        if (dist > limit) {
            return { hit: false, dist: limit, side, cellX: mapX, cellY: mapY, wallType: 0, u: 0 };
        }
        if (mapX < 0 || mapY < 0 || mapX >= width || mapY >= height) {
            return { hit: false, dist: limit, side, cellX: mapX, cellY: mapY, wallType: 0, u: 0 };
        }
        const wallType = grid[mapY][mapX];
        if (wallType > 0) {
            const wallPosition = side === 0 ? originY + dist * dirY : originX + dist * dirX;
            let u = wallPosition - Math.floor(wallPosition);
            if (u < 0) u += 1;
            return { hit: true, dist: Math.max(dist, 0.0001), side, cellX: mapX, cellY: mapY, wallType, u };
        }
    }
    return { hit: false, dist: limit, side, cellX: mapX, cellY: mapY, wallType: 0, u: 0 };
}

export function findPath(grid, width, height, startX, startY, goalX, goalY) {
    validateGrid(grid, width, height);
    if (isWallCell(grid, width, height, startX, startY) || isWallCell(grid, width, height, goalX, goalY)) {
        return null;
    }
    if (startX === goalX && startY === goalY) return [];
    const total = width * height;
    const previous = new Int32Array(total).fill(-2);
    const startIdx = startY * width + startX;
    const goalIdx = goalY * width + goalX;
    previous[startIdx] = -1;
    const queue = [startIdx];
    for (let head = 0; head < queue.length; head++) {
        const current = queue[head];
        if (current === goalIdx) break;
        const cx = current % width;
        const cy = Math.floor(current / width);
        const neighbors = [[cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]];
        for (const [nx, ny] of neighbors) {
            if (isWallCell(grid, width, height, nx, ny)) continue;
            const idx = ny * width + nx;
            if (previous[idx] !== -2) continue;
            previous[idx] = current;
            queue.push(idx);
        }
    }
    if (previous[goalIdx] === -2) return null;
    const path = [];
    let cursor = goalIdx;
    while (cursor !== startIdx) {
        path.push({ x: cursor % width, y: Math.floor(cursor / width) });
        cursor = previous[cursor];
    }
    path.reverse();
    return path;
}

export function lineOfSight(grid, width, height, x1, y1, x2, y2) {
    validateGrid(grid, width, height);
    const dx = x2 - x1;
    const dy = y2 - y1;
    const dist = Math.hypot(dx, dy);
    if (dist < 1e-9) return true;
    const steps = Math.max(1, Math.ceil(dist / 0.05));
    for (let i = 1; i < steps; i++) {
        const t = i / steps;
        const cx = Math.floor(x1 + dx * t);
        const cy = Math.floor(y1 + dy * t);
        if (isWallCell(grid, width, height, cx, cy)) return false;
    }
    return true;
}

export function circleCollides(grid, width, height, x, y, radius) {
    validateGrid(grid, width, height);
    const minCx = Math.floor(x - radius);
    const maxCx = Math.floor(x + radius);
    const minCy = Math.floor(y - radius);
    const maxCy = Math.floor(y + radius);
    for (let cy = minCy; cy <= maxCy; cy++) {
        for (let cx = minCx; cx <= maxCx; cx++) {
            if (!isWallCell(grid, width, height, cx, cy)) continue;
            const closestX = Math.max(cx, Math.min(x, cx + 1));
            const closestY = Math.max(cy, Math.min(y, cy + 1));
            const ddx = x - closestX;
            const ddy = y - closestY;
            if (ddx * ddx + ddy * ddy < radius * radius) return true;
        }
    }
    return false;
}

export function moveCircle(grid, width, height, position, radius, dx, dy) {
    let x = position.x;
    let y = position.y;
    if (!circleCollides(grid, width, height, x + dx, y, radius)) x += dx;
    if (!circleCollides(grid, width, height, x, y + dy, radius)) y += dy;
    return { x, y };
}

export function shotHitsEnemy(grid, width, height, player, enemy) {
    validateGrid(grid, width, height);
    const radius = enemy.radius || 0.32;
    const dx = enemy.x - player.x;
    const dy = enemy.y - player.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 1e-9) return true;
    const angleToEnemy = Math.atan2(dy, dx);
    const angularRadius = Math.asin(Math.min(1, radius / dist));
    if (Math.abs(angleDifference(player.angle, angleToEnemy)) > angularRadius) return false;
    const dirX = Math.cos(player.angle);
    const dirY = Math.sin(player.angle);
    const wall = castRay(grid, width, height, player.x, player.y, dirX, dirY, dist);
    if (wall.hit && wall.dist < dist - radius) return false;
    return true;
}

export function createEnemy(type, x, y) {
    const stats = ENEMY_TYPES[type];
    if (!stats) throw new RangeError("Unknown enemy type: " + type);
    return {
        type,
        x,
        y,
        hp: stats.hp,
        maxHp: stats.hp,
        speed: stats.speed,
        damage: stats.damage,
        radius: stats.radius,
        attackRange: stats.attackRange,
        attackInterval: stats.attackInterval,
        sightRange: stats.sightRange,
        score: stats.score,
        state: "idle",
        alerted: false,
        lastSeen: null,
        path: [],
        pathIndex: 0,
        repathTimer: 0,
        attackCooldown: 0,
        hitFlash: 0
    };
}

export function stepEnemy(enemy, world, dt) {
    if (!Number.isFinite(dt) || dt < 0) throw new RangeError("dt must be a finite non-negative number");
    if (enemy.hitFlash > 0) enemy.hitFlash = Math.max(0, enemy.hitFlash - dt);
    if (enemy.hp <= 0) {
        enemy.state = "dead";
        return "dead";
    }
    const grid = world.grid;
    const width = world.width;
    const height = world.height;
    const player = world.player;
    const dx = player.x - enemy.x;
    const dy = player.y - enemy.y;
    const dist = Math.hypot(dx, dy);
    const seesPlayer = dist <= enemy.sightRange &&
        lineOfSight(grid, width, height, enemy.x, enemy.y, player.x, player.y);
    if (seesPlayer) {
        enemy.alerted = true;
        enemy.lastSeen = { x: player.x, y: player.y };
    }
    if (!enemy.alerted) {
        enemy.state = "idle";
        return "idle";
    }

    if (dist <= enemy.attackRange + enemy.radius) {
        enemy.state = "attack";
        enemy.attackCooldown -= dt;
        if (enemy.attackCooldown <= 0) {
            player.hp = Math.max(0, player.hp - enemy.damage);
            enemy.attackCooldown = enemy.attackInterval;
            return "attacked";
        }
        return "attack";
    }

    enemy.state = "chase";
    const target = seesPlayer ? player : enemy.lastSeen;
    if (!target) {
        enemy.alerted = false;
        enemy.state = "idle";
        return "idle";
    }

    enemy.repathTimer -= dt;
    if (enemy.repathTimer <= 0 || enemy.pathIndex >= enemy.path.length) {
        const startCellX = Math.floor(enemy.x);
        const startCellY = Math.floor(enemy.y);
        const goalCellX = Math.floor(target.x);
        const goalCellY = Math.floor(target.y);
        const path = findPath(grid, width, height, startCellX, startCellY, goalCellX, goalCellY);
        if (!path) {
            enemy.alerted = false;
            enemy.state = "idle";
            return "idle";
        }
        enemy.path = path;
        enemy.pathIndex = 0;
        enemy.repathTimer = 0.45;
    }

    if (enemy.pathIndex >= enemy.path.length) {
        if (!seesPlayer) enemy.alerted = false;
        enemy.state = enemy.alerted ? "chase" : "idle";
        return enemy.state;
    }

    const waypoint = enemy.path[enemy.pathIndex];
    const targetX = waypoint.x + 0.5;
    const targetY = waypoint.y + 0.5;
    const moveDX = targetX - enemy.x;
    const moveDY = targetY - enemy.y;
    const moveDist = Math.hypot(moveDX, moveDY);
    if (moveDist < 0.08) {
        enemy.pathIndex += 1;
        return "chase";
    }
    const step = Math.min(moveDist, enemy.speed * dt);
    const next = moveCircle(
        grid, width, height, enemy, enemy.radius,
        moveDX / moveDist * step, moveDY / moveDist * step
    );
    if (next.x === enemy.x && next.y === enemy.y) {
        enemy.repathTimer = 0;
    }
    enemy.x = next.x;
    enemy.y = next.y;
    return "chase";
}
