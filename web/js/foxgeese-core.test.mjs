import test from "node:test";
import assert from "node:assert/strict";

import {
    FOX_ADJACENCY,
    FOX_POINTS,
    applyMove,
    chooseAiMove,
    countGeese,
    createGame,
    legalMoves
} from "./foxgeese-core.mjs";
import { createRng } from "./medieval-util.mjs";

test("board has 17 points with a fully connected centre", () => {
    assert.equal(FOX_POINTS.length, 17);
    assert.equal(FOX_ADJACENCY[4].length, 8);
    assert.ok(FOX_ADJACENCY[9].includes(1));
    assert.ok(FOX_ADJACENCY[9].includes(0));
    assert.ok(FOX_ADJACENCY[10].includes(9));
});

test("initial setups differ by variant", () => {
    const standard = createGame("standard");
    assert.equal(standard.board[4], 2);
    assert.equal(countGeese(standard.board), 15);
    assert.equal(standard.board[0], 0);
    const sparse = createGame("sparse");
    assert.equal(countGeese(sparse.board), 13);
    assert.equal(sparse.board[10], 0);
    assert.equal(sparse.board[12], 0);
});

test("geese move first and only step to empty neighbours", () => {
    const state = createGame("standard");
    const moves = legalMoves(state);
    assert.ok(moves.length > 0);
    assert.ok(moves.every((m) => state.board[m.from] === 1 && state.board[m.to] === 0));
    assert.ok(moves.every((m) => FOX_ADJACENCY[m.from].includes(m.to)));
});

test("fox jumps a goose into the empty point beyond", () => {
    const state = createGame("standard");
    state.board.fill(0);
    state.fox = 4;
    state.board[4] = 2;
    state.board[3] = 1;
    state.board[14] = 1;
    state.turn = "fox";
    const moves = legalMoves(state);
    const jump = moves.find((m) => m.capture === 3);
    assert.ok(jump, "expected a jump over the goose at 3");
    assert.equal(jump.to, 13); // landing at (1,3) is index 13
    const next = applyMove(state, jump);
    assert.equal(next.board[3], 0);
    assert.equal(next.fox, 13);
    assert.equal(next.board[13], 2);
});

test("fox wins by reducing geese below eight", () => {
    const state = createGame("standard");
    state.board.fill(0);
    state.fox = 4;
    state.board[4] = 2;
    for (const idx of [0, 1, 2, 3, 5, 6, 7, 16]) state.board[idx] = 1; // 8 geese
    state.turn = "fox";
    const jump = legalMoves(state).find((m) => m.capture === 3);
    assert.ok(jump, "expected a capture jump");
    const next = applyMove(state, jump);
    assert.equal(countGeese(next.board), 7);
    assert.equal(next.winner, "fox");
});

test("surrounded fox loses when it cannot move", () => {
    const state = createGame("standard");
    state.board.fill(0);
    state.fox = 0;
    state.board[0] = 2;
    // Fill every neighbour of 0 and every jump landing with geese.
    for (const idx of [1, 3, 4, 9, 13]) state.board[idx] = 1;
    for (const idx of [2, 6, 8, 10, 14]) state.board[idx] = 1;
    state.board[16] = 1;
    state.turn = "geese";
    const gooseMove = legalMoves(state).find((m) => m.from === 16 && m.to === 15);
    assert.ok(gooseMove, "expected goose step 16->15");
    const next = applyMove(state, gooseMove);
    assert.equal(next.winner, "geese");
});

test("hell fox takes an available capture", () => {
    const state = createGame("sparse");
    state.board.fill(0);
    state.fox = 4;
    state.board[4] = 2;
    for (const idx of [3, 6, 7, 8, 9, 11, 12, 15, 16]) state.board[idx] = 1;
    state.turn = "fox";
    const move = chooseAiMove(state, "hell", createRng(9));
    assert.equal(move.capture, 3);
});

test("unknown variant is rejected", () => {
    assert.throws(() => createGame("swan"), RangeError);
});