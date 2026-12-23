import test from "node:test";
import assert from "node:assert/strict";

import {
    applyMove,
    chooseAiMove,
    countsFor,
    createGame,
    isRosette,
    legalMoves,
    passTurn,
    rollTetraDice,
    TRACK_LENGTH
} from "./ur-core.mjs";
import { createRng } from "./medieval-util.mjs";

function fixedRoll(state, total) {
    const dice = [0, 0, 0, 0];
    for (let i = 0; i < total; i += 1) dice[i] = 1;
    return { ...state, dice, roll: total, extraTurn: false, lastEvents: [] };
}

test("initial setup places all stones in the start tray", () => {
    const std = createGame("finkel");
    assert.deepEqual(countsFor(std, 1), { tray: 7, board: 0, home: 0 });
    assert.deepEqual(countsFor(std, 2), { tray: 7, board: 0, home: 0 });
    const quick = createGame("quick");
    assert.deepEqual(countsFor(quick, 1), { tray: 5, board: 0, home: 0 });
});

test("tetrahedral roll sums 4 binary dice in 0..4", () => {
    const rng = createRng(123);
    for (let i = 0; i < 40; i += 1) {
        const s = rollTetraDice(createGame("finkel"), rng);
        assert.equal(s.dice.length, 4);
        assert.ok(s.roll >= 0 && s.roll <= 4);
        assert.equal(s.roll, s.dice.reduce((a, b) => a + b, 0));
    }
});

test("rosette grants extra turn and central rosette protects from capture", () => {
    let s = createGame("finkel");
    s = fixedRoll(s, 4); // enters at step 3 (rosette)
    const move = legalMoves(s)[0];
    assert.equal(move.to, 3);
    assert.equal(move.rosette, true);
    s = applyMove(s, move);
    assert.equal(s.turn, 1);
    assert.equal(s.extraTurn, true);

    // Opponent occupying central rosette 7 cannot be captured
    let blocked = createGame("finkel");
    blocked.stones[0][0] = 5;
    blocked.stones[1][0] = 7;
    blocked = fixedRoll(blocked, 2);
    assert.equal(legalMoves(blocked).some((m) => m.to === 7), false);
    assert.equal(isRosette(7), true);
});

test("landing on opponent in shared zone sends it back to start tray", () => {
    let s = createGame("finkel");
    s.stones[0][0] = 4;
    s.stones[1][0] = 6;
    s = fixedRoll(s, 2);
    const cap = legalMoves(s).find((m) => m.to === 6);
    assert.ok(cap && cap.capture);
    const after = applyMove(s, cap);
    assert.equal(after.stones[0][0], 6);
    assert.equal(after.stones[1][0], -1);
    assert.ok(after.lastEvents.includes("capture"));
});

test("exact roll bears off the final stone and wins", () => {
    let s = createGame("quick");
    s.stones[0] = [14, 14, 14, 14, 12];
    s = fixedRoll(s, 2);
    const winMove = legalMoves(s).find((m) => m.bearOff);
    assert.ok(winMove);
    const after = applyMove(s, winMove);
    assert.equal(after.winner, 1);
    assert.equal(after.stones[0][4], TRACK_LENGTH);
});

test("COM vs COM finishes cleanly within turn limit", () => {
    let s = createGame("finkel");
    const rng = createRng(999);
    let steps = 0;
    while (!s.winner && steps < 400) {
        s = rollTetraDice(s, rng);
        const moves = legalMoves(s);
        if (moves.length === 0) {
            s = passTurn(s);
        } else {
            const mv = chooseAiMove(s, s.turn === 1 ? "hard" : "medium", rng);
            s = applyMove(s, mv);
        }
        steps += 1;
    }
    assert.ok(s.winner === 1 || s.winner === 2, "expected winner within 400 turns, got " + steps);
});

test("unknown variant is rejected", () => {
    assert.throws(() => createGame("mesopotamia"), RangeError);
});
