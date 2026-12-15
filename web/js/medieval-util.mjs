// Shared small utilities for the medieval games series: seeded RNG,
// shuffling, and the five COM difficulty levels used by every game.

export function createRng(seed) {
    let state = (seed >>> 0) || 1;
    return function rng() {
        state |= 0;
        state = (state + 0x6D2B79F5) | 0;
        let t = Math.imul(state ^ (state >>> 15), 1 | state);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

export function shuffle(items, rng) {
    const result = [...items];
    for (let i = result.length - 1; i > 0; i -= 1) {
        const j = Math.floor(rng() * (i + 1));
        const tmp = result[i];
        result[i] = result[j];
        result[j] = tmp;
    }
    return result;
}

// Five COM difficulty levels shared by the whole series:
// depth = search depth (plies) for perfect-information games,
// blunder = probability of discarding the best move for a random one,
// noise = evaluation noise scale relative to typical material scores.
export const DIFFICULTY_LEVELS = Object.freeze([
    Object.freeze({ id: "beginner", label: "初心者", depth: 0, blunder: 0.75, noise: 3.0 }),
    Object.freeze({ id: "easy", label: "初級", depth: 1, blunder: 0.45, noise: 1.6 }),
    Object.freeze({ id: "medium", label: "中級", depth: 2, blunder: 0.22, noise: 0.7 }),
    Object.freeze({ id: "hard", label: "上級", depth: 3, blunder: 0.07, noise: 0.25 }),
    Object.freeze({ id: "hell", label: "ヘル", depth: 4, blunder: 0.0, noise: 0.0 })
]);

export function difficultyById(id) {
    const found = DIFFICULTY_LEVELS.find((level) => level.id === id);
    if (!found) throw new RangeError("Unknown difficulty level: " + id);
    return found;
}

// scoredMoves: [{ move, score }] — picks by best score with noise, or a
// uniformly random move with probability level.blunder.
export function chooseScoredMove(scoredMoves, level, rng) {
    if (!scoredMoves || scoredMoves.length === 0) return null;
    if (rng() < level.blunder) {
        return scoredMoves[Math.floor(rng() * scoredMoves.length)].move;
    }
    let best = null;
    let bestValue = -Infinity;
    for (const entry of scoredMoves) {
        const value = entry.score + (level.noise > 0 ? (rng() - 0.5) * 2 * level.noise : 0);
        if (value > bestValue) {
            bestValue = value;
            best = entry.move;
        }
    }
    return best;
}

export function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
}