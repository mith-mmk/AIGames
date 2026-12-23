import test from "node:test";
import assert from "node:assert/strict";

import {
    applyMove,
    chooseAiMove,
    countsFor,
    createGame,
    HEAD,
    legalMoves,
    LION_ESCAPED,
    passTurn,
    rollSticks
} from "./mehen-core.mjs";
import { createRng } from "./medieval-util.mjs";

function fixedRoll(state, total) {
    const white = total === 5 ? 0 : total;
    const sticks = [0, 0, 0, 0].map((_, i) => (i < white ? 1 : 0));
    return { ...state, sticks, roll: total, extraTurn: false, lastEvents: [] };
}

test("initial setup starts pawns in tray and lions asleep", () => {
    const s = createGame("hunt");
    assert.deepEqual(countsFor(s, 1), { tray: 4, board: 0, head: 0, lion: -1 });
    assert.equal(s.lions[0], -1);
});

test("reaching serpent head awakens the lion, which hunts outward", () => {
    let s = createGame("hunt");
    s.pawns[0][0] = 57;
    s = fixedRoll(s, 2);
    const headMove = legalMoves(s).find((m) => m.kind === "pawn" && m.reachedHead);
    assert.ok(headMove);
    s = applyMove(s, headMove);
    assert.equal(s.lions[0], HEAD);
    assert.ok(s.lastEvents.includes("awaken"));

    // Lion captures unprotected opponent pawn on its outward march
    s.turn = 1;
    s.pawns[1][0] = 55;
    s = fixedRoll(s, 4);
    const hunt = legalMoves(s).find((m) => m.kind === "lion" && m.to === 55);
    assert.ok(hunt && hunt.capture);
    const after = applyMove(s, hunt);
    assert.equal(after.lions[0], 55);
    assert.equal(after.pawns[1][0], -1);
});

test("safe coils protect pawns from capture", () => {
    let s = createGame("hunt");
    s.pawns[0][0] = 5;
    s.pawns[1][0] = 9; // safe coil
    s = fixedRoll(s, 4);
    assert.equal(legalMoves(s).some((m) => m.to === 9), false);
});

test("hunt win requires all pawns at head and lion escaped", () => {
    let s = createGame("hunt");
    s.pawns[0] = [HEAD, HEAD, HEAD, HEAD];
    s.lions[0] = 2;
    s = fixedRoll(s, 4);
    const escape = legalMoves(s).find((m) => m.kind === "lion" && m.escaped);
    assert.ok(escape);
    const after = applyMove(s, escape);
    assert.equal(after.lions[0], LION_ESCAPED);
    assert.equal(after.winner, 1);
});

test("COM vs COM finishes cleanly in both hunt and race variants", () => {
    for (const variant of ["hunt", "race"]) {
        let s = createGame(variant);
        const rng = createRng(variant === "hunt" ? 111 : 222);
        let steps = 0;
        while (!s.winner && steps < 600) {
            s = rollSticks(s, rng);
            const moves = legalMoves(s);
            if (moves.length === 0) s = passTurn(s);
            else s = applyMove(s, chooseAiMove(s, s.turn === 1 ? "hard" : "medium", rng));
            steps += 1;
        }
        assert.ok(s.winner === 1 || s.winner === 2, `${variant} expected winner within 600 turns, got ${steps}`);
    }
});

test("unknown variant is rejected", () => {
    assert.throws(() => createGame("cobra"), RangeError);
});
