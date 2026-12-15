// Escaques core (DOM-independent): the astrology chess of the Libro de los
// juegos, reconstructed on its zodiac ring board (12 sectors x 8 circles).
// Four armies compete; pawns march toward the centre; capturing a king
// eliminates that army. Variant switches the queen between ferz steps and
// ring-bishop slides.

import { difficultyById, chooseScoredMove } from "./medieval-util.mjs";

export const ESCAQUES_VARIANTS = Object.freeze([
    Object.freeze({ id: "ferz", label: "古式（クイーン＝フェルツ）", queenMode: "ferz" }),
    Object.freeze({ id: "bishop", label: "近代式（クイーン＝ビショップ）", queenMode: "bishop" })
]);

const RINGS = 8;
const SECTORS = 12;
const VALUES = { pawn: 100, rook: 500, knight: 300, alfil: 300, queen: 400, king: 20000 };

function variantById(id) {
    const found = ESCAQUES_VARIANTS.find((v) => v.id === id);
    if (!found) throw new RangeError("Unknown Escaques variant: " + id);
    return found;
}

export function indexOf(ring, sector) {
    return ring * SECTORS + ((sector % SECTORS) + SECTORS) % SECTORS;
}

function inRing(ring) {
    return ring >= 0 && ring < RINGS;
}

function wrap(sector) {
    return ((sector % SECTORS) + SECTORS) % SECTORS;
}

export function createGame(variantId) {
    const variant = variantById(variantId || "ferz");
    const board = new Array(RINGS * SECTORS).fill(null);
    const border = [0, 3, 6, 9];
    // Each army owns a disjoint three-sector block of the zodiac ring:
    // ring 7: rook, queen, king; ring 6: alfil, knight, pawn;
    // rings 5 and 4: three pawns each (seven pawns in total).
    const layout = [
        { ring: 7, offset: 0, type: "rook" },
        { ring: 7, offset: 1, type: "queen" },
        { ring: 7, offset: 2, type: "king" },
        { ring: 6, offset: 0, type: "alfil" },
        { ring: 6, offset: 1, type: "knight" },
        { ring: 6, offset: 2, type: "pawn" },
        { ring: 5, offset: 0, type: "pawn" },
        { ring: 5, offset: 1, type: "pawn" },
        { ring: 5, offset: 2, type: "pawn" },
        { ring: 4, offset: 0, type: "pawn" },
        { ring: 4, offset: 1, type: "pawn" },
        { ring: 4, offset: 2, type: "pawn" }
    ];
    for (let player = 1; player <= 4; player += 1) {
        const base = border[player - 1];
        for (const spot of layout) {
            board[indexOf(spot.ring, base + spot.offset)] = { type: spot.type, player };
        }
    }
    return {
        variant,
        board,
        turn: 1,
        alive: [true, true, true, true],
        winner: 0
    };
}

function cloneState(state) {
    return {
        variant: state.variant,
        board: state.board.map((piece) => (piece ? { ...piece } : null)),
        turn: state.turn,
        alive: [...state.alive],
        winner: state.winner
    };
}

function slideRing(board, ring, sector, player, moves) {
    for (const ds of [1, -1]) {
        let s = sector + ds;
        for (let step = 1; step < SECTORS; step += 1) {
            const target = board[indexOf(ring, s)];
            if (!target) {
                moves.push({ from: indexOf(ring, sector), to: indexOf(ring, s) });
            } else {
                if (target.player !== player) moves.push({ from: indexOf(ring, sector), to: indexOf(ring, s) });
                break;
            }
            s += ds;
        }
    }
}

function slideRadial(board, ring, sector, player, moves) {
    for (const dr of [1, -1]) {
        let r = ring + dr;
        while (inRing(r)) {
            const target = board[indexOf(r, sector)];
            if (!target) {
                moves.push({ from: indexOf(ring, sector), to: indexOf(r, sector) });
            } else {
                if (target.player !== player) moves.push({ from: indexOf(ring, sector), to: indexOf(r, sector) });
                break;
            }
            r += dr;
        }
    }
}

function slideDiagonal(board, ring, sector, player, moves) {
    for (const dr of [1, -1]) {
        for (const ds of [1, -1]) {
            let r = ring + dr;
            let s = sector + ds;
            while (inRing(r)) {
                const target = board[indexOf(r, s)];
                if (!target) {
                    moves.push({ from: indexOf(ring, sector), to: indexOf(r, s) });
                } else {
                    if (target.player !== player) moves.push({ from: indexOf(ring, sector), to: indexOf(r, s) });
                    break;
                }
                r += dr;
                s += ds;
            }
        }
    }
}

function leapTo(board, ring, sector, player, offsets, moves) {
    for (const [dr, ds] of offsets) {
        const r = ring + dr;
        if (!inRing(r)) continue;
        const s = wrap(sector + ds);
        const target = board[indexOf(r, s)];
        if (!target || target.player !== player) {
            moves.push({ from: indexOf(ring, sector), to: indexOf(r, s) });
        }
    }
}

function pseudoMovesFor(state, index) {
    const board = state.board;
    const piece = board[index];
    if (!piece) return [];
    const ring = Math.floor(index / SECTORS);
    const sector = index % SECTORS;
    const moves = [];
    switch (piece.type) {
        case "king":
            leapTo(board, ring, sector, piece.player,
                [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]], moves);
            break;
        case "queen":
            if (state.variant.queenMode === "bishop") slideDiagonal(board, ring, sector, piece.player, moves);
            else leapTo(board, ring, sector, piece.player, [[1, 1], [1, -1], [-1, 1], [-1, -1]], moves);
            break;
        case "alfil":
            leapTo(board, ring, sector, piece.player, [[2, 2], [2, -2], [-2, 2], [-2, -2]], moves);
            break;
        case "knight":
            leapTo(board, ring, sector, piece.player,
                [[1, 2], [1, -2], [2, 1], [2, -1], [-1, 2], [-1, -2], [-2, 1], [-2, -1]], moves);
            break;
        case "rook":
            slideRing(board, ring, sector, piece.player, moves);
            slideRadial(board, ring, sector, piece.player, moves);
            break;
        case "pawn": {
            const forward = ring - 1;
            if (inRing(forward) && !board[indexOf(forward, sector)]) {
                moves.push({ from: index, to: indexOf(forward, sector) });
            }
            if (inRing(forward)) {
                for (const ds of [-1, 1]) {
                    const target = board[indexOf(forward, sector + ds)];
                    if (target && target.player !== piece.player) {
                        moves.push({ from: index, to: indexOf(forward, sector + ds) });
                    }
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
    if (state.alive.filter(Boolean).length <= 1) {
        state.winner = state.alive.indexOf(true) + 1;
        return;
    }
    let next = state.turn;
    for (let guard = 0; guard < 8; guard += 1) {
        next = (next % 4) + 1;
        if (!state.alive[next - 1]) continue;
        if (legalMovesFor(state, next).length === 0) {
            eliminate(state, next);
            if (state.alive.filter(Boolean).length <= 1) {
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
    const next = cloneState(state);
    const piece = next.board[move.from];
    if (!piece) throw new RangeError("No piece at from-cell");
    const captured = next.board[move.to];
    next.board[move.to] = piece;
    next.board[move.from] = null;
    if (piece.type === "pawn") {
        const ring = Math.floor(move.to / SECTORS);
        if (ring === 0) piece.type = "queen";
    }
    if (captured && captured.type === "king") {
        eliminate(next, captured.player);
    }
    advanceTurn(next);
    return next;
}

function evaluateFor(state, rootPlayer) {
    if (state.winner) return state.winner === rootPlayer ? 1000000 : -1000000;
    if (!state.alive[rootPlayer - 1]) return -1000000;
    const totals = [0, 0, 0, 0];
    for (const piece of state.board) {
        if (!piece) continue;
        totals[piece.player - 1] += VALUES[piece.type] || 0;
    }
    let bestOther = 0;
    for (let p = 1; p <= 4; p += 1) {
        if (p !== rootPlayer && state.alive[p - 1]) bestOther = Math.max(bestOther, totals[p - 1]);
    }
    return totals[rootPlayer - 1] - bestOther;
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