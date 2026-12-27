import test from "node:test";
import assert from "node:assert/strict";

import {
    applyMove,
    boardSquare,
    chooseAiMove,
    createGame,
    legalMoves,
    rollKariSticks,
    scoreKariSticks,
    TRACK_LENGTH
} from "./kariuchi-core.mjs";
import { createRng } from "./medieval-util.mjs";

test("scoreKariSticks maps 0..4 white sticks accurately", () => {
    assert.deepEqual(
        [0, 1, 2, 3, 4].map((w) => {
            const arr = [0, 0, 0, 0].map((_, i) => (i < w ? 1 : 0));
            const r = scoreKariSticks(arr);
            return [r.value, r.extraOnRoll];
        }),
        [[5, true], [1, false], [2, false], [3, false], [4, true]]
    );
});

test("capture works on non-safe squares and safe entry corners block capture", () => {
    const s = createGame("standard");
    // P1 at step 2 -> sq 2. P2 at step 12 -> sq (8+12)%16 = 4. Move P1 by 2 to sq 4 (wait sq 4 is bonus).
    // Use sq 5: P1 at step 3 (sq 3), P2 at step 13 (sq 5).
    s.pieces[1][0] = 3;
    s.pieces[2][0] = 13;
    s.roll = scoreKariSticks([1, 1, 0, 0]); // 2 steps -> sq 5
    const mv = legalMoves(s).find((m) => m.pieceIdx === 0);
    assert.equal(mv.toSquare, 5);
    assert.deepEqual(mv.captures, [0]);
    assert.equal(mv.extraTurn, true);
    const after = applyMove(s, mv);
    assert.equal(after.pieces[2][0], -1);
    assert.equal(after.turn, 1);

    // Safe corner sq 8 (P1 step 8, P2 step 0)
    const safe = createGame("standard");
    safe.pieces[1][0] = 6;
    safe.pieces[2][0] = 0; // sq 8
    safe.roll = scoreKariSticks([1, 1, 0, 0]); // 2 steps -> sq 8
    const smv = legalMoves(safe).find((m) => m.pieceIdx === 0);
    assert.equal(smv.toSquare, 8);
    assert.deepEqual(smv.captures, []);
    assert.equal(boardSquare(2, 0), 8);
});

test("bonus corner grants extra turn", () => {
    const s = createGame("standard");
    s.pieces[1][0] = 2;
    s.roll = scoreKariSticks([1, 1, 0, 0]); // 2 steps -> step 4 (sq 4 bonus)
    const mv = legalMoves(s).find((m) => m.pieceIdx === 0);
    assert.equal(mv.isBonus, true);
    assert.equal(mv.extraTurn, true);
    const after = applyMove(s, mv);
    assert.equal(after.turn, 1);
});

test("COM vs COM finishes cleanly in both variants", () => {
    for (const v of ["standard", "quick"]) {
        let s = createGame(v);
        const rng = createRng(v === "standard" ? 101 : 202);
        let turns = 0;
        while (!s.winner && turns < 300) {
            s = { ...s, roll: rollKariSticks(rng) };
            const mv = chooseAiMove(s, s.turn === 1 ? "hard" : "medium", rng);
            assert.ok(mv !== null);
            s = applyMove(s, mv);
            turns += 1;
        }
        assert.ok(s.winner !== 0, `${v} should finish within 300 turns`);
        assert.ok(s.pieces[s.winner].every((p) => p === TRACK_LENGTH));
    }
});

test("unknown variant is rejected", () => {
    assert.throws(() => createGame("unknown"), RangeError);
});
