// Fox and Geese core (DOM-independent).
// 17-point cross board: a 3x3 centre block plus two-point arms.
// The fox steps or jumps over a goose; geese step one point and win by
// leaving the fox with no move. The fox wins by reducing geese to 7.

import { difficultyById, chooseScoredMove } from "./medieval-util.mjs";

export const FOX_VARIANTS = Object.freeze([
    Object.freeze({ id: "standard", label: "標準（11羽）", geese: 11, winBelow: 6, emptySpots: Object.freeze([6, 7, 8, 11, 12]) }),
    Object.freeze({ id: "sparse", label: "少羽（9羽）", geese: 9, winBelow: 5, emptySpots: Object.freeze([6, 7, 8, 11, 12, 14, 16]) })
]);

const MATE = 100000;
const QUIET_LIMIT = 50;

// Centre block (indices 0..8), then arm points:
// 9,10 north | 11,12 south | 13,14 west | 15,16 east. Centre is index 4.
export const FOX_POINTS = Object.freeze([
    [2, 2], [3, 2], [4, 2],
    [2, 3], [3, 3], [4, 3],
    [2, 4], [3, 4], [4, 4],
    [3, 1], [3, 0],
    [3, 5], [3, 6],
    [1, 3], [0, 3],
    [5, 3], [6, 3]
].map((p) => Object.freeze(p)));

const COORD_TO_INDEX = new Map(FOX_POINTS.map((p, i) => [p[0] + "," + p[1], i]));

export const FOX_ADJACENCY = buildAdjacency();

function buildAdjacency() {
    const adjacency = FOX_POINTS.map(() => []);
    const link = (a, b) => {
        if (!adjacency[a].includes(b)) adjacency[a].push(b);
        if (!adjacency[b].includes(a)) adjacency[b].push(a);
    };
    for (let a = 0; a < 9; a += 1) {
        for (let b = a + 1; b < 9; b += 1) {
            const dx = Math.abs(FOX_POINTS[a][0] - FOX_POINTS[b][0]);
            const dy = Math.abs(FOX_POINTS[a][1] - FOX_POINTS[b][1]);
            if (dx <= 1 && dy <= 1) link(a, b);
        }
    }
    link(9, 1); link(9, 10);
    link(11, 7); link(11, 12);
    link(13, 3); link(13, 14);
    link(15, 5); link(15, 16);
    link(9, 0); link(9, 2);
    link(11, 6); link(11, 8);
    link(13, 0); link(13, 6);
    link(15, 2); link(15, 8);
    return adjacency.map((list) => Object.freeze([...list].sort((a, b) => a - b)));
}

function variantById(id) {
    const found = FOX_VARIANTS.find((v) => v.id === id);
    if (!found) throw new RangeError("Unknown Fox and Geese variant: " + id);
    return found;
}

export function createGame(variantId) {
    const variant = variantById(variantId || "standard");
    const board = new Array(17).fill(0);
    const foxIndex = 4;
    board[foxIndex] = 2;
    const emptySpots = variant.emptySpots;
    for (let i = 0; i < 17; i += 1) {
        if (i !== foxIndex && !emptySpots.includes(i)) board[i] = 1;
    }
    const initial = {
        variant,
        board,
        fox: foxIndex,
        turn: "geese",
        winner: 0,
        history: [],
        quietPlies: 0
    };
    initial.history = [signatureOf(initial)];
    return initial;
}

function signatureOf(state) {
    return state.turn + "|" + state.fox + "|" + state.board.join("");
}

function checkRepetitionDraw(state) {
    if ((state.quietPlies || 0) >= QUIET_LIMIT) return true;
    const sig = signatureOf(state);
    let count = 0;
    for (const entry of state.history || []) {
        if (entry === sig) count += 1;
    }
    return count >= 3;
}

export function countGeese(board) {
    let count = 0;
    for (const cell of board) if (cell === 1) count += 1;
    return count;
}

function foxMovesFrom(board, fox) {
    const moves = [];
    for (const next of FOX_ADJACENCY[fox]) {
        if (board[next] === 0) {
            moves.push({ from: fox, to: next, captures: [] });
        }
    }
    const walkChains = (current, position, captured) => {
        const [px, py] = FOX_POINTS[position];
        for (const next of FOX_ADJACENCY[position]) {
            if (current[next] !== 1) continue;
            const [bx, by] = FOX_POINTS[next];
            const landing = COORD_TO_INDEX.get((2 * bx - px) + "," + (2 * by - py));
            if (landing === undefined || current[landing] !== 0) continue;
            if (!FOX_ADJACENCY[next].includes(landing)) continue;
            const nextBoard = [...current];
            nextBoard[position] = 0;
            nextBoard[next] = 0;
            nextBoard[landing] = 2;
            const chain = [...captured, next];
            moves.push({ from: fox, to: landing, captures: chain });
            walkChains(nextBoard, landing, chain);
        }
    };
    walkChains(board, fox, []);
    return moves;
}

function gooseMoves(board) {
    const moves = [];
    for (let i = 0; i < 17; i += 1) {
        if (board[i] !== 1) continue;
        for (const next of FOX_ADJACENCY[i]) {
            if (board[next] === 0) moves.push({ from: i, to: next, captures: [] });
        }
    }
    return moves;
}

export function legalMoves(state) {
    if (state.winner) return [];
    return state.turn === "fox" ? foxMovesFrom(state.board, state.fox) : gooseMoves(state.board);
}

function cloneState(state) {
    return {
        variant: state.variant,
        board: [...state.board],
        fox: state.fox,
        turn: state.turn,
        winner: state.winner,
        history: state.history ? [...state.history] : [],
        quietPlies: state.quietPlies || 0
    };
}

export function applyMove(state, move) {
    if (state.winner) return state;
    const next = cloneState(state);
    let capturedCount = 0;
    if (state.turn === "fox") {
        next.board[move.from] = 0;
        next.fox = move.to;
        next.board[move.to] = 2;
        const caps = move.captures || [];
        capturedCount = caps.length;
        for (const captured of caps) next.board[captured] = 0;
        next.turn = "geese";
        if (countGeese(next.board) < next.variant.winBelow) {
            next.winner = "fox";
            return next;
        }
    } else {
        next.board[move.from] = 0;
        next.fox = state.fox;
        next.board[move.to] = 1;
        next.turn = "fox";
    }
    next.quietPlies = capturedCount > 0 ? 0 : (next.quietPlies + 1);
    next.history.push(signatureOf(next));
    if (legalMoves(next).length === 0) {
        next.winner = next.turn === "fox" ? "geese" : "fox";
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
    const geese = countGeese(state.board);
    const foxMobility = foxMovesFrom(state.board, state.fox).length;
    const gooseMobility = gooseMoves(state.board).length;
    const captured = state.variant.geese - geese;
    let foxScore = captured * 120 + foxMobility * 14 - gooseMobility * 2;
    let adjacentGeese = 0;
    for (const next of FOX_ADJACENCY[state.fox]) {
        if (state.board[next] === 1) adjacentGeese += 1;
    }
    foxScore -= adjacentGeese * 7;
    return perspective === "fox" ? foxScore : -foxScore;
}

function search(state, rootSide, depth, alpha, beta) {
    if (state.winner) {
        if (state.winner === -1) return 0;
        return state.winner === rootSide ? MATE + depth : -(MATE + depth);
    }
    if (depth <= 0) return evaluateFor(state, rootSide);
    const moves = legalMoves(state);
    if (moves.length === 0) {
        return state.turn === rootSide ? -(MATE + depth) : MATE + depth;
    }
    const maximizing = state.turn === rootSide;
    let best = maximizing ? -Infinity : Infinity;
    for (const move of moves) {
        const value = search(applyMove(state, move), rootSide, depth - 1, alpha, beta);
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