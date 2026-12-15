import test from "node:test";
import assert from "node:assert/strict";

import {
    applyThrow,
    chooseMain,
    comDecide,
    createGame,
    placeStake
} from "./hazard-core.mjs";
import { createRng } from "./medieval-util.mjs";

function diceRng(values) {
    let i = 0;
    return () => {
        const v = values[i % values.length];
        i += 1;
        return (v - 0.5) / 6;
    };
}

function traditionalWithMain(main) {
    let state = createGame("traditional");
    state = placeStake(state, 10);
    state = chooseMain(state, main);
    return state;
}

test("traditional nick and throw-out table by main", () => {
    // Main 6: roll 12 nicks (wins), roll 11 throws out (loses).
    let state = applyThrow(traditionalWithMain(6), diceRng([6, 6]));
    assert.equal(state.lastOutcome, "win");
    assert.equal(state.balances.player, 110);

    state = applyThrow(traditionalWithMain(6), diceRng([5, 6]));
    assert.equal(state.lastOutcome, "lose");
    assert.equal(state.balances.player, 90);

    // Main 7: roll 11 nicks, roll 12 throws out.
    state = applyThrow(traditionalWithMain(7), diceRng([5, 6]));
    assert.equal(state.lastOutcome, "win");
    state = applyThrow(traditionalWithMain(7), diceRng([6, 6]));
    assert.equal(state.lastOutcome, "lose");

    // Main 5: 11 and 12 both throw out; exact main nick wins.
    state = applyThrow(traditionalWithMain(5), diceRng([5, 6]));
    assert.equal(state.lastOutcome, "lose");
    state = applyThrow(traditionalWithMain(5), diceRng([2, 3]));
    assert.equal(state.lastOutcome, "win");
});

test("chance phase: repeat chance wins, main loses", () => {
    let state = traditionalWithMain(6);
    state = applyThrow(state, diceRng([2, 2])); // 4 -> chance
    assert.equal(state.lastOutcome, "chance");
    assert.equal(state.chance, 4);
    state = applyThrow(state, diceRng([1, 3])); // 4 again -> win
    assert.equal(state.lastOutcome, "win");

    state = traditionalWithMain(6);
    state = applyThrow(state, diceRng([2, 2]));
    state = applyThrow(state, diceRng([3, 3])); // 6 = main -> lose
    assert.equal(state.lastOutcome, "lose");
});

test("quick variant naturals and point", () => {
    let state = createGame("quick");
    state = placeStake(state, 10);
    state = applyThrow(state, diceRng([2, 3])); // 5 natural win
    assert.equal(state.lastOutcome, "win");

    state = createGame("quick");
    state = placeStake(state, 10);
    state = applyThrow(state, diceRng([1, 1])); // 2 lose
    assert.equal(state.lastOutcome, "lose");

    state = createGame("quick");
    state = placeStake(state, 10);
    state = applyThrow(state, diceRng([3, 3])); // 6 point
    assert.equal(state.lastOutcome, "point");
    state = applyThrow(state, diceRng([4, 5])); // 9 -> lose in point phase
    assert.equal(state.lastOutcome, "lose");
});

test("three consecutive caster losses pass the dice", () => {
    let state = createGame("traditional");
    for (let round = 0; round < 3; round += 1) {
        state = placeStake(state, 5);
        state = chooseMain(state, 5);
        state = applyThrow(state, diceRng([1, 1])); // 2 -> throw out
        assert.equal(state.lastOutcome, "lose");
    }
    assert.equal(state.caster, "com");
    assert.equal(state.consecutiveLosses, 0);
});

test("busting a balance ends the match", () => {
    let state = createGame("quick");
    state.balances.player = 10;
    state = placeStake(state, 10);
    state = applyThrow(state, diceRng([1, 2])); // 3 lose
    assert.equal(state.winner, "com");
    assert.equal(state.balances.player, 0);
});

test("hell COM chooses a strong main", () => {
    const state = createGame("traditional");
    state.phase = "bet";
    for (let seed = 0; seed < 20; seed += 1) {
        const decision = comDecide(state, "hell", createRng(seed + 1));
        assert.ok(decision.main === 6 || decision.main === 8);
        assert.ok(decision.stake >= 1);
    }
});

test("invalid mains and stakes are rejected", () => {
    const state = createGame("traditional");
    assert.throws(() => placeStake(state, 0), RangeError);
    const ready = placeStake(createGame("traditional"), 10);
    assert.throws(() => chooseMain(ready, 4), RangeError);
    assert.throws(() => chooseMain(ready, 10), RangeError);
});