import test from "node:test";
import assert from "node:assert/strict";

import {
    compareHands,
    comRerollDecision,
    createGame,
    evaluateHand,
    playerReroll,
    rollAll,
    settleRound,
    startRound,
    bestRerollIndex
} from "./gluck-core.mjs";
import { createRng } from "./medieval-util.mjs";

function diceRng(values) {
    let i = 0;
    return () => {
        const v = values[i % values.length];
        i += 1;
        return (v - 0.5) / 6;
    };
}

test("hand ranking orders triple sixes above straights and pairs", () => {
    assert.ok(compareHands([6, 6, 6], [5, 5, 5]) > 0);
    assert.ok(compareHands([5, 5, 5], [4, 5, 6]) > 0);
    assert.ok(compareHands([4, 5, 6], [1, 2, 3]) > 0);
    assert.ok(compareHands([1, 2, 3], [6, 6, 1]) > 0);
    assert.ok(compareHands([6, 6, 3], [2, 2, 6]) > 0);
    assert.ok(compareHands([6, 5, 2], [6, 5, 3]) < 0);
    assert.equal(compareHands([3, 4, 5], [5, 3, 4]), 0);
    assert.equal(evaluateHand([2, 2, 2]).category, 4);
});

test("round flow deducts antes and settles the pot", () => {
    let state = createGame("reroll");
    state = startRound(state, 10);
    assert.equal(state.stacks.player, 90);
    assert.equal(state.pot, 20);
    state = rollAll(state, diceRng([6, 6, 6, 1, 2, 3]));
    assert.equal(state.phase, "rerollPlayer");
    state = playerReroll(state, null, diceRng([1]));
    assert.equal(state.phase, "rerollCom");
    state = comRerollDecision(state, "hell", diceRng([5]));
    assert.equal(state.phase, "showdown");
    state = settleRound(state);
    assert.equal(state.stacks.player, 110);
    assert.equal(state.stacks.com, 90);
    assert.equal(state.lastResult, "player");
});

test("tie returns both stakes", () => {
    let state = createGame("noroll");
    state = startRound(state, 10);
    state = rollAll(state, diceRng([3, 4, 5, 5, 4, 3]));
    assert.equal(state.phase, "showdown");
    state = settleRound(state);
    assert.equal(state.stacks.player, 100);
    assert.equal(state.stacks.com, 100);
    assert.equal(state.lastResult, "tie");
});

test("reroll costs an extra ante and can bust a side out", () => {
    let state = createGame("reroll");
    state.stacks.player = 20;
    state.stacks.com = 20;
    state = startRound(state, 10);
    state = rollAll(state, diceRng([1, 2, 6, 3, 3, 3]));
    state = playerReroll(state, 0, diceRng([6]));
    assert.equal(state.stacks.player, 0);
    assert.equal(state.pot, 30);
    state = comRerollDecision(state, "hell", diceRng([2]));
    state = settleRound(state);
    assert.equal(state.winner, "com");
    assert.equal(state.stacks.com, 40);
});

test("hell COM rerolls the weak die of a pair", () => {
    const best = bestRerollIndex([6, 6, 1]);
    assert.equal(best.index, 2);
    let state = createGame("reroll");
    state = startRound(state, 10);
    state = rollAll(state, diceRng([1, 2, 3, 6, 6, 1]));
    state = playerReroll(state, null, diceRng([1]));
    const before = [...state.dice.com];
    state = comRerollDecision(state, "hell", diceRng([6]));
    assert.deepEqual(state.dice.com.slice(0, 2), before.slice(0, 2));
    assert.equal(state.dice.com[2], 6);
});

test("beginner COM usually passes on rerolls", () => {
    let passes = 0;
    for (let seed = 0; seed < 40; seed += 1) {
        let state = createGame("reroll");
        state = startRound(state, 10);
        state = rollAll(state, diceRng([1, 2, 3, 6, 6, 1]));
        state = playerReroll(state, null, diceRng([1]));
        const after = comRerollDecision(state, "beginner", createRng(seed + 1));
        if (after.pot === 20) passes += 1;
    }
    assert.ok(passes >= 20, "beginner should pass most rerolls, passed " + passes);
});

test("hell COM does not reroll an already winning hand", () => {
    let state = createGame("reroll");
    state = startRound(state, 10);
    state = rollAll(state, diceRng([1, 2, 4, 6, 5, 2])); // player high 4, com high 6
    state = playerReroll(state, null, diceRng([1]));
    const before = [...state.dice.com];
    state = comRerollDecision(state, "hell", diceRng([6]));
    assert.deepEqual(state.dice.com, before);
    assert.equal(state.pot, 20);
});

test("lastReroll tracks exact rerolled die index including same-value rerolls", () => {
    let state = createGame("reroll");
    state = startRound(state, 10);
    state = rollAll(state, diceRng([6, 6, 2, 6, 6, 1]));
    assert.deepEqual(state.lastReroll, { player: null, com: null });
    state = playerReroll(state, 1, diceRng([6])); // same value as before
    assert.equal(state.lastReroll.player, 1);
    assert.deepEqual(state.dice.player, [6, 6, 2]);
    state = comRerollDecision(state, "hell", diceRng([1])); // COM trails (6-6-1 vs 6-6-2), rerolls index 2 and lands on 1 again
    assert.equal(state.lastReroll.com, 2);
    assert.deepEqual(state.dice.com, [6, 6, 1]);
    state = settleRound(state);
    assert.deepEqual(state.lastReroll, { player: null, com: null });

    let passState = createGame("reroll");
    passState = startRound(passState, 10);
    passState = rollAll(passState, diceRng([6, 6, 6, 1, 2, 3]));
    passState = playerReroll(passState, null, diceRng([1]));
    assert.equal(passState.lastReroll.player, null);
});

test("invalid moves are rejected", () => {
    const state = createGame("reroll");
    assert.throws(() => startRound(state, 0), RangeError);
    assert.throws(() => createGame("knucklebones"), RangeError);
});