// Nine Men's Morris core (DOM-independent).
// Variants: standard 9 (24 points, flying at 3 pieces), no-fly 9,
// and 6 Men's Morris (16 points, 6 pieces, flying at 3).

import { difficultyById, chooseScoredMove } from "./medieval-util.mjs";

export const MORRIS_VARIANTS = Object.freeze([
    Object.freeze({ id: "standard", label: "九目並び（標準）", squares: 3, pieces: 9, flying: true }),
    Object.freeze({ id: "nofly", label: "九目並び（飛びなし）", squares: 3, pieces: 9, flying: false }),
    Object.freeze({ id: "morris6", label: "六目並び（小盤）", squares: 2, pieces: 6, flying: true })
]);

const MATE = 100000;

function variantById(id) {
    const found = MORRIS_VARIANTS.find((v) => v.id === id);
    if (!found) throw new RangeError("Unknown Morris variant: " + id);
    return found;
}

// Board geometry on a 0..6 grid. Each square contributes 8 points ordered
// clockwise starting at the bottom-left corner:
// 0:(i,i) 1:(3,i) 2:(6-i,i) 3:(6-i,3) 4:(6-i,6-i) 5:(3,6-i) 6:(i,6-i) 7:(i,3)
export function buildBoard(squares) {
    const insets = squares === 3 ? [0, 1, 2] : [0, 2];
    const points = [];
    for (const i of insets) {
        points.push(
            [i, i], [3, i], [6 - i, i], [6 - i, 3],
            [6 - i, 6 - i], [3, 6 - i], [i, 6 - i], [i, 3]
        );
    }
    const adjacency = points.map(() => []);
    const link = (a, b) => {
        adjacency[a].push(b);
        adjacency[b].push(a);
    };
    const mills = [];
    for (let s = 0; s < squares; s += 1) {
        const base = s * 8;
        for (let k = 0; k < 8; k += 1) link(base + k, base + ((k + 1) % 8));
        mills.push(
            [base + 0, base + 1, base + 2],
            [base + 2, base + 3, base + 4],
            [base + 4, base + 5, base + 6],
            [base + 6, base + 7, base + 0]
        );
    }
    for (let s = 0; s + 1 < squares; s += 1) {
        for (const mid of [1, 3, 5, 7]) link(s * 8 + mid, (s + 1) * 8 + mid);
    }
    if (squares === 3) {
        for (const mid of [1, 3, 5, 7]) mills.push([mid, 8 + mid, 16 + mid]);
    }
    return { points, adjacency, mills };
}

export function createGame(variantId) {
    const variant = variantById(variantId || "standard");
    const boardDef = buildBoard(variant.squares);
    return {
        variant,
        boardDef,
        board: new Array(boardDef.points.length).fill(0),
        turn: 1,
        hand: [variant.pieces, variant.pieces],
        awaitingRemoval: false,
        winner: 0,
        history: [],
        quietPlies: 0
    };
}

function signatureOf(state) {
    return state.turn + "|" + (state.awaitingRemoval ? 1 : 0) + "|" + state.hand.join(",") + "|" + state.board.join("");
}

const QUIET_LIMIT = 50;

function checkRepetitionDraw(state) {
    if (state.winner || state.awaitingRemoval) return false;
    if (state.hand[0] > 0 || state.hand[1] > 0) return false;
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

export function isMillAt(boardDef, board, index, player) {
    for (const mill of boardDef.mills) {
        if (mill.includes(index) && mill.every((i) => board[i] === player)) return true;
    }
    return false;
}

function cloneState(state) {
    return {
        variant: state.variant,
        boardDef: state.boardDef,
        board: [...state.board],
        turn: state.turn,
        hand: [...state.hand],
        awaitingRemoval: state.awaitingRemoval,
        winner: state.winner,
        history: state.history ? [...state.history] : [],
        quietPlies: state.quietPlies || 0
    };
}

export function legalActions(state) {
    if (state.winner) return [];
    const me = state.turn;
    const opp = 3 - me;
    const board = state.board;
    if (state.awaitingRemoval) {
        const oppPieces = [];
        const removable = [];
        for (let i = 0; i < board.length; i += 1) {
            if (board[i] === opp) {
                oppPieces.push(i);
                if (!isMillAt(state.boardDef, board, i, opp)) removable.push(i);
            }
        }
        const targets = removable.length > 0 ? removable : oppPieces;
        return targets.map((to) => ({ kind: "remove", to }));
    }
    const actions = [];
    const handLeft = state.hand[me - 1];
    if (handLeft > 0) {
        for (let i = 0; i < board.length; i += 1) {
            if (board[i] === 0) actions.push({ kind: "place", to: i });
        }
        return actions;
    }
    const myCount = countPieces(board, me);
    const flying = state.variant.flying && myCount === 3;
    for (let i = 0; i < board.length; i += 1) {
        if (board[i] !== me) continue;
        if (flying) {
            for (let d = 0; d < board.length; d += 1) {
                if (board[d] === 0) actions.push({ kind: "move", from: i, to: d });
            }
        } else {
            for (const d of state.boardDef.adjacency[i]) {
                if (board[d] === 0) actions.push({ kind: "move", from: i, to: d });
            }
        }
    }
    return actions;
}

function endTurn(state) {
    state.turn = 3 - state.turn;
    if (state.winner) return;
    const next = state.turn;
    const nextIndex = next - 1;
    if (state.hand[nextIndex] === 0 && countPieces(state.board, next) < 3) {
        state.winner = 3 - next;
        return;
    }
    if (state.hand[nextIndex] === 0 && legalActions(state).length === 0) {
        state.winner = 3 - next;
    }
}

export function applyAction(state, action) {
    const next = cloneState(state);
    const me = next.turn;
    if (action.kind === "remove") {
        next.board[action.to] = 0;
        next.awaitingRemoval = false;
        next.quietPlies = 0;
        endTurn(next);
    } else if (action.kind === "place") {
        next.board[action.to] = me;
        next.hand[me - 1] -= 1;
        next.quietPlies = 0;
        if (isMillAt(next.boardDef, next.board, action.to, me)) {
            next.awaitingRemoval = true;
        } else {
            endTurn(next);
        }
    } else if (action.kind === "move") {
        next.board[action.from] = 0;
        next.board[action.to] = me;
        if (isMillAt(next.boardDef, next.board, action.to, me)) {
            next.awaitingRemoval = true;
            next.quietPlies = 0;
        } else {
            next.quietPlies += 1;
            endTurn(next);
        }
    } else {
        throw new RangeError("Unknown Morris action: " + action.kind);
    }
    if (!next.winner && !next.awaitingRemoval && next.hand[0] === 0 && next.hand[1] === 0) {
        next.history.push(signatureOf(next));
        if (checkRepetitionDraw(next)) next.winner = -1;
    }
    return next;
}

function evaluateTurn(state) {
    const me = state.turn;
    const opp = 3 - me;
    const board = state.board;
    const myCount = countPieces(board, me);
    const oppCount = countPieces(board, opp);
    let score = (myCount - oppCount) * 100;
    score += (state.hand[me - 1] - state.hand[opp - 1]) * 40;
    for (const mill of state.boardDef.mills) {
        let mine = 0;
        let theirs = 0;
        let empty = 0;
        for (const i of mill) {
            if (board[i] === me) mine += 1;
            else if (board[i] === opp) theirs += 1;
            else empty += 1;
        }
        if (theirs === 0) {
            if (mine === 3) score += 30;
            else if (mine === 2 && empty === 1) score += 18;
            else if (mine === 1) score += 4;
        } else if (mine === 0) {
            if (theirs === 3) score -= 30;
            else if (theirs === 2 && empty === 1) score -= 18;
            else if (theirs === 1) score -= 4;
        }
    }
    let myMobility = 0;
    let oppMobility = 0;
    const mobility = (player) => {
        let total = 0;
        for (let i = 0; i < board.length; i += 1) {
            if (board[i] !== player) continue;
            for (const d of state.boardDef.adjacency[i]) {
                if (board[d] === 0) total += 1;
            }
        }
        return total;
    };
    if (state.hand[me - 1] === 0) myMobility = mobility(me);
    if (state.hand[opp - 1] === 0) oppMobility = mobility(opp);
    score += (myMobility - oppMobility) * 3;
    return score;
}

function evaluateFor(state, player) {
    const saved = state.turn;
    state.turn = player;
    const value = evaluateTurn(state);
    state.turn = saved;
    return value;
}

// Root-perspective minimax: the turn does not always alternate (a mill keeps
// the turn for the removal), so nodes maximize or minimize by side to move
// relative to the root player instead of negamax sign flips.
function search(state, rootPlayer, depth, alpha, beta) {
    if (state.winner) {
        if (state.winner === -1) return 0;
        return state.winner === rootPlayer ? MATE + depth : -(MATE + depth);
    }
    if (depth <= 0) return evaluateFor(state, rootPlayer);
    const actions = legalActions(state);
    if (actions.length === 0) {
        return state.turn === rootPlayer ? -(MATE + depth) : MATE + depth;
    }
    const maximizing = state.turn === rootPlayer;
    let best = maximizing ? -Infinity : Infinity;
    for (const action of actions) {
        const value = search(applyAction(state, action), rootPlayer, depth - 1, alpha, beta);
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
    const actions = legalActions(state);
    if (actions.length === 0) return null;
    const scored = actions.map((action) => {
        const child = applyAction(state, action);
        let score;
        if (level.depth <= 0) {
            score = child.winner
                ? (child.winner === -1 ? 0 : (child.winner === state.turn ? MATE : -MATE))
                : evaluateFor(child, state.turn);
        } else {
            score = search(child, state.turn, level.depth - 1, -Infinity, Infinity);
        }
        return { move: action, score };
    });
    return chooseScoredMove(scored, level, rng);
}