// Acedrex de los cuatro tiempos core (DOM-independent): four-player chess
// from the Libro de los juegos on an 8x8 board. Each side fields a king,
// queen, alfil, knight, rook and seven pawns along its own edge. There is
// no check rule: capturing a king eliminates that whole army, and the last
// king standing wins. Variant switches the queen between the medieval ferz
// (one diagonal step) and a modern bishop slide.

import { difficultyById, chooseScoredMove } from "./medieval-util.mjs";

export const ACEDREX4_VARIANTS = Object.freeze([
    Object.freeze({ id: "ferz", label: "古式（クイーン＝フェルツ）", queenMode: "ferz" }),
    Object.freeze({ id: "bishop", label: "近代式（クイーン＝ビショップ）", queenMode: "bishop" })
]);

export const SIZE = 8;
const VALUES = { pawn: 100, rook: 500, knight: 300, alfil: 300, queen: 400, king: 20000 };
const DIRS_FORWARD = { 1: [0, 1], 2: [1, 0], 3: [0, -1], 4: [-1, 0] };

function variantById(id) {
    const found = ACEDREX4_VARIANTS.find((v) => v.id === id);
    if (!found) throw new RangeError("Unknown four-player chess variant: " + id);
    return found;
}

export function indexOf(x, y) {
    return y * SIZE + x;
}

function inBoard(x, y) {
    return x >= 0 && x < SIZE && y >= 0 && y < SIZE;
}

// Quadrant army layout (the Libro miniature divides the board into four
// coloured 4x4 quadrants). Local (u,v) inside the 4x4 home quadrant:
// back edge pieces rook/knight/alfil/queen, king on the corner column,
// seven pawns filling the inner cells.
const LOCAL_BACK = [
    { u: 0, v: 0, type: "rook" },
    { u: 1, v: 0, type: "knight" },
    { u: 2, v: 0, type: "alfil" },
    { u: 3, v: 0, type: "queen" },
    { u: 0, v: 1, type: "king" }
];
const LOCAL_PAWNS = [[1, 1], [2, 1], [3, 1], [1, 2], [2, 2], [3, 2], [3, 3]];

function placeFor(player, u, v) {
    if (player === 1) return { x: u, y: v };
    if (player === 2) return { x: v, y: 7 - u };
    if (player === 3) return { x: 7 - u, y: 7 - v };
    return { x: 7 - v, y: u };
}

export function createGame(variantId) {
    const variant = variantById(variantId || "ferz");
    const board = new Array(SIZE * SIZE).fill(null);
    for (let player = 1; player <= 4; player += 1) {
        for (const spot of LOCAL_BACK) {
            const { x, y } = placeFor(player, spot.u, spot.v);
            board[indexOf(x, y)] = { type: spot.type, player };
        }
        for (const [u, v] of LOCAL_PAWNS) {
            const { x, y } = placeFor(player, u, v);
            board[indexOf(x, y)] = { type: "pawn", player };
        }
    }
    const initial = {
        variant,
        board,
        turn: 1,
        alive: [true, true, true, true],
        winner: 0,
        history: [],
        quietPlies: 0
    };
    initial.history = [signatureOf(initial)];
    return initial;
}

function signatureOf(state) {
    let sig = state.turn + "|" + state.alive.map((a) => (a ? "1" : "0")).join("") + "|";
    for (const p of state.board) sig += p ? p.player + (p.type === "knight" ? "n" : p.type[0]) : ".";
    return sig;
}

const QUIET_LIMIT = 100;

function checkRepetitionDraw(state) {
    if ((state.quietPlies || 0) >= QUIET_LIMIT) return true;
    const sig = signatureOf(state);
    let count = 0;
    for (const entry of state.history || []) {
        if (entry === sig) count += 1;
    }
    return count >= 3;
}

function cloneState(state) {
    return {
        variant: state.variant,
        board: state.board.map((piece) => (piece ? { ...piece } : null)),
        turn: state.turn,
        alive: [...state.alive],
        winner: state.winner,
        history: state.history ? [...state.history] : [],
        quietPlies: state.quietPlies || 0
    };
}

const ORTHO = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const DIAG = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
const ALL8 = [...ORTHO, ...DIAG];
const KNIGHT = [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]];

function slide(board, x, y, player, dirs, moves) {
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

function leap(board, x, y, player, offsets, moves) {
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

function pseudoMovesFor(state, index) {
    const board = state.board;
    const piece = board[index];
    if (!piece) return [];
    const x = index % SIZE;
    const y = Math.floor(index / SIZE);
    const moves = [];
    switch (piece.type) {
        case "king":
            leap(board, x, y, piece.player, ALL8, moves);
            break;
        case "queen":
            if (state.variant.queenMode === "bishop") slide(board, x, y, piece.player, DIAG, moves);
            else leap(board, x, y, piece.player, DIAG, moves);
            break;
        case "alfil":
            leap(board, x, y, piece.player, [[2, 2], [2, -2], [-2, 2], [-2, -2]], moves);
            break;
        case "knight":
            leap(board, x, y, piece.player, KNIGHT, moves);
            break;
        case "rook":
            slide(board, x, y, piece.player, ORTHO, moves);
            break;
        case "pawn": {
            const [dx, dy] = DIRS_FORWARD[piece.player];
            const fx = x + dx;
            const fy = y + dy;
            if (inBoard(fx, fy) && !board[indexOf(fx, fy)]) {
                moves.push({ from: index, to: indexOf(fx, fy) });
            }
            const side = Math.abs(dx) === 1 ? [0, 1] : [1, 0];
            for (const s of [-1, 1]) {
                const cx = fx + side[0] * s;
                const cy = fy + side[1] * s;
                if (!inBoard(cx, cy)) continue;
                const target = board[indexOf(cx, cy)];
                if (target && target.player !== piece.player) {
                    moves.push({ from: index, to: indexOf(cx, cy) });
                }
            }
            break;
        }
        default:
            break;
    }
    return moves;
}

export function legalMovesFor(state, player) {
    if (state.winner || !state.alive[player - 1]) return [];
    const moves = [];
    for (let i = 0; i < state.board.length; i += 1) {
        const piece = state.board[i];
        if (!piece || piece.player !== player) continue;
        moves.push(...pseudoMovesFor(state, i));
    }
    return moves;
}

function eliminate(state, player) {
    state.alive[player - 1] = false;
    for (let i = 0; i < state.board.length; i += 1) {
        const piece = state.board[i];
        if (piece && piece.player === player) state.board[i] = null;
    }
}

function advanceTurn(state) {
    let remaining = state.alive.filter(Boolean).length;
    if (remaining <= 1) {
        state.winner = state.alive.indexOf(true) + 1;
        return;
    }
    let next = state.turn;
    for (let guard = 0; guard < 8; guard += 1) {
        next = (next % 4) + 1;
        if (!state.alive[next - 1]) continue;
        if (legalMovesFor(state, next).length === 0) {
            eliminate(state, next);
            remaining -= 1;
            if (remaining <= 1) {
                state.winner = state.alive.indexOf(true) + 1;
                state.turn = state.winner;
                return;
            }
            continue;
        }
        state.turn = next;
        return;
    }
    state.turn = next;
}

export function applyMove(state, move) {
    if (state.winner) return state;
    const next = cloneState(state);
    const piece = next.board[move.from];
    if (!piece) throw new RangeError("No piece at from-square");
    const captured = next.board[move.to];
    next.board[move.to] = piece;
    next.board[move.from] = null;
    let promoted = false;
    if (piece.type === "pawn") {
        const [dx, dy] = DIRS_FORWARD[piece.player];
        const fx = move.to % SIZE;
        const fy = Math.floor(move.to / SIZE);
        const far = (dx === 1 && fx === 7) || (dx === -1 && fx === 0) ||
            (dy === 1 && fy === 7) || (dy === -1 && fy === 0);
        if (far) {
            piece.type = "queen";
            promoted = true;
        }
    }
    if (captured && captured.type === "king") {
        eliminate(next, captured.player);
    }
    next.quietPlies = (captured || promoted) ? 0 : (next.quietPlies + 1);
    advanceTurn(next);
    if (!next.winner) {
        next.history.push(signatureOf(next));
        if (checkRepetitionDraw(next)) next.winner = -1;
    }
    return next;
}

function evaluateFor(state, rootPlayer) {
    if (state.winner) {
        if (state.winner === -1) return 0;
        return state.winner === rootPlayer ? 1000000 : -1000000;
    }
    if (!state.alive[rootPlayer - 1]) return -1000000;
    const totals = [0, 0, 0, 0];
    let advance = 0;
    for (let i = 0; i < state.board.length; i += 1) {
        const piece = state.board[i];
        if (!piece) continue;
        totals[piece.player - 1] += VALUES[piece.type] || 0;
        if (piece.player === rootPlayer && piece.type === "pawn") {
            const x = i % SIZE;
            const y = Math.floor(i / SIZE);
            const [dx, dy] = DIRS_FORWARD[rootPlayer];
            const dist = (dx === 1 ? x : dx === -1 ? 7 - x : dy === 1 ? y : 7 - y);
            advance += dist;
        }
    }
    const mine = totals[rootPlayer - 1];
    let bestOther = 0;
    let sumOther = 0;
    for (let p = 1; p <= 4; p += 1) {
        if (p !== rootPlayer && state.alive[p - 1]) {
            bestOther = Math.max(bestOther, totals[p - 1]);
            sumOther += totals[p - 1];
        }
    }
    return mine - bestOther * 0.7 - sumOther * 0.15 + advance * 2;
}

export function chooseAiMove(state, difficultyId, rng, playerOverride) {
    const level = difficultyById(difficultyId);
    const player = playerOverride || state.turn;
    const moves = legalMovesFor(state, player);
    if (moves.length === 0) return null;
    const scored = moves.map((move) => {
        const proto = cloneState(state);
        proto.turn = player;
        const child = applyMove(proto, move);
        return { move, score: evaluateFor(child, player) };
    });
    return chooseScoredMove(scored, level, rng);
}