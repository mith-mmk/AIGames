// Senet core (DOM-independent): Kendall reconstruction on the 3x10 Egyptian
// boustrophedon track (0..29, 30 = borne off). Four flat throwing sticks give
// 1..5 (all dark = 5); rolls 1, 4, 5 grant an extra turn. Includes protected
// pairs, 3-piece opponent blockades, mandatory stop at House of Beauty (25),
// Water trap (26 -> 14), exact bear-off houses (27, 28, 29), and backward
// fallback when no forward move exists.

import { difficultyById, chooseScoredMove } from "./medieval-util.mjs";

export const SENET_VARIANTS = Object.freeze([
    Object.freeze({ id: "kendall", label: "標準（5駒）", pieces: 5 }),
    Object.freeze({ id: "bell", label: "7駒版", pieces: 7 })
]);

export const HOUSE_REBIRTH = 14; // 15th square
export const HOUSE_BEAUTY = 25;  // 26th square
export const HOUSE_WATER = 26;   // 27th square
export const HOUSE_THREE = 27;   // 28th square (exact 3 bears off)
export const HOUSE_TWO = 28;     // 29th square (exact 2 bears off)
export const HOUSE_HORUS = 29;   // 30th square (any roll bears off)
export const BOARD_SIZE = 30;
const SAFE_SET = new Set([HOUSE_REBIRTH, HOUSE_BEAUTY, HOUSE_THREE, HOUSE_TWO, HOUSE_HORUS]);

function variantById(id) {
    const found = SENET_VARIANTS.find((v) => v.id === id);
    if (!found) throw new RangeError("Unknown Senet variant: " + id);
    return found;
}

export function isSafeSquare(sq) {
    return SAFE_SET.has(sq);
}

export function createGame(variantId) {
    const variant = variantById(variantId || "kendall");
    const board = new Array(BOARD_SIZE).fill(0);
    for (let i = 0; i < variant.pieces * 2; i += 1) {
        board[i] = i % 2 === 0 ? 1 : 2;
    }
    return {
        variant,
        board,
        borneOff: [0, 0],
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
        board: state.board.slice(),
        borneOff: state.borneOff.slice(),
        turn: state.turn,
        roll: state.roll,
        sticks: state.sticks ? state.sticks.slice() : null,
        extraTurn: state.extraTurn,
        lastEvents: state.lastEvents ? state.lastEvents.slice() : [],
        winner: state.winner,
        plies: state.plies || 0
    };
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

function isProtected(board, sq) {
    const owner = board[sq];
    if (!owner) return false;
    if (isSafeSquare(sq)) return true;
    return (sq > 0 && board[sq - 1] === owner) || (sq < BOARD_SIZE - 1 && board[sq + 1] === owner);
}

function hasBlockadeBetween(board, from, to, opp) {
    const step = to > from ? 1 : -1;
    let run = 0;
    for (let sq = from + step; sq !== to; sq += step) {
        if (board[sq] === opp) {
            run += 1;
            if (run >= 3) return true;
        } else {
            run = 0;
        }
    }
    return false;
}

function waterDestination(board) {
    for (let sq = HOUSE_REBIRTH; sq >= 0; sq -= 1) {
        if (board[sq] === 0) return sq;
    }
    for (let sq = HOUSE_REBIRTH + 1; sq < HOUSE_WATER; sq += 1) {
        if (board[sq] === 0) return sq;
    }
    return 0;
}

function collectDirectionMoves(state, dir) {
    const player = state.turn;
    const opp = 3 - player;
    const roll = state.roll;
    const board = state.board;
    const moves = [];

    for (let from = 0; from < BOARD_SIZE; from += 1) {
        if (board[from] !== player) continue;
        if (dir === 1) {
            // Exact bear-off houses
            if (from === HOUSE_THREE) {
                if (roll === 3) moves.push({ from, to: BOARD_SIZE, dir, bearOff: true, swap: false, water: false });
                continue;
            }
            if (from === HOUSE_TWO) {
                if (roll === 2) moves.push({ from, to: BOARD_SIZE, dir, bearOff: true, swap: false, water: false });
                continue;
            }
            if (from === HOUSE_HORUS) {
                moves.push({ from, to: BOARD_SIZE, dir, bearOff: true, swap: false, water: false });
                continue;
            }
            const to = from + roll;
            // Mandatory stop at House of Beauty (25)
            if (from < HOUSE_BEAUTY && to > HOUSE_BEAUTY) continue;
            if (from === HOUSE_BEAUTY && to === BOARD_SIZE) {
                moves.push({ from, to: BOARD_SIZE, dir, bearOff: true, swap: false, water: false });
                continue;
            }
            if (to >= BOARD_SIZE) continue;
            if (board[to] === player) continue;
            if (hasBlockadeBetween(board, from, to, opp)) continue;
            if (board[to] === opp && isProtected(board, to)) continue;
            moves.push({
                from,
                to,
                dir,
                bearOff: false,
                swap: board[to] === opp,
                water: to === HOUSE_WATER
            });
        } else {
            // Backward fallback move (cannot step back from final 3 truth/Horus houses)
            if (from >= HOUSE_THREE) continue;
            const to = from - roll;
            if (to < 0) continue;
            if (board[to] === player) continue;
            if (hasBlockadeBetween(board, from, to, opp)) continue;
            if (board[to] === opp && isProtected(board, to)) continue;
            moves.push({
                from,
                to,
                dir,
                bearOff: false,
                swap: board[to] === opp,
                water: to === HOUSE_WATER
            });
        }
    }
    return moves;
}

export function legalMoves(state) {
    if (state.winner || state.roll === null) return [];
    const forward = collectDirectionMoves(state, 1);
    if (forward.length > 0) return forward;
    return collectDirectionMoves(state, -1);
}

export function applyMove(state, move) {
    if (state.winner || state.roll === null) throw new Error("Cannot move without a roll");
    const next = cloneState(state);
    const player = next.turn;
    const opp = 3 - player;
    if (next.board[move.from] !== player) {
        throw new RangeError("No friendly piece at square " + move.from);
    }
    const events = [];
    const roll = next.roll;
    if (move.bearOff) {
        next.board[move.from] = 0;
        next.borneOff[player - 1] += 1;
        events.push("bearOff");
    } else if (move.to === HOUSE_WATER) {
        next.board[move.from] = 0;
        const dest = waterDestination(next.board);
        next.board[dest] = player;
        events.push("water");
    } else if (next.board[move.to] === opp) {
        next.board[move.to] = player;
        next.board[move.from] = opp;
        events.push("swap");
    } else {
        next.board[move.to] = player;
        next.board[move.from] = 0;
    }
    if (move.dir === -1) events.push("back");
    const bonus = roll === 1 || roll === 4 || roll === 5;
    next.lastEvents = events;
    next.roll = null;
    next.plies += 1;
    if (next.borneOff[player - 1] >= next.variant.pieces) {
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

function scoreMove(state, move) {
    const after = applyMove(state, move);
    const player = state.turn;
    if (after.winner === player) return 100000;
    let score = 0;
    if (move.bearOff) score += 120;
    if (move.water) score -= 140;
    if (move.to === HOUSE_BEAUTY) score += 65;
    if (move.to === HOUSE_THREE || move.to === HOUSE_TWO || move.to === HOUSE_HORUS) score += 72;
    if (move.swap) score += 28 + (move.to - move.from) * 2;
    if (move.dir === 1 && !move.bearOff) score += (move.to - move.from) * 3.5;
    if (move.dir === -1) score -= 15;
    // Reward forming a protected pair
    if (!move.bearOff && !move.water) {
        const sq = move.to;
        if ((sq > 0 && after.board[sq - 1] === player) || (sq < BOARD_SIZE - 1 && after.board[sq + 1] === player)) {
            score += 20;
        }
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
