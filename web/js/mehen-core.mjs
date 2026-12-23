// Mehen core (DOM-independent): Predynastic Egyptian coiled serpent game
// on a 60-segment spiral (0 = outer tail, 59 = center serpent head).
// Variant "hunt" has 6 pawns racing inward and 1 Lion that awakens at the head
// (once a friendly pawn arrives) and hunts outward toward the tail (-2 escaped).
// Variant "race" is a pure 4-pawn race from tail to head with safe coils.

import { difficultyById, chooseScoredMove } from "./medieval-util.mjs";

export const MEHEN_VARIANTS = Object.freeze([
    Object.freeze({ id: "hunt", label: "蛇と獅子（4玉＋獅子）", pawns: 4, hasLion: true }),
    Object.freeze({ id: "race", label: "純粋競争（3玉）", pawns: 3, hasLion: false })
]);

export const SEGMENTS = 60;
export const HEAD = 59;
export const LION_ESCAPED = -2;
export const SAFE_COILS = Object.freeze([9, 19, 29, 39, 49]);
const SAFE_SET = new Set(SAFE_COILS);

function variantById(id) {
    const found = MEHEN_VARIANTS.find((v) => v.id === id);
    if (!found) throw new RangeError("Unknown Mehen variant: " + id);
    return found;
}

export function isSafeCoil(seg) {
    return SAFE_SET.has(seg);
}

export function createGame(variantId) {
    const variant = variantById(variantId || "hunt");
    return {
        variant,
        // Pawns: -1 = start tray, 0..58 = on spiral, 59 = inside serpent head
        pawns: [
            new Array(variant.pawns).fill(-1),
            new Array(variant.pawns).fill(-1)
        ],
        // Lion: -1 = asleep (awaits 1st friendly pawn at head), 0..59 = on spiral, -2 = escaped
        lions: variant.hasLion ? [-1, -1] : [LION_ESCAPED, LION_ESCAPED],
        turn: 1,
        roll: null,
        sticks: null,
        bonusStreak: 0,
        extraTurn: false,
        lastEvents: [],
        winner: 0,
        plies: 0
    };
}

function cloneState(state) {
    return {
        variant: state.variant,
        pawns: [state.pawns[0].slice(), state.pawns[1].slice()],
        lions: state.lions.slice(),
        turn: state.turn,
        roll: state.roll,
        sticks: state.sticks ? state.sticks.slice() : null,
        bonusStreak: state.bonusStreak || 0,
        extraTurn: state.extraTurn,
        lastEvents: state.lastEvents ? state.lastEvents.slice() : [],
        winner: state.winner,
        plies: state.plies || 0
    };
}

export function rollSticks(state, rng) {
    if (state.winner || state.roll !== null) throw new Error("Cannot roll sticks now");
    const next = cloneState(state);
    const sticks = [0, 0, 0, 0].map(() => (rng() < 0.5 ? 1 : 0));
    const white = sticks[0] + sticks[1] + sticks[2] + sticks[3];
    next.sticks = sticks;
    next.roll = white === 0 ? 5 : white;
    next.extraTurn = false;
    next.lastEvents = [];
    return next;
}

function hasFriendlyPawnAt(state, player, seg) {
    return state.pawns[player - 1].includes(seg);
}

function oppPawnAt(state, opp, seg) {
    return state.pawns[opp - 1].indexOf(seg);
}

export function legalMoves(state) {
    if (state.winner || state.roll === null) return [];
    const player = state.turn;
    const opp = 3 - player;
    const roll = state.roll;
    const moves = [];
    const seenFrom = new Set();

    // Pawn moves (inward: -1 -> 0 -> ... -> 59)
    const list = state.pawns[player - 1];
    for (let i = 0; i < list.length; i += 1) {
        const from = list[i];
        if (from === HEAD || seenFrom.has(from)) continue;
        const to = Math.min(HEAD, from + roll);
        if (to < HEAD && hasFriendlyPawnAt(state, player, to)) continue;
        if (to < HEAD && isSafeCoil(to) && oppPawnAt(state, opp, to) !== -1) continue;
        seenFrom.add(from);
        const oppIdx = to < HEAD ? oppPawnAt(state, opp, to) : -1;
        const lionBlock = to < HEAD && state.lions[opp - 1] === to;
        if (lionBlock) continue;
        moves.push({
            kind: "pawn",
            index: i,
            from,
            to,
            capture: oppIdx !== -1 && !isSafeCoil(to),
            reachedHead: to === HEAD
        });
    }

    // Lion move (outward: 59 -> 0 -> -2 escaped) once awakened
    const lionPos = state.lions[player - 1];
    if (lionPos >= 0) {
        const to = lionPos - roll < 0 ? LION_ESCAPED : lionPos - roll;
        const oppPawn = to >= 0 ? oppPawnAt(state, opp, to) : -1;
        const blockedBySafe = to >= 0 && isSafeCoil(to) && oppPawn !== -1;
        if (!blockedBySafe) {
            moves.push({
                kind: "lion",
                index: 0,
                from: lionPos,
                to,
                capture: oppPawn !== -1 && !isSafeCoil(to),
                escaped: to === LION_ESCAPED
            });
        }
    }
    return moves;
}

export function applyMove(state, move) {
    if (state.winner || state.roll === null) throw new Error("Cannot move without a roll");
    const next = cloneState(state);
    const player = next.turn;
    const opp = 3 - player;
    const events = [];
    const roll = next.roll;

    if (move.kind === "pawn") {
        const list = next.pawns[player - 1];
        if (list[move.index] !== move.from) throw new RangeError("Invalid pawn move");
        list[move.index] = move.to;
        if (move.to < HEAD && !isSafeCoil(move.to)) {
            const victim = oppPawnAt(next, opp, move.to);
            if (victim !== -1) {
                if (next.variant.hasLion) {
                    next.pawns[opp - 1][victim] = -1;
                    events.push("capture");
                } else if (move.from >= 0) {
                    next.pawns[opp - 1][victim] = move.from;
                    events.push("swap");
                } else {
                    next.pawns[opp - 1][victim] = -1;
                    events.push("capture");
                }
            }
        }
        if (move.to === HEAD) {
            events.push("head");
            if (next.variant.hasLion && next.lions[player - 1] === -1) {
                next.lions[player - 1] = HEAD;
                events.push("awaken");
            }
        }
    } else if (move.kind === "lion") {
        if (next.lions[player - 1] !== move.from) throw new RangeError("Invalid lion move");
        next.lions[player - 1] = move.to;
        if (move.to >= 0 && !isSafeCoil(move.to)) {
            const victim = oppPawnAt(next, opp, move.to);
            if (victim !== -1) {
                next.pawns[opp - 1][victim] = -1;
                events.push("lionCapture");
            }
        }
        if (move.to === LION_ESCAPED) events.push("escape");
    }

    const allPawnsHome = next.pawns[player - 1].every((p) => p === HEAD);
    const lionDone = !next.variant.hasLion || next.lions[player - 1] === LION_ESCAPED;
    next.lastEvents = events;
    next.roll = null;
    next.plies += 1;

    if (allPawnsHome && lionDone) {
        next.winner = player;
        next.extraTurn = false;
        next.bonusStreak = 0;
    } else if ((roll === 1 || roll === 5) && next.bonusStreak < 2) {
        next.extraTurn = true;
        next.bonusStreak += 1;
    } else {
        next.extraTurn = false;
        next.bonusStreak = 0;
        next.turn = opp;
    }
    return next;
}

export function passTurn(state) {
    if (state.winner || state.roll === null) throw new Error("Cannot pass now");
    const next = cloneState(state);
    next.roll = null;
    next.extraTurn = false;
    next.bonusStreak = 0;
    next.lastEvents = ["pass"];
    next.turn = 3 - next.turn;
    next.plies += 1;
    return next;
}

export function countsFor(state, player) {
    const list = state.pawns[player - 1];
    let tray = 0;
    let board = 0;
    let head = 0;
    for (const p of list) {
        if (p === -1) tray += 1;
        else if (p === HEAD) head += 1;
        else board += 1;
    }
    return { tray, board, head, lion: state.lions[player - 1] };
}

function scoreMove(state, move) {
    const after = applyMove(state, move);
    if (after.winner === state.turn) return 100000;
    let score = 0;
    if (move.kind === "lion") {
        if (move.escaped) score += 88;
        if (move.capture) score += 95;
        score += (move.from - Math.max(0, move.to)) * 4;
    } else {
        if (move.reachedHead) score += 80;
        if (move.capture) score += 62;
        if (isSafeCoil(move.to)) score += 28;
        if (move.from === -1) score += 18;
        score += (move.to - move.from) * 2.8;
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
