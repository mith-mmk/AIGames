(function (root) {
    "use strict";

    var ENEMY_KINDS = ["slime", "goblin", "skeleton", "orc", "dragon", "boss"];
    var ITEM_OPS = ["+", "-", "*", "/"];

    function deepClone(obj) {
        return JSON.parse(JSON.stringify(obj));
    }

    function createFloor(config) {
        return {
            id: String(config.id),
            cleared: Boolean(config.cleared),
            lockKey: config.lockKey || null,
            requiresClearOthers: Boolean(config.requiresClearOthers),
            grantsKey: config.grantsKey || null,
            isBoss: Boolean(config.isBoss),
            hasPrincess: Boolean(config.hasPrincess),
            entities: deepClone(config.entities || [])
        };
    }

    function createStageState(def) {
        if (!def || !Array.isArray(def.towers) || def.towers.length === 0) {
            throw new TypeError("Stage definition must include at least one tower");
        }
        return {
            id: def.id,
            name: String(def.name || "ステージ"),
            subtitle: String(def.subtitle || ""),
            heroPower: Number(def.heroPower),
            keys: Array.isArray(def.keys) ? def.keys.slice() : [],
            mergedTowerIds: Array.isArray(def.mergedTowerIds) ? def.mergedTowerIds.slice() : [],
            towers: def.towers.map(function (tower) {
                return {
                    id: String(tower.id),
                    name: String(tower.name || "タワー"),
                    floors: (tower.floors || []).map(createFloor)
                };
            })
        };
    }

    function cloneState(state) {
        return createStageState(state);
    }

    function getAllFloors(state) {
        var list = [];
        for (var t = 0; t < state.towers.length; t++) {
            var tower = state.towers[t];
            for (var f = 0; f < tower.floors.length; f++) {
                list.push({
                    tower: tower,
                    towerIndex: t,
                    floorIndex: f,
                    floor: tower.floors[f]
                });
            }
        }
        return list;
    }

    function findFloorEntry(state, floorId) {
        var entries = getAllFloors(state);
        for (var i = 0; i < entries.length; i++) {
            if (entries[i].floor.id === floorId) {
                return entries[i];
            }
        }
        return null;
    }

    function countRemainingNonFinalFloors(state, targetFloorId) {
        var entries = getAllFloors(state);
        var count = 0;
        for (var i = 0; i < entries.length; i++) {
            var fl = entries[i].floor;
            if (fl.id !== targetFloorId && !fl.cleared && !fl.requiresClearOthers) {
                count++;
            }
        }
        return count;
    }

    function isFloorUnlocked(state, floor) {
        if (!floor || floor.cleared) {
            return false;
        }
        if (floor.lockKey && state.keys.indexOf(floor.lockKey) === -1) {
            return false;
        }
        if (floor.requiresClearOthers && countRemainingNonFinalFloors(state, floor.id) > 0) {
            return false;
        }
        return true;
    }

    function getUnlockedFloorIds(state) {
        var entries = getAllFloors(state);
        var unlocked = [];
        for (var i = 0; i < entries.length; i++) {
            if (isFloorUnlocked(state, entries[i].floor)) {
                unlocked.push(entries[i].floor.id);
            }
        }
        return unlocked;
    }

    function applyEntity(currentPower, entity) {
        if (!entity || (entity.type !== "enemy" && entity.type !== "item")) {
            throw new TypeError("Invalid entity in floor");
        }
        if (entity.type === "enemy") {
            var enemyPower = Number(entity.power);
            if (!Number.isFinite(enemyPower)) {
                throw new TypeError("Enemy power must be finite");
            }
            if (currentPower > enemyPower) {
                return {
                    won: true,
                    beforePower: currentPower,
                    afterPower: currentPower + enemyPower,
                    delta: enemyPower,
                    failReason: null,
                    entity: deepClone(entity)
                };
            }
            return {
                won: false,
                beforePower: currentPower,
                afterPower: 0,
                delta: -currentPower,
                failReason: currentPower === enemyPower ? "equal" : "too_strong",
                entity: deepClone(entity)
            };
        }

        var op = entity.op;
        var val = Number(entity.value);
        if (ITEM_OPS.indexOf(op) === -1 || !Number.isFinite(val)) {
            throw new TypeError("Invalid item operation");
        }
        var nextPower = currentPower;
        if (op === "+") {
            nextPower = currentPower + val;
        } else if (op === "-") {
            nextPower = currentPower - val;
        } else if (op === "*") {
            nextPower = currentPower * val;
        } else if (op === "/") {
            if (val === 0) {
                throw new RangeError("Division by zero in item");
            }
            nextPower = Math.floor(currentPower / val);
        }

        if (nextPower <= 0) {
            return {
                won: false,
                beforePower: currentPower,
                afterPower: nextPower,
                delta: nextPower - currentPower,
                failReason: "trap_zero",
                entity: deepClone(entity)
            };
        }
        return {
            won: true,
            beforePower: currentPower,
            afterPower: nextPower,
            delta: nextPower - currentPower,
            failReason: null,
            entity: deepClone(entity)
        };
    }

    function resolveFloor(state, floorId) {
        var entry = findFloorEntry(state, floorId);
        if (!entry) {
            throw new RangeError("Floor not found: " + floorId);
        }
        if (entry.floor.cleared) {
            throw new Error("Floor is already cleared: " + floorId);
        }
        if (!isFloorUnlocked(state, entry.floor)) {
            throw new Error("Floor is locked: " + floorId);
        }

        var power = state.heroPower;
        var steps = [];
        for (var i = 0; i < entry.floor.entities.length; i++) {
            var step = applyEntity(power, entry.floor.entities[i]);
            steps.push(step);
            if (!step.won) {
                return {
                    outcome: "lose",
                    floorId: floorId,
                    steps: steps,
                    failReason: step.failReason,
                    nextState: null,
                    grantedKey: null,
                    mergedTowerId: null,
                    clearedStage: false
                };
            }
            power = step.afterPower;
        }

        var nextState = cloneState(state);
        nextState.heroPower = power;

        var nextEntry = findFloorEntry(nextState, floorId);
        nextEntry.floor.cleared = true;

        var grantedKey = null;
        if (nextEntry.floor.grantsKey && nextState.keys.indexOf(nextEntry.floor.grantsKey) === -1) {
            nextState.keys.push(nextEntry.floor.grantsKey);
            grantedKey = nextEntry.floor.grantsKey;
        }

        var mergedTowerId = null;
        var towerCleared = nextEntry.tower.floors.every(function (fl) {
            return fl.cleared;
        });
        if (towerCleared && nextState.mergedTowerIds.indexOf(nextEntry.tower.id) === -1) {
            nextState.mergedTowerIds.push(nextEntry.tower.id);
            mergedTowerId = nextEntry.tower.id;
        }

        var clearedStage = getAllFloors(nextState).every(function (item) {
            return item.floor.cleared;
        });

        return {
            outcome: "win",
            floorId: floorId,
            steps: steps,
            failReason: null,
            nextState: nextState,
            grantedKey: grantedKey,
            mergedTowerId: mergedTowerId,
            clearedStage: clearedStage
        };
    }

    function isStageCleared(state) {
        return getAllFloors(state).every(function (item) {
            return item.floor.cleared;
        });
    }

    function getClearedMaskKey(state) {
        var entries = getAllFloors(state);
        var chars = [];
        for (var i = 0; i < entries.length; i++) {
            chars.push(entries[i].floor.cleared ? "1" : "0");
        }
        return chars.join("");
    }

    function solveStage(initialState, maxStates) {
        var limit = typeof maxStates === "number" && maxStates > 0 ? maxStates : 15000;
        var startState = cloneState(initialState);
        if (isStageCleared(startState)) {
            return { solvable: true, timedOut: false, solution: [], explored: 0 };
        }

        var bestPowerByMask = Object.create(null);
        var startMask = getClearedMaskKey(startState);
        bestPowerByMask[startMask] = startState.heroPower;

        var queue = [{ state: startState, path: [] }];
        var head = 0;
        var explored = 0;

        while (head < queue.length) {
            if (explored >= limit) {
                return { solvable: false, timedOut: true, solution: null, explored: explored };
            }
            var current = queue[head++];
            explored++;

            var unlockedIds = getUnlockedFloorIds(current.state);
            for (var i = 0; i < unlockedIds.length; i++) {
                var floorId = unlockedIds[i];
                var res = resolveFloor(current.state, floorId);
                if (res.outcome !== "win") {
                    continue;
                }
                var nextPath = current.path.concat(floorId);
                if (res.clearedStage) {
                    return {
                        solvable: true,
                        timedOut: false,
                        solution: nextPath,
                        explored: explored
                    };
                }
                var nextMask = getClearedMaskKey(res.nextState);
                var prevBest = bestPowerByMask[nextMask];
                if (prevBest === undefined || res.nextState.heroPower > prevBest) {
                    bestPowerByMask[nextMask] = res.nextState.heroPower;
                    queue.push({ state: res.nextState, path: nextPath });
                }
            }
        }

        return { solvable: false, timedOut: false, solution: null, explored: explored };
    }

    function enemy(kind, power) {
        if (ENEMY_KINDS.indexOf(kind) === -1) {
            throw new TypeError("Unknown enemy kind: " + kind);
        }
        return { type: "enemy", kind: kind, power: power };
    }

    function item(op, value, kind) {
        return { type: "item", op: op, value: value, kind: kind || "sword" };
    }

    var RAW_STAGES = [
        {
            id: 1,
            name: "1. まずは小さい敵から！",
            subtitle: "自分より小さい数字の敵を倒して吸収しよう（同じ数字は負け！）",
            heroPower: 5,
            towers: [
                {
                    id: "t1",
                    name: "はじまりの塔",
                    floors: [
                        { id: "1a", entities: [enemy("slime", 3)] },
                        { id: "1b", entities: [enemy("goblin", 7)] },
                        { id: "1c", isBoss: true, hasPrincess: true, requiresClearOthers: true, entities: [enemy("orc", 14)] }
                    ]
                }
            ]
        },
        {
            id: 2,
            name: "2. 毒ポーションに注意",
            subtitle: "マイナス計算を踏む順番で勝敗が変わる！",
            heroPower: 6,
            towers: [
                {
                    id: "t1",
                    name: "毒薬の塔",
                    floors: [
                        { id: "2a", entities: [enemy("slime", 5)] },
                        { id: "2b", entities: [item("-", 4, "poison")] },
                        { id: "2c", entities: [item("+", 6, "sword")] },
                        { id: "2d", isBoss: true, hasPrincess: true, requiresClearOthers: true, entities: [enemy("orc", 12)] }
                    ]
                }
            ]
        },
        {
            id: 3,
            name: "3. 掛け算の魔力",
            subtitle: "×2 ポーションをいつ飲むかがカギ！同値敗北に気をつけろ",
            heroPower: 4,
            towers: [
                {
                    id: "t1",
                    name: "倍増の塔",
                    floors: [
                        { id: "3a", entities: [enemy("goblin", 3)] },
                        { id: "3b", entities: [enemy("skeleton", 8)] },
                        { id: "3c", entities: [item("*", 2, "potion")] },
                        { id: "3d", isBoss: true, hasPrincess: true, requiresClearOthers: true, entities: [enemy("dragon", 21)] }
                    ]
                }
            ]
        },
        {
            id: 4,
            name: "4. 鍵を奪え！",
            subtitle: "銀の鍵を持つ敵を倒して、ロックされた武器庫を開けよう",
            heroPower: 6,
            towers: [
                {
                    id: "t1",
                    name: "施錠の塔",
                    floors: [
                        { id: "4a", grantsKey: "silver", entities: [enemy("goblin", 5)] },
                        { id: "4b", entities: [enemy("skeleton", 9)] },
                        { id: "4c", lockKey: "silver", entities: [item("+", 5, "sword")] },
                        { id: "4d", isBoss: true, hasPrincess: true, requiresClearOthers: true, entities: [enemy("orc", 18)] }
                    ]
                }
            ]
        },
        {
            id: 5,
            name: "5. 2連戦ルーム！",
            subtitle: "1つの部屋に2つのイベント！左から順番に連続処理されるぞ",
            heroPower: 5,
            towers: [
                {
                    id: "t1",
                    name: "連戦の塔",
                    floors: [
                        { id: "5a", entities: [enemy("slime", 4), enemy("goblin", 8)] },
                        { id: "5b", entities: [enemy("slime", 3), item("-", 3, "poison")] },
                        { id: "5c", entities: [enemy("skeleton", 10), item("+", 4, "sword")] },
                        { id: "5d", isBoss: true, hasPrincess: true, requiresClearOthers: true, entities: [enemy("orc", 24)] }
                    ]
                }
            ]
        },
        {
            id: 6,
            name: "6. 2つの塔を攻略せよ",
            subtitle: "塔をまるごと制圧すると勇者の塔と合体するぞ！",
            heroPower: 6,
            towers: [
                {
                    id: "t1",
                    name: "西の塔",
                    floors: [
                        { id: "6a", entities: [enemy("slime", 4)] },
                        { id: "6b", entities: [item("+", 6, "sword")] },
                        { id: "6c", grantsKey: "gold", entities: [enemy("skeleton", 11)] }
                    ]
                },
                {
                    id: "t2",
                    name: "東の塔",
                    floors: [
                        { id: "6d", entities: [enemy("goblin", 8)] },
                        { id: "6e", lockKey: "gold", entities: [enemy("orc", 16), item("*", 2, "potion")] },
                        { id: "6f", isBoss: true, hasPrincess: true, requiresClearOthers: true, entities: [enemy("dragon", 45)] }
                    ]
                }
            ]
        },
        {
            id: 7,
            name: "7. 割り算トラップ",
            subtitle: "÷2 の呪いをいつ踏む？ 1差の計算が勝負を分ける！",
            heroPower: 10,
            towers: [
                {
                    id: "t1",
                    name: "半減の塔",
                    floors: [
                        { id: "7a", entities: [enemy("goblin", 7)] },
                        { id: "7b", entities: [item("/", 2, "curse")] },
                        { id: "7c", entities: [item("*", 3, "potion")] },
                        { id: "7d", entities: [enemy("skeleton", 14)] },
                        { id: "7e", isBoss: true, hasPrincess: true, requiresClearOthers: true, entities: [enemy("dragon", 45)] }
                    ]
                }
            ]
        },
        {
            id: 8,
            name: "8. 鍵の連鎖",
            subtitle: "銅の鍵 → 銀の鍵 と順番に扉をこじ開けよう",
            heroPower: 5,
            towers: [
                {
                    id: "t1",
                    name: "前衛塔",
                    floors: [
                        { id: "8a", grantsKey: "bronze", entities: [enemy("slime", 3)] },
                        { id: "8b", lockKey: "bronze", entities: [enemy("goblin", 7), item("+", 5, "sword")] },
                        { id: "8c", grantsKey: "silver", entities: [enemy("orc", 18)] }
                    ]
                },
                {
                    id: "t2",
                    name: "本丸塔",
                    floors: [
                        { id: "8d", entities: [enemy("skeleton", 12)] },
                        { id: "8e", lockKey: "silver", entities: [item("*", 2, "potion"), item("-", 6, "poison")] },
                        { id: "8f", isBoss: true, hasPrincess: true, requiresClearOthers: true, entities: [enemy("dragon", 55)] }
                    ]
                }
            ]
        },
        {
            id: 9,
            name: "9. 掛け算と連戦のコンボ",
            subtitle: "2連戦の順番と掛け算のタイミングを見極めろ",
            heroPower: 4,
            towers: [
                {
                    id: "t1",
                    name: "魔導塔",
                    floors: [
                        { id: "9a", entities: [enemy("slime", 3), enemy("slime", 6)] },
                        { id: "9b", entities: [enemy("goblin", 12), item("*", 2, "potion")] },
                        { id: "9c", entities: [enemy("skeleton", 20), item("-", 10, "poison")] }
                    ]
                },
                {
                    id: "t2",
                    name: "竜騎士塔",
                    floors: [
                        { id: "9d", entities: [item("+", 5, "sword"), enemy("orc", 15)] },
                        { id: "9e", entities: [enemy("dragon", 45), item("+", 10, "sword")] },
                        { id: "9f", isBoss: true, hasPrincess: true, requiresClearOthers: true, entities: [enemy("boss", 90)] }
                    ]
                }
            ]
        },
        {
            id: 10,
            name: "10. 三連タワーの要塞",
            subtitle: "3つの塔が立ちはだかる！毒も呪いも乗り越えろ",
            heroPower: 8,
            towers: [
                {
                    id: "t1",
                    name: "左の塔",
                    floors: [
                        { id: "10a", grantsKey: "silver", entities: [enemy("slime", 5)] },
                        { id: "10b", entities: [enemy("goblin", 10), item("+", 8, "sword")] },
                        { id: "10c", lockKey: "gold", entities: [enemy("orc", 22)] }
                    ]
                },
                {
                    id: "t2",
                    name: "中央の塔",
                    floors: [
                        { id: "10d", entities: [item("-", 4, "poison"), enemy("slime", 6)] },
                        { id: "10e", lockKey: "silver", grantsKey: "gold", entities: [item("*", 2, "potion"), enemy("skeleton", 18)] },
                        { id: "10f", entities: [enemy("dragon", 60)] }
                    ]
                },
                {
                    id: "t3",
                    name: "右の塔",
                    floors: [
                        { id: "10g", entities: [enemy("skeleton", 12)] },
                        { id: "10h", entities: [item("/", 2, "curse"), item("+", 15, "sword")] },
                        { id: "10i", isBoss: true, hasPrincess: true, requiresClearOthers: true, entities: [enemy("boss", 110)] }
                    ]
                }
            ]
        },
        {
            id: 11,
            name: "11. ギリギリ算数の塔",
            subtitle: "たった1の差が命取り！広告プレイヤーなら絶対引っかかる罠",
            heroPower: 7,
            towers: [
                {
                    id: "t1",
                    name: "試練の塔・壱",
                    floors: [
                        { id: "11a", entities: [enemy("goblin", 6)] },
                        { id: "11b", entities: [item("*", 2, "potion"), item("-", 5, "poison")] },
                        { id: "11c", entities: [enemy("orc", 20)] }
                    ]
                },
                {
                    id: "t2",
                    name: "試練の塔・弐",
                    floors: [
                        { id: "11d", entities: [enemy("skeleton", 13)] },
                        { id: "11e", entities: [item("/", 2, "curse")] },
                        { id: "11f", isBoss: true, hasPrincess: true, requiresClearOthers: true, entities: [enemy("boss", 26)] }
                    ]
                }
            ]
        },
        {
            id: 12,
            name: "12. 魔王城・姫を救え！",
            subtitle: "全ギミック総動員の最終決戦！姫を救い出せ！",
            heroPower: 10,
            towers: [
                {
                    id: "t1",
                    name: "魔王城・西翼",
                    floors: [
                        { id: "12a", grantsKey: "bronze", entities: [enemy("goblin", 8)] },
                        { id: "12b", lockKey: "bronze", entities: [enemy("skeleton", 15), item("+", 10, "sword")] },
                        { id: "12c", grantsKey: "silver", entities: [enemy("orc", 32)] }
                    ]
                },
                {
                    id: "t2",
                    name: "魔王城・中央",
                    floors: [
                        { id: "12d", entities: [item("-", 6, "poison"), enemy("goblin", 9)] },
                        { id: "12e", lockKey: "silver", grantsKey: "gold", entities: [item("*", 2, "potion"), enemy("orc", 40)] },
                        { id: "12f", entities: [item("/", 2, "curse"), item("+", 25, "sword")] }
                    ]
                },
                {
                    id: "t3",
                    name: "魔王城・天守",
                    floors: [
                        { id: "12g", entities: [enemy("dragon", 55)] },
                        { id: "12h", lockKey: "gold", entities: [enemy("dragon", 80), item("*", 2, "potion")] },
                        { id: "12i", isBoss: true, hasPrincess: true, requiresClearOthers: true, entities: [enemy("boss", 280)] }
                    ]
                }
            ]
        }
    ];

    var STAGES = RAW_STAGES.map(createStageState);

    function getStageCount() {
        return STAGES.length;
    }

    function getStage(stageIndex) {
        if (!Number.isInteger(stageIndex) || stageIndex < 0 || stageIndex >= STAGES.length) {
            throw new RangeError("Invalid stage index: " + stageIndex);
        }
        return cloneState(STAGES[stageIndex]);
    }

    function createRng(seed) {
        var s = (seed >>> 0) || 123456789;
        return function () {
            s = (s + 0x6D2B79F5) | 0;
            var t = Math.imul(s ^ (s >>> 15), 1 | s);
            t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }

    function pickEnemyKind(power, isBoss) {
        if (isBoss) return "boss";
        if (power <= 6) return "slime";
        if (power <= 15) return "goblin";
        if (power <= 30) return "skeleton";
        if (power <= 60) return "orc";
        return "dragon";
    }

    function shuffleWithRng(arr, rng) {
        for (var i = arr.length - 1; i > 0; i--) {
            var j = Math.floor(rng() * (i + 1));
            var tmp = arr[i];
            arr[i] = arr[j];
            arr[j] = tmp;
        }
        return arr;
    }

    function buildEndlessCandidate(wave, rng) {
        var w = Math.max(1, Math.floor(wave));
        var towerCount = w <= 2 ? 1 : (w <= 6 ? 2 : 3);
        var roomCount = Math.min(9, 3 + Math.floor((w + 1) / 2));
        var nonBossCount = roomCount - 1;
        var heroPower = 4 + Math.floor(rng() * 5) + Math.min(6, Math.floor(w / 3));
        var simPower = heroPower;

        var useKeys = w >= 3;
        var useDoubleRoom = w >= 4;
        var useDiv = w >= 5;

        var keyGrantIndex = useKeys ? Math.floor(rng() * Math.max(1, nonBossCount - 1)) : -1;
        var keyLockIndex = useKeys ? Math.min(nonBossCount - 1, keyGrantIndex + 1 + Math.floor(rng() * Math.max(1, nonBossCount - keyGrantIndex - 1))) : -1;
        if (keyLockIndex === keyGrantIndex) {
            useKeys = false;
        }

        var floors = [];
        for (var i = 0; i < nonBossCount; i++) {
            var entities = [];
            var isDouble = useDoubleRoom && rng() < 0.35;
            var stepCount = isDouble ? 2 : 1;

            for (var s = 0; s < stepCount; s++) {
                var roll = rng();
                var canSubtract = simPower >= 7;
                var canDivide = useDiv && simPower >= 10;
                var canMultiply = simPower <= 120 && rng() < 0.25;

                if (canDivide && roll < 0.14) {
                    var divVal = 2;
                    simPower = Math.floor(simPower / divVal);
                    entities.push(item("/", divVal, "curse"));
                } else if (canSubtract && roll < 0.30) {
                    var subMax = Math.max(2, Math.floor(simPower * 0.45));
                    var subVal = 1 + Math.floor(rng() * subMax);
                    simPower = simPower - subVal;
                    entities.push(item("-", subVal, "poison"));
                } else if (canMultiply && roll < 0.50) {
                    entities.push(item("*", 2, "potion"));
                    simPower = simPower * 2;
                } else if (roll < 0.62) {
                    var addVal = 2 + Math.floor(rng() * Math.max(4, Math.floor(simPower * 0.5)));
                    entities.push(item("+", addVal, "sword"));
                    simPower = simPower + addVal;
                } else {
                    var maxEnemy = Math.max(1, simPower - 1);
                    var minEnemy = Math.max(1, Math.floor(simPower * 0.45));
                    var ep = minEnemy + Math.floor(rng() * Math.max(1, maxEnemy - minEnemy + 1));
                    if (ep >= simPower) ep = simPower - 1;
                    if (ep < 1) ep = 1;
                    entities.push(enemy(pickEnemyKind(ep, false), ep));
                    simPower = simPower + ep;
                }
            }

            floors.push({
                id: "ew" + w + "_" + i,
                grantsKey: (useKeys && i === keyGrantIndex) ? "silver" : null,
                lockKey: (useKeys && i === keyLockIndex) ? "silver" : null,
                entities: entities
            });
        }

        var bossPower = Math.max(2, simPower - Math.max(1, Math.floor(simPower * 0.12)));
        if (bossPower >= simPower) bossPower = simPower - 1;

        var bossFloor = {
            id: "ew" + w + "_boss",
            isBoss: true,
            hasPrincess: true,
            requiresClearOthers: true,
            entities: [enemy("boss", bossPower)]
        };

        shuffleWithRng(floors, rng);
        floors.push(bossFloor);

        var towers = [];
        for (var t = 0; t < towerCount; t++) {
            towers.push({
                id: "et" + (t + 1),
                name: towerCount === 1 ? "試練の塔" : ("第" + (t + 1) + "の塔"),
                floors: []
            });
        }
        for (var f = 0; f < floors.length; f++) {
            if (f === floors.length - 1) {
                towers[towers.length - 1].floors.push(floors[f]);
            } else {
                towers[f % towerCount].floors.push(floors[f]);
            }
        }

        // Remove any empty towers just in case
        towers = towers.filter(function (tw) { return tw.floors.length > 0; });

        return createStageState({
            id: "endless-" + w,
            name: "エンドレス WAVE " + w,
            subtitle: "ランダム生成タワーを攻略して記録を伸ばそう！",
            heroPower: heroPower,
            towers: towers
        });
    }

    function generateEndlessStage(wave, seed) {
        var baseSeed = typeof seed === "number" ? seed : ((Date.now() ^ (wave * 2654435761)) >>> 0);
        var rng = createRng(baseSeed);

        for (var attempt = 0; attempt < 25; attempt++) {
            var candidate = buildEndlessCandidate(wave, rng);
            var check = solveStage(candidate, 8000);
            if (check.solvable) {
                return candidate;
            }
        }

        // Guaranteed solvable fallback scaled by wave
        var fallback = cloneState(STAGES[(Math.max(1, wave) - 1) % STAGES.length]);
        fallback.id = "endless-" + wave;
        fallback.name = "エンドレス WAVE " + wave;
        fallback.subtitle = "ランダム生成タワーを攻略して記録を伸ばそう！";
        return fallback;
    }

    var api = {
        STAGES: STAGES,
        getStageCount: getStageCount,
        getStage: getStage,
        cloneState: cloneState,
        getAllFloors: getAllFloors,
        findFloorEntry: findFloorEntry,
        isFloorUnlocked: isFloorUnlocked,
        getUnlockedFloorIds: getUnlockedFloorIds,
        applyEntity: applyEntity,
        resolveFloor: resolveFloor,
        isStageCleared: isStageCleared,
        solveStage: solveStage,
        generateEndlessStage: generateEndlessStage
    };

    if (typeof module !== "undefined" && module.exports) {
        module.exports = api;
    }
    if (root) {
        root.TowerHeroCore = api;
    }
})(typeof globalThis !== "undefined" ? globalThis : this);
