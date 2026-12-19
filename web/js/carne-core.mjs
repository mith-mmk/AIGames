// Carne core (DOM-independent): a medieval Spanish trick-taking game with
// the Latin-suited deck shared by this series (see medieval-deck.mjs).
// Reconstruction: 4 players, 11 cards each; in the trump variant the suit
// of the flipped stock top card is trump. Points: Rey 3, Caballo 2, Sota 1.

import { createSpanishDeck } from "./medieval-deck.mjs";
import { createRng, difficultyById, chooseScoredMove, shuffle } from "./medieval-util.mjs";

export const CARNE_VARIANTS = Object.freeze([
    Object.freeze({ id: "trump", label: "切り札あり（山札めくり）", trump: true }),
    Object.freeze({ id: "notrump", label: "切り札なし（同筋勝負）", trump: false })
]);

const HAND_SIZE = 11;
const MATCH_TARGET = 50;

function variantById(id) {
    const found = CARNE_VARIANTS.find((v) => v.id === id);
    if (!found) throw new RangeError("Unknown Carne variant: " + id);
    return found;
}

export function cardPoints(card) {
    if (card.rank === 12) return 3;
    if (card.rank === 11) return 2;
    if (card.rank === 10) return 1;
    return 0;
}

export function createGame(variantId, rng) {
    const variant = variantById(variantId || "trump");
    const state = {
        variant,
        hands: [[], [], [], []],
        stock: [],
        trumpSuit: null,
        trick: [],
        lastTrick: [],
        leader: 0,
        turn: 0,
        handPoints: [0, 0, 0, 0],
        matchScores: [0, 0, 0, 0],
        tricksPlayed: 0,
        phase: "play",
        winner: -2,
        round: 1
    };
    return dealHand(state, rng || createRng(1));
}

export function dealHand(state, rng) {
    const deck = shuffle(createSpanishDeck(), rng);
    const hands = [[], [], [], []];
    let cursor = 0;
    for (let n = 0; n < HAND_SIZE; n += 1) {
        for (let p = 0; p < 4; p += 1) {
            hands[p].push(deck[cursor]);
            cursor += 1;
        }
    }
    const stock = deck.slice(cursor);
    const next = {
        variant: state.variant,
        hands,
        stock,
        trumpSuit: state.variant.trump ? stock[0].suit : null,
        trick: [],
        lastTrick: [],
        leader: (state.round - 1) % 4,
        turn: (state.round - 1) % 4,
        handPoints: [0, 0, 0, 0],
        matchScores: [...state.matchScores],
        tricksPlayed: 0,
        phase: "play",
        winner: state.winner,
        round: state.round
    };
    return next;
}

function cloneState(state) {
    return {
        variant: state.variant,
        hands: state.hands.map((hand) => [...hand]),
        stock: [...state.stock],
        trumpSuit: state.trumpSuit,
        trick: state.trick.map((entry) => ({ ...entry })),
        lastTrick: state.lastTrick ? state.lastTrick.map((entry) => ({ ...entry })) : [],
        leader: state.leader,
        turn: state.turn,
        handPoints: [...state.handPoints],
        matchScores: [...state.matchScores],
        tricksPlayed: state.tricksPlayed,
        phase: state.phase,
        winner: state.winner,
        round: state.round
    };
}

export function legalPlays(state) {
    if (state.phase !== "play") return [];
    const hand = state.hands[state.turn];
    if (state.trick.length === 0) return [...hand];
    const ledSuit = state.trick[0].card.suit;
    const following = hand.filter((card) => card.suit === ledSuit);
    return following.length > 0 ? following : [...hand];
}

export function trickWinnerIndex(trick, trumpSuit) {
    if (trick.length === 0) return -1;
    const ledSuit = trick[0].card.suit;
    let best = 0;
    for (let i = 1; i < trick.length; i += 1) {
        const card = trick[i].card;
        const bestCard = trick[best].card;
        if (trumpSuit && card.suit === trumpSuit && bestCard.suit !== trumpSuit) {
            best = i;
        } else if (card.suit === bestCard.suit && card.rank > bestCard.rank) {
            best = i;
        } else if (!trumpSuit && card.suit === ledSuit && bestCard.suit !== ledSuit) {
            best = i;
        }
    }
    return best;
}

export function applyPlay(state, cardId) {
    const next = cloneState(state);
    const hand = next.hands[next.turn];
    const at = hand.findIndex((card) => card.id === cardId);
    if (at < 0) throw new RangeError("Card not in current player's hand: " + cardId);
    const [card] = hand.splice(at, 1);
    if (next.trick.length === 0) next.lastTrick = [];
    next.trick.push({ player: next.turn, card });
    if (next.trick.length < 4) {
        next.turn = (next.turn + 1) % 4;
        return next;
    }
    const winAt = trickWinnerIndex(next.trick, next.trumpSuit);
    const winner = next.trick[winAt].player;
    let points = 0;
    for (const entry of next.trick) points += cardPoints(entry.card);
    next.handPoints[winner] += points;
    next.lastTrick = next.trick.map((entry) => ({ ...entry }));
    next.trick = [];
    next.tricksPlayed += 1;
    next.leader = winner;
    next.turn = winner;
    if (next.tricksPlayed >= HAND_SIZE) {
        for (let p = 0; p < 4; p += 1) next.matchScores[p] += next.handPoints[p];
        const top = Math.max(...next.matchScores);
        if (top >= MATCH_TARGET) {
            const leaders = next.matchScores.filter((s) => s === top).length;
            next.winner = leaders === 1 ? next.matchScores.indexOf(top) : -1;
        }
        next.phase = "handEnd";
    }
    return next;
}

export function nextHand(state, rng) {
    if (state.phase !== "handEnd" || state.winner !== -2) {
        throw new Error("Cannot deal the next hand now");
    }
    const advanced = cloneState(state);
    advanced.round += 1;
    advanced.phase = "play";
    return dealHand(advanced, rng || createRng(state.round * 7919));
}

function suitCounts(hand) {
    const counts = {};
    for (const card of hand) counts[card.suit] = (counts[card.suit] || 0) + 1;
    return counts;
}

function scorePlay(state, card, levelId) {
    const hand = state.hands[state.turn];
    const trick = state.trick;
    if (levelId === "beginner") return 0;
    if (trick.length === 0) {
        const counts = suitCounts(hand);
        const longest = Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0];
        let score = -card.rank * 0.4 + counts[card.suit] * 2;
        if (card.suit === longest) score += 2;
        if (state.trumpSuit && card.suit === state.trumpSuit) score -= 3;
        return score;
    }
    const ledSuit = trick[0].card.suit;
    const trial = [...trick, { player: state.turn, card }];
    const wouldWin = trickWinnerIndex(trial, state.trumpSuit) === trial.length - 1;
    const pointsAtStake = trial.reduce((sum, e) => sum + cardPoints(e.card), 0);
    if (levelId === "easy") {
        const mustFollow = card.suit === ledSuit;
        return mustFollow ? -card.rank : -100 - card.rank;
    }
    let score = 0;
    if (wouldWin) {
        score += pointsAtStake * 12 + cardPoints(card) * 4;
        if (state.trumpSuit && card.suit === state.trumpSuit && card.suit !== ledSuit) score -= 14;
        score -= card.rank * 0.3;
    } else {
        score -= cardPoints(card) * 16;
        if (card.suit === ledSuit) score -= card.rank * 0.5;
        else if (state.trumpSuit && card.suit === state.trumpSuit) score -= 20;
        else score += card.rank * 0.15;
    }
    if (trick.length === 3 && !wouldWin) {
        score -= cardPoints(card) * 10;
    }
    return score;
}

export function chooseAiPlay(state, difficultyId, rng) {
    const level = difficultyById(difficultyId);
    const plays = legalPlays(state);
    if (plays.length === 0) return null;
    const scored = plays.map((card) => ({
        move: card.id,
        score: scorePlay(state, card, difficultyId)
    }));
    const blunderLevel = difficultyId === "beginner"
        ? { ...level, blunder: 1 }
        : level;
    return chooseScoredMove(scored, blunderLevel, rng);
}