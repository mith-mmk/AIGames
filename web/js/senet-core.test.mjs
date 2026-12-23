import test from "node:test";
import assert from "node:assert/strict";

import {
    applyMove,
    BOARD_SIZE,
    chooseAiMove,
    createGame,
    HOUSE_BEAUTY,
    HOUSE_REBIRTH,
    HOUSE_THREE,
    HOUSE_WATER,
    legalMoves,
    passTurn,
    rollSticks
} from "./senet-core.mjs";
import { createRng } from "./medieval-util.mjs";

function fixedRoll(state, total) {
    const white = total === 5 ? 0 : total;
    const sticks = [0, 0, 0, 0].map((_, i) => (i < white ? 1 : 0));
    return { ...state, sticks, roll: total, extraTurn: false, lastEvents: [] };
}

test("initial setup alternates pieces on opening squares", () => {
    const s = createGame("kendall");
    assert.deepEqual(s.board.slice(0, 10), [1, 2, 1, 2, 1, 2, 1, 2, 1, 2]);
    assert.equal(s.board.slice(10).every((v) => v === 0), true);
});

test("protected pairs cannot be swapped and 3-piece blockades cannot be jumped", () => {
    let s = createGame("kendall");
    s.board.fill(0);
    s.board[2] = 1;
    s.board[5] = 2;
    s.board[6] = 2; // protected pair
    s = fixedRoll(s, 3);
    assert.equal(legalMoves(s).some((m) => m.to === 5), false);

    // 3-piece blockade blocks jumping over 4..6
    s.board[4] = 2;
    s = fixedRoll(s, 5);
    assert.equal(legalMoves(s).some((m) => m.to === 7), false);
});

test("mandatory stop at House of Beauty and Water trap returns to Rebirth", () => {
    let s = createGame("kendall");
    s.board.fill(0);
    s.board[23] = 1;
    s = fixedRoll(s, 4); // would jump past 25 -> illegal
    assert.equal(legalMoves(s).some((m) => m.to === 27), false);

    s.board[23] = 0;
    s.board[25] = 1;
    s = fixedRoll(s, 1); // lands on 26 (Water) -> sent back to 14 (Rebirth)
    const waterMove = legalMoves(s).find((m) => m.to === HOUSE_WATER);
    assert.ok(waterMove);
    const after = applyMove(s, waterMove);
    assert.equal(after.board[HOUSE_REBIRTH], 1);
    assert.equal(after.board[HOUSE_WATER], 0);
});

test("exact bear-off at House of Three Truths and winning", () => {
    let s = createGame("kendall");
    s.board.fill(0);
    s.borneOff = [4, 0];
    s.board[HOUSE_THREE] = 1;
    s = fixedRoll(s, 2);
    assert.equal(legalMoves(s).length, 0);
    s = fixedRoll(s, 3);
    const winMove = legalMoves(s).find((m) => m.bearOff);
    assert.ok(winMove);
    assert.equal(winMove.to, BOARD_SIZE);
    assert.equal(applyMove(s, winMove).winner, 1);
});

test("backward fallback activates when no forward move exists", () => {
    let s = createGame("kendall");
    s.board.fill(0);
    s.board[22] = 1;
    s.board[HOUSE_BEAUTY] = 2; // safe -> can't swap
    s = fixedRoll(s, 3);
    const back = legalMoves(s);
    assert.equal(back.length, 1);
    assert.equal(back[0].dir, -1);
    assert.equal(back[0].to, 19);
});

test("COM vs COM finishes cleanly within turn limit", () => {
    let s = createGame("kendall");
    const rng = createRng(314159);
    let steps = 0;
    while (!s.winner && steps < 500) {
        s = rollSticks(s, rng);
        const moves = legalMoves(s);
        if (moves.length === 0) s = passTurn(s);
        else s = applyMove(s, chooseAiMove(s, s.turn === 1 ? "hard" : "medium", rng));
        steps += 1;
    }
    assert.ok(s.winner === 1 || s.winner === 2, "expected winner within 500 turns, got " + steps);
});

test("unknown variant is rejected", () => {
    assert.throws(() => createGame("thebes"), RangeError);
});
