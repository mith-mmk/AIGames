import test from "node:test";
import assert from "node:assert/strict";

import {
    applySubStep,
    applyTurn,
    chooseAiTurn,
    createGame,
    legalSubMoves,
    pipCount,
    rollDice,
    turnSequences
} from "./tables-core.mjs";
import { createRng } from "./medieval-util.mjs";

function diceRng(values) {
    let i = 0;
    return () => {
        const v = values[i % values.length];
        i += 1;
        return (v - 0.5) / 6;
    };
}

test("standard setup has equal pip counts", () => {
    const state = createGame("standard");
    assert.equal(pipCount(state, 1), 167);
    assert.equal(pipCount(state, 2), 167);
    assert.equal(state.winner, 0);
});

test("doubles expand by variant", () => {
    const modern = rollDice(createGame("standard"), diceRng([4, 4]));
    assert.equal(turnSequences(modern).every((s) => s.subs.length === 4 || s.subs.length === 0), true);
    assert.ok(turnSequences(modern).some((s) => s.subs.length === 4));
    const old = rollDice(createGame("old"), diceRng([4, 4]));
    assert.ok(turnSequences(old).some((s) => s.subs.length === 2));
    assert.ok(turnSequences(old).every((s) => s.subs.length <= 2));
});

test("bar stones must enter first", () => {
    const state = createGame("standard");
    state.points.fill(0);
    state.bar = [1, 0];
    state.points[20] = -2; // blocks point 21 (index 20) entry for die 4
    state.turn = 1;
    state.dice = [4, 2];
    const sequences = turnSequences(state);
    assert.ok(sequences.length > 0);
    assert.ok(sequences.every((s) => s.subs.length === 0 || s.subs[0].from === "bar"));
});

test("hitting sends the blot to the bar", () => {
    const state = createGame("standard");
    state.points.fill(0);
    state.points[23] = 1;
    state.points[20] = -1;
    state.points[0] = -14;
    state.turn = 1;
    state.dice = [3, 1];
    const sequences = turnSequences(state);
    const hitting = sequences.find((s) => s.hits > 0);
    assert.ok(hitting, "expected a hitting sequence");
    const next = applyTurn(state, hitting);
    assert.equal(next.bar[1], 1);
    assert.equal(next.turn, 2);
});

test("bearing off respects the exact-die variant", () => {
    const build = (variantId) => {
        const state = createGame(variantId);
        state.points.fill(0);
        state.points[0] = 2; // two stones on the ace point (distance 1)
        state.off = [13, 0];
        state.bar = [0, 0];
        state.turn = 1;
        state.dice = [6, 5];
        return state;
    };
    const modern = build("standard");
    const modernSeqs = turnSequences(modern);
    assert.ok(modernSeqs.some((s) => s.subs.some((sub) => sub.to === "off")));
    const old = build("old");
    const oldSeqs = turnSequences(old);
    assert.ok(oldSeqs.every((s) => s.subs.every((sub) => sub.to !== "off")));
});

test("bearing off the last stone wins", () => {
    const state = createGame("standard");
    state.points.fill(0);
    state.points[0] = 1;
    state.off = [14, 0];
    state.turn = 1;
    state.dice = [1, 6];
    const sequences = turnSequences(state);
    const winning = sequences.find((s) => s.subs.some((sub) => sub.to === "off"));
    assert.ok(winning);
    const next = applyTurn(state, winning);
    assert.equal(next.winner, 1);
});

test("hell AI takes the hitting move", () => {
    const state = createGame("standard");
    state.points.fill(0);
    state.points[23] = 2;
    state.points[20] = -1;
    state.points[21] = 1;
    state.points[0] = -12;
    state.turn = 1;
    state.dice = [3, 2];
    const move = chooseAiTurn(state, "hell", createRng(3));
    assert.ok(move);
    assert.ok(move.hits >= 1);
});

test("step-by-step sub moves consume dice and end the turn", () => {
    let state = rollDice(createGame("standard"), diceRng([6, 1]));
    const first = legalSubMoves(state);
    assert.ok(first.length > 0);
    state = applySubStep(state, first[0]);
    assert.equal(state.turn, 1);
    assert.equal(state.diceLeft.length, 1);
    const second = legalSubMoves(state);
    if (second.length > 0) {
        state = applySubStep(state, second[0]);
    }
    assert.equal(state.turn, 2);
    assert.equal(state.dice, null);
});

test("player 2 AI prefers making points and hitting over leaving blots", () => {
    const state = createGame("standard");
    state.points.fill(0);
    state.points[0] = -1;
    state.points[1] = -1;
    state.points[2] = 1; // P1 blot at point 3
    state.points[5] = -1; // P2 stone at point 6 (can hit with 3 or make point 2 with 4)
    state.points[23] = 14;
    state.turn = 2;
    state.dice = [3, 1];
    const move = chooseAiTurn(state, "hell", createRng(1));
    assert.ok(move);
    assert.ok(move.hits >= 1 || move.subs.some((s) => s.to === 0 || s.to === 1));
});

test("legalSubMoves exposes both move orders when final states match", () => {
    const state = createGame("standard");
    state.points.fill(0);
    state.points[10] = 2;
    state.points[20] = -15;
    state.turn = 1;
    state.dice = [3, 2];
    const subs = legalSubMoves(state);
    assert.ok(subs.some((s) => s.from === 10 && s.die === 3));
    assert.ok(subs.some((s) => s.from === 10 && s.die === 2));
});

test("unknown variant is rejected", () => {
    assert.throws(() => createGame("fnords"), RangeError);
});