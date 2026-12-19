// Tarocchi core (DOM-independent): trick-taking with the 78-card tarot deck
// from medieval-deck.mjs. Must follow suit, must trump when unable to follow,
// and the Fool may always be played as an excuse. Simplified documented
// scoring: King 5, Queen 4, Knight 3, Jack 2, XXI and I worth 2, Fool worth
// 2 to its owner; winning no trick costs 10 (patte). First to 100 wins.

import { createTarotDeck } from "./medieval-deck.mjs";
import { createRng, difficultyById, chooseScoredMove, shuffle } from "./medieval-util.mjs";

export const TAROCCHI_VARIANTS = Object.freeze([
    Object.freeze({ id: "three", label: "3人・78枚（標準）", players: 3, handSize: 25, talonSize: 3 }),
    Object.freeze({ id: "four", label: "4人・78枚", players: 4, handSize: 19, talonSize: 2 })
]);

const MATCH_TARGET = 100;

function variantById(id) {
    const found = TAROCCHI_VARIANTS.find((v) => v.id === id);
    if (!found) throw new RangeError("Unknown Tarocchi variant: " + id);
    return found;
}

export function cardPoints(card) {
    if (card.kind === "court") {
        if (card.court === "king") return 5;
        if (card.court === "queen") return 4;
        if (card.court === "knight") return 3;
        return 2;
    }
    if (card.kind === "trump" && (card.trump === 21 || card.trump === 1)) return 2;
    return 0;
}

export function createGame(variantId, rng) {
    const variant = variantById(variantId || "three");
    const state = {
        variant,
        players: variant.players,
        hands: Array.from({ length: variant.players }, () => []),
        talon: [],
        dealer: 0,
        leader: 1 % variant.players,
        turn: 1 % variant.players,
        trick: [],
        lastTrick: [],
        handPoints: new Array(variant.players).fill(0),
        matchScores: new Array(variant.players).fill(0),
        tricksWon: new Array(variant.players).fill(0),
        foolOwner: -1,
        swapsUsed: 0,
        phase: "talon",
        winner: -2,
        round: 1
    };
    return dealHand(state, rng || createRng(1));
}

export function dealHand(state, rng) {
    const variant = state.variant;
    const deck = shuffle(createTarotDeck(), rng);
    const hands = Array.from({ length: variant.players }, () => []);
    let cursor = 0;
    for (let n = 0; n < variant.handSize; n += 1) {
        for (let p = 0; p < variant.players; p += 1) {
            hands[p].push(deck[cursor]);
            cursor += 1;
        }
    }
    const talon = deck.slice(cursor);
    const dealer = (state.round - 1) % variant.players;
    return {
        variant,
        players: variant.players,
        hands,
        talon,
        dealer,
        leader: (dealer + 1) % variant.players,
        turn: (dealer + 1) % variant.players,
        trick: [],
        lastTrick: [],
        handPoints: new Array(variant.players).fill(0),
        matchScores: [...state.matchScores],
        tricksWon: new Array(variant.players).fill(0),
        foolOwner: -1,
        swapsUsed: 0,
        phase: "talon",
        winner: state.winner,
        round: state.round
    };
}

function cloneState(state) {
    return {
        variant: state.variant,
        players: state.players,
        hands: state.hands.map((hand) => [...hand]),
        talon: [...state.talon],
        dealer: state.dealer,
        leader: state.leader,
        turn: state.turn,
        trick: state.trick.map((entry) => ({ ...entry })),
        lastTrick: state.lastTrick ? state.lastTrick.map((entry) => ({ ...entry })) : [],
        handPoints: [...state.handPoints],
        matchScores: [...state.matchScores],
        tricksWon: [...state.tricksWon],
        foolOwner: state.foolOwner,
        swapsUsed: state.swapsUsed,
        phase: state.phase,
        winner: state.winner,
        round: state.round
    };
}

function talonValue(card) {
    if (card.kind === "trump") return 50 + card.trump;
    if (card.kind === "fool") return 30;
    return cardPoints(card) * 10 + (card.kind === "court" ? 5 : 0);
}

export function talonSwap(state, talonCardId, handCardId) {
    if (state.phase !== "talon") throw new Error("Talon exchange is over");
    const next = cloneState(state);
    const dealer = next.dealer;
    const talonAt = next.talon.findIndex((c) => c.id === talonCardId);
    const handAt = next.hands[dealer].findIndex((c) => c.id === handCardId);
    if (talonAt < 0 || handAt < 0) throw new RangeError("Cards must come from the talon and the dealer's hand");
    const taken = next.talon[talonAt];
    const given = next.hands[dealer][handAt];
    next.talon[talonAt] = given;
    next.hands[dealer][handAt] = taken;
    next.swapsUsed += 1;
    return next;
}

export function autoTalon(state) {
    const next = cloneState(state);
    const dealer = next.dealer;
    const hand = next.hands[dealer];
    const sortedTalonIdx = next.talon
        .map((_, idx) => idx)
        .sort((a, b) => talonValue(next.talon[b]) - talonValue(next.talon[a]));
    const candidates = [...hand].sort((a, b) => talonValue(a) - talonValue(b));
    const discardable = candidates.filter((c) => c.kind === "pip");
    const pool = discardable.length >= next.talon.length ? discardable : candidates;
    for (let i = 0; i < sortedTalonIdx.length; i += 1) {
        const tIdx = sortedTalonIdx[i];
        const giveCard = pool[i];
        if (!giveCard) break;
        if (talonValue(next.talon[tIdx]) <= talonValue(giveCard)) break;
        const giveIndex = hand.indexOf(giveCard);
        if (giveIndex < 0) continue;
        const taken = next.talon[tIdx];
        next.talon[tIdx] = giveCard;
        hand[giveIndex] = taken;
    }
    next.hands[dealer] = hand;
    return finishTalon(next);
}

export function finishTalon(state) {
    if (state.phase !== "talon") throw new Error("Talon exchange is over");
    const next = cloneState(state);
    next.phase = "play";
    next.turn = next.leader;
    return next;
}

export function legalPlays(state) {
    if (state.phase !== "play") return [];
    const hand = state.hands[state.turn];
    const fool = hand.find((c) => c.kind === "fool") || null;
    if (state.trick.length === 0) return [...hand];
    const leadEntry = state.trick.find((e) => e.card.kind !== "fool") || null;
    if (!leadEntry) return [...hand];
    const following = leadEntry.card.kind === "trump"
        ? hand.filter((c) => c.kind === "trump")
        : hand.filter((c) => c.suit === leadEntry.card.suit);
    let base;
    if (following.length > 0) {
        base = following;
    } else {
        const trumps = hand.filter((c) => c.kind === "trump");
        base = trumps.length > 0 ? trumps : hand.filter((c) => c.kind !== "fool");
    }
    if (fool && !base.includes(fool)) base = [...base, fool];
    return base;
}

export function trickWinnerIndex(trick) {
    let best = -1;
    let bestTrump = -1;
    let ledSuit = null;
    for (const entry of trick) {
        if (entry.card.kind === "fool") continue;
        if (ledSuit === null && entry.card.kind !== "trump") ledSuit = entry.card.suit;
    }
    if (ledSuit === null) ledSuit = trick.find((e) => e.card.kind === "trump")?.card.suit || null;
    trick.forEach((entry, index) => {
        const card = entry.card;
        if (card.kind === "fool") return;
        if (card.kind === "trump") {
            if (card.trump > bestTrump) {
                bestTrump = card.trump;
                best = index;
            }
            return;
        }
        if (bestTrump < 0 && card.suit === ledSuit) {
            if (best < 0 || card.rank > trick[best].card.rank) best = index;
        }
    });
    return best;
}

export function applyPlay(state, cardId) {
    const next = cloneState(state);
    const hand = next.hands[next.turn];
    const at = hand.findIndex((c) => c.id === cardId);
    if (at < 0) throw new RangeError("Card not in current player's hand: " + cardId);
    const [card] = hand.splice(at, 1);
    const player = next.turn;
    if (next.trick.length === 0) next.lastTrick = [];
    next.trick.push({ player, card });
    if (card.kind === "fool") next.foolOwner = player;
    if (next.trick.length < next.players) {
        next.turn = (next.turn + 1) % next.players;
        return next;
    }
    const winAt = trickWinnerIndex(next.trick);
    const winner = next.trick[winAt].player;
    let points = 0;
    for (const entry of next.trick) {
        if (entry.card.kind !== "fool") points += cardPoints(entry.card);
    }
    next.handPoints[winner] += points;
    next.tricksWon[winner] += 1;
    next.lastTrick = next.trick.map((entry) => ({ ...entry }));
    next.trick = [];
    next.leader = winner;
    next.turn = winner;
    const tricksTotal = next.variant.handSize;
    const tricksDone = next.tricksWon.reduce((a, b) => a + b, 0);
    if (tricksDone >= tricksTotal) {
        if (next.foolOwner >= 0) next.handPoints[next.foolOwner] += 2;
        for (let p = 0; p < next.players; p += 1) {
            if (next.tricksWon[p] === 0) next.handPoints[p] -= 10;
        }
        for (let p = 0; p < next.players; p += 1) next.matchScores[p] += next.handPoints[p];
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
    return dealHand(advanced, rng || createRng(state.round * 104729));
}

function wouldWinTrial(state, card) {
    const trial = [...state.trick, { player: state.turn, card }];
    return trickWinnerIndex(trial) === trial.length - 1;
}

function scorePlay(state, card, levelId) {
    const hand = state.hands[state.turn];
    if (levelId === "beginner") return 0;
    if (state.trick.length === 0) {
        if (card.kind === "fool") return -50;
        const counts = {};
        for (const c of hand) {
            const key = c.kind === "trump" ? "trump" : c.suit;
            counts[key] = (counts[key] || 0) + 1;
        }
        const key = card.kind === "trump" ? "trump" : card.suit;
        let score = (counts[key] || 0) * 2 - (card.kind === "trump" ? card.trump * 0.1 : card.rank * 0.4);
        if (card.kind === "trump") score -= 6;
        return score;
    }
    const ledSuit = state.trick.find((e) => e.card.kind !== "fool")?.card.suit || null;
    const trial = [...state.trick, { player: state.turn, card }];
    const pointsAtStake = trial.reduce((sum, e) => sum + (e.card.kind === "fool" ? 0 : cardPoints(e.card)), 0);
    const wins = wouldWinTrial(state, card);
    if (levelId === "easy") {
        if (card.kind === "fool") return -80;
        const following = ledSuit && card.suit === ledSuit;
        return following ? -card.rank : -100 - card.rank;
    }
    let score = 0;
    if (card.kind === "fool") {
        score = -40;
        if (trial.length === state.players) score -= cardPoints(card);
        return score;
    }
    if (wins) {
        score += pointsAtStake * 10 + cardPoints(card) * 3;
        if (card.kind === "trump") score -= 4 + card.trump * 0.15;
        else score -= card.rank * 0.2;
    } else {
        score -= cardPoints(card) * 14;
        if (card.kind === "trump") score -= 25;
        else if (ledSuit && card.suit === ledSuit) score -= card.rank * 0.4;
        else score += (card.rank || 0) * 0.1;
    }
    if (trial.length === state.players && !wins) score -= cardPoints(card) * 8;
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
    const effectiveLevel = difficultyId === "beginner" ? { ...level, blunder: 1 } : level;
    return chooseScoredMove(scored, effectiveLevel, rng);
}