// Hnefatafl core (DOM-independent): asymmetric Viking tafl strategy game.
// Variant "tablut" (9x9): King + 8 defenders vs 16 attackers, King escapes to edge.
// Variant "fetlar" (11x11): King + 12 defenders vs 24 attackers, King escapes to corner.
// All pieces slide orthogonally like rooks. Custodial capture with hostile
// corners/empty throne. King falls when surrounded on 4 sides (or 3 + throne).
// Player 1 = attackers (first move), Player 2 = defenders & king.

import { difficultyById, chooseScoredMove } from "./medieval-util.mjs";

export const HNEFATAFL_VARIANTS = Object.freeze([
    Object.freeze({ id: "tablut", label: "タブルト（9×9・辺脱出）", size: 9, escape: "edge" }),
    Object.freeze({ id: "fetlar", label: "フェトラー（11×11・角脱出）", size: 11, escape: "corner" })
]);

export const ATTACKER = 1;
export const DEFENDER = 2;
const ORTHO = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const QUIET_LIMIT = 100;

function variantById(id) {
    const found = HNEFATAFL_VARIANTS.find((v) => v.id === id);
    if (!found) throw new RangeError("Unknown Hnefatafl variant: " + id);
    return found;
}

export function indexOf(size, x, y) {
    return y * size + x;
}

function inBoard(size, x, y) {
    return x >= 0 && x < size && y >= 0 && y < size;
}

export function isThrone(size, x, y) {
    const c = (size - 1) / 2;
    return x === c && y === c;
}

export function isCorner(size, x, y) {
    return (x === 0 || x === size - 1) && (y === 0 || y === size - 1);
}

export function isEscapeSquare(variant, x, y) {
    const s = variant.size;
    if (variant.escape === "corner") return isCorner(s, x, y);
    return x === 0 || y === 0 || x === s - 1 || y === s - 1;
}

function signatureOf(state) {
    let str = state.turn + "|";
    for (const p of state.board) str += p ? (p.type === "king" ? "K" : String(p.player)) : ".";
    return str;
}

export function createGame(variantId) {
    const variant = variantById(variantId || "tablut");
    const size = variant.size;
    const c = (size - 1) / 2;
    const board = new Array(size * size).fill(null);
    const put = (x, y, player, type = "soldier") => {
        board[indexOf(size, x, y)] = { player, type };
    };
    put(c, c, DEFENDER, "king");
    if (variant.id === "tablut") {
        for (const [x, y] of [[c - 1, c], [c - 2, c], [c + 1, c], [c + 2, c], [c, c - 1], [c, c - 2], [c, c + 1], [c, c + 2]]) {
            put(x, y, DEFENDER);
        }
        for (const d of [3, 4, 5]) {
            put(d, 0, ATTACKER); put(d, 8, ATTACKER);
            put(0, d, ATTACKER); put(8, d, ATTACKER);
        }
        put(4, 1, ATTACKER); put(4, 7, ATTACKER);
        put(1, 4, ATTACKER); put(7, 4, ATTACKER);
    } else {
        for (const [dx, dy] of [
            [0, -1], [0, -2], [0, 1], [0, 2], [-1, 0], [-2, 0], [1, 0], [2, 0],
            [-1, -1], [-1, 1], [1, -1], [1, 1]
        ]) put(c + dx, c + dy, DEFENDER);
        for (const d of [3, 4, 5, 6, 7]) {
            put(d, 0, ATTACKER); put(d, 10, ATTACKER);
            put(0, d, ATTACKER); put(10, d, ATTACKER);
        }
        put(5, 1, ATTACKER); put(5, 9, ATTACKER);
        put(1, 5, ATTACKER); put(9, 5, ATTACKER);
    }
    const state = {
        variant,
        size,
        board,
        turn: ATTACKER,
        winner: 0,
        winReason: null,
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
        size: state.size,
        board: state.board.map((p) => (p ? { ...p } : null)),
        turn: state.turn,
        winner: state.winner,
        winReason: state.winReason,
        lastCaptures: state.lastCaptures ? state.lastCaptures.slice() : [],
        history: state.history ? state.history.slice() : [],
        quietPlies: state.quietPlies || 0
    };
}

function isHostileSquare(board, size, x, y, victimOwner) {
    if (!inBoard(size, x, y)) return false;
    const p = board[indexOf(size, x, y)];
    if (p) return p.player !== victimOwner;
    if (isCorner(size, x, y)) return true;
    if (isThrone(size, x, y)) return true;
    return false;
}

function findCaptures(board, size, mover, toX, toY) {
    const opp = 3 - mover;
    const captures = [];
    let kingCaptured = false;
    for (const [dx, dy] of ORTHO) {
        const ex = toX + dx;
        const ey = toY + dy;
        if (!inBoard(size, ex, ey)) continue;
        const enemy = board[indexOf(size, ex, ey)];
        if (!enemy || enemy.player !== opp) continue;

        if (enemy.type === "king") {
            let surround = 0;
            let onEdge = false;
            for (const [ax, ay] of ORTHO) {
                const nx = ex + ax;
                const ny = ey + ay;
                if (!inBoard(size, nx, ny)) { onEdge = true; continue; }
                const adj = board[indexOf(size, nx, ny)];
                if (adj && adj.player === ATTACKER) surround += 1;
                else if (!adj && (isThrone(size, nx, ny) || isCorner(size, nx, ny))) surround += 1;
            }
            if (!onEdge && surround === 4) {
                captures.push(indexOf(size, ex, ey));
                kingCaptured = true;
            }
            continue;
        }

        const bx = ex + dx;
        const by = ey + dy;
        if (inBoard(size, bx, by) && isHostileSquare(board, size, bx, by, opp)) {
            captures.push(indexOf(size, ex, ey));
        }
    }
    return { captures, kingCaptured };
}

export function legalMovesFor(state, player) {
    const { size, board } = state;
    const moves = [];
    for (let y = 0; y < size; y += 1) {
        for (let x = 0; x < size; x += 1) {
            const from = indexOf(size, x, y);
            const p = board[from];
            if (!p || p.player !== player) continue;
            for (const [dx, dy] of ORTHO) {
                let nx = x + dx;
                let ny = y + dy;
                while (inBoard(size, nx, ny)) {
                    const to = indexOf(size, nx, ny);
                    if (board[to]) break;
                    const restricted = isThrone(size, nx, ny) || isCorner(size, nx, ny);
                    if (!restricted || p.type === "king") {
                        moves.push({ from, to });
                    }
                    nx += dx;
                    ny += dy;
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
    const tx = move.to % state.size;
    const ty = Math.floor(move.to / state.size);
    return findCaptures(board, state.size, piece.player, tx, ty).captures;
}

export function applyMove(state, move) {
    if (state.winner) throw new Error("Game is already over");
    const next = cloneState(state);
    const { size } = next;
    const piece = next.board[move.from];
    if (!piece || piece.player !== next.turn) throw new RangeError("No friendly piece at " + move.from);
    if (next.board[move.to]) throw new RangeError("Destination occupied");
    next.board[move.to] = piece;
    next.board[move.from] = null;

    const tx = move.to % size;
    const ty = Math.floor(move.to / size);
    const { captures, kingCaptured } = findCaptures(next.board, size, piece.player, tx, ty);
    for (const ci of captures) next.board[ci] = null;
    next.lastCaptures = captures;

    if (kingCaptured) {
        next.winner = ATTACKER;
        next.winReason = "kingCaptured";
        return next;
    }
    if (piece.type === "king" && isEscapeSquare(next.variant, tx, ty)) {
        next.winner = DEFENDER;
        next.winReason = "escaped";
        return next;
    }

    const opp = 3 - next.turn;
    if (legalMovesFor(next, opp).length === 0) {
        next.winner = next.turn;
        next.winReason = "surrounded";
        return next;
    }

    next.turn = opp;
    next.quietPlies = captures.length > 0 ? 0 : (next.quietPlies || 0) + 1;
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

function kingDistToGoal(state) {
    const { size, variant, board } = state;
    const ki = board.findIndex((p) => p && p.type === "king");
    if (ki < 0) return 99;
    const kx = ki % size;
    const ky = Math.floor(ki / size);
    if (variant.escape === "edge") return Math.min(kx, ky, size - 1 - kx, size - 1 - ky);
    return Math.min(
        kx + ky,
        (size - 1 - kx) + ky,
        kx + (size - 1 - ky),
        (size - 1 - kx) + (size - 1 - ky)
    );
}

function scoreMove(state, move) {
    const player = state.turn;
    const after = applyMove(state, move);
    if (after.winner === player) return 100000;
    if (after.winner === 3 - player) return -100000;
    if (after.winner === -1) return -50;
    let score = after.lastCaptures.length * 120;
    const dist = kingDistToGoal(after);
    if (player === DEFENDER) score -= dist * 16;
    else score += dist * 12;
    const moved = after.board[move.to];
    if (moved && moved.type === "king") {
        // Bonus if king has a clear orthogonal line to an escape square
        const { size, variant } = after;
        const kx = move.to % size;
        const ky = Math.floor(move.to / size);
        for (const [dx, dy] of ORTHO) {
            let nx = kx + dx; let ny = ky + dy;
            while (inBoard(size, nx, ny) && !after.board[indexOf(size, nx, ny)]) {
                if (isEscapeSquare(variant, nx, ny)) { score += 90; break; }
                nx += dx; ny += dy;
            }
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
