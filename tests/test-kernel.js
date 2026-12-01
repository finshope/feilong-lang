// 肥龙语自举整数配置验收。使用原版 VM 作对照，并从序列化后的种子再次运行。
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
require("../language/engine.js");
require("../language/bootstrap/kernel.js");

/** 构造带真实边界声明的自举标量赋值。 */
function assign(name, expr) {
  return "不是 " + name + " 而是 " + expr + " 但不能据此定案 且不代表 永久生效 且不必然导致 终生有效";
}

/** 函数调用经过既有编译器的十一道门禁，PC 指向真实的函数入口。 */
function call(name) {
  return ["审计围栏", "核验", "探针", "检查", "审计", "评估", "冻结", "快照", "哈希", "夹具", "门禁",
    "回滚", "进行 dry-run 以检验一致性", "先灰度再放量 " + name].join("\n");
}

/** 由同一个公开入口编译测试用肥龙语。 */
function assemble(lines) {
  return Feilong.compile(["门禁 初始化", ...lines, "证据链统一归档", "门禁 心跳", "证据链统一归档"].join("\n"));
}

test("自举内核逐条切片与通用 VM 的内存、调用顺序、算术和计费相同", () => {
  const program = Feilong.compile([
    "门禁 初始化", assign("游标", "0"), assign("偏移", "-11"), "门禁 扫描",
    "核验 游标 >= 8 只能证明 出口", call("换算"),
    assign("游标", "游标 + 1"), "证据链转交 扫描", "门禁 出口", "证据链统一归档",
    "门禁 换算", "存证 [16 + 游标] 而是 [游标] * 3 + 偏移 / 3 - 偏移 % 3",
    "存证 [32 + 游标] 而是 并非 (([游标] <= 3 || [游标] > 5) && [游标] 不等于 6)",
    "复核完毕", "门禁 心跳", "存证 [60] 而是 游标", "证据链统一归档"
  ].join("\n"));
  const reference = new Feilong.VM(program);
  const sourceKernel = FeilongKernel.create(program, 64);
  const seed = JSON.parse(JSON.stringify(FeilongKernel.image(program)));
  const restored = FeilongKernel.fromImage(seed).create(64);
  for (let i = 0; i < 8; i++) {
    reference.memory.set(BigInt(i), BigInt(i));
    sourceKernel.memory[i] = i;
    restored.memory[i] = i;
  }
  for (const entry of ["初始化", "心跳"]) {
    reference.begin(entry);
    let done = false;
    while (!done) {
      reference.step();
      done = sourceKernel.run(entry, 1);
      assert.equal(done, !reference.active);
      assert.equal(restored.run(entry, 1), done);
    }
    for (let i = 0; i < 64; i++) assert.equal(sourceKernel.memory[i], Number(reference.memory.get(BigInt(i)) ?? 0n));
    assert.deepEqual(restored.memory, sourceKernel.memory);
  }
  assert.deepEqual(sourceKernel.audit, {gateChecks:88, calls:8, dryRuns:8, transfers:9, localReviews:2, fallthroughs:9, localChecks:198, localDryRuns:18,
    dataChecks:1067, dataTransfers:97, returnChecks:88, returnTransfers:8, byDomain:{"":8}});
  assert.deepEqual(restored.audit, sourceKernel.audit);
  assert.throws(() => restored.run("换算"), /宿主入口/);
});

test("完整围栏逐项独立计费，预演压栈与回滚不改变实际调用栈", () => {
  const program = assemble([call("业务"), "证据链统一归档", "门禁 业务", "复核完毕"]);
  const session = FeilongKernel.fromImage(FeilongKernel.image(program)).create(1);
  assert.equal(session.run("初始化", 1), false);
  for (let stage = 1; stage <= 11; stage++) {
    assert.equal(session.run("初始化", 1), false);
    assert.equal(session.audit.gateChecks, stage);
    assert.equal(session.depth, 0);
    assert.equal(session.audit.calls, 0);
  }
  assert.equal(session.run("初始化", 1), false);
  assert.equal(session.audit.dryRuns, 1);
  assert.equal(session.depth, 0);
  assert.equal(session.run("初始化", 1), false);
  assert.equal(session.depth, 1);
  assert.equal(session.audit.calls, 1);
  assert.equal(session.run("初始化", 1), false);
  assert.equal(session.depth, 0);
  assert.equal(session.run("初始化", 1), true);
});

test("格式二验证每个围栏与独立边表，逐一拒绝损坏的阶段、错目标和内部入口", () => {
  const program = assemble([call("业务"), "证据链转交 心跳", "门禁 业务", "复核完毕"]);
  const original = FeilongKernel.image(program);
  assert.equal(original.format, 2);
  assert.throws(() => FeilongKernel.fromImage({...original, format:1}), /格式 2/);
  for (let stage = 0; stage < 12; stage++) {
    const bad = structuredClone(original);
    bad.words[(1 + stage) * 4 + 1] = (stage + 1) % 12;
    assert.throws(() => FeilongKernel.fromImage(bad), /次序/);
  }
  const badCall = structuredClone(original);
  badCall.words[13 * 4 + 1] = 0;
  assert.throws(() => FeilongKernel.fromImage(badCall), /调用的目标/);
  const badEntry = structuredClone(original);
  badEntry.entries[0][1] = 4;
  assert.throws(() => FeilongKernel.fromImage(badEntry), /中段/);
  const badEdge = structuredClone(original);
  badEdge.words[badEdge.edges[0] + 1] = 0;
  assert.throws(() => FeilongKernel.fromImage(badEdge), /签发地址/);
});

test("镜像保留物理域，按调用目的域出具收据，普通转交不能改签给其他域", () => {
  const program = Feilong.compile(["门禁域 调度", "门禁 初始化", call("归总"),
    "证据链转交 当拍归档", "门禁 当拍归档", "证据链统一归档", "门禁 心跳", "证据链统一归档",
    "门禁域 簿记", "门禁 归总", "复核完毕"].join("\n"));
  const image = FeilongKernel.image(program);
  const session = FeilongKernel.fromImage(image).create(1);
  assert.equal(session.run("初始化"), true);
  assert.deepEqual(session.audit.byDomain, {簿记:1});
  assert.equal(session.audit.transfers, 1);
  const otherDomain = new Map(image.entries).get("归总");
  image.words[image.edges[0] + 1] = otherDomain;
  image.edges[1] = otherDomain;
  assert.throws(() => FeilongKernel.fromImage(image), /所属域/);
});

test("溢出、越界与除零锁定当前会话，表达式保持左到右求值", () => {
  for (const [expr, code] of [
    ["2147483647 + 1", "KernelWordError"], ["50000 * 50000", "KernelWordError"],
    ["(-2147483648) / -1", "KernelWordError"], ["2147483648", "KernelWordError"],
    ["0 && (2 / 0)", "ArithmeticAuditError"], ["[-1]", "AddressAuditError"], ["[32]", "AddressAuditError"]
  ]) {
    const program = assemble(["存证 [0] 而是 " + expr]);
    assert.throws(() => FeilongKernel.create(program, 32).run("初始化"), {code, line: 2});
  }
  const program = assemble(["存证 [32] 而是 1 / 0"]);
  const session = FeilongKernel.create(program, 32);
  assert.throws(() => session.run("初始化"), {code: "AddressAuditError"});
  assert.throws(() => session.run("初始化"), /无法从指定入口恢复/);
  assert.equal(session.memory[0], 0);
});

test("无条件回跳可切片和取消；同一已降低镜像多次编译互不污染", () => {
  const program = assemble(["存证 [0] 而是 [0] + 1", "证据链转交 初始化"]);
  const prepared = FeilongKernel.prepare(program);
  const a = prepared.create(2);
  const b = prepared.create(2);
  assert.equal(a.run("初始化", 5), false);
  assert.equal(a.totalSteps, 5);
  assert.equal(a.memory[0], 3);
  assert.throws(() => a.run("心跳"), /无法从指定入口恢复/);
  a.cancel();
  assert.throws(() => a.run("初始化"), /无法从指定入口恢复/);
  assert.equal(b.memory[0], 0);
  assert.equal(b.run("心跳"), true);
  assert.throws(() => FeilongKernel.create(assemble(["记录指纹 score 而是 1"]), 32), {code: "KernelProfileError"});
});

test("损坏镜像不能在微指令边界之间跳转或无限绕过计费", () => {
  const program = assemble(["存证 [0] 而是 [0] + 1", "证据链转交 初始化"]);
  const image = FeilongKernel.image(program);
  const branch = image.words.findIndex((word, i) => i % 4 === 0 && word === (21 | 64));
  assert.ok(branch >= 0);
  image.words[branch + 1] = 4;
  assert.throws(() => FeilongKernel.fromImage(image), /语句开头/);
  image.words[branch] = 21;
  assert.throws(() => FeilongKernel.fromImage(image), /计费边界/);
});
