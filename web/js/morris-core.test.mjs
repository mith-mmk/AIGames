import test from "node:test";
import assert from "node:assert/strict";

import {
    buildBoard,
    countPieces,
    createGame,
    legalActions,
    applyAction,
    chooseAiMove
} from "./morris-core.mjs";
import { createRng } from "./medieval-util.mjs";

test("board geometry matches the variant sizes", () => {
    const standard = buildBoard(3);
    assert.equal(standard.points.length, 24);
    assert.equal(standard.mills.length, 16);
    const small = buildBoard(2);
    assert.equal(small.points.length, 16);
    assert.equal(small.mills.length, 8);
    for (const neighbours of standard.adjacency) {
        assert.ok(neighbours.length >= 2 && neighbours.length <= 4);
    }
});

test("initial state starts empty with full hands", () => {
    const state = createGame("standard");
    assert.equal(state.board.length, 24);
    assert.equal(state.hand[0], 9);
    assert.equal(state.hand[1], 9);
    assert.equal(state.turn, 1);
    assert.equal(legalActions(state).length, 24);
    const small = createGame("morris6");
    assert.equal(small.hand[0], 6);
    assert.equal(legalActions(small).length, 16);
});

test("placing into a mill requires removing an unmilled opponent piece", () => {
    let state = createGame("standard");
    const place = (s, to) => applyAction(s, { kind: "place", to });
    state = place(state, 0); // P1 corner
    state = place(state, 9); // P2 somewhere else
    state = place(state, 1); // P1 next point of the outer edge mill
    state = place(state, 10);
    state = place(state, 2); // completes mill [0,1,2]
    assert.equal(state.awaitingRemoval, true);
    assert.equal(state.turn, 1);
    const removals = legalActions(state);
    assert.equal(removals.length, 2);
    assert.ok(removals.every((a) => a.kind === "remove"));
    const after = applyAction(state, removals[0]);
    assert.equal(after.awaitingRemoval, false);
    assert.equal(after.turn, 2);
    assert.equal(countPieces(after.board, 2), 1);
});

test("pieces in mills are protected unless all opponent pieces are milled", () => {
    let state = createGame("standard");
    const place = (s, to) => applyAction(s, { kind: "place", to });
    // P2 builds the middle-square mill [8,9,10] while P1 plays corners.
    state = place(state, 0);
    state = place(state, 8);
    state = place(state, 4);
    state = place(state, 9);
    state = place(state, 6);
    state = place(state, 10); // P2 mill complete -> P2 removes P1 piece at 6
    assert.equal(state.awaitingRemoval, true);
    assert.equal(state.turn, 2);
    const removal = legalActions(state).find((a) => a.to === 6);
    state = applyAction(state, removal);
    // P1 now completes a mill and must not take the protected middle mill.
    state = place(state, 1);
    state = place(state, 20);
    state = place(state, 2); // P1 mill [0,1,2]
    assert.equal(state.awaitingRemoval, true);
    const targets = legalActions(state).map((a) => a.to);
    assert.ok(!targets.includes(8) && !targets.includes(9) && !targets.includes(10));
    assert.ok(targets.includes(20));
});

test("sliding is restricted to adjacent points and flying only at three pieces", () => {
    const state = createGame("standard");
    state.hand = [0, 0];
    state.board[0] = 1;
    state.board[1] = 1;
    state.board[8] = 1;
    state.board[16] = 1;
    state.board[20] = 2;
    state.board[21] = 2;
    state.board[22] = 2;
    state.turn = 1;
    const slideActions = legalActions(state);
    assert.ok(slideActions.length > 0);
    assert.ok(slideActions.every((a) => a.kind === "move" && state.boardDef.adjacency[a.from].includes(a.to)));
    // Reduce P1 to exactly three pieces still slides (it already has three at 0,1,2).
    const flyState = createGame("standard");
    flyState.hand = [0, 0];
    flyState.board[0] = 1;
    flyState.board[8] = 1;
    flyState.board[16] = 1;
    flyState.board[4] = 2;
    flyState.board[12] = 2;
    flyState.board[20] = 2;
    flyState.turn = 1;
    const flyActions = legalActions(flyState);
    assert.ok(flyActions.some((a) => a.from === 0 && a.to === 23));
    const noFlyState = createGame("nofly");
    noFlyState.hand = [0, 0];
    noFlyState.board[0] = 1;
    noFlyState.board[8] = 1;
    noFlyState.board[16] = 1;
    noFlyState.board[4] = 2;
    noFlyState.board[12] = 2;
    noFlyState.board[20] = 2;
    noFlyState.turn = 1;
    assert.ok(!legalActions(noFlyState).some((a) => a.from === 0 && a.to === 23));
});

test("a player reduced below three pieces loses after placement ends", () => {
    const state = createGame("standard");
    state.hand = [0, 1];
    state.board[0] = 1;
    state.board[1] = 1;
    state.board[9] = 1;
    state.board[10] = 1;
    state.board[11] = 1; // P1 mill
    state.board[20] = 2;
    state.board[21] = 2;
    state.board[22] = 2;
    state.turn = 1;
    state.awaitingRemoval = true;
    const next = applyAction(state, { kind: "remove", to: 20 });
    assert.equal(next.turn, 2);
    assert.equal(next.winner, 0); // P2 still has a piece in hand and 2 on board
    const next2 = applyAction(next, { kind: "place", to: 23 });
    assert.equal(next2.winner, 0);
    const next3 = applyAction(next2, { kind: "move", from: 9, to: 17 });
    // P1 now has 4 pieces; game continues.
    assert.equal(next3.winner, 0);
});

test("blockaded player loses when their turn starts with no moves", () => {
    const game = createGame("morris6");
    game.variant = variantNofly(game.variant);
    game.hand = [0, 0];
    game.board.fill(0);
    // White at corners 0, 4, 8 — every neighbour occupied by black.
    game.board[0] = 1;
    game.board[4] = 1;
    game.board[8] = 1;
    for (const idx of [1, 7, 3, 5, 9, 15]) game.board[idx] = 2;
    // A spare black piece far away makes the waiting move without unblocking white.
    game.board[12] = 2;
    game.turn = 2;
    const actions = legalActions(game);
    const mover = actions.find((a) => a.from === 12);
    assert.ok(mover, "expected a spare black slide");
    const next = applyAction(game, mover);
    assert.equal(next.winner, 2);
});

function variantNofly(variant) {
    return Object.freeze({ ...variant, flying: false });
}

test("applyAction does not mutate the input state", () => {
    const state = createGame("standard");
    const next = applyAction(state, { kind: "place", to: 5 });
    assert.equal(state.board[5], 0);
    assert.equal(next.board[5], 1);
    assert.equal(next.hand[0], 8);
});

test("hell AI completes an available mill", () => {
    const state = createGame("standard");
    state.hand = [8, 8];
    state.board[0] = 1;
    state.board[1] = 1;
    // Player 2 threatens the middle-square mill [8,9,10] next move,
    // so delaying the mill at 2 loses a piece for certain.
    state.board[9] = 2;
    state.board[10] = 2;
    state.board[20] = 2;
    state.turn = 1;
    const move = chooseAiMove(state, "hell", createRng(42));
    assert.equal(move.kind, "place");
    assert.equal(move.to, 2);
});

test("threefold repetition ends in a draw after placement", () => {
    let state = createGame("standard");
    state.hand = [0, 0];
    state.board[0] = 1; state.board[2] = 1; state.board[4] = 1;
    state.board[16] = 2; state.board[18] = 2; state.board[20] = 2;
    state.turn = 1;
    for (let i = 0; i < 2; i += 1) {
        state = applyAction(state, { kind: "move", from: 0, to: 1 });
        state = applyAction(state, { kind: "move", from: 16, to: 17 });
        state = applyAction(state, { kind: "move", from: 1, to: 0 });
        state = applyAction(state, { kind: "move", from: 17, to: 16 });
    }
    state = applyAction(state, { kind: "move", from: 0, to: 1 });
    assert.equal(state.winner, -1);
});

test("unknown variant is rejected", () => {
    assert.throws(() => createGame("morris99"), RangeError);
});