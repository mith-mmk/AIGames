// Rithmomachia core (DOM-independent): the medieval "battle of numbers".
// Movement by shape: rounds step 1 diagonally, triangles leap exactly 2
// orthogonally, squares slide exactly 3 orthogonally. Captures are by
// relation (meeting, assault, ambuscade, siege) and captured pieces change
// sides. Wins: De corpore (6 captures), De bonis (61 captured value), or a
// proper progression (Victoria magna) in enemy territory.

import { difficultyById, chooseScoredMove } from "./medieval-util.mjs";

export const RITHMOMACHIA_VARIANTS = Object.freeze([
    Object.freeze({ id: "standard", label: "完全ルール", beginner: false }),
    Object.freeze({ id: "beginner", label: "入門ルール", beginner: true })
]);

const MATE = 100000;
const DE_CORPORE_TARGET = 6;
const DE_BONIS_TARGET = 61;
export const BOARD_W = 8;
export const BOARD_H = 16;

function variantById(id) {
    const found = RITHMOMACHIA_VARIANTS.find((v) => v.id === id);
    if (!found) throw new RangeError("Unknown Rithmomachia variant: " + id);
    return found;
}

const WHITE_PYRAMID_PARTS = Object.freeze([
    Object.freeze({ shape: "square", value: 36 }),
    Object.freeze({ shape: "square", value: 25 }),
    Object.freeze({ shape: "triangle", value: 16 }),
    Object.freeze({ shape: "triangle", value: 9 }),
    Object.freeze({ shape: "round", value: 4 }),
    Object.freeze({ shape: "round", value: 1 })
]);
const BLACK_PYRAMID_PARTS = Object.freeze([
    Object.freeze({ shape: "square", value: 64 }),
    Object.freeze({ shape: "square", value: 49 }),
    Object.freeze({ shape: "triangle", value: 36 }),
    Object.freeze({ shape: "triangle", value: 25 }),
    Object.freeze({ shape: "round", value: 16 })
]);

function pyramidValue(parts) {
    return parts.reduce((sum, part) => sum + part.value, 0);
}

export function createGame(variantId) {
    const variant = variantById(variantId || "standard");
    const pieces = [];
    let nextId = 1;
    const add = (shape, value, owner, x, y, parts) => {
        pieces.push({
            id: nextId, shape, value, owner, x, y,
            parts: parts || null
        });
        nextId += 1;
    };
    // White deployment (ranks 0-3), mirrored 180 degrees for Black.
    const squaresW = [15, 35, 45];
    const trianglesW = [3, 5, 7];
    const roundsW = [2, 6, 8];
    const squaresB = [12, 20, 28];
    const trianglesB = [2, 4, 6];
    const roundsB = [3, 5, 7];
    const files = [1, 3, 5];
    files.forEach((f, i) => {
        add("square", squaresW[i], 1, f, 0);
        add("triangle", trianglesW[i], 1, f, 1);
        add("round", roundsW[i], 1, f, 2);
        add("square", squaresB[i], 2, 7 - f, 15);
        add("triangle", trianglesB[i], 2, 7 - f, 14);
        add("round", roundsB[i], 2, 7 - f, 13);
    });
    add("pyramid", pyramidValue(WHITE_PYRAMID_PARTS), 1, 4, 3, WHITE_PYRAMID_PARTS.map((p) => ({ ...p })));
    add("pyramid", pyramidValue(BLACK_PYRAMID_PARTS), 2, 3, 12, BLACK_PYRAMID_PARTS.map((p) => ({ ...p })));
    return {
        variant,
        pieces,
        turn: 1,
        captures: [0, 0],
        capturedValue: [0, 0],
        winner: 0,
        lastAction: null
    };
}

function cloneState(state) {
    return {
        variant: state.variant,
        pieces: state.pieces.map((p) => ({
            ...p,
            parts: p.parts ? p.parts.map((part) => ({ ...part })) : null
        })),
        turn: state.turn,
        captures: [...state.captures],
        capturedValue: [...state.capturedValue],
        winner: state.winner,
        lastAction: state.lastAction
    };
}

export function pieceAt(state, x, y) {
    return state.pieces.find((p) => p.x === x && p.y === y) || null;
}

export function pieceById(state, id) {
    return state.pieces.find((p) => p.id === id) || null;
}

function occupancyMap(state) {
    const map = new Map();
    for (const piece of state.pieces) map.set(piece.x + "," + piece.y, piece);
    return map;
}

function shapesOf(piece) {
    if (piece.shape === "pyramid" && piece.parts) {
        return [...new Set(piece.parts.map((part) => part.shape))];
    }
    return [piece.shape];
}

function moveKinds(piece) {
    const kinds = [];
    for (const shape of shapesOf(piece)) {
        if (shape === "round") kinds.push({ steps: 1, diagonal: true, slide: false });
        else if (shape === "triangle") kinds.push({ steps: 2, diagonal: false, slide: false });
        else if (shape === "square") kinds.push({ steps: 3, diagonal: false, slide: false });
    }
    return kinds;
}

function directionsFor(piece) {
    const dirs = [];
    for (const shape of shapesOf(piece)) {
        if (shape === "round") dirs.push({ dx: 1, dy: 1 }, { dx: 1, dy: -1 }, { dx: -1, dy: 1 }, { dx: -1, dy: -1 });
        else dirs.push({ dx: 1, dy: 0 }, { dx: -1, dy: 0 }, { dx: 0, dy: 1 }, { dx: 0, dy: -1 });
    }
    const seen = new Set();
    return dirs.filter((d) => {
        const key = d.dx + "," + d.dy;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
    });
}

function inBoard(x, y) {
    return x >= 0 && x < BOARD_W && y >= 0 && y < BOARD_H;
}

// Squares the piece could move to (ignoring whether the destination is
// occupied, which matters for meeting captures; paths follow slide rules).
export function reachableSquares(state, piece) {
    const occ = occupancyMap(state);
    const result = [];
    for (const kind of moveKinds(piece)) {
        const dirs = kind.diagonal
            ? [{ dx: 1, dy: 1 }, { dx: 1, dy: -1 }, { dx: -1, dy: 1 }, { dx: -1, dy: -1 }]
            : [{ dx: 1, dy: 0 }, { dx: -1, dy: 0 }, { dx: 0, dy: 1 }, { dx: 0, dy: -1 }];
        for (const { dx, dy } of dirs) {
            if (kind.slide) {
                let clear = true;
                for (let step = 1; step < kind.steps; step += 1) {
                    if (occ.has((piece.x + dx * step) + "," + (piece.y + dy * step))) {
                        clear = false;
                        break;
                    }
                }
                if (!clear) continue;
            }
            const tx = piece.x + dx * kind.steps;
            const ty = piece.y + dy * kind.steps;
            if (inBoard(tx, ty)) result.push({ x: tx, y: ty });
        }
    }
    return result;
}

function moveActionsFor(state, piece) {
    return reachableSquares(state, piece)
        .filter((dest) => !pieceAt(state, dest.x, dest.y))
        .map((dest) => ({ kind: "move", pieceId: piece.id, to: dest }));
}

function captureActionsFor(state, player) {
    const actions = [];
    const friends = state.pieces.filter((p) => p.owner === player);
    const foes = state.pieces.filter((p) => p.owner !== player);
    const reachByPiece = new Map();
    for (const piece of friends) {
        reachByPiece.set(piece.id, reachableSquares(state, piece));
    }
    const canReach = (piece, target) =>
        (reachByPiece.get(piece.id) || []).some((sq) => sq.x === target.x && sq.y === target.y);
    for (const victim of foes) {
        const direct = [];
        const meetingPairs = new Set();
        for (const attacker of friends) {
            if (!canReach(attacker, victim)) continue;
            if (attacker.value === victim.value) {
                actions.push({ kind: "capture", pieceId: attacker.id, partnerId: null, targetId: victim.id, method: "meeting" });
                direct.push(attacker);
                meetingPairs.add(attacker.id + "->" + victim.id);
            }
        }
        if (!state.variant.beginner) {
            for (const attacker of friends) {
                for (const dir of directionsFor(attacker)) {
                    for (let dist = 1; dist < 16; dist += 1) {
                        const tx = attacker.x + dir.dx * dist;
                        const ty = attacker.y + dir.dy * dist;
                        if (!inBoard(tx, ty)) break;
                        const occupant = pieceAt(state, tx, ty);
                        if (occupant) {
                            // Assault: attacker value times the number of vacant
                            // squares between the pieces equals the victim value.
                            if (occupant.id === victim.id && attacker.value * (dist - 1) === victim.value &&
                                attacker.value < victim.value && !meetingPairs.has(attacker.id + "->" + victim.id)) {
                                actions.push({ kind: "capture", pieceId: attacker.id, partnerId: null, targetId: victim.id, method: "assault" });
                            }
                            break;
                        }
                    }
                }
            }
            if (direct.length === 0) {
                const reachers = friends.filter((p) => canReach(p, victim));
                for (let i = 0; i < reachers.length; i += 1) {
                    for (let j = i + 1; j < reachers.length; j += 1) {
                        if (reachers[i].value + reachers[j].value === victim.value) {
                            actions.push({
                                kind: "capture", pieceId: reachers[i].id, partnerId: reachers[j].id,
                                targetId: victim.id, method: "ambuscade"
                            });
                        }
                    }
                }
            }
        }
    }
    return actions;
}

export function legalActions(state) {
    if (state.winner) return [];
    const player = state.turn;
    const actions = [];
    for (const piece of state.pieces) {
        if (piece.owner !== player) continue;
        actions.push(...moveActionsFor(state, piece));
    }
    actions.push(...captureActionsFor(state, player));
    return actions;
}

function progressionTypes(a, b, c) {
    const types = [];
    if (a + c === 2 * b) types.push("A");
    if (b * b === a * c) types.push("G");
    if (2 * a * c === b * (a + c)) types.push("H");
    return types;
}

function checkProperWin(state, player) {
    const inEnemyHalf = (piece) => (player === 1 ? piece.y >= 8 : piece.y <= 7);
    const dirs = [{ dx: 1, dy: 0 }, { dx: 0, dy: 1 }, { dx: 1, dy: 1 }, { dx: 1, dy: -1 }];
    for (const dir of dirs) {
        for (let x = 0; x < BOARD_W; x += 1) {
            for (let y = 0; y < BOARD_H; y += 1) {
                const line = [];
                for (let step = 0; step < 4; step += 1) {
                    const piece = pieceAt(state, x + dir.dx * step, y + dir.dy * step);
                    if (!piece || piece.owner !== player || !inEnemyHalf(piece)) break;
                    line.push(piece.value);
                }
                if (line.length >= 3) {
                    const first = progressionTypes(line[0], line[1], line[2]);
                    if (first.includes("A")) return true; // Victoria magna
                    if (line.length === 4) {
                        const second = progressionTypes(line[1], line[2], line[3]);
                        const differs = first.some((t) => !second.includes(t)) ||
                            second.some((t) => !first.includes(t));
                        if (first.length > 0 && second.length > 0 && differs) return true; // major / excellentissima
                    }
                }
            }
        }
    }
    return false;
}

function resolveSieges(state, mover) {
    const snapshot = state.pieces.map((p) => ({ ...p }));
    const occOf = (x, y) => snapshot.find((p) => p.x === x && p.y === y) || null;
    const victims = [];
    for (const piece of snapshot) {
        if (piece.owner === mover) continue;
        let surrounded = true;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const nx = piece.x + dx;
            const ny = piece.y + dy;
            if (!inBoard(nx, ny)) continue;
            const neighbour = occOf(nx, ny);
            if (!neighbour || neighbour.owner !== mover) {
                surrounded = false;
                break;
            }
        }
        if (surrounded) victims.push(piece.id);
    }
    for (const victimId of victims) {
        const victim = state.pieces.find((p) => p.id === victimId);
        if (victim && victim.owner !== mover) {
            victim.owner = mover;
            state.captures[mover - 1] += 1;
            state.capturedValue[mover - 1] += victim.value;
            state.lastAction = { kind: "siege", targetId: victimId };
            if (state.variant.beginner && victim.shape === "pyramid") {
                state.winner = mover;
            }
        }
    }
}

export function applyAction(state, action) {
    const next = cloneState(state);
    const mover = next.turn;
    const actor = pieceById(next, action.pieceId);
    if (!actor) throw new RangeError("Unknown piece: " + action.pieceId);
    if (action.kind === "move") {
        actor.x = action.to.x;
        actor.y = action.to.y;
        next.lastAction = { kind: "move", pieceId: action.pieceId, to: { ...action.to } };
    } else if (action.kind === "capture") {
        const victim = pieceById(next, action.targetId);
        if (!victim) throw new RangeError("Unknown victim: " + action.targetId);
        victim.owner = mover;
        next.captures[mover - 1] += 1;
        next.capturedValue[mover - 1] += victim.value;
        next.lastAction = {
            kind: "capture", pieceId: action.pieceId, partnerId: action.partnerId || null,
            targetId: action.targetId, method: action.method
        };
        if (state.variant.beginner && victim.shape === "pyramid") {
            next.winner = mover;
        }
    } else {
        throw new RangeError("Unknown Rithmomachia action: " + action.kind);
    }
    resolveSieges(next, mover);
    const foeCount = next.pieces.filter((p) => p.owner !== mover).length;
    if (!next.winner) {
        if (next.captures[mover - 1] >= DE_CORPORE_TARGET) next.winner = mover;
        else if (next.capturedValue[mover - 1] >= DE_BONIS_TARGET) next.winner = mover;
        else if (foeCount === 0) next.winner = mover;
        else if (!next.variant.beginner && checkProperWin(next, mover)) next.winner = mover;
    }
    next.turn = 3 - mover;
    return next;
}

function evaluateFor(state, rootPlayer) {
    if (state.winner) return state.winner === rootPlayer ? MATE : -MATE;
    const opp = 3 - rootPlayer;
    let score = 0;
    score += (state.capturedValue[rootPlayer - 1] - state.capturedValue[opp - 1]) * 1.6;
    score += (state.captures[rootPlayer - 1] - state.captures[opp - 1]) * 30;
    const ownedValue = (player) =>
        state.pieces.filter((p) => p.owner === player).reduce((sum, p) => sum + p.value, 0);
    score += (ownedValue(rootPlayer) - ownedValue(opp)) * 0.35;
    const advance = (player) =>
        state.pieces.filter((p) => p.owner === player)
            .reduce((sum, p) => sum + (player === 1 ? p.y : 15 - p.y), 0);
    score += (advance(rootPlayer) - advance(opp)) * 0.8;
    return score;
}

function search(state, rootPlayer, depth, alpha, beta) {
    if (state.winner) return state.winner === rootPlayer ? MATE + depth : -(MATE + depth);
    if (depth <= 0) return evaluateFor(state, rootPlayer);
    const actions = legalActions(state);
    if (actions.length === 0) return state.turn === rootPlayer ? -(MATE + depth) : MATE + depth;
    const ordered = [...actions].sort((a, b) => {
        const rank = (x) => (x.kind === "capture" ? 0 : 1);
        return rank(a) - rank(b);
    });
    const maximizing = state.turn === rootPlayer;
    let best = maximizing ? -Infinity : Infinity;
    for (const action of ordered) {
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
        const score = level.depth <= 0
            ? evaluateFor(child, state.turn)
            : search(child, state.turn, Math.min(level.depth, 3) - 1, -Infinity, Infinity);
        return { move: action, score };
    });
    return chooseScoredMove(scored, level, rng);
}