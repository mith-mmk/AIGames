// Patolli core (DOM-independent):
// Ancient Aztec cross-shaped race game played with 5 marked beans.
// Track: 52 squares indexed 0..51 counter-clockwise around the 4 arms + 2x2 hub.

import { difficultyById, chooseScoredMove } from "./medieval-util.mjs";

export const PATOLLI_VARIANTS = Object.freeze([
    Object.freeze({ id: "standard", label: "標準（4駒）", pieces: 4 }),
    Object.freeze({ id: "quick", label: "速戦（3駒）", pieces: 3 })
]);

export const TRACK_LENGTH = 52;
export const ENTRY_OFFSET = Object.freeze({ 1: 0, 2: 26 });
export const CENTER_SAFE = Object.freeze([12, 25, 38, 51]);
export const BONUS_TRIANGLES = Object.freeze([4, 7, 17, 20, 30, 33, 43, 46]);

function variantById(id) {
    const found = PATOLLI_VARIANTS.find((v) => v.id === id);
    if (!found) throw new RangeError("Unknown Patolli variant: " + id);
    return found;
}

export function boardSquare(player, step) {
    if (step < 0 || step >= TRACK_LENGTH) return null;
    return (ENTRY_OFFSET[player] + step) % TRACK_LENGTH;
}

export function scorePatolliBeans(beans) {
    const dots = beans.reduce((s, v) => s + (v ? 1 : 0), 0);
    if (dots === 0) return { beans: beans.slice(), dots: 0, value: 0, name: "0歩（パス）" };
    if (dots === 5) return { beans: beans.slice(), dots: 5, value: 10, name: "10歩（大当たり！）" };
    return { beans: beans.slice(), dots, value: dots, name: dots + "歩" };
}

export function rollPatolliBeans(rng) {
    const beans = [0, 0, 0, 0, 0].map(() => (rng() < 0.5 ? 1 : 0));
    return scorePatolliBeans(beans);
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
        roll: state.roll ? { ...state.roll, beans: state.roll.beans.slice() } : null,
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
    if (state.winner || !state.roll || state.roll.value === 0) return [];
    const player = state.turn;
    const opp = 3 - player;
    const stepVal = state.roll.value;
    const ownOccupied = new Set(
        state.pieces[player]
            .filter((s) => s >= 0 && s < TRACK_LENGTH)
            .map((s) => boardSquare(player, s))
    );
    const moves = [];
    for (let idx = 0; idx < state.pieces[player].length; idx += 1) {
        const fromStep = state.pieces[player][idx];
        if (fromStep >= TRACK_LENGTH) continue;
        const toStep = Math.min(TRACK_LENGTH, fromStep + stepVal);
        const toSquare = toStep < TRACK_LENGTH ? boardSquare(player, toStep) : null;
        if (toSquare !== null && ownOccupied.has(toSquare)) continue;

        let capturedIdx = null;
        if (toSquare !== null) {
            const oppIdx = state.pieces[opp].findIndex((s) => boardSquare(opp, s) === toSquare);
            if (oppIdx !== -1) {
                if (CENTER_SAFE.includes(toSquare)) continue; // Central hub is a safe sanctuary
                capturedIdx = oppIdx;
            }
        }
        const isBonus = toSquare !== null && BONUS_TRIANGLES.includes(toSquare);
        const isFinish = toStep === TRACK_LENGTH;
        const extraTurn = isBonus;
        moves.push({
            pieceIdx: idx,
            fromStep,
            toStep,
            toSquare,
            capturedIdx,
            isBonus,
            isFinish,
            extraTurn
        });
    }
    return moves;
}

export function passTurn(state) {
    if (state.winner) throw new Error("Game is already over");
    const next = cloneState(state);
    next.roll = null;
    next.turn = 3 - next.turn;
    next.lastEvent = "移動できずパス";
    next.plies += 1;
    return next;
}

export function applyMove(state, move) {
    if (state.winner) throw new Error("Game is already over");
    const moves = legalMoves(state);
    const chosen = typeof move === "number"
        ? moves.find((m) => m.pieceIdx === move)
        : moves.find((m) => m.pieceIdx === move.pieceIdx);
    if (!chosen) throw new RangeError("Illegal Patolli move");

    const next = cloneState(state);
    const player = next.turn;
    const opp = 3 - player;
    next.pieces[player][chosen.pieceIdx] = chosen.toStep;
    if (chosen.capturedIdx !== null) {
        next.pieces[opp][chosen.capturedIdx] = -1;
    }
    next.plies += 1;

    const notes = [];
    if (chosen.isFinish) notes.push("ゴール！");
    if (chosen.capturedIdx !== null) notes.push("相手の駒を捕獲して振り出しへ！");
    if (chosen.isBonus) notes.push("赤い三角マスでもう1回！");
    next.lastEvent = notes.join(" ");

    if (next.pieces[player].every((s) => s === TRACK_LENGTH)) {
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
    let score = move.toStep * 1.5;
    if (move.isFinish) score += 100;
    if (move.capturedIdx !== null) score += 70;
    if (move.isBonus) score += 35;
    if (move.toSquare !== null && CENTER_SAFE.includes(move.toSquare)) score += 20;
    if (move.fromStep === -1) score += 18;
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
