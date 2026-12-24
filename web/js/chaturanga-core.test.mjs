import test from "node:test";
import assert from "node:assert/strict";

import {
    applyMove,
    chooseAiMove,
    createGame,
    indexOf,
    isInCheck,
    legalMoves
} from "./chaturanga-core.mjs";
import { createRng } from "./medieval-util.mjs";

function emptyState(variant = "classical") {
    const s = createGame(variant);
    s.board.fill(null);
    s.history = [];
    s.quietPlies = 0;
    return s;
}

test("initial setup places 16 pieces per side", () => {
    const s = createGame("classical");
    assert.equal(s.board.filter((p) => p && p.player === 1).length, 16);
    assert.equal(s.board.filter((p) => p && p.player === 2).length, 16);
});

test("gaja leaps 2 diagonals and padati promotes to mantri", () => {
    const s = emptyState();
    s.board[indexOf(2, 2)] = { player: 1, type: "gaja" };
    s.board[indexOf(3, 3)] = { player: 2, type: "padati" }; // intervening blocker
    s.board[indexOf(0, 0)] = { player: 1, type: "raja" };
    s.board[indexOf(7, 7)] = { player: 2, type: "raja" };
    assert.ok(legalMoves(s).some((m) => m.from === indexOf(2, 2) && m.to === indexOf(4, 4)));

    const p = emptyState();
    p.board[indexOf(0, 0)] = { player: 1, type: "raja" };
    p.board[indexOf(7, 7)] = { player: 2, type: "raja" };
    p.board[indexOf(3, 6)] = { player: 1, type: "padati" };
    const after = applyMove(p, { from: indexOf(3, 6), to: indexOf(3, 7) });
    assert.equal(after.board[indexOf(3, 7)].type, "mantri");
});

test("classical bare-king win and checkmate detection", () => {
    const s = emptyState("classical");
    s.board[indexOf(0, 0)] = { player: 1, type: "raja" };
    s.board[indexOf(5, 5)] = { player: 1, type: "ratha" };
    s.board[indexOf(7, 7)] = { player: 2, type: "raja" };
    s.board[indexOf(5, 7)] = { player: 2, type: "padati" };
    const after = applyMove(s, { from: indexOf(5, 5), to: indexOf(5, 7) });
    assert.equal(after.winner, 1);
    assert.equal(after.winReason, "bareKing");

    const mate = emptyState("modern");
    mate.board[indexOf(0, 7)] = { player: 2, type: "raja" };
    mate.board[indexOf(1, 5)] = { player: 1, type: "raja" };
    mate.board[indexOf(5, 6)] = { player: 1, type: "ratha" };
    mate.board[indexOf(5, 7)] = { player: 1, type: "ratha" };
    const res = applyMove(mate, { from: indexOf(5, 6), to: indexOf(0, 6) });
    assert.equal(isInCheck(res, 2), true);
    assert.equal(res.winner, 1);
});

test("COM vs COM plays cleanly without stalls", () => {
    let s = createGame("classical");
    const rng = createRng(7777);
    let steps = 0;
    while (!s.winner && steps < 250) {
        const mv = chooseAiMove(s, s.turn === 1 ? "hard" : "medium", rng);
        assert.ok(mv);
        s = applyMove(s, mv);
        steps += 1;
    }
    assert.ok(s.winner !== 0 || steps === 250);
});

test("unknown variant is rejected", () => {
    assert.throws(() => createGame("shatranj"), RangeError);
});
