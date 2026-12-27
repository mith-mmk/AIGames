import test from "node:test";
import assert from "node:assert/strict";

import {
    applyMove,
    boardSquare,
    CENTER_SAFE,
    chooseAiMove,
    createGame,
    legalMoves,
    passTurn,
    rollPatolliBeans,
    scorePatolliBeans,
    TRACK_LENGTH
} from "./patolli-core.mjs";
import { createRng } from "./medieval-util.mjs";

test("scorePatolliBeans maps 0..5 dots to 0, 1, 2, 3, 4, 10", () => {
    assert.deepEqual(
        [0, 1, 2, 3, 4, 5].map((d) => {
            const arr = [0, 0, 0, 0, 0].map((_, i) => (i < d ? 1 : 0));
            return scorePatolliBeans(arr).value;
        }),
        [0, 1, 2, 3, 4, 10]
    );
});

test("capture works outside center safe squares and center safe blocks capture", () => {
    const s = createGame("standard");
    s.pieces[1][0] = 2; // sq 2
    s.pieces[2][0] = 30; // sq (26+30)%52 = 4 (Wait: 4 is bonus too, still capturable!)
    s.roll = scorePatolliBeans([1, 1, 0, 0, 0]); // 2 -> sq 4
    const mv = legalMoves(s).find((m) => m.pieceIdx === 0);
    assert.equal(mv.capturedIdx, 0);
    assert.equal(mv.isBonus, true);
    const after = applyMove(s, mv);
    assert.equal(after.pieces[2][0], -1);
    assert.equal(after.turn, 1);

    // Central safe square 12 blocks landing on opponent
    const safe = createGame("standard");
    safe.pieces[1][0] = 10; // needs 2 -> sq 12
    safe.pieces[2][0] = 38; // sq (26+38)%52 = 12
    assert.ok(CENTER_SAFE.includes(12));
    assert.equal(boardSquare(2, 38), 12);
    safe.roll = scorePatolliBeans([1, 1, 0, 0, 0]);
    const smv = legalMoves(safe).find((m) => m.pieceIdx === 0);
    assert.equal(smv, undefined);
});

test("COM vs COM finishes cleanly in both standard and quick", () => {
    for (const v of ["standard", "quick"]) {
        let s = createGame(v);
        const rng = createRng(v === "standard" ? 909 : 1010);
        let turns = 0;
        while (!s.winner && turns < 450) {
            s = { ...s, roll: rollPatolliBeans(rng) };
            const mv = chooseAiMove(s, s.turn === 1 ? "hard" : "medium", rng);
            s = mv === null ? passTurn(s) : applyMove(s, mv);
            turns += 1;
        }
        assert.ok(s.winner !== 0, `${v} should finish within 450 turns`);
        assert.ok(s.pieces[s.winner].every((p) => p === TRACK_LENGTH));
    }
});

test("unknown variant is rejected", () => {
    assert.throws(() => createGame("maya"), RangeError);
});
