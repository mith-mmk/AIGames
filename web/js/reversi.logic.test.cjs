const fs = require("node:fs");
const vm = require("node:vm");
const assert = require("node:assert/strict");

const code = fs.readFileSync("web/js/reversi.js", "utf8");
const timers = [];
const context = {
    console,
    globalThis: {},
    setTimeout: (fn) => { timers.push(fn); return timers.length; },
    clearTimeout: () => {}
};
vm.createContext(context);
vm.runInContext(code, context);

const ReversiGame = context.globalThis.ReversiGame;
assert.equal(typeof ReversiGame, "function");

function fakeCanvas() {
    const ctx = {
        fillStyle: "", strokeStyle: "", lineWidth: 0, globalAlpha: 1,
        fillRect() {}, strokeRect() {}, beginPath() {}, arc() {}, fill() {}, stroke() {}
    };
    return {
        width: 0,
        height: 0,
        getContext: () => ctx,
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 640, height: 640 })
    };
}

function newGame(mode, level) {
    return new ReversiGame(fakeCanvas(), {}, {
        mode: mode || "two-player",
        cpuLevel: level || 1
    });
}

function boardWith(entries) {
    const board = ReversiGame.createEmptyBoard();
    entries.forEach(([x, y, color]) => { board[y][x] = color; });
    return board;
}

function moveKeys(moves) {
    return Array.from(moves, (move) => move.x + "," + move.y).sort();
}

function plain(value) {
    return JSON.parse(JSON.stringify(value));
}

function throwsNamed(fn, name) {
    assert.throws(fn, (error) => Boolean(error) && error.name === name);
}

{
    const board = ReversiGame.createInitialBoard();
    assert.deepEqual(plain(ReversiGame.getScore(board)), { black: 2, white: 2, empty: 60 });
    assert.deepEqual(moveKeys(ReversiGame.getLegalMoves(board, 1)), ["2,3", "3,2", "4,5", "5,4"]);
    assert.equal(ReversiGame.getLegalMoves(board, 2).length, 4);
    assert.equal(ReversiGame.hasAnyLegalMove(board, 1), true);
}

{
    const horizontal = boardWith([[1, 0, 2], [2, 0, 1]]);
    assert.deepEqual(plain(ReversiGame.getFlippableDiscs(horizontal, 0, 0, 1)), [{ x: 1, y: 0 }]);

    const vertical = boardWith([[0, 1, 2], [0, 2, 1]]);
    assert.deepEqual(plain(ReversiGame.getFlippableDiscs(vertical, 0, 0, 1)), [{ x: 0, y: 1 }]);

    const diagonal = boardWith([[1, 1, 2], [2, 2, 1]]);
    assert.deepEqual(plain(ReversiGame.getFlippableDiscs(diagonal, 0, 0, 1)), [{ x: 1, y: 1 }]);

    const multi = boardWith([
        [4, 3, 2], [5, 3, 1],
        [3, 4, 2], [3, 5, 1],
        [4, 4, 2], [5, 5, 1]
    ]);
    const flips = ReversiGame.getFlippableDiscs(multi, 3, 3, 1);
    assert.equal(flips.length, 3);
    const next = ReversiGame.applyMove(multi, 3, 3, 1);
    assert.equal(next[3][3], 1);
    assert.equal(next[3][4], 1);
    assert.equal(next[4][3], 1);
    assert.equal(next[4][4], 1);
    assert.equal(multi[3][3], 0);
    assert.equal(multi[3][4], 2);
}

{
    const board = ReversiGame.createInitialBoard();
    assert.deepEqual(plain(ReversiGame.getFlippableDiscs(board, 3, 3, 1)), []);
    assert.equal(ReversiGame.applyMove(board, 0, 0, 1), null);
    assert.equal(ReversiGame.applyMove(board, 99, 0, 1), null);
    assert.deepEqual(plain(ReversiGame.getFlippableDiscs(board, -1, 0, 1)), []);

    const game = newGame();
    assert.equal(game.placeDisc(0, 0), false);
    assert.deepEqual(plain(ReversiGame.getScore(game.board)), { black: 2, white: 2, empty: 60 });
}

{
    const game = newGame();
    const board = ReversiGame.createEmptyBoard();
    for (let y = 0; y < 8; y++) {
        for (let x = 0; x < 8; x++) board[y][x] = 1;
    }
    board[0][0] = 0;
    board[0][1] = 2;
    board[7][7] = 0;
    board[7][6] = 2;
    game.board = board;
    game.currentColor = 1;

    assert.equal(game.placeDisc(0, 0), true);
    assert.equal(ReversiGame.hasAnyLegalMove(game.board, 2), false);
    assert.equal(ReversiGame.hasAnyLegalMove(game.board, 1), true);
    assert.equal(game.currentColor, 1);
    assert.match(game.message, /パス/);
    assert.deepEqual(plain(ReversiGame.getScore(game.board)), { black: 62, white: 1, empty: 1 });

    assert.equal(game.placeDisc(7, 7), true);
    assert.equal(game.gameOver, true);
    assert.deepEqual(plain(ReversiGame.getScore(game.board)), { black: 64, white: 0, empty: 0 });
    assert.match(game.message, /黒の勝ち/);
    assert.equal(game.placeDisc(0, 0), false);
}

{
    const board = boardWith([
        [1, 0, 2], [2, 0, 1],
        [1, 2, 2], [2, 2, 2], [3, 2, 2], [4, 2, 1]
    ]);
    assert.deepEqual(plain(ReversiGame.chooseCpuMove(board, 1, 1, () => 0)), { x: 0, y: 2 });
    assert.deepEqual(plain(ReversiGame.chooseCpuMove(board, 1, 2, () => 0)), { x: 0, y: 0 });
    assert.equal(ReversiGame.chooseCpuMove(ReversiGame.createEmptyBoard(), 1, 1), null);
    throwsNamed(() => ReversiGame.chooseCpuMove(board, 1, 3), "RangeError");
    throwsNamed(() => ReversiGame.chooseCpuMove(board, 9, 1), "RangeError");
}

{
    const game = newGame();
    assert.equal(game.handleClick(null), false);
    assert.equal(game.handleClick({ clientX: "x", clientY: 10 }), false);
    assert.equal(game.handleClick({ clientX: 10, clientY: 10 }), false);
    assert.deepEqual(plain(ReversiGame.getScore(game.board)), { black: 2, white: 2, empty: 60 });

    assert.equal(game.handleClick({ clientX: 170, clientY: 250 }), true);
    assert.deepEqual(plain(ReversiGame.getScore(game.board)), { black: 4, white: 1, empty: 59 });
    assert.equal(game.currentColor, 2);
    assert.deepEqual(plain(game.lastMove), { x: 2, y: 3 });

    assert.equal(game.undo(), true);
    assert.deepEqual(plain(ReversiGame.getScore(game.board)), { black: 2, white: 2, empty: 60 });
    assert.equal(game.currentColor, 1);
    assert.equal(game.lastMove, null);
    assert.equal(game.undo(), false);
}

{
    const game = newGame("cpu-black", 1);
    const before = timers.length;
    assert.equal(game.placeDisc(2, 3), true);
    assert.equal(game.isCpuTurn(), true);
    assert.equal(timers.length, before + 1);
    timers[timers.length - 1]();
    assert.equal(game.isCpuTurn(), false);
    assert.equal(game.currentColor, 1);
    const afterCpu = ReversiGame.getScore(game.board);
    assert.equal(afterCpu.black + afterCpu.white, 6);

    assert.equal(game.undo(), true);
    assert.deepEqual(plain(ReversiGame.getScore(game.board)), { black: 2, white: 2, empty: 60 });
    assert.equal(game.currentColor, 1);
}

{
    const game = newGame("cpu-white", 1);
    assert.equal(game.isCpuTurn(), true);
    const openingCallback = timers[timers.length - 1];
    openingCallback();
    const score = ReversiGame.getScore(game.board);
    assert.equal(score.black + score.white, 5);
    assert.equal(game.currentColor, 2);
    assert.equal(game.isCpuTurn(), false);
}

{
    const game = newGame("cpu-black", 1);
    assert.equal(game.placeDisc(2, 3), true);
    const staleCallback = timers[timers.length - 1];
    game.init();
    staleCallback();
    assert.deepEqual(plain(ReversiGame.getScore(game.board)), { black: 2, white: 2, empty: 60 });
    assert.equal(game.currentColor, 1);
}

{
    throwsNamed(() => new ReversiGame(null), "TypeError");
    throwsNamed(() => new ReversiGame({ getContext: () => null }), "Error");
    throwsNamed(() => new ReversiGame(fakeCanvas(), {}, { mode: "missing" }), "RangeError");
    throwsNamed(() => new ReversiGame(fakeCanvas(), {}, { cpuLevel: 3 }), "RangeError");
    throwsNamed(() => ReversiGame.getScore([[0]]), "TypeError");
    throwsNamed(() => ReversiGame.getScore(boardWith([[0, 0, 9]])), "TypeError");
}

console.log("reversi.logic: all assertions passed");
