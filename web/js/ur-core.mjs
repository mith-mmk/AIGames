// Royal Game of Ur core (DOM-independent): Finkel reconstruction on the
// 20-square Sumerian board. Each side races 7 (or 5) stones along 14 squares
// (0..3 private start, 4..11 shared central warzone, 12..13 private finish,
// 14 = borne off). Rosettes at 3, 7, 13 grant an extra turn; central rosette
// 7 is safe from capture. Four binary tetrahedral dice roll 0..4.

import { difficultyById, chooseScoredMove } from "./medieval-util.mjs";

export const UR_VARIANTS = Object.freeze([
    Object.freeze({ id: "finkel", label: "フィンケル標準（7駒）", stones: 7 }),
    Object.freeze({ id: "quick", label: "速戦（5駒）", stones: 5 })
]);

export const TRACK_LENGTH = 14;
export const SHARED_START = 4;
export const SHARED_END = 11;
export const SAFE_ROSETTE = 7;
export const ROSETTES = Object.freeze([3, 7, 13]);
const ROSETTE_SET = new Set(ROSETTES);

function variantById(id) {
    const found = UR_VARIANTS.find((v) => v.id === id);
    if (!found) throw new RangeError("Unknown Ur variant: " + id);
    return found;
}

export function isRosette(step) {
    return ROSETTE_SET.has(step);
}

export function isShared(step) {
    return step >= SHARED_START && step <= SHARED_END;
}

export function createGame(variantId) {
    const variant = variantById(variantId || "finkel");
    return {
        variant,
        // Positions per stone: -1 = start tray, 0..13 = on board, 14 = borne off
        stones: [
            new Array(variant.stones).fill(-1),
            new Array(variant.stones).fill(-1)
        ],
        turn: 1,
        roll: null,
        dice: null,
        extraTurn: false,
        lastEvents: [],
        winner: 0,
        plies: 0
    };
}

function cloneState(state) {
    return {
        variant: state.variant,
        stones: [state.stones[0].slice(), state.stones[1].slice()],
        turn: state.turn,
        roll: state.roll,
        dice: state.dice ? state.dice.slice() : null,
        extraTurn: state.extraTurn,
        lastEvents: state.lastEvents ? state.lastEvents.slice() : [],
        winner: state.winner,
        plies: state.plies || 0
    };
}

export function rollTetraDice(state, rng) {
    if (state.winner || state.roll !== null) throw new Error("Cannot roll dice now");
    const next = cloneState(state);
    const dice = [0, 0, 0, 0].map(() => (rng() < 0.5 ? 0 : 1));
    next.dice = dice;
    next.roll = dice[0] + dice[1] + dice[2] + dice[3];
    next.extraTurn = false;
    next.lastEvents = [];
    return next;
}

export function stoneAt(state, player, step) {
    const list = state.stones[player - 1];
    for (let i = 0; i < list.length; i += 1) {
        if (list[i] === step) return i;
    }
    return -1;
}

export function legalMoves(state) {
    if (state.winner || state.roll === null || state.roll === 0) return [];
    const player = state.turn;
    const opp = 3 - player;
    const list = state.stones[player - 1];
    const moves = [];
    const seenFrom = new Set();
    for (let i = 0; i < list.length; i += 1) {
        const from = list[i];
        if (from === TRACK_LENGTH) continue;
        if (seenFrom.has(from)) continue;
        const to = from + state.roll;
        if (to > TRACK_LENGTH) continue;
        if (to < TRACK_LENGTH) {
            if (stoneAt(state, player, to) !== -1) continue;
            if (isShared(to) && to === SAFE_ROSETTE && stoneAt(state, opp, to) !== -1) continue;
        }
        seenFrom.add(from);
        const capture = to < TRACK_LENGTH && isShared(to) && to !== SAFE_ROSETTE && stoneAt(state, opp, to) !== -1;
        moves.push({
            stoneIndex: i,
            from,
            to,
            capture,
            rosette: to < TRACK_LENGTH && isRosette(to),
            bearOff: to === TRACK_LENGTH
        });
    }
    return moves;
}

export function applyMove(state, move) {
    if (state.winner || state.roll === null) throw new Error("Cannot move without a roll");
    const next = cloneState(state);
    const player = next.turn;
    const opp = 3 - player;
    const list = next.stones[player - 1];
    const idx = move.stoneIndex;
    if (!Number.isInteger(idx) || idx < 0 || idx >= list.length || list[idx] !== move.from) {
        throw new RangeError("Invalid stone index for Ur move");
    }
    const events = [];
    list[idx] = move.to;
    if (move.to < TRACK_LENGTH && isShared(move.to) && move.to !== SAFE_ROSETTE) {
        const victim = stoneAt(next, opp, move.to);
        if (victim !== -1) {
            next.stones[opp - 1][victim] = -1;
            events.push("capture");
        }
    }
    if (move.to === TRACK_LENGTH) {
        events.push("bearOff");
    }
    const bonus = move.to < TRACK_LENGTH && isRosette(move.to);
    if (bonus) events.push("rosette");
    next.lastEvents = events;
    next.roll = null;
    next.plies += 1;
    if (list.every((pos) => pos === TRACK_LENGTH)) {
        next.winner = player;
        next.extraTurn = false;
    } else if (bonus) {
        next.extraTurn = true;
    } else {
        next.extraTurn = false;
        next.turn = opp;
    }
    return next;
}

export function passTurn(state) {
    if (state.winner || state.roll === null) throw new Error("Cannot pass now");
    const next = cloneState(state);
    next.roll = null;
    next.extraTurn = false;
    next.lastEvents = ["pass"];
    next.turn = 3 - next.turn;
    next.plies += 1;
    return next;
}

export function countsFor(state, player) {
    const list = state.stones[player - 1];
    let tray = 0;
    let board = 0;
    let home = 0;
    for (const pos of list) {
        if (pos === -1) tray += 1;
        else if (pos === TRACK_LENGTH) home += 1;
        else board += 1;
    }
    return { tray, board, home };
}

function dangerAt(state, opp, step) {
    if (!isShared(step) || step === SAFE_ROSETTE) return 0;
    let threat = 0;
    const oppStones = state.stones[opp - 1];
    const probs = [0, 4 / 16, 6 / 16, 4 / 16, 1 / 16];
    for (const pos of oppStones) {
        const diff = step - pos;
        if (diff >= 1 && diff <= 4) threat += probs[diff];
    }
    return threat;
}

function scoreMove(state, move) {
    const player = state.turn;
    const opp = 3 - player;
    const after = applyMove(state, move);
    let score = 0;
    if (after.winner === player) return 100000;
    if (move.bearOff) score += 90;
    if (move.capture) score += 60 + move.to * 4;
    if (move.rosette) score += move.to === SAFE_ROSETTE ? 80 : 52;
    if (move.from === -1) score += 16;
    score += (move.to - move.from) * 3;
    if (move.to === 12) score += 18;
    // Penalize moving off the safe central rosette unnecessarily
    if (move.from === SAFE_ROSETTE && !move.bearOff && !move.rosette && !move.capture) {
        score -= 22;
    }
    const beforeDanger = dangerAt(state, opp, move.from);
    const afterDanger = dangerAt(after, opp, move.to);
    score += (beforeDanger - afterDanger) * 42;
    return score;
}

export function chooseAiMove(state, difficultyId, rng) {
    const level = difficultyById(difficultyId);
    const moves = legalMoves(state);
    if (moves.length === 0) return null;
    if (difficultyId === "beginner") {
        return moves[Math.floor(rng() * moves.length)];
    }
    const scored = moves.map((move) => ({ move, score: scoreMove(state, move) }));
    return chooseScoredMove(scored, level, rng);
}
