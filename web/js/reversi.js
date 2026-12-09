
(function () {
    "use strict";

    var SIZE = 8;
    var CELL_SIZE = 80;
    var EMPTY = 0;
    var BLACK = 1;
    var WHITE = 2;
    var CPU_DELAY_MS = 350;
    var MODES = ["cpu-black", "cpu-white", "two-player"];
    var DIRECTIONS = [
        [1, 0], [-1, 0], [0, 1], [0, -1],
        [1, 1], [1, -1], [-1, 1], [-1, -1]
    ];
    var POSITION_WEIGHTS = [
        [120, -20, 20, 5, 5, 20, -20, 120],
        [-20, -40, -5, -5, -5, -5, -40, -20],
        [20, -5, 15, 3, 3, 15, -5, 20],
        [5, -5, 3, 3, 3, 3, -5, 5],
        [5, -5, 3, 3, 3, 3, -5, 5],
        [20, -5, 15, 3, 3, 15, -5, 20],
        [-20, -40, -5, -5, -5, -5, -40, -20],
        [120, -20, 20, 5, 5, 20, -20, 120]
    ];

    function colorName(color) {
        if (color === BLACK) return "黒";
        if (color === WHITE) return "白";
        return "";
    }

    function isInBounds(x, y) {
        return x >= 0 && x < SIZE && y >= 0 && y < SIZE;
    }

    function validateBoard(board) {
        if (!Array.isArray(board) || board.length !== SIZE) {
            throw new TypeError("Board must be an 8x8 array");
        }
        board.forEach(function (row) {
            if (!Array.isArray(row) || row.length !== SIZE) {
                throw new TypeError("Board must be an 8x8 array");
            }
            row.forEach(function (cell) {
                if (cell !== EMPTY && cell !== BLACK && cell !== WHITE) {
                    throw new TypeError("Board cells must be 0, 1 or 2");
                }
            });
        });
    }

    function validateColor(color) {
        if (color !== BLACK && color !== WHITE) {
            throw new RangeError("Invalid color: " + color);
        }
    }

    function cloneBoard(board) {
        validateBoard(board);
        return board.map(function (row) { return row.slice(); });
    }

    class ReversiGame {
        constructor(canvas, ui, options) {
            if (!canvas || typeof canvas.getContext !== "function") {
                throw new TypeError("ReversiGame requires a canvas element");
            }
            this.canvas = canvas;
            this.ctx = canvas.getContext("2d");
            if (!this.ctx) {
                throw new Error("Failed to acquire a 2d rendering context");
            }
            canvas.width = SIZE * CELL_SIZE;
            canvas.height = SIZE * CELL_SIZE;

            this.ui = ui || {};
            var opts = options || {};
            this.mode = opts.mode || "cpu-black";
            if (MODES.indexOf(this.mode) === -1) {
                throw new RangeError("Invalid mode: " + this.mode);
            }
            if (opts.cpuLevel !== undefined && opts.cpuLevel !== 1 && opts.cpuLevel !== 2) {
                throw new RangeError("Invalid cpuLevel: " + opts.cpuLevel);
            }
            this.cpuLevel = opts.cpuLevel || 1;

            this.board = ReversiGame.createInitialBoard();
            this.currentColor = BLACK;
            this.history = [];
            this.lastMove = null;
            this.hoverCell = null;
            this.gameOver = false;
            this.message = "";
            this.cpuTimer = null;
            this.turnToken = 0;

            this.init();
        }

        static createEmptyBoard() {
            var board = [];
            for (var y = 0; y < SIZE; y++) {
                board.push(new Array(SIZE).fill(EMPTY));
            }
            return board;
        }

        static createInitialBoard() {
            var board = ReversiGame.createEmptyBoard();
            board[3][3] = WHITE;
            board[3][4] = BLACK;
            board[4][3] = BLACK;
            board[4][4] = WHITE;
            return board;
        }

        static opponentColor(color) {
            validateColor(color);
            return color === BLACK ? WHITE : BLACK;
        }

        static getFlippableDiscs(board, x, y, color) {
            validateBoard(board);
            var opponent = ReversiGame.opponentColor(color);
            if (!isInBounds(x, y) || board[y][x] !== EMPTY) {
                return [];
            }
            var result = [];
            DIRECTIONS.forEach(function (direction) {
                var line = [];
                var cx = x + direction[0];
                var cy = y + direction[1];
                while (isInBounds(cx, cy) && board[cy][cx] === opponent) {
                    line.push({ x: cx, y: cy });
                    cx += direction[0];
                    cy += direction[1];
                }
                if (line.length > 0 && isInBounds(cx, cy) && board[cy][cx] === color) {
                    result = result.concat(line);
                }
            });
            return result;
        }

        static getLegalMoves(board, color) {
            validateBoard(board);
            validateColor(color);
            var moves = [];
            for (var y = 0; y < SIZE; y++) {
                for (var x = 0; x < SIZE; x++) {
                    if (ReversiGame.getFlippableDiscs(board, x, y, color).length > 0) {
                        moves.push({ x: x, y: y });
                    }
                }
            }
            return moves;
        }

        static hasAnyLegalMove(board, color) {
            return ReversiGame.getLegalMoves(board, color).length > 0;
        }

        static getScore(board) {
            validateBoard(board);
            var score = { black: 0, white: 0, empty: 0 };
            board.forEach(function (row) {
                row.forEach(function (cell) {
                    if (cell === BLACK) score.black += 1;
                    else if (cell === WHITE) score.white += 1;
                    else score.empty += 1;
                });
            });
            return score;
        }

        static applyMove(board, x, y, color) {
            var flips = ReversiGame.getFlippableDiscs(board, x, y, color);
            if (flips.length === 0) {
                return null;
            }
            var next = cloneBoard(board);
            next[y][x] = color;
            flips.forEach(function (cell) {
                next[cell.y][cell.x] = color;
            });
            return next;
        }

        static evaluateBoard(board, color) {
            validateBoard(board);
            var opponent = ReversiGame.opponentColor(color);
            var score = 0;
            for (var y = 0; y < SIZE; y++) {
                for (var x = 0; x < SIZE; x++) {
                    if (board[y][x] === color) score += POSITION_WEIGHTS[y][x];
                    else if (board[y][x] === opponent) score -= POSITION_WEIGHTS[y][x];
                }
            }
            return score;
        }

        static chooseCpuMove(board, color, level, rng) {
            validateBoard(board);
            var opponent = ReversiGame.opponentColor(color);
            if (level !== 1 && level !== 2) {
                throw new RangeError("Invalid CPU level: " + level);
            }
            var random = typeof rng === "function" ? rng : Math.random;
            var moves = ReversiGame.getLegalMoves(board, color);
            if (moves.length === 0) {
                return null;
            }
            if (level === 1) {
                var bestFlips = -1;
                var candidates = [];
                moves.forEach(function (move) {
                    var flips = ReversiGame.getFlippableDiscs(board, move.x, move.y, color).length;
                    if (flips > bestFlips) {
                        bestFlips = flips;
                        candidates = [move];
                    } else if (flips === bestFlips) {
                        candidates.push(move);
                    }
                });
                var index = Math.floor(random() * candidates.length);
                if (index < 0) index = 0;
                if (index >= candidates.length) index = candidates.length - 1;
                return candidates[index];
            }
            var bestScore = -Infinity;
            var bestMove = moves[0];
            moves.forEach(function (move) {
                var next = ReversiGame.applyMove(board, move.x, move.y, color);
                var flips = ReversiGame.getFlippableDiscs(board, move.x, move.y, color).length;
                var score = ReversiGame.evaluateBoard(next, color)
                    + flips
                    + ReversiGame.getLegalMoves(next, color).length * 5
                    - ReversiGame.getLegalMoves(next, opponent).length * 10;
                if (score > bestScore) {
                    bestScore = score;
                    bestMove = move;
                }
            });
            return bestMove;
        }

        init() {
            this.cancelCpu();
            this.turnToken += 1;
            this.board = ReversiGame.createInitialBoard();
            this.currentColor = BLACK;
            this.history = [];
            this.lastMove = null;
            this.hoverCell = null;
            this.gameOver = false;
            this.message = colorName(BLACK) + "の手番です";
            this.update();
            this.scheduleCpu();
        }

        getCpuColor() {
            if (this.mode === "cpu-black") return WHITE;
            if (this.mode === "cpu-white") return BLACK;
            return EMPTY;
        }

        isCpuTurn() {
            return !this.gameOver && this.getCpuColor() !== EMPTY && this.currentColor === this.getCpuColor();
        }

        setMode(mode, cpuLevel) {
            if (MODES.indexOf(mode) === -1) {
                throw new RangeError("Invalid mode: " + mode);
            }
            if (cpuLevel !== undefined && cpuLevel !== 1 && cpuLevel !== 2) {
                throw new RangeError("Invalid cpuLevel: " + cpuLevel);
            }
            this.cancelCpu();
            this.turnToken += 1;
            this.mode = mode;
            if (cpuLevel !== undefined) this.cpuLevel = cpuLevel;
            this.init();
        }

        cancelCpu() {
            if (this.cpuTimer !== null) {
                clearTimeout(this.cpuTimer);
                this.cpuTimer = null;
            }
        }

        scheduleCpu() {
            if (!this.isCpuTurn()) return;
            this.cancelCpu();
            var token = this.turnToken;
            var self = this;
            this.cpuTimer = setTimeout(function () {
                self.cpuTimer = null;
                if (token !== self.turnToken || self.gameOver || !self.isCpuTurn()) {
                    return;
                }
                var move = ReversiGame.chooseCpuMove(self.board, self.currentColor, self.cpuLevel);
                if (move) {
                    self.placeDisc(move.x, move.y);
                }
            }, CPU_DELAY_MS);
        }

        placeDisc(x, y) {
            if (this.gameOver) return false;
            var next = ReversiGame.applyMove(this.board, x, y, this.currentColor);
            if (!next) return false;
            this.history.push({
                board: cloneBoard(this.board),
                currentColor: this.currentColor,
                lastMove: this.lastMove ? { x: this.lastMove.x, y: this.lastMove.y } : null
            });
            this.board = next;
            this.lastMove = { x: x, y: y };
            this.hoverCell = null;
            this.advanceTurn();
            return true;
        }

        advanceTurn() {
            var mover = this.currentColor;
            var opponent = ReversiGame.opponentColor(mover);
            if (ReversiGame.hasAnyLegalMove(this.board, opponent)) {
                this.currentColor = opponent;
                this.message = colorName(opponent) + "の手番です";
            } else if (ReversiGame.hasAnyLegalMove(this.board, mover)) {
                this.message = colorName(opponent) + "は置く場所がないためパスしました";
            } else {
                this.gameOver = true;
                this.message = this.getResultMessage();
            }
            this.update();
            this.scheduleCpu();
        }

        getResultMessage() {
            var score = ReversiGame.getScore(this.board);
            var detail = "（黒 " + score.black + " - 白 " + score.white + "）";
            if (score.black === score.white) {
                return "引き分けです" + detail;
            }
            var winner = score.black > score.white ? BLACK : WHITE;
            if (this.getCpuColor() !== EMPTY) {
                return (winner === this.getCpuColor() ? "CPUの勝ちです" : "あなたの勝ちです") + detail;
            }
            return colorName(winner) + "の勝ちです" + detail;
        }

        handleClick(event) {
            if (this.gameOver || this.isCpuTurn()) return false;
            var cell = this.getCellFromEvent(event);
            if (!cell) return false;
            if (!this.placeDisc(cell.x, cell.y)) {
                this.message = "そこには置けません";
                this.update();
                return false;
            }
            return true;
        }

        handlePointerMove(event) {
            if (this.gameOver || this.isCpuTurn()) {
                this.hoverCell = null;
                return;
            }
            var cell = this.getCellFromEvent(event);
            if (cell && ReversiGame.getFlippableDiscs(this.board, cell.x, cell.y, this.currentColor).length === 0) {
                cell = null;
            }
            var changed = false;
            if (cell && this.hoverCell) {
                changed = cell.x !== this.hoverCell.x || cell.y !== this.hoverCell.y;
            } else {
                changed = Boolean(cell) !== Boolean(this.hoverCell);
            }
            this.hoverCell = cell;
            if (changed) this.draw();
        }

        getCellFromEvent(event) {
            if (!event || !Number.isFinite(event.clientX) || !Number.isFinite(event.clientY)) {
                return null;
            }
            if (typeof this.canvas.getBoundingClientRect !== "function") {
                return null;
            }
            var rect = this.canvas.getBoundingClientRect();
            if (!rect || !(rect.width > 0) || !(rect.height > 0)) {
                return null;
            }
            var x = Math.floor((event.clientX - rect.left) / rect.width * SIZE);
            var y = Math.floor((event.clientY - rect.top) / rect.height * SIZE);
            if (!isInBounds(x, y)) return null;
            return { x: x, y: y };
        }

        undo() {
            if (this.history.length === 0) return false;
            this.cancelCpu();
            this.turnToken += 1;
            var humanColor = this.getCpuColor() === EMPTY ? null : ReversiGame.opponentColor(this.getCpuColor());
            var restored = null;
            while (this.history.length > 0) {
                var candidate = this.history.pop();
                if (humanColor === null || candidate.currentColor === humanColor) {
                    restored = candidate;
                    break;
                }
            }
            if (!restored) {
                this.init();
                return true;
            }
            this.board = cloneBoard(restored.board);
            this.currentColor = restored.currentColor;
            this.lastMove = restored.lastMove ? { x: restored.lastMove.x, y: restored.lastMove.y } : null;
            this.hoverCell = null;
            this.gameOver = false;
            this.message = colorName(this.currentColor) + "の手番です";
            this.update();
            this.scheduleCpu();
            return true;
        }

        update() {
            this.draw();
            this.syncUI();
        }

        setText(element, value) {
            if (element) element.textContent = String(value);
        }

        syncUI() {
            var score = ReversiGame.getScore(this.board);
            this.setText(this.ui.blackScore, score.black);
            this.setText(this.ui.whiteScore, score.white);
            var turn = "対局終了";
            if (!this.gameOver) {
                turn = colorName(this.currentColor) + "の手番";
                if (this.isCpuTurn()) turn += "（CPU思考中…）";
            }
            this.setText(this.ui.turnLabel, turn);
            this.setText(this.ui.message, this.message);
            if (this.ui.undoButton) {
                this.ui.undoButton.disabled = this.history.length === 0 || this.isCpuTurn();
            }
            if (this.ui.modeSelect) {
                this.ui.modeSelect.value = this.mode;
            }
            if (this.ui.levelSelect) {
                this.ui.levelSelect.value = String(this.cpuLevel);
                this.ui.levelSelect.disabled = this.mode === "two-player";
            }
        }

        draw() {
            var ctx = this.ctx;
            var width = SIZE * CELL_SIZE;
            ctx.fillStyle = "#1d7a46";
            ctx.fillRect(0, 0, width, width);

            var legalKeys = {};
            if (!this.gameOver && !this.isCpuTurn()) {
                ReversiGame.getLegalMoves(this.board, this.currentColor).forEach(function (move) {
                    legalKeys[move.x + "," + move.y] = true;
                });
            }

            for (var y = 0; y < SIZE; y++) {
                for (var x = 0; x < SIZE; x++) {
                    ctx.strokeStyle = "#0b3d22";
                    ctx.lineWidth = 2;
                    ctx.strokeRect(x * CELL_SIZE, y * CELL_SIZE, CELL_SIZE, CELL_SIZE);

                    var cell = this.board[y][x];
                    if (cell !== EMPTY) {
                        this.drawDisc(x * CELL_SIZE + CELL_SIZE / 2, y * CELL_SIZE + CELL_SIZE / 2, cell);
                    } else if (legalKeys[x + "," + y]) {
                        ctx.beginPath();
                        ctx.arc(x * CELL_SIZE + CELL_SIZE / 2, y * CELL_SIZE + CELL_SIZE / 2, 9, 0, Math.PI * 2);
                        ctx.fillStyle = "rgba(255, 255, 255, 0.45)";
                        ctx.fill();
                    }
                }
            }

            if (this.hoverCell && legalKeys[this.hoverCell.x + "," + this.hoverCell.y]) {
                ctx.globalAlpha = 0.45;
                this.drawDisc(
                    this.hoverCell.x * CELL_SIZE + CELL_SIZE / 2,
                    this.hoverCell.y * CELL_SIZE + CELL_SIZE / 2,
                    this.currentColor
                );
                ctx.globalAlpha = 1;
            }

            if (this.lastMove) {
                ctx.beginPath();
                ctx.arc(
                    this.lastMove.x * CELL_SIZE + CELL_SIZE / 2,
                    this.lastMove.y * CELL_SIZE + CELL_SIZE / 2,
                    CELL_SIZE * 0.46, 0, Math.PI * 2
                );
                ctx.strokeStyle = "#ffd54d";
                ctx.lineWidth = 4;
                ctx.stroke();
            }
        }

        drawDisc(centerX, centerY, color) {
            var ctx = this.ctx;
            ctx.beginPath();
            ctx.arc(centerX, centerY, CELL_SIZE * 0.42, 0, Math.PI * 2);
            ctx.fillStyle = color === BLACK ? "#171a1e" : "#f8f8f3";
            ctx.fill();
            ctx.strokeStyle = color === BLACK ? "#000000" : "#9aa0a3";
            ctx.lineWidth = 2;
            ctx.stroke();
            ctx.beginPath();
            ctx.arc(centerX - 10, centerY - 12, 7, 0, Math.PI * 2);
            ctx.fillStyle = color === BLACK ? "rgba(255, 255, 255, 0.35)" : "rgba(0, 0, 0, 0.08)";
            ctx.fill();
        }

        destroy() {
            this.cancelCpu();
            this.turnToken += 1;
        }
    }

    function onCanvasClick(game, event) {
        game.handleClick(event);
    }

    function onCanvasPointerMove(game, event) {
        game.handlePointerMove(event);
    }

    function onRestartClick(game) {
        game.init();
    }

    function onUndoClick(game) {
        game.undo();
    }

    function onModeChange(game, modeSelect, levelSelect) {
        var mode = modeSelect ? modeSelect.value : game.mode;
        var level = levelSelect && Number(levelSelect.value) === 2 ? 2 : 1;
        game.setMode(mode, level);
    }

    globalThis.ReversiGame = ReversiGame;

    if (typeof document !== "undefined") {
        document.addEventListener("DOMContentLoaded", function () {
            try {
                var canvas = document.getElementById("reversiCanvas");
                if (!canvas) {
                    throw new Error("reversiCanvas element is missing");
                }
                var ui = {
                    blackScore: document.getElementById("blackScore"),
                    whiteScore: document.getElementById("whiteScore"),
                    turnLabel: document.getElementById("turnLabel"),
                    message: document.getElementById("gameMessage"),
                    undoButton: document.getElementById("undoButton"),
                    modeSelect: document.getElementById("modeSelect"),
                    levelSelect: document.getElementById("levelSelect")
                };
                var game = new ReversiGame(canvas, ui, {
                    mode: ui.modeSelect ? ui.modeSelect.value : "cpu-black",
                    cpuLevel: ui.levelSelect && Number(ui.levelSelect.value) === 2 ? 2 : 1
                });
                canvas.addEventListener("click", function (event) {
                    onCanvasClick(game, event);
                });
                canvas.addEventListener("pointermove", function (event) {
                    onCanvasPointerMove(game, event);
                });
                var restartButton = document.getElementById("restartButton");
                if (restartButton) {
                    restartButton.addEventListener("click", function () {
                        onRestartClick(game);
                    });
                }
                if (ui.undoButton) {
                    ui.undoButton.addEventListener("click", function () {
                        onUndoClick(game);
                    });
                }
                if (ui.modeSelect) {
                    ui.modeSelect.addEventListener("change", function () {
                        onModeChange(game, ui.modeSelect, ui.levelSelect);
                    });
                }
                if (ui.levelSelect) {
                    ui.levelSelect.addEventListener("change", function () {
                        onModeChange(game, ui.modeSelect, ui.levelSelect);
                    });
                }
                window.addEventListener("pagehide", function () {
                    game.destroy();
                });
            } catch (error) {
                console.error(error);
                var messageElement = document.getElementById("gameMessage");
                if (messageElement) {
                    messageElement.textContent = "ゲームの初期化に失敗しました。ページを再読み込みしてください。";
                }
            }
        });
    }
}());
