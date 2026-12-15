// Alquerque core (DOM-independent).
// 5x5 lattice with diagonal links on even-parity points.
// Variants: mandatory capture (standard) vs optional capture.

import { difficultyById, chooseScoredMove } from "./medieval-util.mjs";

export const ALQUERQUE_VARIANTS = Object.freeze([
    Object.freeze({ id: "mandatory", label: "捕獲必須（標準）", mandatoryCapture: true }),
    Object.freeze({ id: "optional", label: "捕獲自由", mandatoryCapture: false })
]);

const MATE = 100000;
export const BOARD_SIZE = 5;

function variantById(id) {
    const found = ALQUERQUE_VARIANTS.find((v) => v.id === id);
    if (!found) throw new RangeError("Unknown Alquerque variant: " + id);
    return found;
}

export function pointIndex(x, y) {
    return y * BOARD_SIZE + x;
}

export function buildAdjacency() {
    const adjacency = [];
    for (let y = 0; y < BOARD_SIZE; y += 1) {
        for (let x = 0; x < BOARD_SIZE; x += 1) {
            const neighbours = [];
            const step = (dx, dy) => {
                const nx = x + dx;
                const ny = y + dy;
                if (nx >= 0 && nx < BOARD_SIZE && ny >= 0 && ny < BOARD_SIZE) {
                    neighbours.push(pointIndex(nx, ny));
                }
            };
            step(1, 0); step(-1, 0); step(0, 1); step(0, -1);
            if ((x + y) % 2 === 0) {
                step(1, 1); step(1, -1); step(-1, 1); step(-1, -1);
            }
            adjacency.push(Object.freeze(neighbours));
        }
    }
    return adjacency;
}

const ADJACENCY = buildAdjacency();

export function createGame(variantId) {
    const variant = variantById(variantId || "mandatory");
    const board = new Array(25).fill(0);
    // Player 2 (top) occupies rows 0-1 plus (3,2),(4,2);
    // player 1 (bottom) occupies rows 3-4 plus (0,2),(1,2). Centre empty.
    for (let x = 0; x < 5; x += 1) {
        board[pointIndex(x, 0)] = 2;
        board[pointIndex(x, 1)] = 2;
        board[pointIndex(x, 3)] = 1;
        board[pointIndex(x, 4)] = 1;
    }
    board[pointIndex(3, 2)] = 2;
    board[pointIndex(4, 2)] = 2;
    board[pointIndex(0, 2)] = 1;
    board[pointIndex(1, 2)] = 1;
    const initial = { variant, board, turn: 1, winner: 0, history: [], quietPlies: 0 };
    initial.history = [signatureOf(initial)];
    return initial;
}

function signatureOf(state) {
    return state.turn + "|" + state.board.join("");
}

const QUIET_LIMIT = 50;

function checkRepetitionDraw(state) {
    if ((state.quietPlies || 0) >= QUIET_LIMIT) return true;
    const sig = signatureOf(state);
    let count = 0;
    for (const entry of state.history || []) {
        if (entry === sig) count += 1;
    }
    return count >= 3;
}

export function countPieces(board, player) {
    let count = 0;
    for (const cell of board) if (cell === player) count += 1;
    return count;
}

function coords(index) {
    return [index % BOARD_SIZE, Math.floor(index / BOARD_SIZE)];
}

// All capture jumps starting at `from` (full chains). Captured midpoints are
// treated as removed during the chain (they no longer block).
function captureChains(board, from, player) {
    const results = [];
    const enemy = 3 - player;
    const [fx, fy] = coords(from);
    const mid = ADJACENCY[from].filter((n) => board[n] === enemy);
    for (const over of mid) {
        const [ox, oy] = coords(over);
        const lx = 2 * ox - fx;
        const ly = 2 * oy - fy;
        if (lx < 0 || lx >= BOARD_SIZE || ly < 0 || ly >= BOARD_SIZE) continue;
        const landing = pointIndex(lx, ly);
        if (board[landing] !== 0) continue;
        if (!ADJACENCY[over].includes(landing)) continue;
        const nextBoard = [...board];
        nextBoard[from] = 0;
        nextBoard[over] = 0;
        nextBoard[landing] = player;
        const tails = captureChains(nextBoard, landing, player);
        if (tails.length === 0) {
            results.push({ from, to: landing, captured: [over], path: [from, landing] });
        } else {
            for (const tail of tails) {
                results.push({
                    from,
                    to: tail.to,
                    captured: [over, ...tail.captured],
                    path: [from, ...tail.path]
                });
            }
        }
    }
    return results;
}

export function legalMoves(state) {
    if (state.winner) return [];
    const player = state.turn;
    const captures = [];
    const steps = [];
    for (let i = 0; i < 25; i += 1) {
        if (state.board[i] !== player) continue;
        captures.push(...captureChains(state.board, i, player));
        for (const next of ADJACENCY[i]) {
            if (state.board[next] === 0) steps.push({ from: i, to: next, captured: [], path: [i, next] });
        }
    }
    if (state.variant.mandatoryCapture && captures.length > 0) return captures;
    return [...captures, ...steps];
}

function cloneState(state) {
    return {
        variant: state.variant,
        board: [...state.board],
        turn: state.turn,
        winner: state.winner,
        history: state.history ? [...state.history] : [],
        quietPlies: state.quietPlies || 0
    };
}

export function applyMove(state, move) {
    if (state.winner) return state;
    const next = cloneState(state);
    const player = state.turn;
    next.board[move.from] = 0;
    const captured = move.captured || [];
    for (const c of captured) next.board[c] = 0;
    next.board[move.to] = player;
    next.turn = 3 - player;
    next.quietPlies = captured.length > 0 ? 0 : (next.quietPlies + 1);
    next.history.push(signatureOf(next));
    const opponent = next.turn;
    if (countPieces(next.board, opponent) === 0 || legalMoves(next).length === 0) {
        next.winner = player;
    } else if (checkRepetitionDraw(next)) {
        next.winner = -1;
    }
    return next;
}

function evaluateFor(state, perspective) {
    if (state.winner) {
        if (state.winner === -1) return 0;
        return state.winner === perspective ? MATE : -MATE;
    }
    const opponent = 3 - perspective;
    let score = (countPieces(state.board, perspective) - countPieces(state.board, opponent)) * 120;
    for (let side = 1; side <= 2; side += 1) {
        const sign = side === perspective ? 1 : -1;
        for (let i = 0; i < 25; i += 1) {
            if (state.board[i] !== side) continue;
            const [, y] = coords(i);
            const advance = side === 1 ? (4 - y) : y;
            score += sign * advance * 3;
            let mobility = 0;
            for (const next of ADJACENCY[i]) if (state.board[next] === 0) mobility += 1;
            score += sign * mobility * 2;
        }
    }
    return score;
}

function search(state, rootPlayer, depth, alpha, beta) {
    if (state.winner) {
        if (state.winner === -1) return 0;
        return state.winner === rootPlayer ? MATE + depth : -(MATE + depth);
    }
    if (depth <= 0) return evaluateFor(state, rootPlayer);
    const moves = legalMoves(state);
    if (moves.length === 0) return state.turn === rootPlayer ? -(MATE + depth) : MATE + depth;
    const maximizing = state.turn === rootPlayer;
    let best = maximizing ? -Infinity : Infinity;
    for (const move of moves) {
        const value = search(applyMove(state, move), rootPlayer, depth - 1, alpha, beta);
        if (maximizing) {
            if (value > best) best = value;
            if (best > alpha) alpha = best;
        } else {
            if (value < best) best = value;
            if (best < beta) beta = best;
        }
        if (alpha >= beta) break;
    }
    return best;
}

export function chooseAiMove(state, difficultyId, rng) {
    const level = difficultyById(difficultyId);
    const moves = legalMoves(state);
    if (moves.length === 0) return null;
    const scored = moves.map((move) => {
        const child = applyMove(state, move);
        const score = level.depth <= 0
            ? evaluateFor(child, state.turn)
            : search(child, state.turn, level.depth - 1, -Infinity, Infinity);
        return { move, score };
    });
    return chooseScoredMove(scored, level, rng);
}