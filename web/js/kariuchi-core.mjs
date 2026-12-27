// Kariuchi core (DOM-independent):
// Ancient Japanese 4-stick race game (カリウチ / 雙六系古代盤戯).
// 5x5 perimeter track = 16 squares indexed 0..15 counter-clockwise.
// Opposite entry corners 0 (P1) and 8 (P2) are safe; corners 4 and 12 grant an extra roll.

import { difficultyById, chooseScoredMove } from "./medieval-util.mjs";

export const KARIUCHI_VARIANTS = Object.freeze([
    Object.freeze({ id: "standard", label: "標準（4駒）", pieces: 4 }),
    Object.freeze({ id: "quick", label: "速戦（3駒）", pieces: 3 })
]);

export const TRACK_LENGTH = 16;
export const ENTRY_OFFSET = Object.freeze({ 1: 0, 2: 8 });
export const SAFE_SQUARES = Object.freeze([0, 8]);
export const BONUS_SQUARES = Object.freeze([4, 12]);

function variantById(id) {
    const found = KARIUCHI_VARIANTS.find((v) => v.id === id);
    if (!found) throw new RangeError("Unknown Kariuchi variant: " + id);
    return found;
}

export function boardSquare(player, step) {
    if (step < 0 || step >= TRACK_LENGTH) return null;
    return (ENTRY_OFFSET[player] + step) % TRACK_LENGTH;
}

export function scoreKariSticks(sticks) {
    const white = sticks.reduce((s, v) => s + (v ? 1 : 0), 0);
    if (white === 0) return { sticks: sticks.slice(), white: 0, value: 5, name: "盧（ろ・5歩）", extraOnRoll: true };
    if (white === 4) return { sticks: sticks.slice(), white: 4, value: 4, name: "白（はく・4歩）", extraOnRoll: true };
    return { sticks: sticks.slice(), white, value: white, name: white + "歩", extraOnRoll: false };
}

export function rollKariSticks(rng) {
    const sticks = [0, 0, 0, 0].map(() => (rng() < 0.5 ? 1 : 0));
    return scoreKariSticks(sticks);
}

export function createGame(variantId) {
    const variant = variantById(variantId || "standard");
    return {
        variant,
        pieces: {
            1: new Array(variant.pieces).fill(-1),
            2: new Array(variant.pieces).fill(-1)
        },
        turn: 1,
        roll: null,
        winner: 0,
        lastEvent: "",
        plies: 0
    };
}

function cloneState(state) {
    return {
        variant: state.variant,
        pieces: {
            1: state.pieces[1].slice(),
            2: state.pieces[2].slice()
        },
        turn: state.turn,
        roll: state.roll ? { ...state.roll, sticks: state.roll.sticks.slice() } : null,
        winner: state.winner,
        lastEvent: state.lastEvent || "",
        plies: state.plies || 0
    };
}

export function countsFor(state, player) {
    const arr = state.pieces[player];
    return {
        waiting: arr.filter((s) => s === -1).length,
        onBoard: arr.filter((s) => s >= 0 && s < TRACK_LENGTH).length,
        home: arr.filter((s) => s === TRACK_LENGTH).length
    };
}

export function legalMoves(state) {
    if (state.winner || !state.roll) return [];
    const player = state.turn;
    const opp = 3 - player;
    const stepVal = state.roll.value;
    const moves = [];
    for (let idx = 0; idx < state.pieces[player].length; idx += 1) {
        const fromStep = state.pieces[player][idx];
        if (fromStep >= TRACK_LENGTH) continue;
        const toStep = Math.min(TRACK_LENGTH, fromStep + stepVal);
        const toSquare = toStep < TRACK_LENGTH ? boardSquare(player, toStep) : null;
        const captures = [];
        if (toSquare !== null && !SAFE_SQUARES.includes(toSquare)) {
            for (let oi = 0; oi < state.pieces[opp].length; oi += 1) {
                const oSq = boardSquare(opp, state.pieces[opp][oi]);
                if (oSq === toSquare) captures.push(oi);
            }
        }
        const isBonus = toSquare !== null && BONUS_SQUARES.includes(toSquare);
        const isFinish = toStep === TRACK_LENGTH;
        const extraTurn = Boolean(state.roll.extraOnRoll || isBonus || captures.length > 0);
        moves.push({
            pieceIdx: idx,
            fromStep,
            toStep,
            toSquare,
            captures,
            isBonus,
            isFinish,
            extraTurn
        });
    }
    return moves;
}

export function applyMove(state, move) {
    if (state.winner) throw new Error("Game is already over");
    const moves = legalMoves(state);
    const chosen = typeof move === "number"
        ? moves.find((m) => m.pieceIdx === move)
        : moves.find((m) => m.pieceIdx === move.pieceIdx);
    if (!chosen) throw new RangeError("Illegal Kariuchi move");

    const next = cloneState(state);
    const player = next.turn;
    const opp = 3 - player;
    next.pieces[player][chosen.pieceIdx] = chosen.toStep;
    for (const oi of chosen.captures) {
        next.pieces[opp][oi] = -1;
    }
    next.plies += 1;

    const notes = [];
    if (chosen.isFinish) notes.push("上がり！");
    if (chosen.captures.length > 0) notes.push("相手の駒を" + chosen.captures.length + "個取って振り出しへ！");
    if (chosen.isBonus) notes.push("朱印角でもう1回！");
    else if (state.roll && state.roll.extraOnRoll && chosen.captures.length === 0) notes.push(state.roll.name + "でもう1回！");
    next.lastEvent = notes.join(" ");

    const allHome = next.pieces[player].every((s) => s === TRACK_LENGTH);
    if (allHome) {
        next.winner = player;
        next.roll = null;
        return next;
    }
    next.roll = null;
    if (!chosen.extraTurn) {
        next.turn = opp;
    }
    return next;
}

function scoreMove(state, move) {
    let score = move.toStep * 3;
    if (move.isFinish) score += 90;
    if (move.captures.length > 0) score += 65 + move.captures.length * 20;
    if (move.isBonus) score += 30;
    if (move.toSquare !== null && SAFE_SQUARES.includes(move.toSquare)) score += 15;
    if (move.fromStep === -1) score += 12;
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
