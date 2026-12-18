// CPU vs CPU simulation for Rithmomachia (full historical array).
// Plays complete games with the core AI and reports outcomes, so balance
// or stall problems surface without a browser.
//
// Usage: node scripts/rithmomachia-cpu-vs-cpu.mjs [games] [p1Level] [p2Level] [maxPlies] [seed] [variant]
// Example: node scripts/rithmomachia-cpu-vs-cpu.mjs 3 medium medium 600 20261215 historical

import {
    applyAction,
    chooseAiMove,
    createGame,
    legalActions
} from "../web/js/rithmomachia-core.mjs";
import { createRng } from "../web/js/medieval-util.mjs";

const args = process.argv.slice(2);
const games = Math.max(1, Number(args[0] || 3));
const p1Level = args[1] || "medium";
const p2Level = args[2] || "medium";
const maxPlies = Math.max(10, Number(args[3] || 600));
const baseSeed = Number(args[4] || 20261215);
const variantId = args[5] || "historical";

function playGame(index) {
    const rng = createRng(baseSeed + index * 1013904223);
    let state = createGame(variantId);
    const started = Date.now();
    let plies = 0;
    let lastCapturePly = 0;
    let finishedByBlockade = false;
    while (!state.winner && plies < maxPlies) {
        const moves = legalActions(state);
        if (moves.length === 0) {
            state = { ...state, winner: 3 - state.turn };
            finishedByBlockade = true;
            break;
        }
        const level = state.turn === 1 ? p1Level : p2Level;
        const move = chooseAiMove(state, level, rng);
        const legalKeys = new Set(moves.map((m) => JSON.stringify(m)));
        if (!move || !legalKeys.has(JSON.stringify(move))) {
            return { index, ok: false, plies, reason: "illegal move chosen at ply " + plies };
        }
        const capturesBefore = state.captures[0] + state.captures[1];
        state = applyAction(state, move);
        plies += 1;
        if (state.captures[0] + state.captures[1] > capturesBefore) {
            lastCapturePly = plies;
        }
    }
    const outcome = state.winner === 1 ? "P1"
        : state.winner === 2 ? "P2"
        : state.winner === -1 ? "DRAW" : "TIMEOUT";
    return {
        index,
        ok: outcome !== "TIMEOUT",
        outcome,
        plies,
        captures: [...state.captures],
        capturedValue: [...state.capturedValue],
        pieces1: state.pieces.filter((p) => p.owner === 1).length,
        pieces2: state.pieces.filter((p) => p.owner === 2).length,
        lastCapturePly,
        blockade: finishedByBlockade,
        seconds: ((Date.now() - started) / 1000).toFixed(1)
    };
}

const results = [];
for (let i = 0; i < games; i += 1) {
    const result = playGame(i);
    results.push(result);
    if (result.ok) {
        console.log("game " + (i + 1) + ": " + result.outcome +
            " plies=" + result.plies +
            " captures=" + result.captures.join("/") +
            " values=" + result.capturedValue.join("/") +
            " pieces=" + result.pieces1 + "/" + result.pieces2 +
            " lastCapturePly=" + result.lastCapturePly +
            (result.blockade ? " (blockade)" : "") +
            " time=" + result.seconds + "s");
    } else {
        console.log("game " + (i + 1) + ": FAILED " + (result.reason || result.outcome) +
            " plies=" + result.plies);
    }
}

const finished = results.filter((r) => r.ok);
const outcomes = { P1: 0, P2: 0, DRAW: 0, TIMEOUT: 0 };
for (const r of results) outcomes[r.outcome || "TIMEOUT"] += 1;
console.log("summary (" + p1Level + " vs " + p2Level + "): " +
    "P1=" + outcomes.P1 + " P2=" + outcomes.P2 + " DRAW=" + outcomes.DRAW + " TIMEOUT=" + outcomes.TIMEOUT +
    " finished=" + finished.length + "/" + results.length);

if (finished.length !== results.length) {
    process.exitCode = 1;
}