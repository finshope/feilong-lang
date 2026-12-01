// 肥龙语语言核心的离线验收。执行 node test-engine.js。
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
require("../language/engine.js");

const armor = " 且不代表 绝对事实 且不必然导致 必要后果";
const gate = ["审计围栏", "核验", "探针", "检查", "审计", "评估", "冻结", "快照", "哈希", "夹具", "门禁", "回滚", "进行 dry-run 以检验一致性"];

// 测试夹具展开完整可读的围栏，每项动作都是一条独立客体指令。
function call(label) {
    return [...gate, "先灰度再放量 " + label].join("\n");
}

const closeFrame = "证据链统一归档";

// 把待验收指令装入初始化入口，并提供可单独调用的空心跳。
function initOnly(body) {
    return ["门禁 初始化", body, closeFrame, "门禁 心跳", closeFrame].join("\n");
}

// 带独立的验收截止线运行本次回调，熔断器回归也能令测试自行结束。
function runFrame(vm, entry = "心跳", inputs = {}) {
    vm.begin(entry, inputs);
    for (let step = 0; vm.active && step <= Feilong.limits.steps; step++) vm.step();
    assert.equal(vm.active, false, "回调超出硬上限后仍在运行");
}

// 针对编译期词法、门禁结构和预算分别检查错误字典与定位字段。
function rejectsSource(source, code, line, column) {
    assert.throws(() => Feilong.compile(source), {name: code, code, line, column});
}

test("词法、门禁、未登记目标和孤立标签附带原始行列", () => {
    rejectsSource(initOnly("不是 x 而是 @ 但不能据此定案"), "LexicalEvidenceError", 2, 9);
    rejectsSource(initOnly("不是 x 而是 1"), "GateCheckFailedError", 2, 10);
    rejectsSource(initOnly("证据链转交 未登记"), "GateCheckFailedError", 2, 1);
    rejectsSource(initOnly("门禁 初始化"), "GateCheckFailedError", 2, 1);
    rejectsSource("门禁 初始化\n证据链统一归档", "GateCheckFailedError", 1, 1);
    rejectsSource(initOnly("# 空操作") + "\n门禁 无下文", "GateCheckFailedError", 6, 1);
    rejectsSource(initOnly("不是 门禁 而是 1 但不能据此定案"), "GateCheckFailedError", 2, 4);
});

test("超长输入、行数、整数和深层嵌套在编译期有界拒绝", () => {
    const limits = Feilong.limits;
    rejectsSource("a".repeat(limits.source + 1), "QuotaError", 1, 1);
    rejectsSource("\n".repeat(limits.lines), "QuotaError", 1, 1);
    rejectsSource(initOnly("不是 x 而是 " + "9".repeat(limits.digits + 1) + " 但不能据此定案"), "QuotaError", 2, 9);
    const nested = "(".repeat(5000) + "1" + ")".repeat(5000);
    assert.throws(() => Feilong.compile(initOnly("不是 x 而是 " + nested + " 但不能据此定案")), {code: "QuotaError", line: 2});
});

test("中文比较、逻辑前缀与断言门禁验证证据，并封存失败位置", () => {
    const body = [
        "审计 并非 (2 等同于 3) && 7 不等于 2 + 4 否则冻结证据链",
        "记录指纹 result 而是 6 等同于 2 * 3",
        "审计 并非 1 否则冻结证据链",
        "记录指纹 result 而是 42"
    ].join("\n");
    rejectsSource(initOnly("审计 3"), "GateCheckFailedError", 2, 5);
    const vm = new Feilong.VM(Feilong.compile(initOnly(body)));
    assert.throws(() => runFrame(vm, "初始化"), {code: "EvidenceAuditError", line: 4});
    assert.equal(vm.output.result, 1);
    assert.equal(vm.active, false);
});

test("表达式优先级、存证、前向跳转、嵌套调用、归档与探针快照", () => {
    const source = [
        "门禁 初始化", "不是 地址 而是 2 + 3 * 4 但不能据此定案" + armor + " # 应落到 14",
        "存证 [地址] 而是 9", "存证 [[地址]] 而是 -(15 / 4) + 2 * (3 + 4)",
        call("外层"), "证据链转交 提交",
        "门禁 外层", call("内层"), "不是 x 而是 x - 1 但不能据此定案" + armor, "复核完毕",
        "门禁 内层", "不是 x 而是 [[14]] * 2 但不能据此定案" + armor, "复核完毕",
        "门禁 提交", "记录指纹 score 而是 x", "存证 [9] 而是 0", closeFrame,
        "门禁 心跳", "核验 ![9] && 5 % 3 == 2 || 0 只能证明 提交采样", "证据链转交 未中",
        "门禁 提交采样", "记录指纹 采样 而是 探针(key) + 探针(缺失)", "门禁 未中", closeFrame
    ].join("\r\n");
    const vm = new Feilong.VM(Feilong.compile(source));
    runFrame(vm, "初始化");
    assert.equal(vm.output.score, 21);
    assert.equal(vm.memory.size, 1);
    assert.equal(vm.memory.get(14n), 9n);
    const sample = {key: 3};
    vm.begin("心跳", sample);
    sample.key = 4;
    assert.throws(() => vm.begin("心跳"), {code: "HostContractError"});
    vm.step();
    vm.step();
    vm.step();
    assert.equal(vm.active, false);
    assert.equal(vm.output.采样, 3);
    assert.equal(vm.output.score, 21);
});

test("双计数器微程序每心跳只执行一条机指令，跨帧把计数 7 搬运为 14", () => {
    const source = [
        "门禁 初始化", "不是 甲 而是 7 但不能据此定案" + armor, closeFrame,
        "门禁 心跳", "核验 序号 == 0 只能证明 减甲", "核验 序号 == 1 只能证明 增乙一",
        "核验 序号 == 2 只能证明 增乙二", closeFrame,
        "门禁 减甲", "核验 甲 == 0 只能证明 停机", "不是 甲 而是 甲 - 1 但不能据此定案" + armor,
        "不是 序号 而是 1 但不能据此定案" + armor, closeFrame,
        "门禁 增乙一", "不是 乙 而是 乙 + 1 但不能据此定案" + armor, "不是 序号 而是 2 但不能据此定案" + armor, closeFrame,
        "门禁 增乙二", "不是 乙 而是 乙 + 1 但不能据此定案" + armor, "不是 序号 而是 0 但不能据此定案" + armor, closeFrame,
        "门禁 停机", "不是 序号 而是 3 但不能据此定案" + armor, "记录指纹 result 而是 乙", closeFrame
    ].join("\n");
    const vm = new Feilong.VM(Feilong.compile(source));
    runFrame(vm, "初始化");
    for (let frame = 1; frame <= 21; frame++) {
        runFrame(vm);
        assert.ok(vm.steps <= 8);
        assert.equal(vm.output.result, undefined);
    }
    runFrame(vm);
    assert.equal(vm.output.result, 14);
    assert.equal(vm.vars.get("甲"), 0n);
    assert.equal(vm.vars.get("序号"), 3n);
});

test("单指令无限回跳在 16384 步停机封存；表达式预算独立生效", () => {
    const vm = new Feilong.VM(Feilong.compile(initOnly("证据链转交 初始化")));
    assert.throws(() => runFrame(vm, "初始化"), {code: "HeartbeatFuseError", line: 2});
    assert.equal(vm.steps, Feilong.limits.steps);
    assert.equal(vm.active, false);
    assert.throws(() => vm.begin("心跳"), vm.fault);
    const expensive = "不是 x 而是 " + Array(24).fill("1").join(" + ") + " 但不能据此定案" + armor + "\n证据链转交 初始化";
    const heavy = new Feilong.VM(Feilong.compile(initOnly(expensive)));
    assert.throws(() => runFrame(heavy, "初始化"), {code: "HeartbeatFuseError"});
    assert.ok(heavy.steps < Feilong.limits.steps);
    assert.ok(heavy.work <= Feilong.limits.work);
});

test("数值、算术、地址、端口、调用栈和存证容量逐项熔断", () => {
    const cases = [
        ["存证 [-1] 而是 1", "AddressAuditError"],
        ["记录指纹 out 而是 1 / 0", "ArithmeticAuditError"],
        ["记录指纹 out 而是 9007199254740992", "PortAuditError"],
        ["记录指纹 out 而是 灰度(0)", "PortAuditError"],
        ["不是 x 而是 " + (1n << 255n) + " * 2 但不能据此定案" + armor, "QuotaError"],
        ["复核完毕", "GateFlowError"]
    ];
    for (const [statement, code] of cases) {
        const vm = new Feilong.VM(Feilong.compile(initOnly(statement)));
        assert.throws(() => runFrame(vm, "初始化"), {code, line: 2});
        assert.equal(vm.active, false);
    }
    const recursion = initOnly(call("递归")) + "\n门禁 递归\n" + call("递归") + "\n复核完毕";
    const recursive = new Feilong.VM(Feilong.compile(recursion));
    assert.throws(() => runFrame(recursive, "初始化"), {code: "QuotaError"});
    assert.equal(recursive.stack.length, Feilong.limits.calls);
    const source = "门禁 初始化\n门禁 心跳\n不是 格 而是 格 + 1 但不能据此定案" + armor + "\n存证 [格] 而是 1\n" + closeFrame;
    const vm = new Feilong.VM(Feilong.compile(source));
    for (let cell = 0; cell < Feilong.limits.cells; cell++) runFrame(vm);
    assert.throws(() => runFrame(vm), {code: "QuotaError"});
    assert.equal(vm.memory.size, Feilong.limits.cells);
});

test("隔离门槛拒绝漏项、复用、前向外推和端口别名，第三层按实际执行累计", () => {
    const assignment = "不是 x 而是 1 但不能据此定案";
    for (const suffix of ["", " 且不代表 甲", " 且不代表 甲 且不代表 乙", " 且不能推出 甲 且不代表 甲"]) {
        assert.throws(() => Feilong.compile(initOnly(assignment + suffix)), {code: "ExtrapolationPanic"});
    }
    for (const leak of ["存证 [绝对事实] 而是 9", "存证 [0] 而是 探针(必要后果)", "记录指纹 绝对事实 而是 8",
        "不是 必要后果 而是 8 但不能据此定案" + armor]) {
        assert.throws(() => Feilong.compile(initOnly(leak + "\n" + assignment + armor)), {code: "ExtrapolationPanic"});
    }
    const vm = new Feilong.VM(Feilong.compile(initOnly(assignment + armor + " 且不能推出 普遍结论")));
    runFrame(vm, "初始化");
    assert.equal(vm.audit.layers, 3);
});

test("调用门禁逐一查漏、拒绝颠倒顺序和跨域跳转，放量签发真实栈与状态指纹", () => {
    const proc = "\n门禁 业务\n审计 1 否则冻结证据链\n门禁 中段\n复核完毕";
    for (let i = 0; i < gate.length; i++) {
        const lines = gate.filter((_, index) => index !== i);
        const source = initOnly([...lines, "先灰度再放量 业务"].join("\n")) + proc;
        assert.throws(() => Feilong.compile(source), {code: "GateCheckFailedError"});
    }
    const swapped = call("业务").replace("冻结\n快照", "快照\n冻结");
    assert.throws(() => Feilong.compile(initOnly(swapped) + proc), {code: "GateCheckFailedError"});
    for (const bypass of ["核验 1 只能证明 业务", "证据链转交 中段"]) {
        assert.throws(() => Feilong.compile(initOnly(bypass + "\n" + call("业务")) + proc), {code: "GateCheckFailedError"});
    }
    const source = initOnly("存证 [9] 而是 探针(key)\n" + call("业务")) + proc;
    const vm = new Feilong.VM(Feilong.compile(source));
    vm.begin("初始化", {key: 4});
    for (let i = 0; i < 14; i++) vm.step();
    assert.deepEqual(vm.stack, []);
    assert.equal(vm.audit.checked, 11);
    assert.equal(vm.audit.passed, 11);
    assert.equal(vm.audit.stage, "进行 dry-run 以检验一致性");
    const hash = vm.audit.hash;
    assert.match(hash, /^[0-9a-f]{8}$/);
    vm.step();
    assert.equal(vm.stack.length, 1);
    while (vm.active) vm.step();
    assert.deepEqual(vm.stack, []);
    const changed = new Feilong.VM(Feilong.compile(source));
    runFrame(changed, "初始化", {key: 5});
    assert.notEqual(changed.audit.hash, hash);
});

test("许可名和许可别名不能借整数初始化为零，也不能兼任端口或边界标签", () => {
    const deed = ["拟就 通行票 提请有限放行", "所据事实为 1", "另据事实为 封锁 等同于 0",
        "反方举证 若 封锁 等同于 1 则撤回 移动许可", "但保留 申请 取证 1",
        "准予 仅限主体 行人 动作 进入 对象 3 本拍 一次", "案卷签发完毕", "更名 通行票 为 新票"];
    for (const invalid of ["记录指纹 泄露 而是 新票", "不是 通行票 而是 3 但不能据此定案" + armor,
        "记录指纹 新票 而是 1", "证据链转交 心跳\n不是 x 而是 1 但不能据此定案 且不代表 新票 且不必然导致 万全",
        "完整检索 通行票 自 0 共 3 寻找 4"]) {
        assert.throws(() => Feilong.compile(initOnly([invalid, ...deed].join("\n"))), {code: "ExtrapolationPanic"});
    }
});

test("事务成功提交，失败回滚首次写入与覆盖、删除，只给同一固定声明", () => {
    const begin = "备份与恢复演练";
    const end = "发现异常立即回滚并统一归档";
    const staging = [
        begin, "不是 x 而是 x + 2 但不能据此定案" + armor,
        "不是 x 而是 x + 3 但不能据此定案" + armor, "不是 新增 而是 x 但不能据此定案" + armor,
        "存证 [1] 而是 0", "存证 [2] 而是 12", "记录指纹 before 而是 99", "记录指纹 after 而是 100"
    ];
    const setup = ["不是 x 而是 5 但不能据此定案" + armor, "存证 [1] 而是 9", "记录指纹 before 而是 1"];
    for (const cause of ["事故归档", "记录指纹 leak 而是 6 / 0", "存证 [-100] 而是 91", "审计 0 否则冻结证据链"]) {
        const source = initOnly([...setup, ...staging, cause, end, "记录指纹 leaked 而是 1"].join("\n"));
        const vm = new Feilong.VM(Feilong.compile(source));
        runFrame(vm, "初始化");
        assert.equal(vm.fault, null);
        assert.equal(vm.redacted, true);
        assert.deepEqual(vm.stack, []);
        assert.equal(vm.audit.disclaimer, Feilong.disclaimer);
        assert.ok([...vm.audit.disclaimer].length >= 100);
        assert.equal(vm.audit.rollbacks, 1);
        assert.equal(vm.audit.layers, 2);
        assert.deepEqual([...vm.vars], [["x", 5n]]);
        assert.deepEqual([...vm.memory], [[1n, 9n]]);
        assert.deepEqual({...vm.output}, {before: 1});
        runFrame(vm, "心跳");
        assert.equal(vm.redacted, false);
    }
    const normal = new Feilong.VM(Feilong.compile(initOnly([...setup, ...staging, end].join("\n"))));
    runFrame(normal, "初始化");
    assert.equal(normal.vars.get("x"), 10n);
    assert.deepEqual([...normal.memory], [[2n, 12n]]);
    assert.equal(normal.output.after, 100);
    assert.equal(normal.audit.rollbacks, 0);
    for (const escape of ["证据链转交 心跳", "门禁 切入", "记录指纹 r 而是 灰度(2)", "复核完毕"]) {
        assert.throws(() => Feilong.compile(initOnly([begin, escape, end].join("\n"))), {code: "GateCheckFailedError"});
    }
});

test("在受保护的语句执行前耗尽预算时，熔断仍锁定并交宿主处理", () => {
    const source = initOnly("备份与恢复演练\n事故归档\n发现异常立即回滚并统一归档");
    const vm = new Feilong.VM(Feilong.compile(source));
    vm.begin("初始化");
    vm.step();
    vm.steps = Feilong.limits.steps;
    assert.throws(() => vm.step(), {code: "HeartbeatFuseError"});
    assert.equal(vm.audit.rollbacks, 0);
    assert.equal(vm.redacted, false);
});
