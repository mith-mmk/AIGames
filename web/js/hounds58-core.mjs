// 58 Holes (Hounds and Jackals) core (DOM-independent):
// Ancient Egyptian/Near Eastern race game. Each side has 29 private holes
// (0..28) plus the shared Goal Hole (29, the 30th hole). Four flat throwing
// sticks give 1..5 (all dark = 5). Ladders jump forward, traps slide back,
// and marked holes grant an extra roll.

import { difficultyById, chooseScoredMove } from "./medieval-util.mjs";

export const HOUNDS_VARIANTS = Object.freeze([
    Object.freeze({ id: "egypt", label: "標準（5駒）", pegs: 5 }),
    Object.freeze({ id: "quick", label: "速戦（3駒）", pegs: 3 })
]);

export const GOAL_HOLE = 29;
export const LADDERS = Object.freeze({ 5: 19, 7: 9 });
export const TRAPS = Object.freeze({ 15: 10, 25: 17 });
export const EXTRA_HOLES = Object.freeze([14, 19, 24]);
const EXTRA_SET = new Set(EXTRA_HOLES);

function variantById(id) {
    const found = HOUNDS_VARIANTS.find((v) => v.id === id);
    if (!found) throw new RangeError("Unknown 58 Holes variant: " + id);
    return found;
}

export function rollSticks(state, rng) {
    if (state.winner || state.roll !== null) throw new Error("Cannot roll sticks now");
    const next = cloneState(state);
    const sticks = [0, 0, 0, 0].map(() => (rng() < 0.5 ? 1 : 0));
    const white = sticks[0] + sticks[1] + sticks[2] + sticks[3];
    next.sticks = sticks;
    next.roll = white === 0 ? 5 : white;
    next.extraTurn = false;
    next.lastEvents = [];
    return next;
}

export function createGame(variantId) {
    const variant = variantById(variantId || "egypt");
    return {
        variant,
        pegs: [
            new Array(variant.pegs).fill(-1),
            new Array(variant.pegs).fill(-1)
        ],
        turn: 1,
        roll: null,
        sticks: null,
        extraTurn: false,
        lastEvents: [],
        winner: 0,
        plies: 0
    };
}

function cloneState(state) {
    return {
        variant: state.variant,
        pegs: [state.pegs[0].slice(), state.pegs[1].slice()],
        turn: state.turn,
        roll: state.roll,
        sticks: state.sticks ? state.sticks.slice() : null,
        extraTurn: state.extraTurn,
        lastEvents: state.lastEvents ? state.lastEvents.slice() : [],
        winner: state.winner,
        plies: state.plies || 0
    };
}

function resolveDestination(rawTo) {
    let finalTo = rawTo;
    let ladder = false;
    let trap = false;
    if (Object.prototype.hasOwnProperty.call(LADDERS, rawTo)) {
        finalTo = LADDERS[rawTo];
        ladder = true;
    } else if (Object.prototype.hasOwnProperty.call(TRAPS, rawTo)) {
        finalTo = TRAPS[rawTo];
        trap = true;
    }
    return { finalTo, ladder, trap, extra: EXTRA_SET.has(finalTo) };
}

export function legalMoves(state) {
    if (state.winner || state.roll === null) return [];
    const player = state.turn;
    const list = state.pegs[player - 1];
    const moves = [];
    const seenFrom = new Set();
    for (let i = 0; i < list.length; i += 1) {
        const from = list[i];
        if (from === GOAL_HOLE || seenFrom.has(from)) continue;
        const rawTo = from + state.roll;
        if (rawTo > GOAL_HOLE) continue;
        const { finalTo, ladder, trap, extra } = rawTo === GOAL_HOLE
            ? { finalTo: GOAL_HOLE, ladder: false, trap: false, extra: false }
            : resolveDestination(rawTo);
        if (finalTo < GOAL_HOLE && list.includes(finalTo)) continue;
        seenFrom.add(from);
        moves.push({
            pegIndex: i,
            from,
            rawTo,
            to: finalTo,
            ladder,
            trap,
            extra,
            goal: finalTo === GOAL_HOLE
        });
    }
    return moves;
}

export function applyMove(state, move) {
    if (state.winner || state.roll === null) throw new Error("Cannot move without a roll");
    const next = cloneState(state);
    const player = next.turn;
    const list = next.pegs[player - 1];
    const idx = move.pegIndex;
    if (!Number.isInteger(idx) || idx < 0 || idx >= list.length || list[idx] !== move.from) {
        throw new RangeError("Invalid peg index for 58 Holes move");
    }
    const events = [];
    list[idx] = move.to;
    if (move.ladder) events.push("ladder");
    if (move.trap) events.push("trap");
    if (move.goal) events.push("goal");
    if (move.extra) events.push("extra");
    next.lastEvents = events;
    next.roll = null;
    next.plies += 1;
    if (list.every((pos) => pos === GOAL_HOLE)) {
        next.winner = player;
        next.extraTurn = false;
    } else if (move.extra) {
        next.extraTurn = true;
    } else {
        next.extraTurn = false;
        next.turn = 3 - player;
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
    const list = state.pegs[player - 1];
    let tray = 0;
    let board = 0;
    let home = 0;
    for (const pos of list) {
        if (pos === -1) tray += 1;
        else if (pos === GOAL_HOLE) home += 1;
        else board += 1;
    }
    return { tray, board, home };
}

function scoreMove(state, move) {
    const after = applyMove(state, move);
    if (after.winner === state.turn) return 100000;
    let score = (move.to - move.from) * 4;
    if (move.goal) score += 90;
    if (move.ladder) score += 80;
    if (move.extra) score += 52;
    if (move.trap) score -= 75;
    if (move.from === -1) score += 20;
    return score;
}

export function chooseAiMove(state, difficultyId, rng) {
    const level = difficultyById(difficultyId);
    const moves = legalMoves(state);
    if (moves.length === 0) return null;
    if (difficultyId === "beginner") return moves[Math.floor(rng() * moves.length)];
    const scored = moves.map((move) => ({ move, score: scoreMove(state, move) }));
    return chooseScoredMove(scored, level, rng);
}
