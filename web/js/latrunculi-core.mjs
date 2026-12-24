// Ludus Latrunculorum core (DOM-independent): Roman 8x8 custodial-capture
// strategy game. Soldiers slide orthogonally like rooks; the Dux commander
// also steps 1 square diagonally. Sandwiching an enemy soldier horizontally or
// vertically (or pinning it in a corner) captures it. The Dux falls only when
// surrounded on all four orthogonal sides.

import { difficultyById, chooseScoredMove } from "./medieval-util.mjs";

export const LATRUNCULI_VARIANTS = Object.freeze([
    Object.freeze({ id: "imperial", label: "帝国標準（兵8＋司令官）", hasDux: true }),
    Object.freeze({ id: "camp", label: "野営戦（兵8のみ）", hasDux: false })
]);

export const SIZE = 8;
const QUIET_LIMIT = 80;
const ORTHO = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const DIAG = [[1, 1], [1, -1], [-1, 1], [-1, -1]];

function variantById(id) {
    const found = LATRUNCULI_VARIANTS.find((v) => v.id === id);
    if (!found) throw new RangeError("Unknown Latrunculi variant: " + id);
    return found;
}

export function indexOf(x, y) {
    return y * SIZE + x;
}

function inBoard(x, y) {
    return x >= 0 && x < SIZE && y >= 0 && y < SIZE;
}

function signatureOf(state) {
    let s = state.turn + "|";
    for (const p of state.board) {
        s += p ? p.player + (p.type === "dux" ? "D" : "m") : ".";
    }
    return s;
}

export function createGame(variantId) {
    const variant = variantById(variantId || "imperial");
    const board = new Array(SIZE * SIZE).fill(null);
    for (let x = 0; x < SIZE; x += 1) {
        board[indexOf(x, 0)] = { player: 1, type: "soldier" };
        board[indexOf(x, SIZE - 1)] = { player: 2, type: "soldier" };
    }
    if (variant.hasDux) {
        board[indexOf(3, 1)] = { player: 1, type: "dux" };
        board[indexOf(4, SIZE - 2)] = { player: 2, type: "dux" };
    }
    const state = {
        variant,
        board,
        turn: 1,
        winner: 0,
        lastCaptures: [],
        history: [],
        quietPlies: 0
    };
    state.history = [signatureOf(state)];
    return state;
}

function cloneState(state) {
    return {
        variant: state.variant,
        board: state.board.map((p) => (p ? { ...p } : null)),
        turn: state.turn,
        winner: state.winner,
        lastCaptures: state.lastCaptures ? state.lastCaptures.slice() : [],
        history: state.history ? state.history.slice() : [],
        quietPlies: state.quietPlies || 0
    };
}

function isCorner(x, y) {
    return (x === 0 || x === SIZE - 1) && (y === 0 || y === SIZE - 1);
}

function findCaptures(board, mover, toX, toY) {
    const opp = 3 - mover;
    const captures = [];
    for (const [dx, dy] of ORTHO) {
        const ex = toX + dx;
        const ey = toY + dy;
        if (!inBoard(ex, ey)) continue;
        const enemy = board[indexOf(ex, ey)];
        if (!enemy || enemy.player !== opp) continue;

        if (enemy.type === "dux") {
            let surrounded = true;
            for (const [ax, ay] of ORTHO) {
                const nx = ex + ax;
                const ny = ey + ay;
                if (!inBoard(nx, ny)) continue;
                const adj = board[indexOf(nx, ny)];
                if (!adj || adj.player !== mover) {
                    surrounded = false;
                    break;
                }
            }
            if (surrounded) captures.push(indexOf(ex, ey));
            continue;
        }

        // Standard custodial sandwich
        const bx = ex + dx;
        const by = ey + dy;
        if (inBoard(bx, by)) {
            const ally = board[indexOf(bx, by)];
            if (ally && ally.player === mover) {
                captures.push(indexOf(ex, ey));
                continue;
            }
        }
        // Corner trap capture (both in-board orthogonal neighbors are mover)
        if (isCorner(ex, ey)) {
            let pinned = true;
            for (const [ax, ay] of ORTHO) {
                const nx = ex + ax;
                const ny = ey + ay;
                if (!inBoard(nx, ny)) continue;
                const adj = board[indexOf(nx, ny)];
                if (!adj || adj.player !== mover) {
                    pinned = false;
                    break;
                }
            }
            if (pinned) captures.push(indexOf(ex, ey));
        }
    }
    return captures;
}

export function legalMovesFor(state, player) {
    const moves = [];
    const board = state.board;
    for (let y = 0; y < SIZE; y += 1) {
        for (let x = 0; x < SIZE; x += 1) {
            const from = indexOf(x, y);
            const p = board[from];
            if (!p || p.player !== player) continue;
            for (const [dx, dy] of ORTHO) {
                let nx = x + dx;
                let ny = y + dy;
                while (inBoard(nx, ny) && !board[indexOf(nx, ny)]) {
                    moves.push({ from, to: indexOf(nx, ny) });
                    nx += dx;
                    ny += dy;
                }
            }
            if (p.type === "dux") {
                for (const [dx, dy] of DIAG) {
                    const nx = x + dx;
                    const ny = y + dy;
                    if (inBoard(nx, ny) && !board[indexOf(nx, ny)]) {
                        moves.push({ from, to: indexOf(nx, ny) });
                    }
                }
            }
        }
    }
    return moves;
}

export function legalMoves(state) {
    if (state.winner) return [];
    return legalMovesFor(state, state.turn);
}

export function previewCaptures(state, move) {
    const board = state.board.slice();
    const piece = board[move.from];
    if (!piece) return [];
    board[move.to] = piece;
    board[move.from] = null;
    const toX = move.to % SIZE;
    const toY = Math.floor(move.to / SIZE);
    return findCaptures(board, piece.player, toX, toY);
}

export function countPieces(board, player) {
    let n = 0;
    for (const p of board) if (p && p.player === player) n += 1;
    return n;
}

export function applyMove(state, move) {
    if (state.winner) throw new Error("Game is already over");
    const next = cloneState(state);
    const piece = next.board[move.from];
    if (!piece || piece.player !== next.turn) {
        throw new RangeError("No friendly piece at square " + move.from);
    }
    if (next.board[move.to]) throw new RangeError("Destination square occupied");
    next.board[move.to] = piece;
    next.board[move.from] = null;

    const toX = move.to % SIZE;
    const toY = Math.floor(move.to / SIZE);
    const captures = findCaptures(next.board, piece.player, toX, toY);
    for (const idx of captures) next.board[idx] = null;
    next.lastCaptures = captures;

    const opp = 3 - next.turn;
    const oppCount = countPieces(next.board, opp);
    if (oppCount <= 1 || legalMovesFor(next, opp).length === 0) {
        next.winner = next.turn;
        return next;
    }

    next.turn = opp;
    next.quietPlies = captures.length > 0 ? 0 : (next.quietPlies || 0) + 1;
    const sig = signatureOf(next);
    next.history.push(sig);
    let reps = 0;
    for (const h of next.history) if (h === sig) reps += 1;
    if (reps >= 3 || next.quietPlies >= QUIET_LIMIT) next.winner = -1;
    return next;
}

function scoreMove(state, move, levelId) {
    const player = state.turn;
    const opp = 3 - player;
    const after = applyMove(state, move);
    if (after.winner === player) return 100000;
    if (after.winner === -1) return -200;

    let score = (after.lastCaptures.length) * 140;
    // Penalize stepping into immediate custodial capture
    const toX = move.to % SIZE;
    const toY = Math.floor(move.to / SIZE);
    const moved = after.board[move.to];
    if (levelId !== "easy" && moved) {
        const oppMoves = legalMovesFor(after, opp);
        let threatened = false;
        for (const om of oppMoves) {
            if (previewCaptures(after, om).includes(move.to)) {
                threatened = true;
                break;
            }
        }
        if (threatened) score -= moved.type === "dux" ? 160 : 95;
    }
    // Gentle center advancement
    score -= (Math.abs(toX - 3.5) + Math.abs(toY - 3.5)) * 2.2;
    return score;
}

export function chooseAiMove(state, difficultyId, rng) {
    const level = difficultyById(difficultyId);
    const moves = legalMoves(state);
    if (moves.length === 0) return null;
    if (difficultyId === "beginner") return moves[Math.floor(rng() * moves.length)];
    const scored = moves.map((move) => ({ move, score: scoreMove(state, move, difficultyId) }));
    return chooseScoredMove(scored, level, rng);
}
