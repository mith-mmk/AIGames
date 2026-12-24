import test from "node:test";
import assert from "node:assert/strict";

import {
    applyMove,
    chooseAiMove,
    countPieces,
    createGame,
    indexOf,
    legalMoves,
    previewCaptures
} from "./latrunculi-core.mjs";
import { createRng } from "./medieval-util.mjs";

function bareState(variant = "imperial") {
    const s = createGame(variant);
    s.board.fill(null);
    s.history = [];
    s.quietPlies = 0;
    return s;
}

test("initial setup places 8 soldiers each plus Dux in imperial", () => {
    const imp = createGame("imperial");
    assert.equal(countPieces(imp.board, 1), 9);
    assert.equal(countPieces(imp.board, 2), 9);
    const camp = createGame("camp");
    assert.equal(countPieces(camp.board, 1), 8);
    assert.equal(countPieces(camp.board, 2), 8);
});

test("custodial sandwich captures an enemy soldier", () => {
    const s = bareState();
    s.board[indexOf(2, 4)] = { player: 1, type: "soldier" };
    s.board[indexOf(3, 4)] = { player: 2, type: "soldier" };
    s.board[indexOf(4, 1)] = { player: 1, type: "soldier" };
    s.board[indexOf(7, 7)] = { player: 2, type: "soldier" };
    const mv = { from: indexOf(4, 1), to: indexOf(4, 4) };
    assert.deepEqual(previewCaptures(s, mv), [indexOf(3, 4)]);
    const after = applyMove(s, mv);
    assert.equal(after.board[indexOf(3, 4)], null);
});

test("corner trap captures a soldier pinned in the corner", () => {
    const s = bareState();
    s.board[indexOf(0, 0)] = { player: 2, type: "soldier" };
    s.board[indexOf(1, 0)] = { player: 1, type: "soldier" };
    s.board[indexOf(0, 4)] = { player: 1, type: "soldier" };
    s.board[indexOf(7, 7)] = { player: 2, type: "soldier" };
    const mv = { from: indexOf(0, 4), to: indexOf(0, 1) };
    const after = applyMove(s, mv);
    assert.equal(after.board[indexOf(0, 0)], null);
    assert.equal(after.winner, 1); // opponent reduced to 1 piece
});

test("dux can step diagonally and is only captured when surrounded on 4 sides", () => {
    const s = bareState();
    s.board[indexOf(3, 3)] = { player: 1, type: "dux" };
    s.board[indexOf(4, 4)] = { player: 2, type: "soldier" };
    s.board[indexOf(7, 7)] = { player: 2, type: "soldier" };
    assert.ok(legalMoves(s).some((m) => m.from === indexOf(3, 3) && m.to === indexOf(2, 2)));

    // Sandwiching Dux on 2 opposite sides does NOT capture it
    const s2 = bareState();
    s2.board[indexOf(3, 3)] = { player: 2, type: "dux" };
    s2.board[indexOf(2, 3)] = { player: 1, type: "soldier" };
    s2.board[indexOf(4, 1)] = { player: 1, type: "soldier" };
    s2.board[indexOf(7, 7)] = { player: 2, type: "soldier" };
    const after = applyMove(s2, { from: indexOf(4, 1), to: indexOf(4, 3) });
    assert.ok(after.board[indexOf(3, 3)] !== null);
});

test("COM vs COM finishes cleanly within turn limit", () => {
    let s = createGame("imperial");
    const rng = createRng(4242);
    let steps = 0;
    while (!s.winner && steps < 240) {
        const mv = chooseAiMove(s, s.turn === 1 ? "hard" : "medium", rng);
        assert.ok(mv);
        s = applyMove(s, mv);
        steps += 1;
    }
    assert.ok(s.winner !== 0, "expected game end or draw within 240 plies");
});

test("unknown variant is rejected", () => {
    assert.throws(() => createGame("rome"), RangeError);
});
