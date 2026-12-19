import test from "node:test";
import assert from "node:assert/strict";

import {
    applyMove,
    chooseAiMove,
    createGame,
    indexOf,
    legalMovesFor
} from "./acedrex4-core.mjs";
import { createRng } from "./medieval-util.mjs";

function emptyState(variantId) {
    const state = createGame(variantId || "ferz");
    state.board.fill(null);
    state.alive = [true, true, true, true];
    return state;
}
function put(state, type, player, x, y) {
    state.board[indexOf(x, y)] = { type, player };
}

test("setup fields four armies of twelve units", () => {
    const state = createGame("ferz");
    for (let p = 1; p <= 4; p += 1) {
        const units = state.board.filter((piece) => piece && piece.player === p);
        assert.equal(units.length, 12);
        assert.equal(units.filter((piece) => piece.type === "pawn").length, 7);
        assert.equal(units.filter((piece) => piece.type === "king").length, 1);
    }
    assert.equal(state.board[indexOf(0, 1)].type, "king"); // SW quadrant king
    assert.equal(state.board[indexOf(1, 7)].type, "king"); // NW quadrant king
    assert.equal(state.board[indexOf(7, 6)].type, "king"); // NE quadrant king
    assert.equal(state.board[indexOf(6, 0)].type, "king"); // SE quadrant king
    assert.equal(state.board[indexOf(0, 7)].type, "rook"); // NW corner rook
    assert.equal(state.board[indexOf(7, 0)].type, "rook"); // SE corner rook
});

test("pawns advance toward the centre from each edge", () => {
    const state = createGame("ferz");
    const westPawnMoves = legalMovesFor(state, 2)
        .filter((m) => state.board[m.from].type === "pawn");
    assert.ok(westPawnMoves.length > 0);
    const dirs = westPawnMoves.map((m) => [m.to % 8 - (m.from % 8), Math.floor(m.to / 8) - Math.floor(m.from / 8)]);
    assert.ok(dirs.every(([dx]) => dx >= 0));
    const southMoves = legalMovesFor(state, 1).filter((m) => state.board[m.from].type === "pawn");
    assert.ok(southMoves.every((m) => Math.floor(m.to / 8) - Math.floor(m.from / 8) >= 0));
});

test("queen movement follows the variant", () => {
    const ferz = emptyState("ferz");
    put(ferz, "queen", 1, 3, 3);
    put(ferz, "king", 1, 0, 0);
    put(ferz, "king", 2, 7, 7);
    ferz.turn = 1;
    const ferzDests = legalMovesFor(ferz, 1).filter((m) => m.from === indexOf(3, 3));
    assert.equal(ferzDests.length, 4);

    const bishop = emptyState("bishop");
    put(bishop, "queen", 1, 3, 3);
    put(bishop, "king", 1, 0, 0);
    put(bishop, "king", 2, 7, 7);
    bishop.turn = 1;
    const bishopDests = legalMovesFor(bishop, 1).filter((m) => m.from === indexOf(3, 3));
    assert.ok(bishopDests.length > ferzDests.length);
});

test("alfil leaps exactly two diagonal squares", () => {
    const state = emptyState("ferz");
    put(state, "alfil", 1, 3, 3);
    put(state, "pawn", 1, 4, 4); // intervening piece does not block the leap
    put(state, "king", 1, 0, 0);
    put(state, "king", 2, 7, 7);
    state.turn = 1;
    const dests = legalMovesFor(state, 1)
        .filter((m) => m.from === indexOf(3, 3))
        .map((m) => m.to);
    assert.ok(dests.includes(indexOf(5, 5)));
    assert.ok(!dests.includes(indexOf(4, 4)));
});

test("capturing a king eliminates that army entirely", () => {
    const state = emptyState("ferz");
    put(state, "king", 1, 0, 0);
    put(state, "rook", 1, 4, 4);
    put(state, "king", 2, 4, 7);
    put(state, "pawn", 2, 1, 1);
    put(state, "king", 3, 7, 0);
    put(state, "king", 4, 7, 7);
    state.turn = 1;
    const capture = legalMovesFor(state, 1).find((m) => m.to === indexOf(4, 7));
    assert.ok(capture);
    const next = applyMove(state, capture);
    assert.equal(next.alive[1], false);
    assert.ok(next.board.every((piece) => !piece || piece.player !== 2));
    assert.equal(next.turn, 3); // eliminated west is skipped
    assert.equal(next.winner, 0);
});

test("last king standing wins", () => {
    const state = emptyState("ferz");
    put(state, "king", 1, 0, 0);
    put(state, "rook", 1, 4, 4);
    put(state, "king", 2, 4, 7);
    state.alive = [true, true, false, false];
    state.turn = 1;
    const capture = legalMovesFor(state, 1).find((m) => m.to === indexOf(4, 7));
    const next = applyMove(state, capture);
    assert.equal(next.winner, 1);
});

test("hell AI captures a free rook", () => {
    const state = emptyState("bishop");
    put(state, "king", 1, 0, 0);
    put(state, "rook", 1, 4, 4);
    put(state, "rook", 2, 4, 6);
    put(state, "king", 2, 7, 7);
    put(state, "king", 3, 7, 0);
    put(state, "king", 4, 0, 7);
    state.turn = 1;
    const move = chooseAiMove(state, "hell", createRng(3));
    assert.equal(move.to, indexOf(4, 6));
});

test("threefold repetition ends in a draw", () => {
    let state = emptyState("ferz");
    put(state, "king", 1, 0, 0);
    put(state, "king", 2, 7, 7);
    state.alive = [true, true, false, false];
    state.turn = 1;
    state.history = [];
    for (let i = 0; i < 3; i += 1) {
        state = applyMove(state, { from: indexOf(0, 0), to: indexOf(1, 0) });
        state = applyMove(state, { from: indexOf(7, 7), to: indexOf(6, 7) });
        state = applyMove(state, { from: indexOf(1, 0), to: indexOf(0, 0) });
        state = applyMove(state, { from: indexOf(6, 7), to: indexOf(7, 7) });
    }
    assert.equal(state.winner, -1);
});

test("swapping king and knight does not trigger false repetition", () => {
    let state = emptyState("ferz");
    put(state, "king", 1, 0, 0);
    put(state, "knight", 1, 1, 0);
    put(state, "king", 2, 7, 7);
    state.alive = [true, true, false, false];
    state.turn = 1;
    state.history = [];
    // Repeat moving knight/king swap twice — must NOT collide in signatureOf
    for (let i = 0; i < 2; i += 1) {
        state = applyMove(state, { from: indexOf(1, 0), to: indexOf(0, 2) });
        state = applyMove(state, { from: indexOf(7, 7), to: indexOf(6, 7) });
        state = applyMove(state, { from: indexOf(0, 0), to: indexOf(1, 0) });
        state = applyMove(state, { from: indexOf(6, 7), to: indexOf(7, 7) });
        state = applyMove(state, { from: indexOf(0, 2), to: indexOf(2, 1) });
        state = applyMove(state, { from: indexOf(7, 7), to: indexOf(6, 7) });
        state = applyMove(state, { from: indexOf(2, 1), to: indexOf(0, 0) });
        state = applyMove(state, { from: indexOf(6, 7), to: indexOf(7, 7) });
    }
    assert.equal(state.winner, 0);
});

test("unknown variant is rejected", () => {
    assert.throws(() => createGame("capablanca"), RangeError);
});