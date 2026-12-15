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
    assert.equal(countGeese(standard.board), 13);
    // Traditional setup: geese massed on the far side, southern spine empty.
    assert.equal(standard.board[7], 0);
    assert.equal(standard.board[11], 0);
    assert.equal(standard.board[12], 0);
    assert.equal(standard.board[9], 1);
    assert.equal(standard.board[16], 1);
    const sparse = createGame("sparse");
    assert.equal(countGeese(sparse.board), 15);
    assert.equal(sparse.board[7], 0);
    assert.equal(sparse.board[11], 1);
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
    const jump = moves.find((m) => m.captures && m.captures.includes(3));
    assert.ok(jump, "expected a jump over the goose at 3");
    assert.equal(jump.to, 13); // landing at (1,3) is index 13
    const next = applyMove(state, jump);
    assert.equal(next.board[3], 0);
    assert.equal(next.fox, 13);
    assert.equal(next.board[13], 2);
});

test("fox may chain repeated jumps in one move", () => {
    const state = createGame("standard");
    state.board.fill(0);
    state.fox = 0;
    state.board[0] = 2;
    state.board[1] = 1;
    state.board[5] = 1;
    state.turn = "fox";
    const moves = legalMoves(state);
    const single = moves.find((m) => m.to === 2);
    assert.ok(single && single.captures.length === 1);
    const chain = moves.find((m) => m.to === 8);
    assert.ok(chain, "expected a double jump ending at 8");
    assert.deepEqual(chain.captures, [1, 5]);
});

test("the fox always has a reply to any opening goose move", () => {
    const state = createGame("standard");
    const openings = legalMoves(state);
    assert.ok(openings.length > 0);
    for (const opening of openings) {
        const next = applyMove(state, opening);
        assert.ok(legalMoves(next).length > 0,
            "fox trapped after goose move " + opening.from + "->" + opening.to);
    }
});

test("fox wins by reducing geese below eight", () => {
    const state = createGame("standard");
    state.board.fill(0);
    state.fox = 4;
    state.board[4] = 2;
    for (const idx of [2, 3, 9, 10, 12, 14, 15, 16]) state.board[idx] = 1; // 8 geese, isolated capture
    state.turn = "fox";
    const jump = legalMoves(state).find((m) => m.captures && m.captures.includes(3));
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
    assert.ok(move.captures && move.captures.includes(3));
});

test("unknown variant is rejected", () => {
    assert.throws(() => createGame("swan"), RangeError);
});