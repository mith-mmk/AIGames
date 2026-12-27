import test from "node:test";
import assert from "node:assert/strict";

import {
    createGame,
    GOAL_SPACE,
    resolveTurn,
    rollTwoDice
} from "./goose-core.mjs";
import { createRng } from "./medieval-util.mjs";

test("classic first-turn 9 specials jump to 26 and 53", () => {
    const s1 = createGame("classic");
    const r1 = resolveTurn(s1, { d1: 6, d2: 3, sum: 9 });
    assert.equal(r1.pos[1], 26);

    const s2 = createGame("classic");
    const r2 = resolveTurn(s2, { d1: 5, d2: 4, sum: 9 });
    assert.equal(r2.pos[1], 53);
});

test("goose space doubles the roll and advances again", () => {
    const s = createGame("classic");
    const r = resolveTurn(s, { d1: 2, d2: 3, sum: 5 }); // 0->5 (goose)->10
    assert.equal(r.pos[1], 10);
    assert.deepEqual(r.lastPath, [0, 5, 10]);
});

test("bridge, maze, death, and exact 63 bounce-back work", () => {
    let s = createGame("classic");
    s = resolveTurn(s, { d1: 2, d2: 4, sum: 6 }); // 6 -> 12
    assert.equal(s.pos[1], 12);

    const m = createGame("classic");
    m.pos[1] = 38;
    m.firstTurn[1] = false;
    assert.equal(resolveTurn(m, { d1: 2, d2: 2, sum: 4 }).pos[1], 39); // 42 -> 39

    const dc = createGame("classic");
    dc.pos[1] = 55;
    dc.firstTurn[1] = false;
    assert.equal(resolveTurn(dc, { d1: 1, d2: 2, sum: 3 }).pos[1], 1); // 58 -> 1

    const dg = createGame("gentle");
    dg.pos[1] = 55;
    dg.firstTurn[1] = false;
    assert.equal(resolveTurn(dg, { d1: 1, d2: 2, sum: 3 }).pos[1], 30); // 58 -> 30

    const b = createGame("classic");
    b.pos[1] = 60;
    b.firstTurn[1] = false;
    assert.equal(resolveTurn(b, { d1: 2, d2: 3, sum: 5 }).pos[1], 61); // 65 -> bounce 61
});

test("landing on opponent swaps positions", () => {
    const s = createGame("classic");
    s.pos[1] = 4;
    s.pos[2] = 7;
    s.firstTurn[1] = false;
    const after = resolveTurn(s, { d1: 1, d2: 2, sum: 3 });
    assert.equal(after.pos[1], 7);
    assert.equal(after.pos[2], 4);
});

test("COM vs COM finishes cleanly in both classic and gentle", () => {
    for (const v of ["classic", "gentle"]) {
        let s = createGame(v);
        const rng = createRng(v === "classic" ? 707 : 808);
        let turns = 0;
        while (!s.winner && turns < 400) {
            const roll = s.skip[s.turn] > 0 ? null : rollTwoDice(rng);
            s = resolveTurn(s, roll);
            turns += 1;
        }
        assert.ok(s.winner !== 0, `${v} should finish within 400 turns`);
        assert.equal(s.pos[s.winner], GOAL_SPACE);
    }
});
