import test from "node:test";
import assert from "node:assert/strict";

import {
    applyPlay,
    cardPoints,
    chooseAiPlay,
    createGame,
    legalPlays,
    nextHand,
    trickWinnerIndex
} from "./carne-core.mjs";
import { createSpanishDeck } from "./medieval-deck.mjs";
import { createRng } from "./medieval-util.mjs";

function findCard(deck, suit, rank) {
    return deck.find((c) => c.suit === suit && c.rank === rank);
}

test("deal gives eleven cards each and a trump from the stock top", () => {
    const state = createGame("trump", createRng(11));
    assert.equal(state.hands.length, 4);
    assert.ok(state.hands.every((h) => h.length === 11));
    assert.equal(state.stock.length, 4);
    assert.equal(state.trumpSuit, state.stock[0].suit);
    const noTrump = createGame("notrump", createRng(11));
    assert.equal(noTrump.trumpSuit, null);
});

test("follow suit is enforced", () => {
    const deck = createSpanishDeck();
    const state = createGame("trump", createRng(3));
    state.hands = [
        [findCard(deck, "coins", 12), findCard(deck, "swords", 3)],
        [findCard(deck, "coins", 5), findCard(deck, "cups", 9)],
        [], []
    ];
    state.trick = [{ player: 2, card: findCard(deck, "coins", 7) }];
    state.turn = 0;
    const plays = legalPlays(state);
    assert.equal(plays.length, 1);
    assert.equal(plays[0].suit, "coins");
    state.turn = 1;
    const plays2 = legalPlays(state);
    assert.equal(plays2.length, 1);
    assert.equal(plays2[0].suit, "coins");
});

test("trump beats the led suit, highest led card wins without trump", () => {
    const deck = createSpanishDeck();
    const trick = [
        { player: 0, card: findCard(deck, "coins", 12) },
        { player: 1, card: findCard(deck, "swords", 1) },
        { player: 2, card: findCard(deck, "coins", 11) }
    ];
    assert.equal(trickWinnerIndex(trick, "swords"), 1);
    assert.equal(trickWinnerIndex(trick, null), 0);
});

test("points flow to the trick winner and the hand ends after eleven tricks", () => {
    const deck = createSpanishDeck();
    const state = createGame("trump", createRng(5));
    // Rig a one-trick-left position: empty hands except the cards to play.
    state.hands = [
        [findCard(deck, "coins", 12)],
        [findCard(deck, "coins", 11)],
        [findCard(deck, "coins", 10)],
        [findCard(deck, "swords", 12)]
    ];
    state.trick = [];
    state.leader = 0;
    state.turn = 0;
    state.trumpSuit = "swords";
    state.tricksPlayed = 10;
    state.handPoints = [0, 0, 0, 0];
    state.matchScores = [0, 0, 0, 0];
    let next = state;
    next = applyPlay(next, findCard(deck, "coins", 12).id);
    next = applyPlay(next, findCard(deck, "coins", 11).id);
    next = applyPlay(next, findCard(deck, "coins", 10).id);
    next = applyPlay(next, findCard(deck, "swords", 12).id);
    assert.equal(next.phase, "handEnd");
    // Swords trump wins the trick: 3 (Rey) + 2 (Caballo) + 1 (Sota) + 3 (Rey) = 9.
    assert.equal(next.handPoints[3], 9);
    assert.equal(next.matchScores[3], 9);
});

test("next hand accumulates match scores and can end the match", () => {
    let state = createGame("notrump", createRng(21));
    state.matchScores = [48, 10, 10, 10];
    state.handPoints = [5, 0, 0, 0];
    state.tricksPlayed = 11;
    state.phase = "handEnd";
    state.hands = [[], [], [], []];
    const finished = applyFinalScores(state);
    assert.equal(finished.winner, 0);
});

function applyFinalScores(state) {
    // Simulate the hand-end scoring transition directly through play:
    // rig the last trick so player 0 wins 5 points and crosses 50.
    const deck = createSpanishDeck();
    const rigged = { ...state, matchScores: [48, 10, 10, 10], handPoints: [0, 0, 0, 0], hands: state.hands, trick: [], leader: 0, turn: 0, trumpSuit: null, tricksPlayed: 10, phase: "play", winner: -2 };
    rigged.hands = [
        [findCard(deck, "coins", 12), findCard(deck, "coins", 1)],
        [findCard(deck, "coins", 11)],
        [findCard(deck, "coins", 10)],
        [findCard(deck, "cups", 12)]
    ];
    let next = rigged;
    next = applyPlay(next, findCard(deck, "coins", 12).id);
    next = applyPlay(next, findCard(deck, "coins", 11).id);
    next = applyPlay(next, findCard(deck, "coins", 10).id);
    next = applyPlay(next, findCard(deck, "cups", 12).id);
    // Player 0 wins trick 11 (coins Rey) with 3+2+1 = 6 points; the extra
    // card stays unplayed because the hand ends at eleven tricks.
    assert.equal(next.phase, "handEnd");
    return next;
}

test("hell AI trumps in as last player to capture points", () => {
    const deck = createSpanishDeck();
    const state = createGame("trump", createRng(8));
    state.trumpSuit = "swords";
    state.hands = [
        [findCard(deck, "coins", 1)],
        [findCard(deck, "coins", 2)],
        [findCard(deck, "coins", 3)],
        [findCard(deck, "swords", 1), findCard(deck, "cups", 12), findCard(deck, "cups", 4)]
    ];
    state.trick = [
        { player: 0, card: findCard(deck, "coins", 12) },
        { player: 1, card: findCard(deck, "coins", 2) },
        { player: 2, card: findCard(deck, "coins", 3) }
    ];
    state.turn = 3;
    const choice = chooseAiPlay(state, "hell", createRng(4));
    assert.equal(choice, findCard(deck, "swords", 1).id);
});

test("nextHand deals a fresh hand and rotates the leader", () => {
    let state = createGame("trump", createRng(31));
    state.phase = "handEnd";
    state.winner = -2;
    state.tricksPlayed = 11;
    const next = nextHand(state, createRng(32));
    assert.equal(next.phase, "play");
    assert.equal(next.round, 2);
    assert.ok(next.hands.every((h) => h.length === 11));
    assert.equal(next.leader, 1);
    assert.equal(cardPoints(findCard(createSpanishDeck(), "coins", 12)), 3);
});