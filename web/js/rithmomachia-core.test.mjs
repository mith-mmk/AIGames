import test from "node:test";
import assert from "node:assert/strict";

import {
    applyAction,
    chooseAiMove,
    createGame,
    legalActions,
    pieceById,
    reachableSquares
} from "./rithmomachia-core.mjs";
import { createRng } from "./medieval-util.mjs";

function bareState(variantId) {
    const state = createGame(variantId || "standard");
    state.pieces = [];
    return state;
}

let SEQ = 100;
function addPiece(state, shape, value, owner, x, y, parts) {
    SEQ += 1;
    const piece = { id: SEQ, shape, value, owner, x, y, parts: parts || null };
    state.pieces.push(piece);
    return piece;
}

test("setup has ten units per side with historical pyramid values", () => {
    const state = createGame("standard");
    const white = state.pieces.filter((p) => p.owner === 1);
    const black = state.pieces.filter((p) => p.owner === 2);
    assert.equal(white.length, 10);
    assert.equal(black.length, 10);
    const whitePyramid = white.find((p) => p.shape === "pyramid");
    const blackPyramid = black.find((p) => p.shape === "pyramid");
    assert.equal(whitePyramid.value, 91);
    assert.equal(blackPyramid.value, 190);
    assert.equal(whitePyramid.parts.reduce((s, p) => s + p.value, 0), 91);
    assert.equal(whitePyramid.x, 4);
    assert.equal(whitePyramid.y, 3);
});

test("rounds move diagonally one step only", () => {
    const state = bareState();
    const round = addPiece(state, "round", 4, 1, 3, 7);
    addPiece(state, "round", 9, 2, 0, 15);
    const dests = reachableSquares(state, round).map((d) => d.x + "," + d.y);
    assert.deepEqual(dests.sort(), ["2,6", "2,8", "4,6", "4,8"]);
});

test("triangles leap exactly two orthogonally; squares leap exactly three", () => {
    const state = bareState();
    const tri = addPiece(state, "triangle", 5, 1, 3, 7);
    addPiece(state, "round", 9, 2, 0, 15);
    addPiece(state, "round", 3, 2, 3, 8); // intermediate piece does not block a leap
    const triDests = reachableSquares(state, tri).map((d) => d.x + "," + d.y).sort();
    assert.deepEqual(triDests, ["1,7", "3,5", "3,9", "5,7"]);

    const state2 = bareState();
    const sq = addPiece(state2, "square", 15, 1, 0, 7);
    addPiece(state2, "round", 3, 2, 2, 7); // intervening piece is leapt over
    addPiece(state2, "round", 9, 2, 7, 15);
    const sqDests = reachableSquares(state2, sq).map((d) => d.x + "," + d.y).sort();
    assert.deepEqual(sqDests, ["0,10", "0,4", "3,7"]);
});

test("meeting capture converts the equal-value victim", () => {
    const state = bareState();
    const attacker = addPiece(state, "round", 6, 1, 3, 7);
    const victim = addPiece(state, "triangle", 6, 2, 4, 8);
    state.turn = 1;
    const capture = legalActions(state).find((a) => a.kind === "capture" && a.method === "meeting");
    assert.ok(capture);
    assert.equal(capture.pieceId, attacker.id);
    const next = applyAction(state, capture);
    assert.equal(pieceById(next, victim.id).owner, 1);
    assert.equal(next.captures[0], 1);
    assert.equal(next.capturedValue[0], 6);
    assert.equal(next.turn, 2);
});

test("assault captures by value times distance along a clear line", () => {
    const state = bareState();
    const attacker = addPiece(state, "triangle", 3, 1, 4, 4);
    const victim = addPiece(state, "square", 6, 2, 4, 7); // two vacant squares between: 3 x 2 = 6
    state.turn = 1;
    const capture = legalActions(state).find((a) => a.kind === "capture" && a.method === "assault");
    assert.ok(capture);
    assert.equal(capture.pieceId, attacker.id);
    assert.equal(capture.targetId, victim.id);
    const next = applyAction(state, capture);
    assert.equal(pieceById(next, victim.id).owner, 1);
});

test("ambuscade captures by the sum of two reaching pieces", () => {
    const state = bareState();
    addPiece(state, "round", 2, 1, 3, 3);
    addPiece(state, "triangle", 3, 1, 4, 6);
    const victim = addPiece(state, "triangle", 5, 2, 4, 4);
    state.turn = 1;
    const capture = legalActions(state).find((a) => a.kind === "capture" && a.method === "ambuscade");
    assert.ok(capture);
    const next = applyAction(state, capture);
    assert.equal(pieceById(next, victim.id).owner, 1);
});

test("siege converts a piece surrounded on four orthogonal sides", () => {
    const state = bareState();
    const victim = addPiece(state, "round", 7, 2, 4, 4);
    addPiece(state, "round", 2, 1, 3, 4);
    addPiece(state, "round", 4, 1, 5, 4);
    addPiece(state, "round", 6, 1, 4, 3);
    const last = addPiece(state, "triangle", 9, 1, 4, 7);
    state.turn = 1;
    const step = legalActions(state).find((a) => a.kind === "move" && a.pieceId === last.id && a.to.x === 4 && (a.to.y === 5));
    assert.ok(step, "expected the closing siege step");
    const next = applyAction(state, step);
    assert.equal(pieceById(next, victim.id).owner, 1);
    assert.equal(next.captures[0], 1);
});

test("proper victory by arithmetic progression in enemy territory", () => {
    const state = bareState();
    addPiece(state, "round", 2, 1, 1, 10);
    addPiece(state, "triangle", 5, 1, 2, 10);
    addPiece(state, "round", 8, 1, 3, 10);
    const spare = addPiece(state, "round", 4, 1, 0, 0);
    addPiece(state, "round", 9, 2, 7, 15);
    state.turn = 1;
    const step = legalActions(state).find((a) => a.kind === "move" && a.pieceId === spare.id);
    assert.ok(step);
    const next = applyAction(state, step);
    assert.equal(next.winner, 1);
});

test("geometric-only triple is not a proper victory, mixed quad is", () => {
    const gpOnly = bareState();
    addPiece(gpOnly, "round", 2, 1, 1, 10);
    addPiece(gpOnly, "round", 4, 1, 2, 10);
    addPiece(gpOnly, "round", 8, 1, 3, 10);
    const spareA = addPiece(gpOnly, "round", 4, 1, 0, 0);
    addPiece(gpOnly, "round", 9, 2, 7, 15);
    gpOnly.turn = 1;
    const stepA = legalActions(gpOnly).find((a) => a.kind === "move" && a.pieceId === spareA.id);
    assert.ok(stepA);
    assert.equal(applyAction(gpOnly, stepA).winner, 0);

    const major = bareState();
    addPiece(major, "round", 3, 1, 1, 10);
    addPiece(major, "round", 6, 1, 2, 10);
    addPiece(major, "round", 12, 1, 3, 10);
    addPiece(major, "round", 18, 1, 4, 10);
    const spareB = addPiece(major, "round", 4, 1, 0, 0);
    addPiece(major, "round", 9, 2, 7, 15);
    major.turn = 1;
    const stepB = legalActions(major).find((a) => a.kind === "move" && a.pieceId === spareB.id);
    assert.ok(stepB);
    assert.equal(applyAction(major, stepB).winner, 1);
});

test("de corpore win at six captures", () => {
    const state = bareState();
    state.captures = [5, 0];
    const attacker = addPiece(state, "round", 6, 1, 3, 7);
    const victim = addPiece(state, "triangle", 6, 2, 4, 8);
    state.turn = 1;
    const capture = legalActions(state).find((a) => a.kind === "capture");
    assert.ok(capture);
    const next = applyAction(state, capture);
    assert.equal(next.winner, 1);
    assert.equal(pieceById(next, victim.id).owner, 1);
    assert.ok(attacker);
});

test("beginner variant has no ambuscade and pyramid capture wins", () => {
    const state = bareState("beginner");
    addPiece(state, "round", 2, 1, 3, 3);
    addPiece(state, "triangle", 3, 1, 4, 6);
    addPiece(state, "triangle", 5, 2, 4, 4);
    state.turn = 1;
    assert.ok(!legalActions(state).some((a) => a.method === "ambuscade"));

    const state2 = bareState("beginner");
    addPiece(state2, "round", 190, 1, 3, 3);
    const pyramid = addPiece(state2, "pyramid", 190, 2, 4, 4, [{ shape: "round", value: 190 }]);
    state2.turn = 1;
    const capture = legalActions(state2).find((a) => a.kind === "capture" && a.targetId === pyramid.id);
    assert.ok(capture);
    const next = applyAction(state2, capture);
    assert.equal(next.winner, 1);
});

test("hell AI takes the meeting capture", () => {
    const state = bareState();
    addPiece(state, "round", 6, 1, 3, 7);
    addPiece(state, "triangle", 6, 2, 4, 8);
    addPiece(state, "round", 3, 2, 0, 15);
    addPiece(state, "square", 45, 1, 7, 0);
    state.turn = 1;
    const move = chooseAiMove(state, "hell", createRng(2));
    assert.equal(move.kind, "capture");
    assert.equal(move.method, "meeting");
});

test("unknown variant is rejected", () => {
    assert.throws(() => createGame("numerology"), RangeError);
});