// Grande Acedrex core (DOM-independent): the 12x12 great chess of the Libro
// de los juegos, following the Cazaux/Musser reconstruction. Piece moves use
// the historical bent riders (anqa t[FR], unicorn t[NB]) and leapers (lion,
// giraffe). Pawns promote to the piece that started on their file (g-file
// promotes to an anqa). Stalemate wins for the side that made the move.
// Variant: optional eight-sided die dictating which piece type may move.

import { difficultyById, chooseScoredMove } from "./medieval-util.mjs";

export const GRANDE_VARIANTS = Object.freeze([
    Object.freeze({ id: "open", label: "通常ルール", dice: false }),
    Object.freeze({ id: "dice", label: "サイコロ式（8面体）", dice: true })
]);

const SIZE = 12;
const MATE = 1000000;
const BACK_RANK = ["rook", "anqa", "unicorn", "lion", "giraffe", "cockatrice", "king", "cockatrice", "giraffe", "lion", "unicorn", "rook"];
const DICE_TYPES = ["pawn", "giraffe", "cockatrice", "lion", "rook", "unicorn", "anqa", "king"];
const VALUES = {
    pawn: 100, giraffe: 300, cockatrice: 320, lion: 360,
    unicorn: 400, anqa: 430, rook: 500, king: 20000
};

function variantById(id) {
    const found = GRANDE_VARIANTS.find((v) => v.id === id);
    if (!found) throw new RangeError("Unknown Grande Acedrex variant: " + id);
    return found;
}

export function indexOf(x, y) {
    return y * SIZE + x;
}

function inBoard(x, y) {
    return x >= 0 && x < SIZE && y >= 0 && y < SIZE;
}

export function createGame(variantId) {
    const variant = variantById(variantId || "open");
    const board = new Array(SIZE * SIZE).fill(null);
    const place = (type, player, x, y) => {
        board[indexOf(x, y)] = { type, player, moved: false };
    };
    for (let x = 0; x < SIZE; x += 1) {
        place(BACK_RANK[x], 1, x, 0);
        place(BACK_RANK[x], 2, x, 11);
        for (const y of [2, 3, 4, 5]) {
            if (x >= 1 && x <= 10) place("pawn", 1, x, y);
        }
        for (const y of [6, 7, 8, 9]) {
            if (x >= 1 && x <= 10) place("pawn", 2, x, y);
        }
    }
    const initial = {
        variant,
        board,
        turn: 1,
        diceType: null,
        winner: 0,
        history: [],
        quietPlies: 0
    };
    initial.history = [signatureOf(initial)];
    return initial;
}

export function signatureOf(state) {
    let sig = state.turn + "|" + (state.diceType || "-") + "|";
    for (const piece of state.board) {
        if (!piece) {
            sig += ".";
        } else {
            sig += piece.player + piece.type[0] + (piece.type === "king" && piece.moved ? "m" : "") + ",";
        }
    }
    return sig;
}

const QUIET_LIMIT = 100;

function repetitionDraw(state) {
    const sig = signatureOf(state);
    let count = 0;
    for (const entry of state.history) {
        if (entry === sig) count += 1;
    }
    return count >= 3 || (state.quietPlies || 0) >= QUIET_LIMIT;
}

function cloneState(state) {
    return {
        variant: state.variant,
        board: state.board.map((piece) => (piece ? { ...piece } : null)),
        turn: state.turn,
        diceType: state.diceType,
        winner: state.winner,
        history: state.history ? [...state.history] : [],
        quietPlies: state.quietPlies || 0
    };
}

function opponent(player) {
    return 3 - player;
}

function slideMoves(board, x, y, player, dirs, moves) {
    for (const [dx, dy] of dirs) {
        let nx = x + dx;
        let ny = y + dy;
        while (inBoard(nx, ny)) {
            const target = board[indexOf(nx, ny)];
            if (!target) {
                moves.push({ from: indexOf(x, y), to: indexOf(nx, ny) });
            } else {
                if (target.player !== player) moves.push({ from: indexOf(x, y), to: indexOf(nx, ny) });
                break;
            }
            nx += dx;
            ny += dy;
        }
    }
}

function leapMoves(board, x, y, player, offsets, moves) {
    for (const [dx, dy] of offsets) {
        const nx = x + dx;
        const ny = y + dy;
        if (!inBoard(nx, ny)) continue;
        const target = board[indexOf(nx, ny)];
        if (!target || target.player !== player) {
            moves.push({ from: indexOf(x, y), to: indexOf(nx, ny) });
        }
    }
}

const ORTHO = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const DIAG = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
const ALL8 = [...ORTHO, ...DIAG];
const KNIGHT = [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]];
const LION = [[3, 0], [-3, 0], [0, 3], [0, -3], [3, 1], [3, -1], [-3, 1], [-3, -1], [1, 3], [1, -3], [-1, 3], [-1, -3]];
const GIRAFFE = [[3, 2], [3, -2], [-3, 2], [-3, -2], [2, 3], [2, -3], [-2, 3], [-2, -3]];

function bentMoves(board, x, y, player, firstDirs, secondDirs, firstIsLeap, moves) {
    const from = indexOf(x, y);
    const seen = new Set();
    const push = (to) => {
        if (!seen.has(to)) {
            seen.add(to);
            moves.push({ from, to });
        }
    };
    for (const [dx, dy] of firstDirs) {
        const mx = x + dx;
        const my = y + dy;
        if (!inBoard(mx, my)) continue;
        const mid = board[indexOf(mx, my)];
        if (mid && mid.player === player) continue;
        push(indexOf(mx, my));
        if (mid) continue; // capture ends the bent move
        void firstIsLeap;
        for (const [sx, sy] of secondDirs) {
            let nx = mx + sx;
            let ny = my + sy;
            while (inBoard(nx, ny)) {
                const target = board[indexOf(nx, ny)];
                if (!target) {
                    push(indexOf(nx, ny));
                } else {
                    if (target.player !== player) push(indexOf(nx, ny));
                    break;
                }
                nx += sx;
                ny += sy;
            }
        }
    }
}

function pseudoMovesFor(state, index) {
    const board = state.board;
    const piece = board[index];
    if (!piece) return [];
    const x = index % SIZE;
    const y = Math.floor(index / SIZE);
    const moves = [];
    switch (piece.type) {
        case "king": {
            leapMoves(board, x, y, piece.player, ALL8, moves);
            if (!piece.moved) {
                const leap2 = [[2, 0], [-2, 0], [0, 2], [0, -2], [2, 2], [2, -2], [-2, 2], [-2, -2]];
                leapMoves(board, x, y, piece.player, leap2, moves);
            }
            break;
        }
        case "rook":
            slideMoves(board, x, y, piece.player, ORTHO, moves);
            break;
        case "cockatrice":
            slideMoves(board, x, y, piece.player, DIAG, moves);
            break;
        case "anqa":
            bentMoves(board, x, y, piece.player, DIAG, ORTHO, false, moves);
            break;
        case "unicorn":
            bentMoves(board, x, y, piece.player, KNIGHT, DIAG, true, moves);
            break;
        case "lion":
            leapMoves(board, x, y, piece.player, LION, moves);
            break;
        case "giraffe":
            leapMoves(board, x, y, piece.player, GIRAFFE, moves);
            break;
        case "pawn": {
            const dir = piece.player === 1 ? 1 : -1;
            const fy = y + dir;
            if (inBoard(x, fy) && !board[indexOf(x, fy)]) {
                moves.push({ from: index, to: indexOf(x, fy) });
            }
            for (const dx of [-1, 1]) {
                const cx = x + dx;
                if (!inBoard(cx, fy)) continue;
                const target = board[indexOf(cx, fy)];
                if (target && target.player !== piece.player) {
                    moves.push({ from: index, to: indexOf(cx, fy) });
                }
            }
            break;
        }
        default:
            break;
    }
    return moves;
}

function kingIndex(board, player) {
    for (let i = 0; i < board.length; i += 1) {
        const piece = board[i];
        if (piece && piece.type === "king" && piece.player === player) return i;
    }
    return -1;
}

export function isInCheck(state, player) {
    const kingAt = kingIndex(state.board, player);
    if (kingAt < 0) return true;
    const enemy = opponent(player);
    const probe = { ...state, variant: state.variant, diceType: null };
    for (let i = 0; i < probe.board.length; i += 1) {
        const piece = probe.board[i];
        if (!piece || piece.player !== enemy) continue;
        const moves = pseudoMovesFor(probe, i);
        if (moves.some((m) => m.to === kingAt)) return true;
    }
    return false;
}

export function legalMoves(state) {
    if (state.winner) return [];
    const player = state.turn;
    const moves = [];
    for (let i = 0; i < state.board.length; i += 1) {
        const piece = state.board[i];
        if (!piece || piece.player !== player) continue;
        if (state.variant.dice && state.diceType && piece.type !== state.diceType) continue;
        for (const move of pseudoMovesFor(state, i)) {
            const test = cloneState(state);
            applyOnBoard(test, move);
            if (!isInCheck(test, player)) moves.push(move);
        }
    }
    return moves;
}

function promotionTypeFor(x) {
    return x === 6 ? "anqa" : BACK_RANK[x];
}

function applyOnBoard(state, move) {
    const piece = state.board[move.from];
    const captured = state.board[move.to];
    state.board[move.to] = piece;
    state.board[move.from] = null;
    piece.moved = true;
    if (piece.type === "pawn") {
        const y = Math.floor(move.to / SIZE);
        if ((piece.player === 1 && y === SIZE - 1) || (piece.player === 2 && y === 0)) {
            piece.type = promotionTypeFor(move.to % SIZE);
        }
    }
    return captured;
}

export function rollDiceType(state, rng) {
    const next = cloneState(state);
    const roll = 1 + Math.floor(rng() * 8);
    next.diceType = DICE_TYPES[roll - 1];
    return next;
}

export function applyMove(state, move, options) {
    if (state.winner) return state;
    const next = cloneState(state);
    const mover = next.turn;
    const movedPiece = state.board[move.from];
    const isPawnMove = !!movedPiece && movedPiece.type === "pawn";
    const isCapture = !!state.board[move.to];
    applyOnBoard(next, move);
    next.diceType = null;
    const foe = opponent(mover);
    next.turn = foe;
    const foeKing = kingIndex(next.board, foe);
    if (foeKing < 0) {
        next.winner = mover;
        return next;
    }
    if (options?.skipTerminalCheck) return next;
    const foeMoves = legalMoves(next);
    if (foeMoves.length === 0) {
        next.winner = mover; // checkmate or stalemate: the mover wins
    }
    if (!next.winner) {
        next.quietPlies = (isCapture || isPawnMove) ? 0 : (next.quietPlies || 0) + 1;
        next.history = [...next.history, signatureOf(next)];
        if (repetitionDraw(next)) next.winner = -1; // threefold repetition / quiet limit: draw
    }
    return next;
}

export function passDiceTurn(state) {
    const next = cloneState(state);
    next.diceType = null;
    next.turn = opponent(next.turn);
    next.quietPlies = (next.quietPlies || 0) + 1;
    next.history = [...next.history, signatureOf(next)];
    if (!next.winner && repetitionDraw(next)) next.winner = -1;
    return next;
}

function evaluateFor(state, rootPlayer) {
    if (state.winner === -1) return 0;
    if (state.winner) return state.winner === rootPlayer ? MATE : -MATE;
    let score = 0;
    for (let i = 0; i < state.board.length; i += 1) {
        const piece = state.board[i];
        if (!piece) continue;
        const value = VALUES[piece.type] || 0;
        const sign = piece.player === rootPlayer ? 1 : -1;
        score += sign * value;
        if (piece.type === "pawn") {
            const y = Math.floor(i / SIZE);
            const adv = piece.player === 1 ? y : (SIZE - 1 - y);
            score += sign * adv * 2;
        }
    }
    return score;
}

function orderMoves(state, moves) {
    return [...moves].sort((a, b) => {
        const va = state.board[a.to] ? VALUES[state.board[a.to].type] : 0;
        const vb = state.board[b.to] ? VALUES[state.board[b.to].type] : 0;
        return vb - va;
    });
}

function search(state, rootPlayer, depth, alpha, beta) {
    if (state.winner === -1) return 0;
    if (state.winner) return state.winner === rootPlayer ? MATE + depth : -(MATE + depth);
    if (depth <= 0) return evaluateFor(state, rootPlayer);
    let moves = legalMoves(state);
    if (moves.length === 0) {
        return state.turn === rootPlayer ? -(MATE + depth) : MATE + depth;
    }
    moves = orderMoves(state, moves);
    const captures = moves.filter((m) => !!state.board[m.to]);
    const quiet = moves.filter((m) => !state.board[m.to]).slice(0, 20);
    const candidates = [...captures, ...quiet];
    const maximizing = state.turn === rootPlayer;
    let best = maximizing ? -Infinity : Infinity;
    for (const move of candidates) {
        const value = search(applyMove(state, move, { skipTerminalCheck: true }), rootPlayer, depth - 1, alpha, beta);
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
    const depth = Math.min(level.depth, 2);
    const scored = moves.map((move) => {
        const child = applyMove(state, move, { skipTerminalCheck: true });
        const score = depth <= 0
            ? evaluateFor(child, state.turn)
            : search(child, state.turn, depth - 1, -Infinity, Infinity);
        return { move, score };
    });
    return chooseScoredMove(scored, level, rng);
}