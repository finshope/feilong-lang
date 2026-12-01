// 肥龙语 3.0 贪吃蛇回归夹具。直接编译原件并通过 VM 心跳运行，使用 Node 自带断言。
"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
require("../language/engine.js");

let program; // 由本轮同步验收注入，参考编译器和自举产物复用同一组规则夹具。
const initialBody = [170, 169, 168, 188, 187, 186];
const totalCells = 320;
const occupancyBase = 512;
const frameBudget = 16384;
let peakSteps = 0;

// 按宿主协议推进一个入口至归档；同时记录场景集中步数最多的一帧。
function invoke(vm, entry, inputs) {
    vm.begin(entry, inputs);
    while (vm.active) {
        vm.step();
        assert.ok(vm.steps <= frameBudget);
    }
    peakSteps = Math.max(peakSteps, vm.steps);
}

// 确定性随机数只作宿主输入；食物位置由 Guest 选择。
function boot(best = 0, random = () => 0) {
    const vm = new Feilong.VM(program, random);
    invoke(vm, "初始化", {best, key: 0, command: 0});
    return vm;
}

// 一拍只传一个方向或控制信号。
function beat(vm, key = 0, command = 0) {
    invoke(vm, "心跳", {key, command});
}

// 棋盘读取遵守显存 ABI，未物化的零格按语言语义读取。
function readCell(vm, address) {
    return Number(vm.memory.get(BigInt(address)) ?? 0n);
}

// 按渲染器的方式读取当前蛇身。
function bodyOf(vm) {
    return Array.from({length: vm.output.length}, (_, index) => readCell(vm, index));
}

// 检查显存、占用位图和食物坐标一致，所有段在棋盘内且只出现一次。
function checkBoard(vm) {
    const occupied = new Set(bodyOf(vm));
    assert.equal(occupied.size, vm.output.length);
    for (const cell of occupied) {
        assert.ok(cell >= 0 && cell < totalCells);
    }
    for (let cell = 0; cell < totalCells; cell++) {
        assert.equal(readCell(vm, occupancyBase + cell), Number(occupied.has(cell)));
    }
    if (vm.output.state === 4) {
        assert.equal(vm.output.food, -1);
        assert.equal(occupied.size, totalCells);
        return;
    }
    assert.ok(vm.output.food >= 0 && vm.output.food < totalCells);
    assert.ok(!occupied.has(vm.output.food));
}

// 注入构造的活局快照，仅用来抵达贴墙、尾格和满盘等指定边界；下一拍由真实源码执行。
function seedBoard(vm, body, direction, food) {
    vm.memory.clear();
    vm.vars.set("阶段", 1n);
    vm.vars.set("节数", BigInt(body.length));
    vm.vars.set("方向", BigInt(direction));
    vm.vars.set("口粮", BigInt(food));
    const score = (body.length - initialBody.length) * 10;
    vm.vars.set("得分", BigInt(score));
    vm.vars.set("审查级别", BigInt(expectedTier(score)));
    body.forEach((cell, index) => {
        vm.memory.set(BigInt(index), BigInt(cell));
        vm.memory.set(BigInt(occupancyBase + cell), 1n);
    });
}

// 10、30、60 分分别触发三次等级晋升。
function expectedTier(score) {
    return [10, 30, 60].filter(threshold => score >= threshold).length;
}

// 正常用例从待机基线开始，检查控制命令和转向时序。
function checkControls() {
    const vm = boot(45);
    assert.deepEqual(bodyOf(vm), initialBody);
    assert.equal(vm.output.state, 0);
    assert.equal(vm.output.best, 45);
    assert.equal(vm.output.food, 133);
    assert.equal(vm.output.reverse, 0);
    assert.equal(vm.output.tier, 0);
    checkBoard(vm);
    beat(vm, 3);
    assert.deepEqual(bodyOf(vm), initialBody);
    beat(vm, 0, 1);
    assert.equal(vm.output.state, 1);
    beat(vm, 4);
    assert.equal(bodyOf(vm)[0], 171);
    assert.equal(vm.output.direction, 2);
    assert.equal(vm.output.reverse, 1);
    beat(vm, 1);
    beat(vm, 4);
    assert.equal(bodyOf(vm)[0], 150);
    assert.equal(vm.output.reverse, 1);
    const snapshot = bodyOf(vm);
    beat(vm, 0, 1);
    assert.equal(vm.output.state, 2);
    beat(vm, 3);
    beat(vm);
    assert.deepEqual(bodyOf(vm), snapshot);
    beat(vm, 0, 1);
    assert.equal(vm.output.state, 1);
    assert.deepEqual(bodyOf(vm), snapshot);
    beat(vm);
    assert.equal(bodyOf(vm)[0], 149);
    checkBoard(vm);
}

// 从真实开局走到第一个食物，分别将抽签钉在首、末及中间的空格。
function checkGrowth(random, best) {
    let draws = 0;
    const vm = boot(best, () => {
        draws++;
        return random;
    });
    beat(vm, 0, 1);
    for (const key of [1, 1, 2, 2, 2]) {
        beat(vm, key);
        checkBoard(vm);
    }
    assert.equal(draws, 1);
    assert.equal(vm.output.length, 7);
    assert.equal(vm.output.score, 10);
    assert.equal(vm.output.tier, 1);
    assert.equal(vm.output.best, Math.max(10, best));
    const allCells = Array.from({length: totalCells}, (_, i) => i);
    const empty = allCells.filter(cell => !bodyOf(vm).includes(cell));
    assert.equal(vm.output.food, empty[Math.floor(random * empty.length)]);
    beat(vm, 0, 2);
    assert.equal(vm.output.state, 1);
    assert.equal(vm.output.score, 0);
    assert.equal(vm.output.tier, 0);
    assert.equal(vm.output.rounds, 0);
    assert.equal(vm.output.best, Math.max(10, best));
    assert.equal(vm.output.direction, 2);
    assert.equal(vm.output.food, 133);
    assert.deepEqual(bodyOf(vm), initialBody);
    checkBoard(vm);
}

// 检查事故事务的持久输出和回滚结果，同时验证普通命令无法解除签收锁。
function checkSealedIncident(vm, snapshot) {
    assert.equal(vm.output.state, 3);
    assert.equal(vm.audit.rollbacks, 1);
    assert.ok(Array.from(vm.audit.disclaimer).length >= 100);
    assert.ok(vm.audit.disclaimer.includes("这并不意味着游戏结束"));
    assert.equal(vm.stack.length, 0);
    const permit = vm.audit.permit;
    assert.equal(permit.name, "位移申请");
    assert.equal(permit.withdrawn, "判断");
    assert.equal(permit.judgment, false);
    assert.equal(permit.token, false);
    assert.equal(permit.issuer, true);
    assert.equal(permit.fact, "玩家申请");
    assert.equal(permit.value, String(vm.vars.get("申请方向")));
    assert.deepEqual(bodyOf(vm), snapshot);
    for (const command of [0, 1, 2]) {
        beat(vm, 2, command);
        assert.equal(vm.output.state, 3);
        assert.equal(vm.audit.rollbacks, 1);
        assert.deepEqual(bodyOf(vm), snapshot);
    }
    checkBoard(vm);
}

// 四个方向的越界都应结束对局，冻结棋盘；另从真实开局拐弯撞上自身。
function checkCollisions() {
    const walls = [
        {body: [8, 28, 48, 68, 88, 108], direction: 1},
        {body: [99, 98, 97, 96, 95, 94], direction: 2},
        {body: [308, 288, 268, 248, 228, 208], direction: 3},
        {body: [80, 81, 82, 83, 84, 85], direction: 4}
    ];
    for (const wall of walls) {
        const vm = boot();
        seedBoard(vm, wall.body, wall.direction, 133);
        beat(vm);
        checkSealedIncident(vm, wall.body);
        beat(vm, 0, 3);
        assert.deepEqual(bodyOf(vm), initialBody);
        assert.equal(vm.output.state, 1);
    }
    const vm = boot();
    beat(vm, 0, 1);
    beat(vm, 3);
    beat(vm, 4);
    const snapshot = bodyOf(vm);
    beat(vm, 1);
    checkSealedIncident(vm, snapshot);
    beat(vm, 0, 3);
    assert.equal(vm.output.state, 1);
    assert.deepEqual(bodyOf(vm), initialBody);
    assert.equal(vm.output.reverse, 0);
    checkBoard(vm);
}

// 检查本拍释放的尾格，以及只剩一个空格时的抽签和满盘结算。
function checkEndgame() {
    const vm = boot();
    seedBoard(vm, [21, 22, 23, 43, 42, 41], 4, 133);
    beat(vm, 3);
    assert.equal(vm.output.state, 1);
    assert.deepEqual(bodyOf(vm), [41, 21, 22, 23, 43, 42]);
    assert.equal(vm.audit.permit.name, "旧尾票");
    assert.equal(vm.audit.permit.scope, "仅限主体");
    assert.equal(vm.audit.permit.object, "41");
    assert.ok(vm.audit.permit.objection.includes("需要扩容 等同于 1"));
    checkBoard(vm);
    // 故障注入让食物与旧尾重叠，以实证唯一被例外排除的增长条件。正常生成不会造出这个局面。
    const counterexample = boot();
    const bentBody = [21, 22, 23, 43, 42, 41];
    seedBoard(counterexample, bentBody, 4, 41);
    beat(counterexample, 3);
    assert.equal(counterexample.output.state, 3);
    assert.equal(counterexample.output.score, 0);
    assert.deepEqual(bodyOf(counterexample), bentBody);
    assert.equal(counterexample.audit.permit.name, "位移申请");
    assert.equal(counterexample.audit.permit.withdrawn, "判断");
    const path = [];
    for (let row = 0; row < 16; row++) {
        for (let index = 0; index < 20; index++) {
            const column = row % 2 === 0 ? 19 - index : index;
            path.push(row * 20 + column);
        }
    }
    seedBoard(vm, path.slice(0, 318).reverse(), 2, 318);
    beat(vm);
    assert.equal(vm.output.food, 319);
    assert.equal(vm.output.length, 319);
    checkBoard(vm);
    beat(vm);
    assert.equal(vm.output.state, 4);
    assert.equal(vm.output.best, 3140);
    checkBoard(vm);
    beat(vm, 0, 2);
    assert.deepEqual(bodyOf(vm), initialBody);
    assert.equal(vm.output.best, 3140);
    checkBoard(vm);
}

// 生成穿过所有格子的闭环。每行在第 1 至 19 列往返，第 0 列留给回程。
function circuitSuccessors() {
    const route = [0];
    for (let row = 0; row < 16; row++) {
        for (let index = 1; index < 20; index++) {
            const column = row % 2 === 0 ? index : 20 - index;
            route.push(row * 20 + column);
        }
    }
    for (let row = 15; row > 0; row--) route.push(row * 20);
    assert.equal(new Set(route).size, totalCells);
    return new Map(route.map((cell, index) => [cell, route[(index + 1) % route.length]]));
}

// 在 Guest 请求随机数时只读已提交的占用凭证，给出能抽中指定空格的合法 [0,1) 样本。
function sampleForCell(vm, target) {
    assert.equal(readCell(vm, occupancyBase + target), 0);
    let free = 0;
    let rank = 0;
    for (let cell = 0; cell < totalCells; cell++) {
        if (readCell(vm, occupancyBase + cell)) continue;
        if (cell < target) rank++;
        free++;
    }
    return (rank + 0.5) / free;
}

// 从普通六节开局走完整局，只注入按键与随机数，不改内存或寄存器。
function checkFullGame() {
    const nextCell = circuitSuccessors();
    const direction = new Map([[-20, 1], [1, 2], [20, 3], [-1, 4]]);
    let draws = 0;
    const vm = boot(0, () => {
        draws++;
        return sampleForCell(vm, nextCell.get(readCell(vm, 0)));
    });
    beat(vm, 0, 1);
    let frames = 1;
    let peak = vm.steps;
    const observedRounds = new Set();
    // 最多一整圈到达固定首颗珠，之后每一拍都能吃到下一颗。
    while (vm.output.state === 1 && frames <= 2 * totalCells) {
        const head = readCell(vm, 0);
        const next = nextCell.get(head);
        const key = direction.get(next - head);
        assert.ok(key);
        const tierBeforeMove = expectedTier(vm.output.score);
        const auditBeforeMove = vm.audit.checked;
        const layersBeforeMove = vm.audit.layers;
        const copiesBeforeMove = vm.audit.permit?.totalCopies ?? 0;
        const repeatedBeforeMove = vm.audit.redundantLayers;
        beat(vm, key);
        // 第一次移动发生在启动拍之后，frames 此时恰为本次移动序号。
        let rounds = tierBeforeMove;
        if (rounds && frames % Math.floor(4 / tierBeforeMove) === 0) rounds++;
        assert.equal(vm.output.rounds, rounds);
        observedRounds.add(rounds);
        // 每次移动本身也须领取十一关通行证，外加本拍的分级抽验。
        assert.ok(vm.audit.checked - auditBeforeMove >= (1 + rounds) * 11);
        assert.ok(vm.audit.layers > layersBeforeMove);
        assert.equal(vm.audit.redundantLayers - repeatedBeforeMove, 2);
        assert.equal(vm.audit.readLayers, vm.audit.layers + vm.audit.redundantLayers);
        const ticket = vm.audit.permit;
        assert.equal(ticket.totalCopies - copiesBeforeMove, 4);
        assert.equal(ticket.copies, 2);
        assert.equal(ticket.requiredCopies, 2);
        assert.equal(ticket.token, false);
        assert.equal(ticket.status, "已用印");
        assert.equal(ticket.object, String(next));
        assert.equal(ticket.fact, "玩家申请");
        assert.equal(ticket.value, String(key));
        assert.equal(vm.output.tier, expectedTier(vm.output.score));
        frames++;
        peak = Math.max(peak, vm.steps);
        assert.equal(readCell(vm, 0), next);
        assert.equal(vm.output.score, (vm.output.length - initialBody.length) * 10);
        checkBoard(vm);
    }
    assert.equal(vm.output.state, 4);
    assert.equal(vm.output.score, 3140);
    assert.equal(frames, 599);
    assert.equal(vm.audit.permit.totalCopies, 2392);
    assert.deepEqual([...observedRounds].sort(), [0, 1, 2, 3, 4]);
    assert.equal(vm.output.best, 3140);
    assert.equal(draws, totalCells - initialBody.length - 1);
    console.log(`完整开局至胜利：${frames} 次心跳（含启动），314 颗龙珠，${vm.audit.permit.totalCopies} 次全文转述，峰值 ${peak} 步`);
}

// 接收任一编译入口生成的真实 VM 程序；整套用例在同一次同步调用内执行完毕。
function checkSnakeProgram(compiled) {
    program = compiled;
    peakSteps = 0;
    checkControls();
    checkGrowth(0, 0);
    checkGrowth(0.5, 50);
    checkGrowth(0.999999, 0);
    checkCollisions();
    checkEndgame();
    checkFullGame();
    console.log(`蛇规则验收通过（实测最高单帧 ${peakSteps} 步 / 上限 ${frameBudget} 步）`);
}

module.exports = checkSnakeProgram;
if (require.main === module) {
    const source = fs.readFileSync(path.join(__dirname, "../projects/snake/snake.feilong"), "utf8");
    checkSnakeProgram(Feilong.compile(source));
}
