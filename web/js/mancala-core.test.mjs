import test from "node:test";
import assert from "node:assert/strict";

import {
    applyMove,
    chooseAiMove,
    createGame,
    P1_STORE,
    P2_STORE,
    previewMove
} from "./mancala-core.mjs";
import { createRng } from "./medieval-util.mjs";

test("initial setup fills 12 pits with 4 seeds each", () => {
    const s = createGame("kalah");
    assert.equal(s.pits[P1_STORE], 0);
    assert.equal(s.pits[P2_STORE], 0);
    assert.equal(s.pits.reduce((a, b) => a + b, 0), 48);
});

test("kalah extra turn on landing in own store and opposite capture", () => {
    const s = createGame("kalah");
    const prev = previewMove(s, 2); // 4 seeds -> lands in store 6
    assert.equal(prev.to, P1_STORE);
    assert.equal(prev.extraTurn, true);
    assert.deepEqual(prev.steps, [3, 4, 5, 6]);
    assert.deepEqual(prev.capturedPits, []);
    const after = applyMove(s, 2);
    assert.equal(after.turn, 1);
    assert.equal(after.extraTurn, true);
    assert.deepEqual(after.lastSteps, [3, 4, 5, 6]);
    assert.deepEqual(after.lastCapturedPits, []);

    const capState = createGame("kalah");
    capState.pits = [1, 0, 4, 4, 4, 4, 0, 4, 4, 4, 5, 4, 4, 0];
    const cp = previewMove(capState, 0); // 0 -> 1 (empty), opposite is 11 (4 seeds)
    assert.equal(cp.captured, 5);
    assert.deepEqual(cp.steps, [1]);
    assert.deepEqual(cp.capturedPits, [1, 11]);
    const afterCap = applyMove(capState, 0);
    assert.equal(afterCap.pits[P1_STORE], 5);
    assert.equal(afterCap.pits[11], 0);
    assert.deepEqual(afterCap.lastSteps, [1]);
    assert.deepEqual(afterCap.lastCapturedPits, [1, 11]);
});

test("oware captures 2/3 chains on opponent pits", () => {
    const s = createGame("oware");
    s.pits = [0, 0, 0, 0, 0, 2, 0, 1, 2, 4, 4, 4, 4, 0];
    const prev = previewMove(s, 5);
    assert.deepEqual(prev.steps, [7, 8]);
    assert.deepEqual(prev.capturedPits, [8, 7]);
    const after = applyMove(s, 5); // sows 7 (now 2), 8 (now 3) -> captures 5!
    assert.equal(after.pits[P1_STORE], 5);
    assert.equal(after.pits[7], 0);
    assert.equal(after.pits[8], 0);
    assert.deepEqual(after.lastSteps, [7, 8]);
    assert.deepEqual(after.lastCapturedPits, [8, 7]);
});

test("COM vs COM finishes cleanly in both kalah and oware", () => {
    for (const v of ["kalah", "oware"]) {
        let s = createGame(v);
        const rng = createRng(v === "kalah" ? 555 : 666);
        let steps = 0;
        while (!s.winner && steps < 250) {
            const mv = chooseAiMove(s, s.turn === 1 ? "hard" : "medium", rng);
            assert.ok(mv !== null);
            s = applyMove(s, mv);
            steps += 1;
        }
        assert.ok(s.winner !== 0, `${v} expected finish within 250 plies`);
    }
});

test("unknown variant is rejected", () => {
    assert.throws(() => createGame("bao"), RangeError);
});
