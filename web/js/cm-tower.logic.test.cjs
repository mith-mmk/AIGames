const test = require("node:test");
const assert = require("node:assert/strict");
const Core = require("./cm-tower-core.js");

test("全12ステージがソルバーで解け、手順通りに実行するとクリアになる", () => {
    const count = Core.getStageCount();
    assert.equal(count, 12);

    for (let i = 0; i < count; i++) {
        const initial = Core.getStage(i);
        const solved = Core.solveStage(initial, 20000);
        assert.equal(solved.solvable, true, `Stage ${i + 1} (${initial.name}) should be solvable`);
        assert.ok(Array.isArray(solved.solution) && solved.solution.length > 0);

        let state = initial;
        let lastRes = null;
        for (const floorId of solved.solution) {
            lastRes = Core.resolveFloor(state, floorId);
            assert.equal(lastRes.outcome, "win", `Stage ${i + 1} step ${floorId} should win`);
            state = lastRes.nextState;
        }
        assert.equal(lastRes.clearedStage, true, `Stage ${i + 1} should be cleared after solution`);
        assert.equal(Core.isStageCleared(state), true);
    }
});

test("同値以下は必ず敗北し、failReason が区別される", () => {
    const equalState = Core.cloneState({
        id: "t-eq",
        name: "eq",
        heroPower: 10,
        towers: [
            {
                id: "t1",
                name: "t1",
                floors: [
                    { id: "f1", entities: [{ type: "enemy", kind: "slime", power: 10 }] },
                    { id: "f2", entities: [{ type: "enemy", kind: "goblin", power: 11 }] }
                ]
            }
        ]
    });

    const eqRes = Core.resolveFloor(equalState, "f1");
    assert.equal(eqRes.outcome, "lose");
    assert.equal(eqRes.failReason, "equal");
    assert.equal(eqRes.nextState, null);

    const strongRes = Core.resolveFloor(equalState, "f2");
    assert.equal(strongRes.outcome, "lose");
    assert.equal(strongRes.failReason, "too_strong");
});

test("計算アイテム (+, -, *, /) と 0以下敗北が正しく動作する", () => {
    const state = Core.cloneState({
        id: "t-calc",
        name: "calc",
        heroPower: 9,
        towers: [
            {
                id: "t1",
                name: "t1",
                floors: [
                    { id: "add", entities: [{ type: "item", op: "+", value: 5, kind: "sword" }] },
                    { id: "mul", entities: [{ type: "item", op: "*", value: 2, kind: "potion" }] },
                    { id: "div", entities: [{ type: "item", op: "/", value: 2, kind: "curse" }] },
                    { id: "subFatal", entities: [{ type: "item", op: "-", value: 9, kind: "poison" }] }
                ]
            }
        ]
    });

    const r1 = Core.resolveFloor(state, "add");
    assert.equal(r1.outcome, "win");
    assert.equal(r1.nextState.heroPower, 14);

    const r2 = Core.resolveFloor(r1.nextState, "mul");
    assert.equal(r2.nextState.heroPower, 28);

    const r3 = Core.resolveFloor(r2.nextState, "div");
    assert.equal(r3.nextState.heroPower, 14);

    const rFatal = Core.resolveFloor(state, "subFatal");
    assert.equal(rFatal.outcome, "lose");
    assert.equal(rFatal.failReason, "trap_zero");
});

test("鍵ロック・ボス他全滅ロック・1部屋2連戦・タワー合体が正しく動作する", () => {
    const stage6 = Core.getStage(5); // Stage 6: 2 towers + gold key + double room + boss lock
    assert.equal(Core.isFloorUnlocked(stage6, Core.findFloorEntry(stage6, "6e").floor), false);
    assert.equal(Core.isFloorUnlocked(stage6, Core.findFloorEntry(stage6, "6f").floor), false);

    let s = Core.resolveFloor(stage6, "6a").nextState; // +4 => 10
    s = Core.resolveFloor(s, "6b").nextState; // +6 => 16
    const resMergeT1 = Core.resolveFloor(s, "6c"); // +11 => 27, grants gold key, merges t1
    assert.equal(resMergeT1.grantedKey, "gold");
    assert.equal(resMergeT1.mergedTowerId, "t1");

    s = resMergeT1.nextState;
    assert.equal(Core.isFloorUnlocked(s, Core.findFloorEntry(s, "6e").floor), true);
    assert.equal(Core.isFloorUnlocked(s, Core.findFloorEntry(s, "6f").floor), false);

    s = Core.resolveFloor(s, "6d").nextState; // +8 => 35
    const resDouble = Core.resolveFloor(s, "6e"); // 35>16 => 51, *2 => 102
    assert.equal(resDouble.steps.length, 2);
    assert.equal(resDouble.nextState.heroPower, 102);

    s = resDouble.nextState;
    assert.equal(Core.isFloorUnlocked(s, Core.findFloorEntry(s, "6f").floor), true);
    const bossRes = Core.resolveFloor(s, "6f");
    assert.equal(bossRes.outcome, "win");
    assert.equal(bossRes.clearedStage, true);
    assert.equal(bossRes.mergedTowerId, "t2");
});

test("エンドレスモード Wave 1〜30 がすべて確実に解ける", () => {
    for (let wave = 1; wave <= 30; wave++) {
        const stage = Core.generateEndlessStage(wave, 9000 + wave * 37);
        const solved = Core.solveStage(stage, 15000);
        assert.equal(solved.solvable, true, `Endless wave ${wave} should be solvable`);
        assert.ok(solved.solution.length >= 2);
    }
});
