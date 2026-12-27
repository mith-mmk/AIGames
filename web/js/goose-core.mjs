// Game of the Goose core (DOM-independent):
// Early modern Italian 63-space spiral race game ("Gioco dell'Oca").
// Variants: "classic" (first-turn 9 specials, strict traps, Death->1)
//           "gentle"  (no first-turn jump, shorter waits, Death->30).

export const GOOSE_VARIANTS = Object.freeze([
    Object.freeze({ id: "classic", label: "古典63マス（初回9特例あり）" }),
    Object.freeze({ id: "gentle", label: "入門63マス（罠緩和）" })
]);

export const GOAL_SPACE = 63;
export const GOOSE_SPACES = Object.freeze([5, 9, 14, 18, 23, 27, 32, 36, 41, 45, 50, 54, 59]);
export const SPECIAL_SPACES = Object.freeze({
    6: "bridge",
    19: "inn",
    31: "well",
    42: "maze",
    52: "prison",
    58: "death",
    63: "goal"
});

function variantById(id) {
    const found = GOOSE_VARIANTS.find((v) => v.id === id);
    if (!found) throw new RangeError("Unknown Goose variant: " + id);
    return found;
}

export function rollTwoDice(rng) {
    const d1 = 1 + Math.floor(rng() * 6);
    const d2 = 1 + Math.floor(rng() * 6);
    return { d1, d2, sum: d1 + d2 };
}

export function createGame(variantId) {
    const variant = variantById(variantId || "classic");
    return {
        variant,
        pos: { 1: 0, 2: 0 },
        skip: { 1: 0, 2: 0 },
        trapped: { 1: null, 2: null },
        firstTurn: { 1: true, 2: true },
        turn: 1,
        winner: 0,
        lastRoll: null,
        lastPath: [],
        lastEvents: [],
        plies: 0
    };
}

function cloneState(state) {
    return {
        variant: state.variant,
        pos: { 1: state.pos[1], 2: state.pos[2] },
        skip: { 1: state.skip[1], 2: state.skip[2] },
        trapped: { 1: state.trapped[1], 2: state.trapped[2] },
        firstTurn: { 1: state.firstTurn[1], 2: state.firstTurn[2] },
        turn: state.turn,
        winner: state.winner,
        lastRoll: state.lastRoll ? { ...state.lastRoll } : null,
        lastPath: [],
        lastEvents: [],
        plies: state.plies || 0
    };
}

function bounce(pos) {
    if (pos > GOAL_SPACE) return GOAL_SPACE - (pos - GOAL_SPACE);
    return pos;
}

export function consumeSkipTurn(state) {
    if (state.winner) throw new Error("Game is already over");
    const next = cloneState(state);
    const p = next.turn;
    const opp = 3 - p;
    if (next.skip[p] > 0) {
        next.skip[p] -= 1;
        if (next.skip[p] === 0 && next.trapped[p]) next.trapped[p] = null;
        next.lastRoll = null;
        next.lastPath = [next.pos[p]];
        next.lastEvents = [next.skip[p] > 0 ? "お休み中（残り" + next.skip[p] + "回）" : "お休み終了！次は進めます"];
        next.turn = opp;
        next.plies += 1;
    }
    return next;
}

export function resolveTurn(state, roll) {
    if (state.winner) throw new Error("Game is already over");
    if (!roll || state.skip[state.turn] > 0) return consumeSkipTurn(state);

    const next = cloneState(state);
    const p = next.turn;
    const opp = 3 - p;
    const classic = next.variant.id === "classic";
    const startPos = next.pos[p];
    const events = [];
    const path = [startPos];

    next.lastRoll = { d1: roll.d1, d2: roll.d2, sum: roll.sum };
    let cur = startPos;

    // First-turn 9 special in classic Italian Game of the Goose
    if (classic && startPos === 0 && next.firstTurn[p] && roll.sum === 9) {
        const pair = [roll.d1, roll.d2].sort((a, b) => a - b).join("-");
        if (pair === "3-6") {
            cur = 26;
            path.push(cur);
            events.push("初回9（6と3）の特例！26番へジャンプ！");
        } else if (pair === "4-5") {
            cur = 53;
            path.push(cur);
            events.push("初回9（5と4）の特例！53番へ大ジャンプ！");
        }
    } else {
        let raw = cur + roll.sum;
        if (raw > GOAL_SPACE) {
            cur = bounce(raw);
            events.push("63を超えたので跳ね返り → " + cur + "番");
        } else {
            cur = raw;
        }
        path.push(cur);

        // Goose doubling chain
        let chains = 0;
        while (GOOSE_SPACES.includes(cur) && chains < 6) {
            raw = cur + roll.sum;
            const prevCur = cur;
            cur = raw > GOAL_SPACE ? bounce(raw) : raw;
            path.push(cur);
            events.push("ガチョウ（" + prevCur + "）！さらに+" + roll.sum + "マス → " + cur + "番");
            chains += 1;
        }
    }

    next.firstTurn[p] = false;

    // Check if passing/landing frees opponent trapped in well (31) or prison (52)
    if (next.trapped[opp] && (cur === next.pos[opp] || (startPos < next.pos[opp] && cur >= next.pos[opp]))) {
        if (next.pos[opp] === 31 || next.pos[opp] === 52) {
            next.skip[opp] = 0;
            next.trapped[opp] = null;
            events.push("相手の拘束を解除しました");
        }
    }

    // Hazards (may chain if landing on 6 -> 12 or 42 -> 39)
    if (cur === 6) {
        cur = 12;
        path.push(cur);
        events.push("橋（6）を渡って12番へジャンプ！");
    } else if (cur === 19) {
        next.skip[p] = 1;
        events.push("宿屋（19）で一休み（1回休み）");
    } else if (cur === 31) {
        next.trapped[p] = "well";
        next.skip[p] = classic ? 2 : 1;
        events.push("井戸（31）に落下（" + next.skip[p] + "回休み）");
    } else if (cur === 42) {
        cur = 39;
        path.push(cur);
        events.push("迷宮（42）で迷って39番へ後退");
    } else if (cur === 52) {
        next.trapped[p] = "prison";
        next.skip[p] = classic ? 2 : 1;
        events.push("牢獄（52）に収監（" + next.skip[p] + "回休み）");
    } else if (cur === 58) {
        cur = classic ? 1 : 30;
        path.push(cur);
        events.push("死神（58）！" + cur + "番へ戻されます");
    }

    // Swap if landing on opponent's square (not start, not goal)
    if (cur > 0 && cur < GOAL_SPACE && cur === next.pos[opp]) {
        next.pos[opp] = startPos;
        if (next.trapped[opp]) {
            next.trapped[opp] = null;
            next.skip[opp] = 0;
        }
        events.push("相手と入れ替わり！相手は" + startPos + "番へ");
    }

    next.pos[p] = cur;
    next.lastPath = path;
    next.lastEvents = events;
    next.plies += 1;

    if (cur === GOAL_SPACE) {
        next.winner = p;
        return next;
    }
    next.turn = opp;
    return next;
}
