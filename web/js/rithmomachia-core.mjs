// Rithmomachia core (DOM-independent): the medieval "battle of numbers".
// Movement by shape: rounds step 1 diagonally, triangles leap exactly 2
// orthogonally, squares slide exactly 3 orthogonally. Captures are by
// relation (meeting, assault, ambuscade, siege) and captured pieces change
// sides. Wins: De corpore (6 captures), De bonis (61 captured value), or a
// proper progression (Victoria magna) in enemy territory.

import { difficultyById, chooseScoredMove } from "./medieval-util.mjs";

export const RITHMOMACHIA_VARIANTS = Object.freeze([
    Object.freeze({ id: "historical", label: "史実ルール", beginner: false }),
    Object.freeze({ id: "beginner", label: "初心者ルール", beginner: false })
]);

const MATE = 100000;
export const BOARD_W = 8;
export const BOARD_H = 16;

const HISTORICAL_PRESET = {
    deCorporeTarget: 6,
    deBonisTarget: 61,
    glory: true,
    beginner: false,
    noJump: true,
    removeCaptured: true,
    pyramidLayerCapture: true
};

const CONFIG_PRESETS = {
    historical: HISTORICAL_PRESET,
    standard: HISTORICAL_PRESET,
    beginner: {
        deCorporeTarget: 6,
        deBonisTarget: 61,
        glory: true,
        beginner: false,
        noJump: false,
        removeCaptured: false,
        pyramidLayerCapture: false
    }
};

function normalizeConfig(input) {
    if (typeof input === "string") {
        const preset = CONFIG_PRESETS[input];
        if (!preset) throw new RangeError("Unknown Rithmomachia variant: " + input);
        return Object.freeze({ ...preset });
    }
    const config = input || {};
    return Object.freeze({
        deCorporeTarget: config.deCorporeTarget === undefined ? 6 : config.deCorporeTarget,
        deBonisTarget: config.deBonisTarget === undefined ? 61 : config.deBonisTarget,
        glory: config.glory !== false,
        beginner: config.beginner === true,
        noJump: config.noJump !== undefined ? config.noJump : true,
        removeCaptured: config.removeCaptured !== undefined ? config.removeCaptured : true,
        pyramidLayerCapture: config.pyramidLayerCapture !== undefined ? config.pyramidLayerCapture : true
    });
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

export function createGame(input) {
    const variant = normalizeConfig(input || "standard");
    const pieces = [];
    let nextId = 1;
    const add = (shape, value, owner, x, y, parts) => {
        pieces.push({
            id: nextId, shape, value, owner, x, y,
            parts: parts || null
        });
        nextId += 1;
    };
    // Full historical array (Boethian Even vs Odd armies):
    // 24 units per side (29 physical pieces including pyramid stacks).
    const WHITE_PLACEMENT = [
        ["square", 289, 0, 0], ["square", 169, 1, 0], ["square", 81, 6, 0], ["square", 25, 7, 0],
        ["square", 153, 0, 1], ["triangle", 49, 2, 1], ["triangle", 42, 3, 1], ["triangle", 25, 4, 1], ["triangle", 20, 5, 1], ["square", 45, 6, 1], ["square", 15, 7, 1],
        ["triangle", 81, 0, 2], ["triangle", 72, 1, 2], ["round", 64, 2, 2], ["round", 36, 3, 2], ["round", 16, 4, 2], ["round", 4, 5, 2], ["triangle", 9, 6, 2], ["triangle", 6, 7, 2],
        ["round", 8, 2, 3], ["round", 6, 3, 3], ["round", 4, 4, 3], ["round", 2, 5, 3]
    ];
    const BLACK_PLACEMENT = [
        ["square", 49, 0, 15], ["square", 121, 1, 15], ["square", 225, 6, 15], ["square", 361, 7, 15],
        ["square", 28, 0, 14], ["square", 66, 1, 14], ["triangle", 30, 2, 14], ["triangle", 36, 3, 14], ["triangle", 56, 4, 14], ["triangle", 64, 5, 14], ["square", 120, 6, 14],
        ["triangle", 12, 0, 13], ["triangle", 16, 1, 13], ["round", 9, 2, 13], ["round", 25, 3, 13], ["round", 49, 4, 13], ["round", 81, 5, 13], ["triangle", 90, 6, 13], ["triangle", 100, 7, 13],
        ["round", 3, 2, 12], ["round", 5, 3, 12], ["round", 7, 4, 12], ["round", 9, 5, 12]
    ];
    for (const [shape, value, x, y] of WHITE_PLACEMENT) {
        add(shape, value, 1, x, y);
    }
    add("pyramid", pyramidValue(WHITE_PYRAMID_PARTS), 1, 1, 1, WHITE_PYRAMID_PARTS.map((p) => ({ ...p })));
    for (const [shape, value, x, y] of BLACK_PLACEMENT) {
        add(shape, value, 2, x, y);
    }
    add("pyramid", pyramidValue(BLACK_PYRAMID_PARTS), 2, 7, 14, BLACK_PYRAMID_PARTS.map((p) => ({ ...p })));
    const initial = {
        variant,
        pieces,
        turn: 1,
        captures: [0, 0],
        capturedValue: [0, 0],
        winner: 0,
        lastAction: null,
        lastEvents: [],
        history: [],
        quietPlies: 0
    };
    initial.history = [signatureOf(initial)];
    return initial;
}

function signatureOf(state) {
    const sorted = [...state.pieces].sort((a, b) => a.id - b.id);
    return state.turn + "|" + sorted.map((p) => p.owner + ":" + p.value + "@" + p.x + "," + p.y).join(";");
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
        pieces: state.pieces.map((p) => ({
            ...p,
            parts: p.parts ? p.parts.map((part) => ({ ...part })) : null
        })),
        turn: state.turn,
        captures: [...state.captures],
        capturedValue: [...state.capturedValue],
        winner: state.winner,
        lastAction: state.lastAction,
        lastEvents: state.lastEvents ? state.lastEvents.map((e) => ({ ...e })) : [],
        history: state.history ? [...state.history] : [],
        quietPlies: state.quietPlies || 0
    };
}

export function pieceAt(state, x, y) {
    return state.pieces.find((p) => p.x === x && p.y === y) || null;
}

export function pieceById(state, id) {
    return state.pieces.find((p) => p.id === id) || null;
}

function shapesOf(piece) {
    if (piece.shape === "pyramid" && piece.parts) {
        return [...new Set(piece.parts.map((part) => part.shape))];
    }
    return [piece.shape];
}

const KNIGHT_OFFSETS = [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]];
const ZEBRA_OFFSETS = [[2, 3], [3, 2], [3, -2], [2, -3], [-2, -3], [-3, -2], [-3, 2], [-2, 3]];

function moveOffsets(piece) {
    const offsets = [];
    const seen = new Set();
    const addAll = (list) => {
        for (const [dx, dy] of list) {
            const key = dx + "," + dy;
            if (!seen.has(key)) {
                seen.add(key);
                offsets.push([dx, dy]);
            }
        }
    };
    for (const shape of shapesOf(piece)) {
        if (shape === "round") addAll([[1, 1], [1, -1], [-1, 1], [-1, -1]]);
        else if (shape === "triangle") {
            addAll([[2, 0], [-2, 0], [0, 2], [0, -2]]);
            addAll(KNIGHT_OFFSETS);
        } else if (shape === "square") {
            addAll([[3, 0], [-3, 0], [0, 3], [0, -3]]);
            addAll(ZEBRA_OFFSETS);
        }
    }
    return offsets;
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

function pathClear(state, piece, dx, dy) {
    const ax = Math.abs(dx);
    const ay = Math.abs(dy);
    const sx = Math.sign(dx);
    const sy = Math.sign(dy);
    if (ax <= 1 && ay <= 1) return true;
    // Orthogonal 2 or 3: every intermediate square must be empty.
    if (ax === 0 || ay === 0) {
        const steps = Math.max(ax, ay);
        for (let s = 1; s < steps; s += 1) {
            if (pieceAt(state, piece.x + sx * s, piece.y + sy * s)) return false;
        }
        return true;
    }
    // Knight (1x2) / Zebra (2x3) L-paths: at least one 1-step entry square
    // (diagonal or long-axis) must be unblocked so boxed-in pieces cannot leap.
    const diagClear = !pieceAt(state, piece.x + sx, piece.y + sy);
    const axisClear = ax > ay
        ? !pieceAt(state, piece.x + sx, piece.y)
        : !pieceAt(state, piece.x, piece.y + sy);
    if (ax + ay <= 3) return diagClear || axisClear;
    const axis2Clear = axisClear && (ax > ay
        ? !pieceAt(state, piece.x + 2 * sx, piece.y)
        : !pieceAt(state, piece.x, piece.y + 2 * sy));
    const diag2Clear = diagClear && !pieceAt(state, piece.x + 2 * sx, piece.y + 2 * sy);
    return axis2Clear || diag2Clear;
}

// Squares the piece could move to (ignoring whether the destination is
// occupied, which matters for meeting captures). In historical mode,
// intervening pieces block movement; in beginner mode, pieces leap freely.
export function reachableSquares(state, piece) {
    const result = [];
    const noJump = !!state.variant.noJump;
    for (const [dx, dy] of moveOffsets(piece)) {
        const tx = piece.x + dx;
        const ty = piece.y + dy;
        if (!inBoard(tx, ty)) continue;
        if (noJump && !pathClear(state, piece, dx, dy)) continue;
        result.push({ x: tx, y: ty });
    }
    return result;
}

function pyramidBaseValue(piece) {
    if (!piece.parts || piece.parts.length === 0) return piece.value;
    let max = piece.parts[0].value;
    for (let i = 1; i < piece.parts.length; i += 1) {
        if (piece.parts[i].value > max) max = piece.parts[i].value;
    }
    return max;
}

function matchPyramidPart(victim, value) {
    if (value === victim.value || value === pyramidBaseValue(victim)) {
        return { full: true };
    }
    if (victim.parts && victim.parts.some((part) => part.value === value)) {
        return { full: false, partValue: value };
    }
    return null;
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
    const useLayers = !!state.variant.pyramidLayerCapture;
    for (const victim of foes) {
        const isMultiPyramid = useLayers && victim.shape === "pyramid" && victim.parts && victim.parts.length > 1;
        const meetingPairs = new Set();
        for (const attacker of friends) {
            if (!canReach(attacker, victim)) continue;
            if (isMultiPyramid) {
                if (matchPyramidPart(victim, attacker.value)) {
                    actions.push({
                        kind: "capture", pieceId: attacker.id, partnerId: null,
                        targetId: victim.id, method: "meeting", targetValue: attacker.value
                    });
                    meetingPairs.add(attacker.id + "->" + victim.id);
                }
            } else if (attacker.value === victim.value) {
                actions.push({ kind: "capture", pieceId: attacker.id, partnerId: null, targetId: victim.id, method: "meeting" });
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
                            const product = attacker.value * dist;
                            if (occupant.id === victim.id && !meetingPairs.has(attacker.id + "->" + victim.id)) {
                                if (isMultiPyramid) {
                                    if (attacker.value < product && matchPyramidPart(victim, product)) {
                                        actions.push({
                                            kind: "capture", pieceId: attacker.id, partnerId: null,
                                            targetId: victim.id, method: "assault", targetValue: product
                                        });
                                    }
                                } else if (product === victim.value && attacker.value < victim.value) {
                                    actions.push({ kind: "capture", pieceId: attacker.id, partnerId: null, targetId: victim.id, method: "assault" });
                                }
                            }
                            break;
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

// Glory victory: three consecutive aligned pieces entirely inside the
// opponent's half, at least two of them friendly, whose values form an
// arithmetic, geometric, or harmonic progression.
function checkGloryWin(state, player) {
    const inEnemyHalf = (piece) => (player === 1 ? piece.y >= 8 : piece.y <= 7);
    const dirs = [{ dx: 1, dy: 0 }, { dx: 0, dy: 1 }, { dx: 1, dy: 1 }, { dx: 1, dy: -1 }];
    for (const dir of dirs) {
        for (let x = 0; x < BOARD_W; x += 1) {
            for (let y = 0; y < BOARD_H; y += 1) {
                const values = [];
                let friendlyCount = 0;
                let complete = true;
                for (let step = 0; step < 3; step += 1) {
                    const piece = pieceAt(state, x + dir.dx * step, y + dir.dy * step);
                    if (!piece || !inEnemyHalf(piece)) {
                        complete = false;
                        break;
                    }
                    if (piece.owner === player) friendlyCount += 1;
                    values.push(piece.value);
                }
                if (complete && friendlyCount >= 2 && progressionTypes(values[0], values[1], values[2]).length > 0) {
                    return true;
                }
            }
        }
    }
    return false;
}

function convertPiece(state, victim, mover, method, extra) {
    state.captures[mover - 1] += 1;
    state.capturedValue[mover - 1] += victim.value;
    const removed = !!state.variant.removeCaptured;
    if (removed) {
        state.pieces = state.pieces.filter((p) => p.id !== victim.id);
    } else {
        victim.owner = mover;
    }
    state.lastAction = { kind: "capture", method, targetId: victim.id };
    state.lastEvents.push({
        method,
        targetId: victim.id,
        value: victim.value,
        removed,
        ...(extra || {})
    });
    if (state.variant.beginner && victim.shape === "pyramid") {
        state.winner = mover;
    }
}

function peelPyramidLayer(state, victim, mover, method, targetValue) {
    let partIndex = -1;
    if (targetValue != null) {
        partIndex = victim.parts.findIndex((p) => p.value === targetValue);
    }
    if (partIndex < 0) {
        partIndex = 0;
        for (let i = 1; i < victim.parts.length; i += 1) {
            if (victim.parts[i].value < victim.parts[partIndex].value) partIndex = i;
        }
    }
    const [peeled] = victim.parts.splice(partIndex, 1);
    victim.value = pyramidValue(victim.parts);
    state.captures[mover - 1] += 1;
    state.capturedValue[mover - 1] += peeled.value;
    state.lastAction = { kind: "capture", method, targetId: victim.id, peeledValue: peeled.value };
    state.lastEvents.push({
        method,
        targetId: victim.id,
        value: peeled.value,
        pyramidPeel: true,
        remainingValue: victim.value
    });
}

function ambuscadeResults(movedValue, partnerValue) {
    const results = [
        movedValue + partnerValue,
        Math.abs(movedValue - partnerValue),
        movedValue * partnerValue
    ];
    if (partnerValue !== 0 && movedValue % partnerValue === 0) results.push(movedValue / partnerValue);
    if (movedValue !== 0 && partnerValue % movedValue === 0) results.push(partnerValue / movedValue);
    return results;
}

// After a move, enemies sandwiched within reach of both the moved piece and
// an existing friendly piece fall to ambuscade when an arithmetic result
// (sum, difference, product, or exact quotient) equals their value.
function resolveAmbuscades(state, mover, movedPiece) {
    if (state.variant.beginner) return;
    const useLayers = !!state.variant.pyramidLayerCapture;
    const victims = [];
    const movedReach = reachableSquares(state, movedPiece);
    for (const victim of state.pieces) {
        if (victim.owner === mover) continue;
        if (!movedReach.some((sq) => sq.x === victim.x && sq.y === victim.y)) continue;
        const isMultiPyramid = useLayers && victim.shape === "pyramid" && victim.parts && victim.parts.length > 1;
        for (const partner of state.pieces) {
            if (partner.owner !== mover || partner.id === movedPiece.id) continue;
            const partnerReach = reachableSquares(state, partner);
            if (!partnerReach.some((sq) => sq.x === victim.x && sq.y === victim.y)) continue;
            const candidates = ambuscadeResults(movedPiece.value, partner.value);
            if (isMultiPyramid) {
                let bestMatch = null;
                for (const val of candidates) {
                    const m = matchPyramidPart(victim, val);
                    if (m && (!bestMatch || m.full)) {
                        bestMatch = { val, match: m };
                        if (m.full) break;
                    }
                }
                if (bestMatch) {
                    victims.push({ victim, ...bestMatch });
                    break;
                }
            } else if (candidates.includes(victim.value)) {
                victims.push({ victim, match: { full: true }, val: victim.value });
                break;
            }
        }
    }
    for (const entry of victims) {
        const { victim, match, val } = entry;
        if (victim.owner === mover) continue;
        if (!match.full) {
            peelPyramidLayer(state, victim, mover, "ambuscade", match.partValue);
        } else {
            const extra = (victim.shape === "pyramid" && val === pyramidBaseValue(victim)) ? { baseCollapse: true } : null;
            convertPiece(state, victim, mover, "ambuscade", extra);
        }
    }
}

function resolveSieges(state, mover) {
    const snapshot = state.pieces.map((p) => ({ ...p }));
    const occOf = (x, y) => snapshot.find((p) => p.x === x && p.y === y) || null;
    const victims = [];
    const surroundedBy = (piece, dirs) => dirs.every(([dx, dy]) => {
        const nx = piece.x + dx;
        const ny = piece.y + dy;
        if (!inBoard(nx, ny)) return true;
        const neighbour = occOf(nx, ny);
        return !!neighbour && neighbour.owner === mover;
    });
    for (const piece of snapshot) {
        if (piece.owner === mover) continue;
        const orth = surroundedBy(piece, [[1, 0], [-1, 0], [0, 1], [0, -1]]);
        const diag = surroundedBy(piece, [[1, 1], [1, -1], [-1, 1], [-1, -1]]);
        if (orth || diag) victims.push(piece.id);
    }
    for (const victimId of victims) {
        const victim = state.pieces.find((p) => p.id === victimId);
        if (victim && victim.owner !== mover) {
            if (victim.shape === "pyramid" && victim.parts && victim.parts.length > 1) {
                peelPyramidLayer(state, victim, mover, "siege");
            } else {
                convertPiece(state, victim, mover, "siege");
            }
        }
    }
}

export function applyAction(state, action, options) {
    if (state.winner) return state;
    const next = cloneState(state);
    next.lastEvents = [];
    const mover = next.turn;
    const capsBefore = next.captures[0] + next.captures[1];
    const actor = pieceById(next, action.pieceId);
    if (!actor) throw new RangeError("Unknown piece: " + action.pieceId);
    if (action.kind === "move") {
        actor.x = action.to.x;
        actor.y = action.to.y;
        next.lastAction = { kind: "move", pieceId: action.pieceId, to: { ...action.to } };
        resolveAmbuscades(next, mover, actor);
    } else if (action.kind === "capture") {
        const victim = pieceById(next, action.targetId);
        if (!victim) throw new RangeError("Unknown victim: " + action.targetId);
        const isMultiPyramid = next.variant.pyramidLayerCapture && victim.shape === "pyramid" && victim.parts && victim.parts.length > 1;
        if (isMultiPyramid && action.targetValue != null) {
            const match = matchPyramidPart(victim, action.targetValue);
            if (match && !match.full) {
                peelPyramidLayer(next, victim, mover, action.method, match.partValue);
            } else {
                const extra = action.targetValue === pyramidBaseValue(victim) ? { baseCollapse: true } : null;
                convertPiece(next, victim, mover, action.method, extra);
            }
        } else {
            convertPiece(next, victim, mover, action.method);
        }
    } else {
        throw new RangeError("Unknown Rithmomachia action: " + action.kind);
    }
    if (!state.variant.beginner) resolveSieges(next, mover);
    const foeCount = next.pieces.filter((p) => p.owner !== mover).length;
    if (!next.winner) {
        const target = next.variant.deCorporeTarget;
        const bonis = next.variant.deBonisTarget;
        if (target != null && next.captures[mover - 1] >= target) next.winner = mover;
        else if (bonis != null && next.capturedValue[mover - 1] >= bonis) next.winner = mover;
        else if (foeCount === 0) next.winner = mover;
        else if (next.variant.glory && checkGloryWin(next, mover)) next.winner = mover;
    }
    const capsAfter = next.captures[0] + next.captures[1];
    next.quietPlies = capsAfter > capsBefore ? 0 : (next.quietPlies + 1);
    next.turn = 3 - mover;
    if (!next.winner && !options?.skipTerminalCheck) {
        if (legalActions(next).length === 0) next.winner = mover;
        else {
            next.history.push(signatureOf(next));
            if (checkRepetitionDraw(next)) next.winner = -1;
        }
    }
    return next;
}

const ORTH_DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const DIAG_DIRS = [[1, 1], [1, -1], [-1, 1], [-1, -1]];

function buildOccupancy(state) {
    const occ = new Array(BOARD_W * BOARD_H).fill(null);
    for (const p of state.pieces) {
        if (inBoard(p.x, p.y)) occ[p.y * BOARD_W + p.x] = p;
    }
    return occ;
}

function countRing(occ, piece, dirs) {
    let enemy = 0;
    let wall = 0;
    let friend = 0;
    for (const [dx, dy] of dirs) {
        const nx = piece.x + dx;
        const ny = piece.y + dy;
        if (!inBoard(nx, ny)) {
            wall += 1;
            continue;
        }
        const neighbour = occ[ny * BOARD_W + nx];
        if (!neighbour) continue;
        if (neighbour.owner === piece.owner) friend += 1;
        else enemy += 1;
    }
    return { enemy, wall, friend };
}

function evaluateFor(state, rootPlayer) {
    if (state.winner) {
        if (state.winner === -1) return 0;
        return state.winner === rootPlayer ? MATE : -MATE;
    }
    const opp = 3 - rootPlayer;
    let score = 0;
    score += (state.capturedValue[rootPlayer - 1] - state.capturedValue[opp - 1]) * 1.6;
    score += (state.captures[rootPlayer - 1] - state.captures[opp - 1]) * 30;
    const ownedValue = (player) =>
        state.pieces.filter((p) => p.owner === player).reduce((sum, p) => sum + p.value, 0);
    score += (ownedValue(rootPlayer) - ownedValue(opp)) * 0.35;

    const occ = buildOccupancy(state);
    const bonis = state.variant.deBonisTarget;
    const positionScore = (player) => {
        const enemySide = 3 - player;
        let total = 0;
        for (const p of state.pieces) {
            if (p.owner !== player) continue;
            const rank = player === 1 ? p.y : 15 - p.y;
            const isPyramid = p.shape === "pyramid";
            const effectiveVal = isPyramid && p.parts && p.parts.length > 1
                ? Math.min(p.value, 90)
                : p.value;
            const isCritical = (bonis != null && state.capturedValue[enemySide - 1] + effectiveVal >= bonis)
                || p.value >= 61;
            const riskWeight = isCritical ? 4.5 : Math.min(3.0, effectiveVal / 25);

            // Value-aware advancement: small pieces form the vanguard, big pieces stay safe.
            if (p.value <= 25 && !isPyramid) {
                total += rank * 1.05;
            } else if (!isCritical) {
                total += Math.min(rank, 6) * 0.45 - Math.max(0, rank - 7) * 1.8;
            } else {
                total -= Math.max(0, rank - 4) * 3.8 + Math.max(0, rank - 7) * 4.2;
            }

            // Orthogonal and diagonal siege pressure (board edges act as walls).
            const orth = countRing(occ, p, ORTH_DIRS);
            const diag = countRing(occ, p, DIAG_DIRS);
            if (orth.friend === 0 && orth.enemy >= 1) {
                if (orth.enemy + orth.wall >= 3) total -= 55 * riskWeight;
                else if (orth.enemy + orth.wall === 2) total -= 16 * riskWeight;
            }
            if (diag.friend === 0 && diag.enemy >= 1) {
                if (diag.enemy + diag.wall >= 3) total -= 55 * riskWeight;
                else if (diag.enemy + diag.wall === 2) total -= 16 * riskWeight;
            }

            // Solo / isolation penalty & formation cohesion in 5x5 neighborhood.
            let nearbyAllies = 0;
            let nearbyEnemies = 0;
            for (let dy = -2; dy <= 2; dy += 1) {
                for (let dx = -2; dx <= 2; dx += 1) {
                    if (dx === 0 && dy === 0) continue;
                    const nx = p.x + dx;
                    const ny = p.y + dy;
                    if (!inBoard(nx, ny)) continue;
                    const q = occ[ny * BOARD_W + nx];
                    if (!q) continue;
                    if (q.owner === player) nearbyAllies += 1;
                    else nearbyEnemies += 1;
                }
            }
            if (nearbyEnemies >= 1 && nearbyAllies === 0) {
                total -= 18 * riskWeight * Math.min(nearbyEnemies, 3);
            } else if (nearbyAllies >= 1) {
                total += 1.6 * Math.min(nearbyAllies, 3);
            }
            if (isCritical && nearbyEnemies >= 1 && (orth.enemy + orth.wall + diag.enemy + diag.wall >= 3)) {
                total -= 12 * riskWeight;
            }
        }
        return total;
    };
    score += positionScore(rootPlayer) - positionScore(opp);
    return score;
}

function orderActions(state, actions, mover) {
    const pieceMap = new Map();
    for (const p of state.pieces) pieceMap.set(p.id, p);
    const captures = [];
    const quiet = [];
    for (const a of actions) {
        if (a.kind === "capture") captures.push(a);
        else quiet.push(a);
    }
    captures.sort((a, b) => {
        const va = pieceMap.get(a.targetId)?.value || 0;
        const vb = pieceMap.get(b.targetId)?.value || 0;
        return vb - va;
    });
    const quietOrderScore = (a) => {
        const p = pieceMap.get(a.pieceId);
        if (!p) return 0;
        const fromRank = mover === 1 ? p.y : 15 - p.y;
        const toRank = mover === 1 ? a.to.y : 15 - a.to.y;
        const isPyramid = p.shape === "pyramid";
        if (p.value <= 25 && !isPyramid) return toRank * 2.2;
        if (p.value >= 61 || isPyramid) {
            return -Math.max(0, toRank - 4) * 6 + (fromRank > 4 ? (fromRank - toRank) * 2.5 : 0);
        }
        return Math.min(toRank, 6) * 0.9 - Math.max(0, toRank - 7) * 2.5;
    };
    quiet.sort((a, b) => quietOrderScore(b) - quietOrderScore(a));
    return { captures, quiet };
}

function search(state, rootPlayer, depth, alpha, beta) {
    if (state.winner) {
        if (state.winner === -1) return 0;
        return state.winner === rootPlayer ? MATE + depth : -(MATE + depth);
    }
    if (depth <= 0) return evaluateFor(state, rootPlayer);
    const actions = legalActions(state);
    if (actions.length === 0) return state.turn === rootPlayer ? -(MATE + depth) : MATE + depth;
    const { captures, quiet } = orderActions(state, actions, state.turn);
    const ordered = [...captures, ...quiet.slice(0, 24)];
    const maximizing = state.turn === rootPlayer;
    let best = maximizing ? -Infinity : Infinity;
    for (const action of ordered) {
        const value = search(applyAction(state, action, { skipTerminalCheck: true }), rootPlayer, depth - 1, alpha, beta);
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
    const depth = Math.min(level.depth, 2);
    const { captures, quiet } = orderActions(state, actions, state.turn);
    const candidates = depth >= 2 ? [...captures, ...quiet.slice(0, 36)] : actions;
    const scored = candidates.map((action) => {
        const child = applyAction(state, action, { skipTerminalCheck: true });
        const score = depth <= 0
            ? evaluateFor(child, state.turn)
            : search(child, state.turn, depth - 1, -Infinity, Infinity);
        return { move: action, score };
    });
    return chooseScoredMove(scored, level, rng);
}