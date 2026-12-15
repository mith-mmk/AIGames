// Hazard core (DOM-independent): the medieval two-dice banking game.
// Traditional form (Crockford's): the caster names a main (5-9), then throws
// for a "nick" (win) or "throw out" (lose), otherwise throwing for a chance.
// Simplified form: 5/9 win at once, 2/3/12 lose, otherwise repeat the point.

import { difficultyById } from "./medieval-util.mjs";

export const HAZARD_VARIANTS = Object.freeze([
    Object.freeze({ id: "traditional", label: "伝統ハザード（メイン制）", traditional: true }),
    Object.freeze({ id: "quick", label: "簡易ハザード（即決式）", traditional: false })
]);

const START_BALANCE = 100;
const MAIN_RANKING = [7, 5, 9, 6, 8];

function variantById(id) {
    const found = HAZARD_VARIANTS.find((v) => v.id === id);
    if (!found) throw new RangeError("Unknown Hazard variant: " + id);
    return found;
}

export function createGame(variantId) {
    const variant = variantById(variantId || "traditional");
    return {
        variant,
        balances: { player: START_BALANCE, com: START_BALANCE },
        caster: "player",
        consecutiveLosses: 0,
        phase: "bet",
        stake: 0,
        main: null,
        chance: null,
        point: null,
        lastThrow: null,
        lastOutcome: null,
        winner: 0,
        round: 1
    };
}

function cloneState(state) {
    return {
        variant: state.variant,
        balances: { ...state.balances },
        caster: state.caster,
        consecutiveLosses: state.consecutiveLosses,
        phase: state.phase,
        stake: state.stake,
        main: state.main,
        chance: state.chance,
        point: state.point,
        lastThrow: state.lastThrow ? [...state.lastThrow] : null,
        lastOutcome: state.lastOutcome,
        winner: state.winner,
        round: state.round
    };
}

function bankOf(state) {
    return state.caster === "player" ? "com" : "player";
}

export function placeStake(state, amount) {
    if (state.phase !== "bet" || state.winner) throw new Error("Cannot stake now");
    const next = cloneState(state);
    const bank = bankOf(next);
    const cap = Math.max(0, Math.min(next.balances[next.caster], next.balances[bank]));
    next.stake = Math.max(0, Math.min(amount, cap));
    if (next.stake <= 0) throw new RangeError("Stake must leave both sides able to cover");
    next.phase = next.variant.traditional ? "mainChoice" : "rolling";
    return next;
}

export function chooseMain(state, main) {
    if (!state.variant.traditional) throw new Error("Main choice only applies to traditional hazard");
    if (state.phase !== "mainChoice") throw new Error("Cannot choose a main now");
    if (!Number.isInteger(main) || main < 5 || main > 9) {
        throw new RangeError("Main must be an integer from 5 to 9");
    }
    const next = cloneState(state);
    next.main = main;
    next.phase = "rolling";
    return next;
}

function settle(next, casterWon) {
    const bank = bankOf(next);
    if (casterWon) {
        next.balances[next.caster] += next.stake;
        next.balances[bank] -= next.stake;
        next.consecutiveLosses = 0;
        next.lastOutcome = "win";
    } else {
        next.balances[next.caster] -= next.stake;
        next.balances[bank] += next.stake;
        next.consecutiveLosses += 1;
        next.lastOutcome = "lose";
    }
    if (next.balances.player <= 0) next.winner = "com";
    else if (next.balances.com <= 0) next.winner = "player";
    if (!next.winner && next.consecutiveLosses >= 3) {
        next.caster = bank;
        next.consecutiveLosses = 0;
    }
    next.phase = next.winner ? "done" : "bet";
    next.stake = 0;
    next.main = null;
    next.chance = null;
    next.point = null;
    next.round += 1;
}

export function applyThrow(state, rng) {
    if (state.phase !== "rolling" || state.winner) throw new Error("Cannot throw now");
    const next = cloneState(state);
    const d1 = 1 + Math.floor(rng() * 6);
    const d2 = 1 + Math.floor(rng() * 6);
    const total = d1 + d2;
    next.lastThrow = [d1, d2];
    if (next.variant.traditional) {
        if (next.chance === null) {
            if (total === next.main) {
                settle(next, true);
            } else if (total === 2 || total === 3) {
                settle(next, false);
            } else if (total === 11 || total === 12) {
                const table = {
                    5: [false, false], 9: [false, false],
                    6: [false, true], 8: [false, true],
                    7: [true, false]
                };
                settle(next, table[next.main][total === 11 ? 0 : 1]);
            } else {
                next.chance = total;
                next.lastOutcome = "chance";
            }
        } else if (total === next.chance) {
            settle(next, true);
        } else if (total === next.main) {
            settle(next, false);
        } else {
            next.lastOutcome = "continue";
        }
    } else {
        if (next.point === null) {
            if (total === 5 || total === 9) settle(next, true);
            else if (total === 2 || total === 3 || total === 12) settle(next, false);
            else {
                next.point = total;
                next.lastOutcome = "point";
            }
        } else if (total === next.point) {
            settle(next, true);
        } else if (total === 5 || total === 9) {
            settle(next, false);
        } else {
            next.lastOutcome = "continue";
        }
    }
    return next;
}

export function comDecide(state, difficultyId, rng) {
    const level = difficultyById(difficultyId);
    const bank = bankOf(state);
    const cap = Math.max(0, Math.min(state.balances[state.caster], state.balances[bank]));
    let main = null;
    if (state.variant.traditional) {
        const spread = difficultyId === "beginner" ? 5
            : difficultyId === "easy" ? 4
            : difficultyId === "medium" ? 3 : 1;
        const rank = Math.min(spread - 1, Math.floor(rng() * spread));
        if (difficultyId === "hell") main = MAIN_RANKING[0]; // 7 has the highest win probability (49.29%)
        else if (difficultyId === "hard") main = MAIN_RANKING[Math.floor(rng() * 3)]; // 7, 5, or 9
        else main = MAIN_RANKING[rank];
    }
    const goodMain = main === 7 || main === 5 || main === 9;
    let wanted;
    if (difficultyId === "beginner") wanted = 5 + Math.floor(rng() * 21);
    else if (difficultyId === "easy") wanted = 10 + Math.floor(rng() * 11);
    else if (difficultyId === "medium") wanted = goodMain ? 25 : 10 + Math.floor(rng() * 11);
    else wanted = main === 7 ? 35 : goodMain ? 25 : 15;
    const stake = Math.max(1, Math.min(wanted, cap));
    void level;
    return { stake, main };
}