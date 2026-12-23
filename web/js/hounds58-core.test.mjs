import test from "node:test";
import assert from "node:assert/strict";

import {
    applyMove,
    chooseAiMove,
    countsFor,
    createGame,
    GOAL_HOLE,
    legalMoves,
    passTurn,
    rollSticks
} from "./hounds58-core.mjs";
import { createRng } from "./medieval-util.mjs";

function fixedRoll(state, total) {
    const white = total === 5 ? 0 : total;
    const sticks = [0, 0, 0, 0].map((_, i) => (i < white ? 1 : 0));
    return { ...state, sticks, roll: total, extraTurn: false, lastEvents: [] };
}

test("initial setup places pegs off board", () => {
    const s = createGame("egypt");
    assert.deepEqual(countsFor(s, 1), { tray: 5, board: 0, home: 0 });
    assert.deepEqual(countsFor(s, 2), { tray: 5, board: 0, home: 0 });
});

test("throwing sticks always yield 1..5", () => {
    const rng = createRng(77);
    for (let i = 0; i < 50; i += 1) {
        const s = rollSticks(createGame("egypt"), rng);
        assert.ok(s.roll >= 1 && s.roll <= 5);
    }
});

test("ladder jumps forward and grants extra turn at hole 20", () => {
    let s = createGame("egypt");
    s.pegs[0][0] = 3;
    s = fixedRoll(s, 2); // lands on 5 -> ladder to 19 (extra turn!)
    const mv = legalMoves(s).find((m) => m.from === 3);
    assert.ok(mv);
    assert.equal(mv.to, 19);
    assert.equal(mv.ladder, true);
    assert.equal(mv.extra, true);
    const after = applyMove(s, mv);
    assert.equal(after.turn, 1);
    assert.equal(after.extraTurn, true);
});

test("trap slides backward", () => {
    let s = createGame("egypt");
    s.pegs[0][0] = 12;
    s = fixedRoll(s, 3); // lands on 15 -> trap to 10
    const mv = legalMoves(s).find((m) => m.from === 12);
    assert.ok(mv);
    assert.equal(mv.to, 10);
    assert.equal(mv.trap, true);
});

test("exact roll to hole 30 finishes the last peg and wins", () => {
    let s = createGame("quick");
    s.pegs[0] = [GOAL_HOLE, GOAL_HOLE, 27];
    s = fixedRoll(s, 2);
    const winMove = legalMoves(s).find((m) => m.goal);
    assert.ok(winMove);
    const after = applyMove(s, winMove);
    assert.equal(after.winner, 1);
});

test("COM vs COM finishes cleanly within turn limit", () => {
    let s = createGame("egypt");
    const rng = createRng(2026);
    let steps = 0;
    while (!s.winner && steps < 400) {
        s = rollSticks(s, rng);
        const moves = legalMoves(s);
        if (moves.length === 0) s = passTurn(s);
        else s = applyMove(s, chooseAiMove(s, s.turn === 1 ? "hard" : "medium", rng));
        steps += 1;
    }
    assert.ok(s.winner === 1 || s.winner === 2, "expected winner within 400 turns, got " + steps);
});

test("unknown variant is rejected", () => {
    assert.throws(() => createGame("cairo"), RangeError);
});
