// Gluck core (DOM-independent): a three-dice duel in the medieval German
// tradition (reconstruction). Both sides ante, roll three dice, compare
// announcements (triple sixes > triple > straight > pair > high dice),
// and the winner takes the pot. Variant "reroll" lets each side pay an
// extra ante to reroll exactly one die once.

import { createRng, difficultyById } from "./medieval-util.mjs";

export const GLUCK_VARIANTS = Object.freeze([
    Object.freeze({ id: "reroll", label: "振り直しあり（標準）", reroll: true }),
    Object.freeze({ id: "noroll", label: "振り直しなし", reroll: false })
]);

const START_STACK = 100;

function variantById(id) {
    const found = GLUCK_VARIANTS.find((v) => v.id === id);
    if (!found) throw new RangeError("Unknown Gluck variant: " + id);
    return found;
}

export function createGame(variantId) {
    const variant = variantById(variantId || "reroll");
    return {
        variant,
        stacks: { player: START_STACK, com: START_STACK },
        pot: 0,
        paid: { player: 0, com: 0 },
        ante: 0,
        dice: { player: null, com: null },
        lastReroll: { player: null, com: null },
        phase: "bet",
        winner: 0,
        round: 1,
        lastResult: null
    };
}

function cloneState(state) {
    return {
        variant: state.variant,
        stacks: { ...state.stacks },
        pot: state.pot,
        paid: { ...state.paid },
        ante: state.ante,
        dice: {
            player: state.dice.player ? [...state.dice.player] : null,
            com: state.dice.com ? [...state.dice.com] : null
        },
        lastReroll: state.lastReroll ? { ...state.lastReroll } : { player: null, com: null },
        phase: state.phase,
        winner: state.winner,
        round: state.round,
        lastResult: state.lastResult
    };
}

export function evaluateHand(dice) {
    const sorted = [...dice].sort((a, b) => a - b);
    const [a, b, c] = sorted;
    if (a === 6 && b === 6 && c === 6) return { category: 5, tie: [6, 6, 6], label: "グラック（6のトリプル）" };
    if (a === b && b === c) return { category: 4, tie: [a, a, a], label: "トリプル" };
    if (b === a + 1 && c === b + 1) return { category: 3, tie: [c, b, a], label: "ストレート" };
    if (a === b) return { category: 2, tie: [a, a, c], label: "ペア" };
    if (b === c) return { category: 2, tie: [c, c, a], label: "ペア" };
    return { category: 1, tie: [c, b, a], label: "ハイカード" };
}

export function handScore(dice) {
    const hand = evaluateHand(dice);
    return hand.category * 10000 + hand.tie[0] * 100 + hand.tie[1] * 10 + hand.tie[2];
}

export function compareHands(playerDice, comDice) {
    const left = evaluateHand(playerDice);
    const right = evaluateHand(comDice);
    if (left.category !== right.category) return left.category - right.category;
    for (let i = 0; i < 3; i += 1) {
        if (left.tie[i] !== right.tie[i]) return left.tie[i] - right.tie[i];
    }
    return 0;
}

function rollDie(rng) {
    return 1 + Math.floor(rng() * 6);
}

export function startRound(state, ante) {
    if (state.phase !== "bet" || state.winner) throw new Error("Cannot start a round now");
    const capped = Math.min(ante, state.stacks.player, state.stacks.com);
    if (!Number.isInteger(capped) || capped < 1) {
        throw new RangeError("Ante must be a positive amount both sides can cover");
    }
    const next = cloneState(state);
    next.ante = capped;
    next.stacks.player -= capped;
    next.stacks.com -= capped;
    next.paid = { player: capped, com: capped };
    next.pot = capped * 2;
    next.lastReroll = { player: null, com: null };
    next.phase = "rolling";
    return next;
}

export function rollAll(state, rng) {
    if (state.phase !== "rolling") throw new Error("Cannot roll now");
    const next = cloneState(state);
    next.dice.player = [rollDie(rng), rollDie(rng), rollDie(rng)];
    next.dice.com = [rollDie(rng), rollDie(rng), rollDie(rng)];
    next.phase = next.variant.reroll ? "rerollPlayer" : "showdown";
    return next;
}

export function canAffordReroll(state, side) {
    return state.stacks[side] >= state.ante && state.ante > 0;
}

function applyRerollTo(next, side, dieIndex, rng) {
    next.stacks[side] -= next.ante;
    next.paid[side] += next.ante;
    next.pot += next.ante;
    next.dice[side][dieIndex] = rollDie(rng);
    next.lastReroll[side] = dieIndex;
}

export function playerReroll(state, dieIndex, rng) {
    if (state.phase !== "rerollPlayer") throw new Error("Not the player's reroll decision");
    const next = cloneState(state);
    next.lastReroll.player = null;
    if (dieIndex !== null && dieIndex !== undefined) {
        if (!Number.isInteger(dieIndex) || dieIndex < 0 || dieIndex > 2) {
            throw new RangeError("Die index must be 0, 1, or 2");
        }
        if (!canAffordReroll(next, "player")) {
            throw new RangeError("Player cannot afford the extra stake");
        }
        applyRerollTo(next, "player", dieIndex, rng);
    }
    next.phase = "rerollCom";
    return next;
}

function rerollGain(dice, dieIndex) {
    const current = handScore(dice);
    let total = 0;
    for (let value = 1; value <= 6; value += 1) {
        const trial = [...dice];
        trial[dieIndex] = value;
        total += handScore(trial);
    }
    return total / 6 - current;
}

export function bestRerollIndex(dice) {
    let bestIndex = 0;
    let bestGain = -Infinity;
    for (let i = 0; i < 3; i += 1) {
        const gain = rerollGain(dice, i);
        if (gain > bestGain) {
            bestGain = gain;
            bestIndex = i;
        }
    }
    return { index: bestIndex, gain: bestGain };
}

export function comRerollDecision(state, difficultyId, rng) {
    if (state.phase !== "rerollCom") throw new Error("Not the COM reroll decision");
    const level = difficultyById(difficultyId);
    const next = cloneState(state);
    next.lastReroll.com = null;
    const affordable = canAffordReroll(next, "com");
    let chooseIndex = null;
    if (affordable) {
        const dice = next.dice.com;
        const playerDice = next.dice.player;
        const cmp = compareHands(dice, playerDice);
        if (difficultyId === "beginner") {
            if (rng() >= 0.6) chooseIndex = Math.floor(rng() * 3);
        } else if (cmp <= 0) {
            const standEv = cmp === 0 ? 0 : -next.paid.com;
            let bestIdx = 0;
            let bestEvGain = -Infinity;
            let bestCanImprove = false;
            for (let i = 0; i < 3; i += 1) {
                let ev = 0;
                let canImprove = false;
                for (let val = 1; val <= 6; val += 1) {
                    const trial = [...dice];
                    trial[i] = val;
                    const c = compareHands(trial, playerDice);
                    if (c > cmp) canImprove = true;
                    if (c > 0) ev += next.paid.player;
                    else if (c < 0) ev -= next.paid.com + next.ante;
                }
                const evGain = ev / 6 - standEv;
                if (evGain > bestEvGain || (evGain === bestEvGain && rerollGain(dice, i) > rerollGain(dice, bestIdx))) {
                    bestEvGain = evGain;
                    bestIdx = i;
                    bestCanImprove = canImprove;
                }
            }
            if (bestCanImprove) {
                if (difficultyId === "easy") {
                    if (bestEvGain > 0 && rng() < 0.7) chooseIndex = bestIdx;
                } else if (difficultyId === "medium") {
                    if (bestEvGain > -next.ante * 0.15 && rng() < 0.85) chooseIndex = bestIdx;
                } else {
                    if (bestEvGain > -next.ante * 0.55) chooseIndex = bestIdx;
                }
            }
        }
        void level;
    }
    if (chooseIndex !== null) applyRerollTo(next, "com", chooseIndex, rng);
    next.phase = "showdown";
    return next;
}

export function settleRound(state) {
    if (state.phase !== "showdown") throw new Error("Cannot settle now");
    const next = cloneState(state);
    const cmp = compareHands(next.dice.player, next.dice.com);
    if (cmp === 0) {
        next.stacks.player += next.paid.player;
        next.stacks.com += next.paid.com;
        next.lastResult = "tie";
    } else {
        const winnerSide = cmp > 0 ? "player" : "com";
        next.stacks[winnerSide] += next.pot;
        next.lastResult = winnerSide;
    }
    if (next.stacks.player <= 0) next.winner = "com";
    else if (next.stacks.com <= 0) next.winner = "player";
    next.pot = 0;
    next.paid = { player: 0, com: 0 };
    next.ante = 0;
    next.dice = { player: null, com: null };
    next.lastReroll = { player: null, com: null };
    next.phase = next.winner ? "done" : "bet";
    next.round += 1;
    return next;
}

export function makeRng(seed) {
    return createRng(seed);
}