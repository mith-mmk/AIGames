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
    const state = createGame(variantId || "beginner");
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

test("setup has the full historical array per side", () => {
    const state = createGame("standard");
    const white = state.pieces.filter((p) => p.owner === 1);
    const black = state.pieces.filter((p) => p.owner === 2);
    assert.equal(white.length, 24);
    assert.equal(black.length, 24);
    const byShape = (pieces) => ({
        round: pieces.filter((p) => p.shape === "round").length,
        triangle: pieces.filter((p) => p.shape === "triangle").length,
        square: pieces.filter((p) => p.shape === "square").length,
        pyramid: pieces.filter((p) => p.shape === "pyramid").length
    });
    assert.deepEqual(byShape(white), { round: 8, triangle: 8, square: 7, pyramid: 1 });
    assert.deepEqual(byShape(black), { round: 8, triangle: 8, square: 7, pyramid: 1 });
    const coords = new Set(state.pieces.map((p) => p.x + "," + p.y));
    assert.equal(coords.size, 48);
    const values = (pieces, shape) =>
        pieces.filter((p) => p.shape === shape).map((p) => p.value).sort((a, b) => a - b);
    assert.deepEqual(values(white, "round"), [2, 4, 4, 6, 8, 16, 36, 64]);
    assert.deepEqual(values(white, "triangle"), [6, 9, 20, 25, 42, 49, 72, 81]);
    assert.deepEqual(values(white, "square"), [15, 25, 45, 81, 153, 169, 289]);
    assert.deepEqual(values(black, "round"), [3, 5, 7, 9, 9, 25, 49, 81]);
    assert.deepEqual(values(black, "triangle"), [12, 16, 30, 36, 56, 64, 90, 100]);
    assert.deepEqual(values(black, "square"), [28, 49, 66, 120, 121, 225, 361]);
    const whitePyramid = white.find((p) => p.shape === "pyramid");
    const blackPyramid = black.find((p) => p.shape === "pyramid");
    assert.equal(whitePyramid.value, 91);
    assert.equal(blackPyramid.value, 190);
    assert.equal(whitePyramid.parts.reduce((s, p) => s + p.value, 0), 91);
    assert.equal(whitePyramid.x, 1);
    assert.equal(whitePyramid.y, 1);
    assert.equal(blackPyramid.x, 7);
    assert.equal(blackPyramid.y, 14);
    const corner289 = white.find((p) => p.x === 0 && p.y === 0);
    assert.equal(corner289.value, 289);
    const corner361 = black.find((p) => p.x === 7 && p.y === 15);
    assert.equal(corner361.value, 361);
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
    assert.deepEqual(triDests, ["1,6", "1,7", "1,8", "2,5", "2,9", "3,5", "3,9", "4,5", "4,9", "5,6", "5,7", "5,8"]);

    const state2 = bareState();
    const sq = addPiece(state2, "square", 15, 1, 0, 7);
    addPiece(state2, "round", 3, 2, 2, 7); // intervening piece is leapt over
    addPiece(state2, "round", 9, 2, 7, 15);
    const sqDests = reachableSquares(state2, sq).map((d) => d.x + "," + d.y).sort();
    assert.deepEqual(sqDests, ["0,10", "0,4", "2,10", "2,4", "3,5", "3,7", "3,9"]);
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
    const victim = addPiece(state, "square", 6, 2, 4, 6); // distance 2: 3 x 2 = 6
    state.turn = 1;
    const capture = legalActions(state).find((a) => a.kind === "capture" && a.method === "assault");
    assert.ok(capture);
    assert.equal(capture.pieceId, attacker.id);
    assert.equal(capture.targetId, victim.id);
    const next = applyAction(state, capture);
    assert.equal(pieceById(next, victim.id).owner, 1);
});

test("ambuscade resolves after a move by arithmetic with an existing ally", () => {
    const state = bareState();
    addPiece(state, "round", 2, 1, 3, 3);
    const mover = addPiece(state, "round", 3, 1, 6, 6);
    const victim = addPiece(state, "triangle", 5, 2, 4, 4);
    addPiece(state, "round", 9, 2, 0, 15);
    state.turn = 1;
    const step = legalActions(state).find((a) => a.kind === "move" && a.pieceId === mover.id && a.to.x === 5 && a.to.y === 5);
    assert.ok(step);
    const next = applyAction(state, step);
    assert.equal(pieceById(next, victim.id).owner, 1);
    assert.equal(next.captures[0], 1);
});

test("ambuscade also works with subtraction", () => {
    const state = bareState();
    addPiece(state, "round", 2, 1, 3, 3);
    const mover = addPiece(state, "round", 7, 1, 6, 6);
    const victim = addPiece(state, "triangle", 5, 2, 4, 4);
    addPiece(state, "round", 9, 2, 0, 15);
    state.turn = 1;
    const step = legalActions(state).find((a) => a.kind === "move" && a.pieceId === mover.id && a.to.x === 5 && a.to.y === 5);
    assert.ok(step);
    const next = applyAction(state, step);
    assert.equal(pieceById(next, victim.id).owner, 1);
});

test("diagonal siege converts a piece surrounded on the diagonals", () => {
    const state = bareState();
    const victim = addPiece(state, "round", 7, 2, 4, 4);
    addPiece(state, "round", 2, 1, 3, 3);
    addPiece(state, "round", 3, 1, 5, 3);
    addPiece(state, "round", 4, 1, 3, 5);
    const mover = addPiece(state, "round", 8, 1, 6, 6);
    state.turn = 1;
    const step = legalActions(state).find((a) => a.kind === "move" && a.pieceId === mover.id && a.to.x === 5 && a.to.y === 5);
    assert.ok(step, "expected the closing diagonal siege step");
    const next = applyAction(state, step);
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

test("glory victory accepts any progression type, including mixed ownership", () => {
    const gpOnly = bareState();
    addPiece(gpOnly, "round", 2, 1, 1, 10);
    addPiece(gpOnly, "round", 4, 1, 2, 10);
    addPiece(gpOnly, "round", 8, 1, 3, 10);
    const spareA = addPiece(gpOnly, "round", 4, 1, 0, 0);
    addPiece(gpOnly, "round", 9, 2, 7, 15);
    gpOnly.turn = 1;
    const stepA = legalActions(gpOnly).find((a) => a.kind === "move" && a.pieceId === spareA.id);
    assert.ok(stepA);
    assert.equal(applyAction(gpOnly, stepA).winner, 1);

    const mixed = bareState();
    addPiece(mixed, "round", 2, 1, 1, 10);
    addPiece(mixed, "round", 5, 2, 2, 10);
    addPiece(mixed, "round", 8, 1, 3, 10);
    const spareB = addPiece(mixed, "round", 4, 1, 0, 0);
    addPiece(mixed, "round", 9, 2, 7, 15);
    mixed.turn = 1;
    const stepB = legalActions(mixed).find((a) => a.kind === "move" && a.pieceId === spareB.id);
    assert.ok(stepB);
    assert.equal(applyAction(mixed, stepB).winner, 1);
});

test("victory toggles: glory off and de corpore target configurable", () => {
    const noGlory = createGame({ deCorporeTarget: null, glory: false });
    noGlory.pieces = [];
    addPiece(noGlory, "round", 2, 1, 1, 10);
    addPiece(noGlory, "round", 5, 1, 2, 10);
    addPiece(noGlory, "round", 8, 1, 3, 10);
    const spare = addPiece(noGlory, "round", 4, 1, 0, 0);
    addPiece(noGlory, "round", 9, 2, 7, 15);
    noGlory.turn = 1;
    const step = legalActions(noGlory).find((a) => a.kind === "move" && a.pieceId === spare.id);
    assert.ok(step);
    assert.equal(applyAction(noGlory, step).winner, 0);

    const race = createGame({ deCorporeTarget: 1, glory: false });
    race.pieces = [];
    race.captures = [0, 0];
    addPiece(race, "round", 6, 1, 3, 7);
    addPiece(race, "triangle", 6, 2, 4, 8);
    addPiece(race, "round", 9, 2, 0, 15);
    race.turn = 1;
    const capture = legalActions(race).find((a) => a.kind === "capture");
    assert.ok(capture);
    assert.equal(applyAction(race, capture).winner, 1);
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

test("custom beginner config has no ambuscade/siege and pyramid capture wins", () => {
    const customBeginner = {
        beginner: true, glory: false, deBonisTarget: null,
        noJump: false, removeCaptured: false, pyramidLayerCapture: false
    };
    const state = bareState(customBeginner);
    addPiece(state, "round", 2, 1, 3, 3);
    const mover = addPiece(state, "round", 3, 1, 6, 6);
    const victim = addPiece(state, "triangle", 5, 2, 4, 4);
    addPiece(state, "round", 9, 2, 0, 15);
    state.turn = 1;
    const step = legalActions(state).find((a) => a.kind === "move" && a.pieceId === mover.id && a.to.x === 5 && a.to.y === 5);
    assert.ok(step);
    const afterMove = applyAction(state, step);
    assert.equal(pieceById(afterMove, victim.id).owner, 2);

    const state2 = bareState(customBeginner);
    addPiece(state2, "round", 190, 1, 3, 3);
    const pyramid = addPiece(state2, "pyramid", 190, 2, 4, 4, [{ shape: "round", value: 190 }]);
    state2.turn = 1;
    const capture = legalActions(state2).find((a) => a.kind === "capture" && a.targetId === pyramid.id);
    assert.ok(capture);
    const next = applyAction(state2, capture);
    assert.equal(next.winner, 1);

    // Custom beginner config disables siege conversions.
    const noSiege = bareState(customBeginner);
    addPiece(noSiege, "round", 16, 2, 4, 4);
    addPiece(noSiege, "round", 2, 1, 3, 4);
    addPiece(noSiege, "round", 4, 1, 5, 4);
    addPiece(noSiege, "round", 6, 1, 4, 3);
    const last = addPiece(noSiege, "round", 8, 1, 3, 6);
    noSiege.turn = 1;
    const siegeStep = legalActions(noSiege).find((a) => a.kind === "move" && a.pieceId === last.id && a.to.x === 4 && a.to.y === 5);
    assert.ok(siegeStep);
    const afterSiegeAttempt = applyAction(noSiege, siegeStep);
    assert.equal(afterSiegeAttempt.captures[0], 0);
});

test("de bonis win at 61 captured value", () => {
    const state = bareState();
    state.capturedValue = [55, 0];
    addPiece(state, "round", 6, 1, 3, 7);
    addPiece(state, "triangle", 6, 2, 4, 8);
    state.turn = 1;
    const capture = legalActions(state).find((a) => a.kind === "capture");
    assert.ok(capture);
    const next = applyAction(state, capture);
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

test("threefold repetition ends in a draw", () => {
    let state = bareState();
    const p1 = addPiece(state, "round", 6, 1, 1, 1);
    const p2 = addPiece(state, "round", 9, 2, 6, 14);
    state.turn = 1;
    for (let i = 0; i < 3; i += 1) {
        state = applyAction(state, { kind: "move", pieceId: p1.id, to: { x: 2, y: 2 } });
        state = applyAction(state, { kind: "move", pieceId: p2.id, to: { x: 5, y: 13 } });
        state = applyAction(state, { kind: "move", pieceId: p1.id, to: { x: 1, y: 1 } });
        state = applyAction(state, { kind: "move", pieceId: p2.id, to: { x: 6, y: 14 } });
    }
    assert.equal(state.winner, -1);
});

test("lastEvents records both ambuscade and siege triggered by a move", () => {
    const state = bareState();
    addPiece(state, "round", 4, 1, 1, 1); // helper for ambuscade on (2,2)
    const mover = addPiece(state, "round", 6, 1, 4, 2); // moves to (3,3)
    const ambVictim = addPiece(state, "round", 10, 2, 2, 2); // 4+6=10, reached by (1,1) and (3,3)
    const siegeVictim = addPiece(state, "round", 99, 2, 3, 4);
    addPiece(state, "round", 2, 1, 2, 4);
    addPiece(state, "round", 8, 1, 3, 5);
    addPiece(state, "round", 12, 1, 4, 4);
    state.turn = 1;
    const step = legalActions(state).find((a) => a.kind === "move" && a.pieceId === mover.id && a.to.x === 3 && a.to.y === 3);
    assert.ok(step);
    const next = applyAction(state, step);
    assert.equal(pieceById(next, ambVictim.id).owner, 1);
    assert.equal(pieceById(next, siegeVictim.id).owner, 1);
    assert.deepEqual(next.lastEvents, [
        { method: "ambuscade", targetId: ambVictim.id, value: 10, removed: false },
        { method: "siege", targetId: siegeVictim.id, value: 99, removed: false }
    ]);
});

test("siege on a multi-layer pyramid peels only the topmost layer", () => {
    const state = bareState();
    const blackPyr = addPiece(state, "pyramid", 190, 2, 4, 4, [
        { shape: "square", value: 64 },
        { shape: "square", value: 49 },
        { shape: "triangle", value: 36 },
        { shape: "triangle", value: 25 },
        { shape: "round", value: 16 }
    ]);
    addPiece(state, "round", 2, 1, 3, 4);
    addPiece(state, "round", 4, 1, 5, 4);
    addPiece(state, "round", 6, 1, 4, 3);
    const closer = addPiece(state, "round", 8, 1, 3, 6);
    state.turn = 1;
    const step = legalActions(state).find((a) => a.kind === "move" && a.pieceId === closer.id && a.to.x === 4 && a.to.y === 5);
    assert.ok(step);
    const next = applyAction(state, step);
    const afterPyr = pieceById(next, blackPyr.id);
    assert.equal(afterPyr.owner, 2);
    assert.equal(afterPyr.value, 174);
    assert.equal(afterPyr.parts.length, 4);
    assert.equal(next.captures[0], 1);
    assert.equal(next.capturedValue[0], 16);
    assert.equal(next.winner, 0);
    assert.deepEqual(next.lastEvents, [
        { method: "siege", targetId: blackPyr.id, value: 16, pyramidPeel: true, remainingValue: 174 }
    ]);

    // When only 1 layer remains, siege converts the pyramid piece normally.
    const single = bareState();
    const lastLayer = addPiece(single, "pyramid", 64, 2, 4, 4, [{ shape: "square", value: 64 }]);
    addPiece(single, "round", 2, 1, 3, 4);
    addPiece(single, "round", 4, 1, 5, 4);
    addPiece(single, "round", 6, 1, 4, 3);
    const closer2 = addPiece(single, "round", 8, 1, 3, 6);
    single.turn = 1;
    const step2 = legalActions(single).find((a) => a.kind === "move" && a.pieceId === closer2.id && a.to.x === 4 && a.to.y === 5);
    const next2 = applyAction(single, step2);
    assert.equal(pieceById(next2, lastLayer.id).owner, 1);
    assert.equal(next2.winner, 1); // deBonis >= 61
});

test("historical mode: intervening pieces block movement", () => {
    const state = bareState("historical");
    const tri = addPiece(state, "triangle", 5, 1, 3, 7);
    addPiece(state, "round", 3, 2, 3, 8); // blocks (3,9) orthogonal 2-step
    const triDests = reachableSquares(state, tri).map((d) => d.x + "," + d.y);
    assert.ok(!triDests.includes("3,9"));
    assert.ok(triDests.includes("3,5"));

    const sq = addPiece(state, "square", 15, 1, 0, 7);
    addPiece(state, "round", 2, 2, 2, 7); // blocks (3,7) orthogonal 3-step
    const sqDests = reachableSquares(state, sq).map((d) => d.x + "," + d.y);
    assert.ok(!sqDests.includes("3,7"));
    assert.ok(sqDests.includes("0,10"));
});

test("historical mode: captured pieces are removed from the board", () => {
    const state = bareState("historical");
    addPiece(state, "round", 6, 1, 3, 7);
    const victim = addPiece(state, "triangle", 6, 2, 4, 8);
    addPiece(state, "round", 9, 2, 0, 15);
    state.turn = 1;
    const capture = legalActions(state).find((a) => a.kind === "capture" && a.targetId === victim.id);
    assert.ok(capture);
    const next = applyAction(state, capture);
    assert.equal(pieceById(next, victim.id), null);
    assert.equal(next.captures[0], 1);
    assert.equal(next.lastEvents[0].removed, true);
});

test("historical mode: meeting a pyramid layer peels it, meeting the base collapses the pyramid", () => {
    const parts = () => [
        { shape: "square", value: 64 },
        { shape: "square", value: 49 },
        { shape: "triangle", value: 36 },
        { shape: "triangle", value: 25 },
        { shape: "round", value: 16 }
    ];
    // Layer peel (16)
    const s1 = bareState("historical");
    addPiece(s1, "round", 16, 1, 3, 3);
    const pyr1 = addPiece(s1, "pyramid", 190, 2, 4, 4, parts());
    s1.turn = 1;
    const peelCap = legalActions(s1).find((a) => a.kind === "capture" && a.targetId === pyr1.id && a.method === "meeting");
    assert.ok(peelCap);
    const n1 = applyAction(s1, peelCap);
    const after1 = pieceById(n1, pyr1.id);
    assert.ok(after1);
    assert.equal(after1.value, 174);
    assert.equal(after1.parts.length, 4);
    assert.equal(n1.capturedValue[0], 16);

    // Base collapse (64) -> removes entire remaining pyramid
    const s2 = bareState("historical");
    addPiece(s2, "round", 64, 1, 3, 3);
    const pyr2 = addPiece(s2, "pyramid", 190, 2, 4, 4, parts());
    addPiece(s2, "round", 9, 2, 0, 15);
    s2.turn = 1;
    const baseCap = legalActions(s2).find((a) => a.kind === "capture" && a.targetId === pyr2.id && a.method === "meeting");
    assert.ok(baseCap);
    const n2 = applyAction(s2, baseCap);
    assert.equal(pieceById(n2, pyr2.id), null);
    assert.equal(n2.capturedValue[0], 190);
    assert.equal(n2.lastEvents[0].baseCollapse, true);
    assert.equal(n2.winner, 1); // deBonis >= 61
});

test("glory victory requires at least two friendly pieces in enemy territory", () => {
    const state = bareState("beginner");
    // Black's untouched starting progression in Black territory (y >= 8): 3, 5, 7
    addPiece(state, "round", 3, 2, 1, 12);
    addPiece(state, "round", 5, 2, 2, 12);
    addPiece(state, "round", 7, 2, 3, 12);
    // White converts only the 5 (round meets diagonally from (1,11) to (2,12)) -> 1 friendly, 2 enemy
    addPiece(state, "round", 5, 1, 1, 11);
    state.turn = 1;
    const cap = legalActions(state).find((a) => a.kind === "capture" && a.method === "meeting");
    assert.ok(cap);
    const next = applyAction(state, cap);
    assert.equal(next.winner, 0, "converting 1 enemy piece in an untouched progression must not win immediately");
});

test("AI avoids charging high-value square solo into siege danger", () => {
    const state = bareState("historical");
    const big = addPiece(state, "square", 289, 1, 3, 5);
    addPiece(state, "round", 4, 1, 5, 3);
    addPiece(state, "round", 6, 1, 4, 2);
    addPiece(state, "round", 3, 2, 2, 8);
    addPiece(state, "round", 5, 2, 4, 8);
    addPiece(state, "round", 7, 2, 3, 9);
    state.turn = 1;
    for (const level of ["hell", "hard"]) {
        const move = chooseAiMove(state, level, createRng(7));
        assert.ok(move, `expected a move for ${level}`);
        const divesIntoTrap = move.kind === "move" && move.pieceId === big.id && move.to.x === 3 && move.to.y === 8;
        assert.equal(divesIntoTrap, false, `${level} AI must not dive 289 solo into a 3-sided siege`);
    }
});

test("AI rescues high-value piece threatened by imminent siege", () => {
    const state = bareState("historical");
    const big = addPiece(state, "square", 169, 1, 3, 6);
    addPiece(state, "round", 4, 1, 0, 2);
    addPiece(state, "round", 3, 2, 2, 6);
    addPiece(state, "round", 5, 2, 4, 6);
    addPiece(state, "round", 7, 2, 3, 7);
    state.turn = 1;
    const move = chooseAiMove(state, "hell", createRng(11));
    assert.ok(move);
    assert.equal(move.kind, "move");
    assert.equal(move.pieceId, big.id, "hell AI should move the threatened 169 square out of imminent siege");
});

test("unknown variant is rejected", () => {
    assert.throws(() => createGame("numerology"), RangeError);
});