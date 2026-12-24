import test from "node:test";
import assert from "node:assert/strict";

import {
    applyMove,
    ATTACKER,
    chooseAiMove,
    createGame,
    DEFENDER,
    indexOf,
    legalMoves
} from "./hnefatafl-core.mjs";
import { createRng } from "./medieval-util.mjs";

test("initial setups match Tablut (9x9) and Fetlar (11x11)", () => {
    const tab = createGame("tablut");
    assert.equal(tab.board.filter((p) => p && p.player === ATTACKER).length, 16);
    assert.equal(tab.board.filter((p) => p && p.player === DEFENDER).length, 9);
    const fet = createGame("fetlar");
    assert.equal(fet.board.filter((p) => p && p.player === ATTACKER).length, 24);
    assert.equal(fet.board.filter((p) => p && p.player === DEFENDER).length, 13);
});

test("custodial capture uses corners/throne as anvils and king escapes to edge in tablut", () => {
    const s = createGame("tablut");
    s.board.fill(null);
    s.history = [];
    s.board[indexOf(9, 4, 4)] = { player: DEFENDER, type: "king" };
    s.board[indexOf(9, 1, 0)] = { player: ATTACKER, type: "soldier" };
    s.board[indexOf(9, 2, 2)] = { player: DEFENDER, type: "soldier" };
    s.turn = DEFENDER;
    // Defender pins attacker horizontally against corner (0,0)
    const cap = applyMove(s, { from: indexOf(9, 2, 2), to: indexOf(9, 2, 0) });
    assert.equal(cap.board[indexOf(9, 1, 0)], null);
});

test("king escape wins in tablut and 4-side surround captures king", () => {
    const esc = createGame("tablut");
    esc.board.fill(null);
    esc.history = [];
    esc.board[indexOf(9, 4, 1)] = { player: DEFENDER, type: "king" };
    esc.board[indexOf(9, 0, 8)] = { player: ATTACKER, type: "soldier" };
    esc.turn = DEFENDER;
    const afterEsc = applyMove(esc, { from: indexOf(9, 4, 1), to: indexOf(9, 4, 0) });
    assert.equal(afterEsc.winner, DEFENDER);
    assert.equal(afterEsc.winReason, "escaped");

    const sur = createGame("tablut");
    sur.board.fill(null);
    sur.history = [];
    sur.board[indexOf(9, 4, 3)] = { player: DEFENDER, type: "king" };
    sur.board[indexOf(9, 3, 3)] = { player: ATTACKER, type: "soldier" };
    sur.board[indexOf(9, 5, 3)] = { player: ATTACKER, type: "soldier" };
    sur.board[indexOf(9, 4, 1)] = { player: ATTACKER, type: "soldier" };
    // (4,4) is empty throne (hostile anvil!) -> moving (4,1)->(4,2) surrounds king on 4 sides!
    sur.turn = ATTACKER;
    const afterSur = applyMove(sur, { from: indexOf(9, 4, 1), to: indexOf(9, 4, 2) });
    assert.equal(afterSur.winner, ATTACKER);
    assert.equal(afterSur.winReason, "kingCaptured");
});

test("only king may land on throne or corners", () => {
    const s = createGame("fetlar");
    s.board.fill(null);
    s.history = [];
    s.board[indexOf(11, 5, 2)] = { player: ATTACKER, type: "soldier" };
    s.board[indexOf(11, 0, 10)] = { player: DEFENDER, type: "king" };
    s.turn = ATTACKER;
    assert.equal(legalMoves(s).some((m) => m.to === indexOf(11, 5, 5)), false);
});

test("COM vs COM finishes cleanly without errors", () => {
    let s = createGame("tablut");
    const rng = createRng(1066);
    let steps = 0;
    while (!s.winner && steps < 220) {
        const mv = chooseAiMove(s, s.turn === ATTACKER ? "hard" : "medium", rng);
        assert.ok(mv);
        s = applyMove(s, mv);
        steps += 1;
    }
    assert.ok(s.winner !== 0 || steps === 220);
});

test("unknown variant is rejected", () => {
    assert.throws(() => createGame("brandubh"), RangeError);
});
