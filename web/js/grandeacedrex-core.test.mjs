import test from "node:test";
import assert from "node:assert/strict";

import {
    applyMove,
    chooseAiMove,
    createGame,
    indexOf,
    isInCheck,
    legalMoves,
    rollDiceType,
    passDiceTurn,
    signatureOf
} from "./grandeacedrex-core.mjs";
import { createRng } from "./medieval-util.mjs";

function emptyState(variantId) {
    const state = createGame(variantId || "open");
    state.board.fill(null);
    return state;
}
function put(state, type, player, x, y) {
    state.board[indexOf(x, y)] = { type, player, moved: false };
}

test("setup has twelve historical pieces and forty pawns per side", () => {
    const state = createGame("open");
    const count = (player, type) =>
        state.board.filter((p) => p && p.player === player && (!type || p.type === type)).length;
    assert.equal(count(1), 52);
    assert.equal(count(2), 52);
    assert.equal(count(1, "pawn"), 40);
    assert.equal(count(1, "king"), 1);
    assert.equal(state.board[indexOf(6, 0)].type, "king");
    assert.equal(state.board[indexOf(0, 0)].type, "rook");
    assert.equal(state.board[indexOf(1, 0)].type, "anqa");
    assert.equal(state.board[indexOf(11, 11)].type, "rook");
});

test("anqa bent move: ferz step then orthogonal slide", () => {
    const state = emptyState();
    put(state, "king", 1, 0, 0);
    put(state, "king", 2, 11, 11);
    put(state, "anqa", 1, 5, 5);
    state.turn = 1;
    const dests = legalMoves(state)
        .filter((m) => m.from === indexOf(5, 5))
        .map((m) => m.to % 12 + "," + Math.floor(m.to / 12));
    assert.ok(dests.includes("4,6")); // ferz step alone
    assert.ok(dests.includes("2,6")); // step then slide west
    assert.ok(dests.includes("4,9")); // step then slide north... (4,6)->(4,9)
});

test("unicorn: knight leap then diagonal slide", () => {
    const state = emptyState();
    put(state, "king", 1, 0, 0);
    put(state, "king", 2, 11, 11);
    put(state, "unicorn", 1, 5, 5);
    state.turn = 1;
    const dests = legalMoves(state)
        .filter((m) => m.from === indexOf(5, 5))
        .map((m) => m.to % 12 + "," + Math.floor(m.to / 12));
    assert.ok(dests.includes("6,7")); // knight landing
    assert.ok(dests.includes("8,9")); // knight then diagonal slide
});

test("lion and giraffe leap patterns", () => {
    const state = emptyState();
    put(state, "king", 1, 0, 0);
    put(state, "king", 2, 11, 11);
    put(state, "lion", 1, 5, 5);
    put(state, "giraffe", 1, 5, 2);
    state.turn = 1;
    const all = legalMoves(state);
    const lionDests = all.filter((m) => m.from === indexOf(5, 5)).map((m) => m.to);
    assert.ok(lionDests.includes(indexOf(8, 5))); // threeleaper
    assert.ok(lionDests.includes(indexOf(8, 6))); // camel
    const giraffeDests = all.filter((m) => m.from === indexOf(5, 2)).map((m) => m.to);
    assert.ok(giraffeDests.includes(indexOf(8, 4))); // zebra (3,2)
    assert.ok(giraffeDests.includes(indexOf(7, 5))); // zebra (2,3)
});

test("pawn promotes to the file's original piece (g-file to anqa)", () => {
    const state = emptyState();
    put(state, "king", 1, 0, 0);
    put(state, "king", 2, 11, 11);
    put(state, "pawn", 1, 0, 10);
    state.turn = 1;
    const move = legalMoves(state).find((m) => m.from === indexOf(0, 10) && m.to === indexOf(0, 11));
    assert.ok(move);
    const next = applyMove(state, move);
    assert.equal(next.board[indexOf(0, 11)].type, "rook");

    const gState = emptyState();
    put(gState, "king", 1, 0, 0);
    put(gState, "king", 2, 11, 10);
    put(gState, "pawn", 1, 6, 10);
    gState.turn = 1;
    const gMove = legalMoves(gState).find((m) => m.from === indexOf(6, 10));
    const gNext = applyMove(gState, gMove);
    assert.equal(gNext.board[indexOf(6, 11)].type, "anqa");
});

test("checkmate wins for the mover", () => {
    const state = emptyState();
    put(state, "king", 2, 0, 11);
    put(state, "king", 1, 2, 11);
    put(state, "rook", 1, 0, 9);
    put(state, "rook", 1, 5, 10);
    state.board[indexOf(0, 11)].moved = true;
    state.board[indexOf(2, 11)].moved = true;
    state.turn = 1;
    const mate = legalMoves(state).find((m) => m.from === indexOf(0, 9) && m.to === indexOf(0, 10));
    assert.ok(mate);
    const next = applyMove(state, mate);
    assert.equal(next.winner, 1);
    assert.equal(isInCheck(next, 2), true);
});

test("stalemate also wins for the mover (medieval rule)", () => {
    const state = emptyState();
    put(state, "king", 2, 0, 11);
    put(state, "king", 1, 2, 9);
    put(state, "rook", 1, 5, 10);
    state.board[indexOf(0, 11)].moved = true;
    state.board[indexOf(2, 9)].moved = true;
    state.turn = 1;
    // Rook to (1,10): black king has no moves and is not in check.
    const quiet = legalMoves(state).find((m) => m.from === indexOf(5, 10) && m.to === indexOf(1, 10));
    assert.ok(quiet);
    const next = applyMove(state, quiet);
    assert.equal(next.winner, 1);
    assert.equal(isInCheck(next, 2), false);
});

test("dice variant restricts moves to the rolled piece type", () => {
    let state = createGame("dice");
    state = rollDiceType(state, () => 0.99); // roll 8 -> king
    assert.equal(state.diceType, "king");
    const moves = legalMoves(state);
    assert.ok(moves.length > 0);
    assert.ok(moves.every((m) => state.board[m.from].type === "king"));
    const passed = passDiceTurn(state);
    assert.equal(passed.turn, 2);
    assert.equal(passed.diceType, null);
});

test("hell AI captures a free rook", () => {
    const state = emptyState();
    put(state, "king", 1, 0, 0);
    put(state, "king", 2, 11, 11);
    put(state, "rook", 1, 5, 5);
    put(state, "rook", 2, 5, 9);
    state.turn = 1;
    const move = chooseAiMove(state, "hell", createRng(6));
    assert.equal(move.to, indexOf(5, 9));
});

test("threefold repetition is a draw", () => {
    const state = emptyState();
    put(state, "king", 1, 0, 0);
    put(state, "rook", 1, 5, 5);
    put(state, "king", 2, 11, 11);
    put(state, "rook", 2, 6, 6);
    state.turn = 1;
    state.history = [signatureOf(state)];
    state.quietPlies = 0;
    const shuttle = (s, from, to) => {
        const move = legalMoves(s).find((m) => m.from === indexOf(from[0], from[1]) && m.to === indexOf(to[0], to[1]));
        assert.ok(move, "expected shuttle move " + from + "->" + to);
        return applyMove(s, move);
    };
    let s = state;
    for (let cycle = 0; cycle < 2 && s.winner === 0; cycle += 1) {
        s = shuttle(s, [5, 5], [5, 6]);
        s = shuttle(s, [6, 6], [6, 7]);
        s = shuttle(s, [5, 6], [5, 5]);
        s = shuttle(s, [6, 7], [6, 6]);
    }
    assert.equal(s.winner, -1);
    assert.equal(legalMoves(s).length, 0);
});

test("consecutive dice passes do not trigger spurious repetition draw", () => {
    let state = createGame("dice");
    for (let i = 0; i < 6; i += 1) {
        state = passDiceTurn(state);
    }
    assert.equal(state.winner, 0);
});

test("unknown variant is rejected", () => {
    assert.throws(() => createGame("kurier"), RangeError);
});