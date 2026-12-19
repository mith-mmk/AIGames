import test from "node:test";
import assert from "node:assert/strict";

import {
    applyMove,
    chooseAiMove,
    createGame,
    indexOf,
    legalMovesFor
} from "./escaques-core.mjs";
import { createRng } from "./medieval-util.mjs";

function emptyState(variantId) {
    const state = createGame(variantId || "ferz");
    state.board.fill(null);
    state.alive = [true, true, true, true];
    return state;
}
function put(state, type, player, ring, sector) {
    state.board[indexOf(ring, sector)] = { type, player };
}

test("setup fields four zodiac armies on the outer rings", () => {
    const state = createGame("ferz");
    for (let p = 1; p <= 4; p += 1) {
        const units = state.board.filter((piece) => piece && piece.player === p);
        assert.equal(units.length, 12);
        assert.equal(units.filter((piece) => piece.type === "pawn").length, 7);
    }
    assert.equal(state.board[indexOf(7, 1)].type, "king"); // player 1 king shielded at sector 1
    assert.equal(state.board[indexOf(5, 10)].type, "rook"); // player 4 rook behind front pawn line
});

test("opening position has no immediate king captures", () => {
    for (const variantId of ["ferz", "bishop"]) {
        const state = createGame(variantId);
        for (let p = 1; p <= 4; p += 1) {
            const moves = legalMovesFor(state, p);
            assert.ok(moves.length > 0);
            const hitsKing = moves.some((m) => {
                const target = state.board[m.to];
                return target && target.type === "king" && target.player !== p;
            });
            assert.equal(hitsKing, false, `${variantId} player ${p} should not capture a king on move 1`);
        }
    }
});

test("rook slides along the ring and wraps past sector twelve", () => {
    const state = emptyState();
    put(state, "rook", 1, 4, 10);
    put(state, "king", 1, 0, 0);
    put(state, "king", 2, 7, 6);
    state.turn = 1;
    const dests = legalMovesFor(state, 1)
        .filter((m) => m.from === indexOf(4, 10))
        .map((m) => m.to);
    assert.ok(dests.includes(indexOf(4, 11)));
    assert.ok(dests.includes(indexOf(4, 0))); // wrapped
    assert.ok(dests.includes(indexOf(4, 5)));
    assert.ok(dests.includes(indexOf(7, 10))); // radial outward
    assert.ok(dests.includes(indexOf(0, 10))); // radial inward
});

test("knight leaps on the ring in both axes", () => {
    const state = emptyState();
    put(state, "knight", 1, 4, 5);
    put(state, "king", 1, 0, 0);
    put(state, "king", 2, 7, 6);
    state.turn = 1;
    const dests = legalMovesFor(state, 1)
        .filter((m) => m.from === indexOf(4, 5))
        .map((m) => m.to);
    assert.ok(dests.includes(indexOf(5, 7)));
    assert.ok(dests.includes(indexOf(6, 4)));
    assert.ok(dests.includes(indexOf(3, 3)));
});

test("pawns march inward and promote at the centre ring", () => {
    const state = emptyState();
    put(state, "pawn", 1, 1, 5);
    put(state, "king", 1, 7, 0);
    put(state, "king", 2, 7, 6);
    state.turn = 1;
    const move = legalMovesFor(state, 1).find((m) => m.from === indexOf(1, 5));
    assert.ok(move);
    assert.equal(move.to, indexOf(0, 5));
    const next = applyMove(state, move);
    assert.equal(next.board[indexOf(0, 5)].type, "queen");
});

test("queen variant changes ring movement", () => {
    const ferz = emptyState("ferz");
    put(ferz, "queen", 1, 4, 5);
    put(ferz, "king", 1, 7, 0);
    put(ferz, "king", 2, 7, 6);
    ferz.turn = 1;
    const ferzMoves = legalMovesFor(ferz, 1).filter((m) => m.from === indexOf(4, 5));
    assert.equal(ferzMoves.length, 4);

    const bishop = emptyState("bishop");
    put(bishop, "queen", 1, 4, 5);
    put(bishop, "king", 1, 7, 0);
    put(bishop, "king", 2, 7, 6);
    bishop.turn = 1;
    const bishopMoves = legalMovesFor(bishop, 1).filter((m) => m.from === indexOf(4, 5));
    assert.ok(bishopMoves.length > 4);
});

test("capturing a king eliminates the army; last king wins", () => {
    const state = emptyState();
    put(state, "king", 1, 7, 0);
    put(state, "rook", 1, 7, 5);
    put(state, "king", 2, 7, 8);
    put(state, "pawn", 2, 6, 6);
    state.alive = [true, true, false, false];
    state.turn = 1;
    const capture = legalMovesFor(state, 1).find((m) => m.to === indexOf(7, 8));
    assert.ok(capture);
    const next = applyMove(state, capture);
    assert.equal(next.alive[1], false);
    assert.equal(next.winner, 1);
});

test("hell AI captures a free rook", () => {
    const state = emptyState("bishop");
    put(state, "king", 1, 7, 0);
    put(state, "queen", 1, 4, 5);
    put(state, "rook", 2, 5, 6);
    put(state, "king", 2, 7, 8);
    put(state, "king", 3, 7, 3);
    put(state, "king", 4, 7, 9);
    state.turn = 1;
    const move = chooseAiMove(state, "hell", createRng(3));
    assert.equal(move.to, indexOf(5, 6));
});

test("threefold repetition ends in a draw", () => {
    let state = emptyState("ferz");
    put(state, "king", 1, 7, 0);
    put(state, "king", 2, 7, 6);
    state.alive = [true, true, false, false];
    state.turn = 1;
    state.history = [];
    for (let i = 0; i < 3; i += 1) {
        state = applyMove(state, { from: indexOf(7, 0), to: indexOf(7, 1) });
        state = applyMove(state, { from: indexOf(7, 6), to: indexOf(7, 7) });
        state = applyMove(state, { from: indexOf(7, 1), to: indexOf(7, 0) });
        state = applyMove(state, { from: indexOf(7, 7), to: indexOf(7, 6) });
    }
    assert.equal(state.winner, -1);
});

test("bishop-mode queen does not emit duplicate diagonal moves", () => {
    const state = emptyState("bishop");
    put(state, "queen", 1, 0, 0);
    put(state, "king", 1, 7, 0);
    put(state, "king", 2, 7, 6);
    state.alive = [true, true, false, false];
    state.turn = 1;
    const moves = legalMovesFor(state, 1).filter((m) => m.from === indexOf(0, 0));
    const keys = moves.map((m) => m.from + "->" + m.to);
    assert.equal(new Set(keys).size, keys.length);
});

test("swapping king and knight does not trigger false repetition", () => {
    let state = emptyState("ferz");
    put(state, "king", 1, 0, 0);
    put(state, "knight", 1, 0, 1);
    put(state, "king", 2, 7, 6);
    state.alive = [true, true, false, false];
    state.turn = 1;
    state.history = [];
    // Move knight away, king to (0,1), knight back to (0,0) — swapped position must differ from start
    state = applyMove(state, { from: indexOf(0, 1), to: indexOf(2, 2) });
    state = applyMove(state, { from: indexOf(7, 6), to: indexOf(7, 7) });
    state = applyMove(state, { from: indexOf(0, 0), to: indexOf(0, 1) });
    state = applyMove(state, { from: indexOf(7, 7), to: indexOf(7, 6) });
    state = applyMove(state, { from: indexOf(2, 2), to: indexOf(0, 0) });
    state = applyMove(state, { from: indexOf(7, 6), to: indexOf(7, 7) });
    // Now turn 1 with king at (0,1), knight at (0,0) — check it differs from history[0]
    assert.equal(state.winner, 0);
    assert.equal(new Set(state.history).size, state.history.length);
});

test("unknown variant is rejected", () => {
    assert.throws(() => createGame("astrolabe"), RangeError);
});