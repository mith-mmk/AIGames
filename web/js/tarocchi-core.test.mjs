import test from "node:test";
import assert from "node:assert/strict";

import {
    applyPlay,
    autoTalon,
    createGame,
    finishTalon,
    legalPlays,
    talonSwap,
    trickWinnerIndex,
    chooseAiPlay
} from "./tarocchi-core.mjs";
import { createTarotDeck } from "./medieval-deck.mjs";
import { createRng } from "./medieval-util.mjs";

function card(suit, rank) {
    const deck = createTarotDeck();
    return deck.find((c) => c.suit === suit && c.rank === rank);
}
function trumpCard(n) {
    return createTarotDeck().find((c) => c.kind === "trump" && c.trump === n);
}
function foolCard() {
    return createTarotDeck().find((c) => c.kind === "fool");
}

test("deal sizes match the variants", () => {
    const three = createGame("three", createRng(4));
    assert.equal(three.hands.length, 3);
    assert.ok(three.hands.every((h) => h.length === 25));
    assert.equal(three.talon.length, 3);
    assert.equal(three.phase, "talon");
    const four = createGame("four", createRng(4));
    assert.equal(four.hands.length, 4);
    assert.ok(four.hands.every((h) => h.length === 19));
    assert.equal(four.talon.length, 2);
});

test("talon swap exchanges one card and finish starts play", () => {
    let state = createGame("three", createRng(9));
    const talonCard = state.talon[0];
    const handCard = state.hands[state.dealer][0];
    state = talonSwap(state, talonCard.id, handCard.id);
    assert.equal(state.hands[state.dealer][0].id, talonCard.id);
    assert.equal(state.talon[0].id, handCard.id);
    state = finishTalon(state);
    assert.equal(state.phase, "play");
    const auto = autoTalon(createGame("three", createRng(9)));
    assert.equal(auto.phase, "play");
});

test("follow suit and must-trump legality", () => {
    const state = createGame("three", createRng(2));
    state.phase = "play";
    state.hands = [
        [card("coins", 3), card("swords", 5), trumpCard(7), foolCard()],
        [], []
    ];
    state.trick = [{ player: 1, card: card("coins", 9) }];
    state.turn = 0;
    const plays = legalPlays(state).map((c) => c.id);
    assert.ok(plays.includes(card("coins", 3).id));
    assert.ok(plays.includes(foolCard().id));
    assert.ok(!plays.includes(card("swords", 5).id));
    assert.ok(!plays.includes(trumpCard(7).id));
    // Without the led suit, must trump.
    state.hands[0] = [card("swords", 5), trumpCard(7), foolCard()];
    const plays2 = legalPlays(state).map((c) => c.id);
    assert.ok(plays2.includes(trumpCard(7).id));
    assert.ok(plays2.includes(foolCard().id));
    assert.ok(!plays2.includes(card("swords", 5).id));
});

test("trick winner: highest trump, then highest led card; fool never wins", () => {
    const trick = [
        { player: 0, card: card("coins", 14) },
        { player: 1, card: foolCard() },
        { player: 2, card: trumpCard(3) }
    ];
    assert.equal(trickWinnerIndex(trick), 2);
    const trick2 = [
        { player: 0, card: trumpCard(1) },
        { player: 1, card: trumpCard(21) },
        { player: 2, card: card("coins", 14) }
    ];
    assert.equal(trickWinnerIndex(trick2), 1);
    const trick3 = [
        { player: 0, card: card("cups", 2) },
        { player: 1, card: card("cups", 11) },
        { player: 2, card: card("swords", 14) }
    ];
    assert.equal(trickWinnerIndex(trick3), 1);
});

test("points, fool bonus, and patte apply at hand end", () => {
    const state = createGame("three", createRng(6));
    state.phase = "play";
    state.hands = [
        [card("coins", 14)],
        [card("coins", 13)],
        [foolCard()]
    ];
    state.trick = [];
    state.leader = 0;
    state.turn = 0;
    state.variant = { ...state.variant, handSize: 1 };
    state.matchScores = [0, 0, 0];
    let next = applyPlay(state, card("coins", 14).id);
    next = applyPlay(next, card("coins", 13).id);
    next = applyPlay(next, foolCard().id);
    assert.equal(next.phase, "handEnd");
    // King (5) + Queen (4) to player 0; Fool owner player 2 gets +2;
    // players 1 and 2 won no tricks -> -10 patte.
    assert.equal(next.handPoints[0], 9);
    assert.equal(next.handPoints[1], -10);
    assert.equal(next.handPoints[2], -8);
    assert.deepEqual(next.matchScores, [9, -10, -8]);
});

test("match ends when a unique leader reaches 100", () => {
    const state = createGame("three", createRng(6));
    state.phase = "play";
    state.variant = { ...state.variant, handSize: 1 };
    state.matchScores = [97, 10, 10];
    state.handPoints = [0, 0, 0];
    state.tricksWon = [0, 0, 0];
    state.hands = [[card("coins", 14)], [card("coins", 13)], [card("coins", 12)]];
    state.trick = [];
    state.leader = 0;
    state.turn = 0;
    let next = applyPlay(state, card("coins", 14).id);
    next = applyPlay(next, card("coins", 13).id);
    next = applyPlay(next, card("coins", 12).id);
    assert.equal(next.winner, 0);
});

test("hell AI trumps in last to capture the king's points", () => {
    const state = createGame("three", createRng(8));
    state.phase = "play";
    state.hands = [
        [card("coins", 1)],
        [card("coins", 2)],
        [card("swords", 3), trumpCard(2), card("coins", 14)]
    ];
    state.trick = [
        { player: 0, card: card("coins", 14) },
        { player: 1, card: card("coins", 2) }
    ];
    state.turn = 2;
    // Player 2 must follow coins (has the king) — verify the trump-in
    // scenario instead with no coins in hand.
    state.hands[2] = [card("swords", 3), trumpCard(2), card("cups", 4)];
    const choice = chooseAiPlay(state, "hell", createRng(4));
    assert.equal(choice, trumpCard(2).id);
});

test("leading the fool allows the next player to play any card", () => {
    const state = createGame("three", createRng(2));
    state.phase = "play";
    state.hands = [
        [card("coins", 3), trumpCard(7)],
        [], []
    ];
    state.trick = [{ player: 1, card: foolCard() }];
    state.turn = 0;
    const plays = legalPlays(state).map((c) => c.id);
    assert.ok(plays.includes(card("coins", 3).id));
    assert.ok(plays.includes(trumpCard(7).id));
});

test("autoTalon does not swap away stronger hand cards for weaker talon cards", () => {
    const state = createGame("three", createRng(5));
    state.talon = [card("coins", 1), card("cups", 2), card("swords", 3)];
    state.hands[state.dealer] = state.hands[state.dealer].map((c, idx) =>
        idx < 3 ? card("batons", 10 + idx) : c
    );
    const after = autoTalon(state);
    assert.deepEqual(after.talon.map((c) => c.id), [card("coins", 1).id, card("cups", 2).id, card("swords", 3).id]);
});