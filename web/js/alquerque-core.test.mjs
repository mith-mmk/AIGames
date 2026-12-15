import test from "node:test";
import assert from "node:assert/strict";

import {
    buildAdjacency,
    countPieces,
    createGame,
    legalMoves,
    applyMove,
    chooseAiMove,
    pointIndex
} from "./alquerque-core.mjs";
import { createRng } from "./medieval-util.mjs";

test("initial setup has twelve pieces each and an empty centre", () => {
    const state = createGame("mandatory");
    assert.equal(countPieces(state.board, 1), 12);
    assert.equal(countPieces(state.board, 2), 12);
    assert.equal(state.board[pointIndex(2, 2)], 0);
    assert.equal(state.board[pointIndex(0, 2)], 1);
    assert.equal(state.board[pointIndex(4, 2)], 2);
});

test("diagonal lattice follows point parity", () => {
    const adjacency = buildAdjacency();
    const centre = adjacency[pointIndex(2, 2)];
    assert.equal(centre.length, 8);
    const corner = adjacency[pointIndex(0, 0)];
    assert.equal(corner.length, 3);
    const odd = adjacency[pointIndex(1, 0)];
    assert.equal(odd.length, 3); // (1,0),(0,0),(2,0) — no diagonals
});

test("mandatory variant forbids quiet steps when a capture exists", () => {
    const state = createGame("mandatory");
    state.board.fill(0);
    state.board[pointIndex(2, 2)] = 1;
    state.board[pointIndex(3, 2)] = 2;
    state.board[pointIndex(0, 4)] = 1;
    state.board[pointIndex(4, 0)] = 2;
    state.turn = 1;
    const moves = legalMoves(state);
    assert.ok(moves.length > 0);
    assert.ok(moves.every((m) => m.captured.length > 0));
    const optional = createGame("optional");
    optional.board = [...state.board];
    optional.turn = 1;
    const optionalMoves = legalMoves(optional);
    assert.ok(optionalMoves.some((m) => m.captured.length === 0));
});

test("multi-jump chains capture two pieces in one move", () => {
    const state = createGame("mandatory");
    state.board.fill(0);
    state.board[pointIndex(0, 4)] = 1;
    state.board[pointIndex(1, 3)] = 2;
    state.board[pointIndex(3, 3)] = 2;
    state.board[pointIndex(4, 0)] = 2;
    state.turn = 1;
    const moves = legalMoves(state);
    const chain = moves.find((m) => m.captured.length === 2);
    assert.ok(chain, "expected a double capture");
    const next = applyMove(state, chain);
    assert.equal(countPieces(next.board, 2), 1);
    assert.equal(next.board[pointIndex(4, 4)], 1);
});

test("capturing the last enemy piece wins", () => {
    const state = createGame("mandatory");
    state.board.fill(0);
    state.board[pointIndex(2, 2)] = 1;
    state.board[pointIndex(3, 2)] = 2;
    state.turn = 1;
    const jump = legalMoves(state).find((m) => m.captured.length === 1);
    assert.ok(jump);
    const next = applyMove(state, jump);
    assert.equal(next.winner, 1);
});

test("hell AI takes the available capture", () => {
    const state = createGame("mandatory");
    state.board.fill(0);
    state.board[pointIndex(2, 2)] = 1;
    state.board[pointIndex(3, 2)] = 2;
    state.board[pointIndex(4, 4)] = 2;
    state.board[pointIndex(0, 0)] = 2;
    state.turn = 1;
    const move = chooseAiMove(state, "hell", createRng(5));
    assert.equal(move.captured.length, 1);
    assert.equal(move.captured[0], pointIndex(3, 2));
});

test("threefold repetition ends in a draw", () => {
    let state = createGame("mandatory");
    state.board.fill(0);
    state.board[pointIndex(0, 0)] = 1;
    state.board[pointIndex(4, 4)] = 2;
    state.turn = 1;
    state.history = [];
    for (let i = 0; i < 3; i += 1) {
        for (const m of [
            { from: pointIndex(0, 0), to: pointIndex(1, 0), captured: [] },
            { from: pointIndex(4, 4), to: pointIndex(3, 4), captured: [] },
            { from: pointIndex(1, 0), to: pointIndex(0, 0), captured: [] },
            { from: pointIndex(3, 4), to: pointIndex(4, 4), captured: [] }
        ]) {
            if (!state.winner) state = applyMove(state, m);
        }
    }
    assert.equal(state.winner, -1);
});

test("unknown variant is rejected", () => {
    assert.throws(() => createGame("draughts"), RangeError);
});