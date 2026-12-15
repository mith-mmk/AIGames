// Tables core (DOM-independent): the medieval race game behind backgammon.
// Two dice per turn move stones around 24 points; hit stones go to the bar;
// the first to bear off all 15 stones wins. Variants: modern (doubles give
// four moves, higher dies may bear off) vs old (doubles give two moves,
// bearing off requires the exact die).

import { difficultyById, chooseScoredMove } from "./medieval-util.mjs";

export const TABLES_VARIANTS = Object.freeze([
    Object.freeze({ id: "standard", label: "標準テーブルズ", doublesMoves: 4, bearOffOver: true }),
    Object.freeze({ id: "old", label: "古式テーブルズ（正確上げ）", doublesMoves: 2, bearOffOver: false })
]);

function variantById(id) {
    const found = TABLES_VARIANTS.find((v) => v.id === id);
    if (!found) throw new RangeError("Unknown Tables variant: " + id);
    return found;
}

export function createGame(variantId) {
    const variant = variantById(variantId || "standard");
    const points = new Array(24).fill(0);
    points[23] = 2;
    points[12] = 5;
    points[7] = 3;
    points[5] = 5;
    points[0] = -2;
    points[11] = -5;
    points[16] = -3;
    points[18] = -5;
    return {
        variant,
        points,
        bar: [0, 0],
        off: [0, 0],
        turn: 1,
        dice: null,
        diceLeft: null,
        winner: 0
    };
}

export function pipCount(state, player) {
    let total = state.bar[player - 1] * 25;
    if (player === 1) {
        for (let i = 0; i < 24; i += 1) {
            if (state.points[i] > 0) total += state.points[i] * (i + 1);
        }
    } else {
        for (let i = 0; i < 24; i += 1) {
            if (state.points[i] < 0) total += -state.points[i] * (24 - i);
        }
    }
    return total;
}

function cloneState(state) {
    return {
        variant: state.variant,
        points: [...state.points],
        bar: [...state.bar],
        off: [...state.off],
        turn: state.turn,
        dice: state.dice ? [...state.dice] : null,
        diceLeft: state.diceLeft ? [...state.diceLeft] : null,
        winner: state.winner
    };
}

export function rollDice(state, rng) {
    const next = cloneState(state);
    const d1 = 1 + Math.floor(rng() * 6);
    const d2 = 1 + Math.floor(rng() * 6);
    next.dice = [d1, d2];
    next.diceLeft = diceMovesFor(next);
    return next;
}

function diceMovesFor(state) {
    if (!state.dice) return [];
    const [d1, d2] = state.dice;
    if (d1 === d2) return new Array(state.variant.doublesMoves).fill(d1);
    return [d1, d2];
}

function signOf(player) {
    return player === 1 ? 1 : -1;
}

function landingKind(state, player, to) {
    const sign = signOf(player);
    const cell = state.points[to];
    if (cell === 0) return "empty";
    if (Math.sign(cell) === sign) return "own";
    return Math.abs(cell) === 1 ? "hit" : "blocked";
}

function distanceOf(player, index) {
    return player === 1 ? index + 1 : 24 - index;
}

function allInHome(state, player) {
    if (state.bar[player - 1] > 0) return false;
    if (player === 1) {
        for (let i = 6; i < 24; i += 1) if (state.points[i] > 0) return false;
    } else {
        for (let i = 0; i < 18; i += 1) if (state.points[i] < 0) return false;
    }
    return true;
}

function highestOccupiedDistance(state, player) {
    let best = 0;
    for (let i = 0; i < 24; i += 1) {
        if (Math.sign(state.points[i]) === signOf(player)) {
            best = Math.max(best, distanceOf(player, i));
        }
    }
    return best;
}

function subMovesForDie(state, die) {
    const player = state.turn;
    const sign = signOf(player);
    const dir = player === 1 ? -1 : 1;
    const moves = [];
    if (state.bar[player - 1] > 0) {
        const to = player === 1 ? 24 - die : die - 1;
        if (landingKind(state, player, to) !== "blocked") {
            moves.push({ from: "bar", to, die });
        }
        return moves;
    }
    const canBear = allInHome(state, player);
    const highest = canBear ? highestOccupiedDistance(state, player) : 0;
    for (let i = 0; i < 24; i += 1) {
        if (Math.sign(state.points[i]) !== sign) continue;
        const dist = distanceOf(player, i);
        const to = i + dir * die;
        if (canBear && die >= dist) {
            const exact = die === dist;
            const over = die > dist && state.variant.bearOffOver && dist === highest;
            if (exact || over) moves.push({ from: i, to: "off", die });
            continue;
        }
        if (to < 0 || to > 23) continue;
        if (landingKind(state, player, to) !== "blocked") {
            moves.push({ from: i, to, die });
        }
    }
    return moves;
}

function applySubMove(state, sub) {
    const player = state.turn;
    const sign = signOf(player);
    if (sub.from === "bar") {
        state.bar[player - 1] -= 1;
    } else {
        state.points[sub.from] -= sign;
    }
    if (sub.to === "off") {
        state.off[player - 1] += 1;
        return false;
    }
    const cell = state.points[sub.to];
    if (cell === -sign && Math.abs(cell) === 1) {
        state.points[sub.to] = sign;
        state.bar[2 - player] += 1;
        return true;
    }
    state.points[sub.to] += sign;
    return false;
}

function signature(state) {
    return state.points.join(",") + "|" + state.bar.join(",") + "|" + state.off.join(",");
}

function rawTurnSequences(state) {
    if ((!state.dice && !state.diceLeft) || state.winner) return [];
    const diceList = state.diceLeft ? [...state.diceLeft] : diceMovesFor(state);
    const results = [];
    const walk = (current, remaining, subs, hits) => {
        if (remaining.length === 0) {
            results.push({ subs, hits });
            return;
        }
        const distinct = [...new Set(remaining)];
        let extended = false;
        for (const die of distinct) {
            for (const sub of subMovesForDie(current, die)) {
                extended = true;
                const next = cloneState(current);
                const hit = applySubMove(next, sub);
                const rest = [...remaining];
                rest.splice(rest.indexOf(die), 1);
                walk(next, rest, [...subs, sub], hits + (hit ? 1 : 0));
            }
        }
        if (!extended) results.push({ subs, hits });
    };
    walk(cloneState(state), diceList, [], 0);
    if (results.length === 0) return [];
    const maxLen = Math.max(...results.map((r) => r.subs.length));
    let filtered = results.filter((r) => r.subs.length === maxLen);
    const uniqueDice = new Set(diceList);
    if (maxLen === 1 && uniqueDice.size === 2 && diceList.length === 2) {
        const high = Math.max(...diceList);
        const withHigh = filtered.filter((r) => r.subs[0] && r.subs[0].die === high);
        if (withHigh.length > 0) filtered = withHigh;
    }
    return filtered;
}

export function turnSequences(state) {
    const filtered = rawTurnSequences(state);
    if (filtered.length === 0) return [];
    const seen = new Map();
    for (const seq of filtered) {
        const probe = cloneState(state);
        for (const sub of seq.subs) applySubMove(probe, sub);
        const key = signature(probe);
        if (!seen.has(key)) seen.set(key, seq);
    }
    return [...seen.values()];
}

export function applyTurn(state, sequence) {
    const next = cloneState(state);
    for (const sub of sequence.subs) applySubMove(next, sub);
    const player = state.turn;
    next.dice = null;
    next.diceLeft = null;
    if (next.off[player - 1] >= 15) {
        next.winner = player;
        return next;
    }
    next.turn = 3 - player;
    return next;
}

// First sub-moves available from legal full-turn sequences, for step-by-step
// human play. Applying the returned subs one at a time via applySubStep
// preserves the maximal-use and higher-die rules.
export function legalSubMoves(state) {
    if (state.winner || !state.dice) return [];
    const seen = new Set();
    const out = [];
    for (const seq of rawTurnSequences(state)) {
        const sub = seq.subs[0];
        if (!sub) continue;
        const key = sub.from + "|" + sub.to + "|" + sub.die;
        if (!seen.has(key)) {
            seen.add(key);
            out.push(sub);
        }
    }
    return out;
}

export function applySubStep(state, sub) {
    const next = cloneState(state);
    if (!next.diceLeft) next.diceLeft = diceMovesFor(next);
    applySubMove(next, sub);
    const at = next.diceLeft.indexOf(sub.die);
    if (at >= 0) next.diceLeft.splice(at, 1);
    const player = state.turn;
    if (next.off[player - 1] >= 15) {
        next.winner = player;
        next.dice = null;
        next.diceLeft = null;
        return next;
    }
    const rest = next.diceLeft.length > 0 ? turnSequences(next) : [];
    const canContinue = rest.some((s) => s.subs.length > 0);
    if (!canContinue) {
        next.dice = null;
        next.diceLeft = null;
        next.turn = 3 - player;
    }
    return next;
}

function evaluateAfter(state, me) {
    const opp = 3 - me;
    let score = pipCount(state, opp) - pipCount(state, me);
    score += (state.off[me - 1] - state.off[opp - 1]) * 8;
    score += state.bar[opp - 1] * 14 - state.bar[me - 1] * 18;
    let made = 0;
    let oppMade = 0;
    let blots = 0;
    let oppBlots = 0;
    const sign = me === 1 ? 1 : -1;
    for (let i = 0; i < 24; i += 1) {
        const cell = state.points[i] * sign;
        if (cell >= 2) made += 1;
        else if (cell === 1) blots += 1;
        else if (cell <= -2) oppMade += 1;
        else if (cell === -1) oppBlots += 1;
    }
    score += made * 3 - oppMade * 3 - blots * 4 + oppBlots * 3;
    return score;
}

export function passTurn(state) {
    const next = cloneState(state);
    next.dice = null;
    next.diceLeft = null;
    next.turn = 3 - state.turn;
    return next;
}

export function chooseAiTurn(state, difficultyId, rng) {
    const level = difficultyById(difficultyId);
    const sequences = turnSequences(state);
    if (sequences.length === 0) return null;
    const scored = sequences.map((seq) => {
        const after = applyTurn(state, seq);
        const score = evaluateAfter(after, state.turn) + seq.hits * 8;
        return { move: seq, score };
    });
    return chooseScoredMove(scored, level, rng);
}