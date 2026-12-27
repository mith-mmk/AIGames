// Mancala core (DOM-independent):
// Indices: 0..5 = Player 1 pits (left->right), 6 = Player 1 store,
//          7..12 = Player 2 pits (right->left in CCW view), 13 = Player 2 store.
// Variants: "kalah" (extra turn on own store, empty-pit opposite capture) and
// "oware" (West African chain 2/3 capture, no-starve rule, skip origin pit).

import { difficultyById, chooseScoredMove } from "./medieval-util.mjs";

export const MANCALA_VARIANTS = Object.freeze([
    Object.freeze({ id: "kalah", label: "カラハ標準（4粒）", seeds: 4, rules: "kalah" }),
    Object.freeze({ id: "oware", label: "オワリ（西アフリカ式・4粒）", seeds: 4, rules: "oware" })
]);

export const P1_STORE = 6;
export const P2_STORE = 13;

function variantById(id) {
    const found = MANCALA_VARIANTS.find((v) => v.id === id);
    if (!found) throw new RangeError("Unknown Mancala variant: " + id);
    return found;
}

export function pitsOf(player) {
    return player === 1 ? [0, 1, 2, 3, 4, 5] : [7, 8, 9, 10, 11, 12];
}

export function storeOf(player) {
    return player === 1 ? P1_STORE : P2_STORE;
}

export function createGame(variantId) {
    const variant = variantById(variantId || "kalah");
    const pits = new Array(14).fill(variant.seeds);
    pits[P1_STORE] = 0;
    pits[P2_STORE] = 0;
    return {
        variant,
        pits,
        turn: 1,
        extraTurn: false,
        lastMove: null,
        lastCapture: 0,
        lastSteps: [],
        lastCapturedPits: [],
        winner: 0,
        plies: 0
    };
}

function cloneState(state) {
    return {
        variant: state.variant,
        pits: state.pits.slice(),
        turn: state.turn,
        extraTurn: state.extraTurn,
        lastMove: state.lastMove,
        lastCapture: state.lastCapture || 0,
        lastSteps: Array.isArray(state.lastSteps) ? state.lastSteps.slice() : [],
        lastCapturedPits: Array.isArray(state.lastCapturedPits) ? state.lastCapturedPits.slice() : [],
        winner: state.winner,
        plies: state.plies || 0
    };
}

function isPlayerPit(player, idx) {
    return player === 1 ? (idx >= 0 && idx <= 5) : (idx >= 7 && idx <= 12);
}

function oppositePit(idx) {
    return 12 - idx;
}

function simulateOware(pits, player, pit) {
    const next = pits.slice();
    let seeds = next[pit];
    next[pit] = 0;
    const steps = [];
    let idx = pit;
    while (seeds > 0) {
        idx = (idx + 1) % 14;
        if (idx === P1_STORE || idx === P2_STORE || idx === pit) continue;
        next[idx] += 1;
        steps.push(idx);
        seeds -= 1;
    }
    const opp = 3 - player;
    const trial = next.slice();
    const capturedPits = [];
    let captured = 0;
    let cur = idx;
    while (isPlayerPit(opp, cur) && (trial[cur] === 2 || trial[cur] === 3)) {
        captured += trial[cur];
        trial[cur] = 0;
        capturedPits.push(cur);
        cur = (cur - 1 + 14) % 14;
        if (cur === P1_STORE || cur === P2_STORE) cur = (cur - 1 + 14) % 14;
    }
    const oppRemainingAfter = pitsOf(opp).reduce((s, p) => s + trial[p], 0);
    if (captured > 0 && oppRemainingAfter > 0) {
        trial[storeOf(player)] += captured;
        return { pits: trial, lastPit: idx, captured, steps, capturedPits };
    }
    return { pits: next, lastPit: idx, captured: 0, steps, capturedPits: [] };
}

function simulateKalah(pits, player, pit) {
    const next = pits.slice();
    const myStore = storeOf(player);
    const oppStore = storeOf(3 - player);
    let seeds = next[pit];
    next[pit] = 0;
    const steps = [];
    let idx = pit;
    while (seeds > 0) {
        idx = (idx + 1) % 14;
        if (idx === oppStore) continue;
        next[idx] += 1;
        steps.push(idx);
        seeds -= 1;
    }
    let captured = 0;
    const capturedPits = [];
    const extraTurn = idx === myStore;
    if (!extraTurn && isPlayerPit(player, idx) && next[idx] === 1) {
        const opp = oppositePit(idx);
        if (next[opp] > 0) {
            captured = next[opp] + 1;
            next[myStore] += captured;
            next[opp] = 0;
            next[idx] = 0;
            capturedPits.push(idx, opp);
        }
    }
    return { pits: next, lastPit: idx, captured, extraTurn, steps, capturedPits };
}

export function previewMove(state, pit) {
    if (state.winner || !isPlayerPit(state.turn, pit) || state.pits[pit] <= 0) return null;
    if (state.variant.rules === "kalah") {
        const res = simulateKalah(state.pits, state.turn, pit);
        return {
            from: pit,
            to: res.lastPit,
            captured: res.captured,
            extraTurn: res.extraTurn,
            steps: res.steps,
            capturedPits: res.capturedPits
        };
    }
    const res = simulateOware(state.pits, state.turn, pit);
    return {
        from: pit,
        to: res.lastPit,
        captured: res.captured,
        extraTurn: false,
        steps: res.steps,
        capturedPits: res.capturedPits
    };
}

export function legalMoves(state) {
    if (state.winner) return [];
    const player = state.turn;
    const opp = 3 - player;
    const myPits = pitsOf(player).filter((i) => state.pits[i] > 0);
    if (state.variant.rules === "kalah") return myPits;
    const oppEmpty = pitsOf(opp).every((i) => state.pits[i] === 0);
    if (!oppEmpty) return myPits;
    // Oware: must feed opponent if possible
    const feeding = myPits.filter((pit) => {
        const res = simulateOware(state.pits, player, pit);
        return pitsOf(opp).some((i) => res.pits[i] > 0);
    });
    return feeding.length > 0 ? feeding : myPits;
}

export function applyMove(state, pit) {
    if (state.winner) throw new Error("Game is already over");
    const moves = legalMoves(state);
    if (!moves.includes(pit)) throw new RangeError("Illegal Mancala pit: " + pit);
    const next = cloneState(state);
    const player = next.turn;
    const opp = 3 - player;
    const res = next.variant.rules === "kalah"
        ? simulateKalah(next.pits, player, pit)
        : simulateOware(next.pits, player, pit);
    next.pits = res.pits;
    next.lastMove = { from: pit, to: res.lastPit, player };
    next.lastCapture = res.captured || 0;
    next.lastSteps = res.steps.slice();
    next.lastCapturedPits = res.capturedPits.slice();
    next.plies += 1;

    // End check
    const p1Sum = pitsOf(1).reduce((s, i) => s + next.pits[i], 0);
    const p2Sum = pitsOf(2).reduce((s, i) => s + next.pits[i], 0);
    if (next.variant.rules === "kalah" && (p1Sum === 0 || p2Sum === 0)) {
        for (const i of pitsOf(1)) { next.pits[P1_STORE] += next.pits[i]; next.pits[i] = 0; }
        for (const i of pitsOf(2)) { next.pits[P2_STORE] += next.pits[i]; next.pits[i] = 0; }
        next.winner = next.pits[P1_STORE] > next.pits[P2_STORE] ? 1 : next.pits[P2_STORE] > next.pits[P1_STORE] ? 2 : -1;
        next.extraTurn = false;
        return next;
    }
    if (next.variant.rules === "oware") {
        if (next.pits[P1_STORE] >= 25 || next.pits[P2_STORE] >= 25 || next.plies >= 200 || (p1Sum === 0 && p2Sum === 0)) {
            for (const i of pitsOf(1)) { next.pits[P1_STORE] += next.pits[i]; next.pits[i] = 0; }
            for (const i of pitsOf(2)) { next.pits[P2_STORE] += next.pits[i]; next.pits[i] = 0; }
            next.winner = next.pits[P1_STORE] > next.pits[P2_STORE] ? 1 : next.pits[P2_STORE] > next.pits[P1_STORE] ? 2 : -1;
            next.extraTurn = false;
            return next;
        }
    }

    if (res.extraTurn) {
        next.extraTurn = true;
    } else {
        next.extraTurn = false;
        next.turn = opp;
        if (legalMoves(next).length === 0) {
            for (const i of pitsOf(1)) { next.pits[P1_STORE] += next.pits[i]; next.pits[i] = 0; }
            for (const i of pitsOf(2)) { next.pits[P2_STORE] += next.pits[i]; next.pits[i] = 0; }
            next.winner = next.pits[P1_STORE] > next.pits[P2_STORE] ? 1 : next.pits[P2_STORE] > next.pits[P1_STORE] ? 2 : -1;
        }
    }
    return next;
}

function scoreMove(state, pit) {
    const player = state.turn;
    const opp = 3 - player;
    const after = applyMove(state, pit);
    if (after.winner === player) return 10000;
    if (after.winner === -1) return 0;
    if (after.winner === opp) return -10000;
    let score = (after.pits[storeOf(player)] - state.pits[storeOf(player)]) * 14;
    score -= (after.pits[storeOf(opp)] - state.pits[storeOf(opp)]) * 10;
    if (after.extraTurn) score += 35;
    score += after.lastCapture * 8;
    // Prefer keeping seeds on own side slightly in kalah
    if (state.variant.rules === "kalah") {
        score += pitsOf(player).reduce((s, i) => s + after.pits[i], 0) * 0.4;
    }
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
