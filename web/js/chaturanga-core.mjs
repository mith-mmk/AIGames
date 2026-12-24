// Chaturanga core (DOM-independent): Ancient Indian precursor to chess on the
// 8x8 Ashtapada board. Pieces: raja (king), mantri (ferz: 1 diag), gaja (alfil:
// 2 diag leap), ashva (knight), ratha (rook), padati (pawn: 1 forward, diag
// capture, promotes to mantri). No castling, no double pawn step, no en passant.

import { difficultyById, chooseScoredMove } from "./medieval-util.mjs";

export const CHATURANGA_VARIANTS = Object.freeze([
    Object.freeze({ id: "classical", label: "古典インド標準（裸王・ステイル勝ち）", bareKingWins: true, stalemateWins: true }),
    Object.freeze({ id: "modern", label: "詰み専用（ステイル引き分け）", bareKingWins: false, stalemateWins: false })
]);

export const SIZE = 8;
const MATE = 1000000;
const QUIET_LIMIT = 100;
const BACK_RANK = ["ratha", "ashva", "gaja", "mantri", "raja", "gaja", "ashva", "ratha"];
const VALUES = { padati: 100, mantri: 210, gaja: 230, ashva: 320, ratha: 500, raja: 20000 };

function variantById(id) {
    const found = CHATURANGA_VARIANTS.find((v) => v.id === id);
    if (!found) throw new RangeError("Unknown Chaturanga variant: " + id);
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
        if (!p) s += ".";
        else s += p.player + (p.type === "raja" ? "K" : p.type === "ratha" ? "R" : p.type[0]);
    }
    return s;
}

export function createGame(variantId) {
    const variant = variantById(variantId || "classical");
    const board = new Array(SIZE * SIZE).fill(null);
    for (let x = 0; x < SIZE; x += 1) {
        board[indexOf(x, 0)] = { player: 1, type: BACK_RANK[x] };
        board[indexOf(x, 1)] = { player: 1, type: "padati" };
        board[indexOf(x, 6)] = { player: 2, type: "padati" };
        board[indexOf(x, 7)] = { player: 2, type: BACK_RANK[x] };
    }
    const state = {
        variant,
        board,
        turn: 1,
        winner: 0,
        winReason: null,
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
        winReason: state.winReason,
        history: state.history ? state.history.slice() : [],
        quietPlies: state.quietPlies || 0
    };
}

function pseudoMovesFor(board, player) {
    const moves = [];
    const fwd = player === 1 ? 1 : -1;
    const add = (from, x, y) => {
        if (!inBoard(x, y)) return;
        const to = indexOf(x, y);
        const t = board[to];
        if (!t || t.player !== player) moves.push({ from, to });
    };
    for (let y = 0; y < SIZE; y += 1) {
        for (let x = 0; x < SIZE; x += 1) {
            const from = indexOf(x, y);
            const p = board[from];
            if (!p || p.player !== player) continue;
            if (p.type === "raja") {
                for (let dy = -1; dy <= 1; dy += 1) {
                    for (let dx = -1; dx <= 1; dx += 1) {
                        if (dx || dy) add(from, x + dx, y + dy);
                    }
                }
            } else if (p.type === "mantri") {
                for (const [dx, dy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) add(from, x + dx, y + dy);
            } else if (p.type === "gaja") {
                for (const [dx, dy] of [[2, 2], [2, -2], [-2, 2], [-2, -2]]) add(from, x + dx, y + dy);
            } else if (p.type === "ashva") {
                for (const [dx, dy] of [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]]) {
                    add(from, x + dx, y + dy);
                }
            } else if (p.type === "ratha") {
                for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
                    let nx = x + dx; let ny = y + dy;
                    while (inBoard(nx, ny)) {
                        const to = indexOf(nx, ny);
                        const t = board[to];
                        if (!t) moves.push({ from, to });
                        else {
                            if (t.player !== player) moves.push({ from, to });
                            break;
                        }
                        nx += dx; ny += dy;
                    }
                }
            } else if (p.type === "padati") {
                const ny = y + fwd;
                if (inBoard(x, ny) && !board[indexOf(x, ny)]) moves.push({ from, to: indexOf(x, ny) });
                for (const dx of [-1, 1]) {
                    const nx = x + dx;
                    if (inBoard(nx, ny)) {
                        const t = board[indexOf(nx, ny)];
                        if (t && t.player !== player) moves.push({ from, to: indexOf(nx, ny) });
                    }
                }
            }
        }
    }
    return moves;
}

export function isInCheck(state, player) {
    const rajaIdx = state.board.findIndex((p) => p && p.player === player && p.type === "raja");
    if (rajaIdx < 0) return true;
    const oppMoves = pseudoMovesFor(state.board, 3 - player);
    return oppMoves.some((m) => m.to === rajaIdx);
}

function applyRaw(board, move) {
    const copy = board.map((p) => (p ? { ...p } : null));
    const piece = copy[move.from];
    copy[move.to] = piece;
    copy[move.from] = null;
    const ty = Math.floor(move.to / SIZE);
    if (piece.type === "padati" && ((piece.player === 1 && ty === 7) || (piece.player === 2 && ty === 0))) {
        copy[move.to] = { player: piece.player, type: "mantri" };
    }
    return copy;
}

export function legalMovesFor(state, player) {
    return pseudoMovesFor(state.board, player).filter((m) => {
        const nextBoard = applyRaw(state.board, m);
        return !isInCheck({ board: nextBoard }, player);
    });
}

export function legalMoves(state) {
    if (state.winner) return [];
    return legalMovesFor(state, state.turn);
}

function countSide(board, player) {
    let n = 0;
    for (const p of board) if (p && p.player === player) n += 1;
    return n;
}

export function applyMove(state, move) {
    if (state.winner) throw new Error("Game is already over");
    const next = cloneState(state);
    const piece = next.board[move.from];
    if (!piece || piece.player !== next.turn) throw new RangeError("No friendly piece at square " + move.from);
    const captured = next.board[move.to];
    next.board = applyRaw(next.board, move);
    const mover = next.turn;
    const opp = 3 - mover;
    next.turn = opp;

    if (next.variant.bareKingWins && countSide(next.board, opp) === 1 && countSide(next.board, mover) >= 2) {
        next.winner = mover;
        next.winReason = "bareKing";
        return next;
    }

    const oppMoves = legalMovesFor(next, opp);
    if (oppMoves.length === 0) {
        if (isInCheck(next, opp)) {
            next.winner = mover;
            next.winReason = "checkmate";
        } else if (next.variant.stalemateWins) {
            next.winner = mover;
            next.winReason = "stalemate";
        } else {
            next.winner = -1;
            next.winReason = "stalemateDraw";
        }
        return next;
    }

    next.quietPlies = (captured || piece.type === "padati") ? 0 : (next.quietPlies || 0) + 1;
    const sig = signatureOf(next);
    next.history.push(sig);
    let reps = 0;
    for (const h of next.history) if (h === sig) reps += 1;
    if (reps >= 3 || next.quietPlies >= QUIET_LIMIT) {
        next.winner = -1;
        next.winReason = reps >= 3 ? "repetition" : "quiet";
    }
    return next;
}

function evaluateFor(state, root) {
    if (state.winner === -1) return 0;
    if (state.winner) return state.winner === root ? MATE : -MATE;
    let score = 0;
    for (let i = 0; i < state.board.length; i += 1) {
        const p = state.board[i];
        if (!p) continue;
        const sign = p.player === root ? 1 : -1;
        const x = i % SIZE;
        const y = Math.floor(i / SIZE);
        score += sign * VALUES[p.type];
        if (p.type === "padati") score += sign * (p.player === 1 ? y : 7 - y) * 14;
        if (p.type !== "raja") score -= sign * (Math.abs(x - 3.5) + Math.abs(y - 3.5)) * 4;
    }
    return score;
}

function search(state, depth, alpha, beta, root) {
    if (depth === 0 || state.winner) return evaluateFor(state, root);
    const moves = legalMoves(state);
    if (moves.length === 0) return evaluateFor(state, root);
    const maxing = state.turn === root;
    if (maxing) {
        let best = -Infinity;
        for (const m of moves) {
            const val = search(applyMove(state, m), depth - 1, alpha, beta, root);
            if (val > best) best = val;
            if (val > alpha) alpha = val;
            if (beta <= alpha) break;
        }
        return best;
    }
    let best = Infinity;
    for (const m of moves) {
        const val = search(applyMove(state, m), depth - 1, alpha, beta, root);
        if (val < best) best = val;
        if (val < beta) beta = val;
        if (beta <= alpha) break;
    }
    return best;
}

export function chooseAiMove(state, difficultyId, rng) {
    const level = difficultyById(difficultyId);
    const moves = legalMoves(state);
    if (moves.length === 0) return null;
    if (difficultyId === "beginner") return moves[Math.floor(rng() * moves.length)];
    const depth = (difficultyId === "hard" || difficultyId === "hell") ? 1 : 0;
    const root = state.turn;
    const scored = moves.map((move) => ({
        move,
        score: search(applyMove(state, move), depth, -Infinity, Infinity, root)
    }));
    return chooseScoredMove(scored, level, rng);
}
