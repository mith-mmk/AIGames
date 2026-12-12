import test from "node:test";
import assert from "node:assert/strict";
import {
    castRay,
    createEnemy,
    findPath,
    lineOfSight,
    moveCircle,
    parseLevel,
    shotHitsEnemy,
    stepEnemy
} from "./raycast-maze-core.mjs";
import { LEVELS } from "./raycast-maze-levels.mjs";

function levelFromMap(map) {
    return parseLevel({ name: "test", map });
}

function gridLevel(map) {
    return {
        width: map[0].length,
        height: map.length,
        grid: map.map((row) => Array.from(row, (ch) => (ch === "#" ? 1 : ch === "%" ? 2 : 0)))
    };
}

function openRoom() {
    return gridLevel([
        "#####",
        "#...#",
        "#...#",
        "#...#",
        "#####"
    ]);
}

test("castRay hits east and north walls with DDA distances", () => {
    const level = openRoom();
    const east = castRay(level.grid, level.width, level.height, 1.5, 2.5, 1, 0);
    assert.equal(east.hit, true);
    assert.equal(east.side, 0);
    assert.equal(east.cellX, 4);
    assert.ok(Math.abs(east.dist - 2.5) < 1e-9);
    assert.ok(Math.abs(east.u - 0.5) < 1e-9);

    const north = castRay(level.grid, level.width, level.height, 1.5, 2.5, 0, -1);
    assert.equal(north.hit, true);
    assert.equal(north.side, 1);
    assert.equal(north.cellY, 0);
    assert.ok(Math.abs(north.dist - 1.5) < 1e-9);

    const offset = castRay(level.grid, level.width, level.height, 1.5, 2.25, 1, 0);
    assert.ok(Math.abs(offset.u - 0.25) < 1e-9);
});

test("castRay respects max distance and diagonal rays", () => {
    const level = openRoom();
    const short = castRay(level.grid, level.width, level.height, 1.5, 2.5, 1, 0, 1);
    assert.equal(short.hit, false);
    assert.equal(short.dist, 1);

    const diagonal = castRay(
        level.grid, level.width, level.height, 1.5, 1.5,
        Math.SQRT1_2, Math.SQRT1_2
    );
    assert.equal(diagonal.hit, true);
    assert.ok(Math.abs(diagonal.dist - 3.5355339059327373) < 1e-9);
});

test("findPath routes around walls and rejects blocked goals", () => {
    const level = gridLevel([
        "#####",
        "#...#",
        "#.###",
        "#...#",
        "#####"
    ]);
    const path = findPath(level.grid, level.width, level.height, 1, 1, 3, 3);
    assert.equal(path.length, 4);
    assert.deepEqual(path[0], { x: 1, y: 2 });
    assert.deepEqual(path[path.length - 1], { x: 3, y: 3 });
    assert.equal(findPath(level.grid, level.width, level.height, 1, 1, 0, 0), null);

    const sealed = gridLevel([
        "#####",
        "#P#K#",
        "#.#X#",
        "#####"
    ]);
    assert.equal(findPath(sealed.grid, sealed.width, sealed.height, 1, 1, 3, 1), null);
});

test("lineOfSight is blocked by walls", () => {
    const level = gridLevel([
        "#####",
        "#...#",
        "#.#.#",
        "#...#",
        "#####"
    ]);
    assert.equal(lineOfSight(level.grid, level.width, level.height, 1.5, 1.5, 3.5, 1.5), true);
    assert.equal(lineOfSight(level.grid, level.width, level.height, 1.5, 1.5, 3.5, 3.5), false);
});

test("moveCircle slides along a wall on the blocked axis", () => {
    const level = openRoom();
    const moved = moveCircle(level.grid, level.width, level.height, { x: 1.5, y: 1.5 }, 0.3, 0.4, -2);
    assert.ok(Math.abs(moved.x - 1.9) < 1e-9);
    assert.equal(moved.y, 1.5);
});

test("shotHitsEnemy respects angle and wall occlusion", () => {
    const level = gridLevel([
        "#######",
        "#.....#",
        "#.....#",
        "#.....#",
        "#######"
    ]);
    const player = { x: 1.5, y: 2.5, angle: 0 };
    const inFront = createEnemy("slime", 4.5, 2.5);
    assert.equal(shotHitsEnemy(level.grid, level.width, level.height, player, inFront), true);

    const offAxis = createEnemy("slime", 4.5, 1.5);
    assert.equal(shotHitsEnemy(level.grid, level.width, level.height, player, offAxis), false);

    const walled = gridLevel([
        "#######",
        "#..#..#",
        "#..#..#",
        "#..#..#",
        "#######"
    ]);
    assert.equal(shotHitsEnemy(walled.grid, walled.width, walled.height, player, inFront), false);
});

test("enemies stay idle without line of sight", () => {
    const level = gridLevel([
        "#####",
        "#.#.#",
        "#.#.#",
        "#...#",
        "#####"
    ]);
    const enemy = createEnemy("goblin", 1.5, 1.5);
    const player = { x: 3.5, y: 1.5, hp: 100 };
    const result = stepEnemy(enemy, { grid: level.grid, width: level.width, height: level.height, player }, 0.1);
    assert.equal(result, "idle");
    assert.equal(enemy.x, 1.5);
    assert.equal(enemy.y, 1.5);
});

test("alerted enemies chase along the map and attack in range", () => {
    const level = gridLevel([
        "#######",
        "#.....#",
        "#.....#",
        "#######"
    ]);
    const world = {
        grid: level.grid,
        width: level.width,
        height: level.height,
        player: { x: 5.5, y: 1.5, hp: 100 }
    };
    const enemy = createEnemy("slime", 1.5, 1.5);
    const startX = enemy.x;
    for (let i = 0; i < 10; i++) stepEnemy(enemy, world, 0.1);
    assert.equal(enemy.state, "chase");
    assert.ok(enemy.x > startX);

    const attacker = createEnemy("goblin", 2.4, 1.5);
    const player = { x: 1.5, y: 1.5, hp: 100 };
    const attackWorld = { grid: level.grid, width: level.width, height: level.height, player };
    assert.equal(stepEnemy(attacker, attackWorld, 0.05), "attacked");
    assert.equal(player.hp, 86);
    assert.equal(stepEnemy(attacker, attackWorld, 0.05), "attack");
    assert.equal(player.hp, 86);
});

test("dead enemies no longer act", () => {
    const level = openRoom();
    const enemy = createEnemy("slime", 2.5, 2.5);
    enemy.hp = 0;
    const result = stepEnemy(enemy, {
        grid: level.grid, width: level.width, height: level.height,
        player: { x: 1.5, y: 1.5, hp: 100 }
    }, 0.1);
    assert.equal(result, "dead");
    assert.equal(enemy.state, "dead");
});

test("all authored levels parse and satisfy placement rules", () => {
    assert.equal(LEVELS.length, 3);
    for (const definition of LEVELS) {
        const level = parseLevel(definition);
        assert.ok(level.enemies.length >= 3);
        assert.ok(level.pickups.length >= 2);
        assert.ok(level.key && level.exit && level.playerStart);
    }
});

test("invalid level data is rejected", () => {
    assert.throws(() => parseLevel({ map: ["###", "#P#"] }), /border|length/);
    assert.throws(() => levelFromMap([
        "#####",
        "#PPK#",
        "#..X#",
        "#####"
    ]), /multiple player/);
    assert.throws(() => levelFromMap([
        "#####",
        "#P#K#",
        "#.#X#",
        "#####"
    ]), /Unreachable key/);
    assert.throws(() => levelFromMap([
        "#####",
        "#P?K#",
        "#..X#",
        "#####"
    ]), /Unknown level symbol/);
});
