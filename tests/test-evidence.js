// 肥龙语证据卷回归。所有结论均由案卷程序实际读取显存取得。
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
require("../language/engine.js");

const sample = "局部检索 初查 自 10 共 7 先查 6 寻找 1";
const uncertainty = "证据不足 据 初查 缺项 剩余区间 翻案条件 补查命中";
const complete = "补查余项 全卷 依据 初查";
const armor = "但不能据此定案 且不代表 普遍事实 且不必然导致 连带责任";
const synonyms = "不保证安全 无法承诺安全 安全性未获保证";

/** 组装双入口程序，每个入口显式归档。 */
function machine(init, tick = []) {
  const source = ["门禁 初始化", ...init, "证据链统一归档", "门禁 心跳", ...tick, "证据链统一归档"];
  return new Feilong.VM(Feilong.compile(source.join("\n")));
}

/** 仅推进一个回调，让异常通过测试边界原样断言。 */
function run(vm, entry = "初始化") {
  vm.begin(entry);
  while (vm.active) vm.step();
}

test("末格可推翻前六格的未见；补查只读取缺口，同一全域卷可报告命中或排除", () => {
  for (const present of [0, 1]) {
    const vm = machine(["存证 [16] 而是 " + present, sample, uncertainty, complete,
      "记录指纹 排除 而是 确认未见(全卷)", "记录指纹 命中 而是 已经命中(全卷)"]);
    vm.begin("初始化");
    vm.step();
    vm.step();
    assert.equal(vm.proofs.get("初查").checked, 6n);
    vm.step();
    assert.match(vm.audit.evidence, /已查 6\/7.*缺址 \[16, 17\)/u);
    const before = vm.work;
    const statement = vm.program.code[vm.pc];
    vm.step();
    assert.equal(vm.work - before, statement.cost + 1);
    assert.equal(vm.proofs.get("全卷").checked, 7n);
    const receipt = vm.casebook.lookup(vm.proofs.get("全卷").caseId);
    assert.equal(receipt.status, present ? "已证实" : "已证伪");
    assert.equal(vm.casebook.lookup(receipt.parent).status, "待补证");
    assert.equal(receipt.detail.checked, "7");
    assert.equal(vm.proofs.get("初查").pending, false);
    assert.match(vm.audit.evidence, /未知结论已解除/);
    while (vm.active) vm.step();
    assert.equal(vm.output.命中, present);
    assert.equal(vm.output.排除, 1 - present);
  }
});

test("局部卷拒绝作负断言、整数和别名，仅直接正分支可证明一个已命中的实物", () => {
  for (const expr of ["确认未见(初查)", "初查", "已经命中(初查)", "并非 已经命中(初查)", "1 - 已经命中(初查)"]) {
    assert.throws(() => machine([sample, "不是 任意 而是 " + expr + " " + armor]), {code: "SilenceIsNotClearanceError"});
  }
  assert.throws(() => machine([sample, "不是 初查 而是 1 " + armor]), {code: "SilenceIsNotClearanceError"});
  assert.throws(() => machine([sample, "局部检索 再查 自 初查 共 6 先查 2 寻找 1"]), {code: "SilenceIsNotClearanceError"});
  const vm = machine(["存证 [10] 而是 1", sample, "核验 已经命中(初查) 只能证明 阳性",
    "证据链统一归档", "门禁 阳性", "记录指纹 发现 而是 1"]);
  run(vm);
  assert.equal(vm.output.发现, 1);
});

test("不确定性拒绝空泛条件、无检索、零样本、已命中和无缺口", () => {
  for (const text of ["证据不足", "证据不足 据 初查 缺项 天气多变 翻案条件 情况变化", uncertainty + " 等等"]) {
    assert.throws(() => machine([sample, text]), {code: "UnsubstantiatedUncertaintyError"});
  }
  assert.throws(() => machine([uncertainty]), {code: "UnsubstantiatedUncertaintyError"});
  assert.throws(() => machine(["完整检索 初查 自 10 共 7 寻找 1", uncertainty]), {code: "UnsubstantiatedUncertaintyError"});
  for (const lines of [[sample.replace("先查 6", "先查 0"), uncertainty], ["存证 [12] 而是 1", sample, uncertainty],
    ["证据链转交 跳过", sample, "门禁 跳过", uncertainty]]) {
    assert.throws(() => run(machine(lines)), {code: "UnsubstantiatedUncertaintyError"});
  }
});

test("新拍和显存重写使旧调查失效；失效卷不得通过补查或查询继续使用", () => {
  const stale = "RenamingIsNotReinspectionError";
  assert.throws(() => run(machine([sample, "存证 [190] 而是 3", uncertainty])), {code: stale});
  assert.throws(() => run(machine([sample, uncertainty, "存证 [16] 而是 1", complete])), {code: stale});
  const vm = machine([sample, uncertainty], [complete]);
  run(vm);
  assert.throws(() => run(vm, "心跳"), {code: stale});
  const all = "完整检索 全卷 自 10 共 7 寻找 1";
  assert.throws(() => run(machine([all, "存证 [10] 而是 0", "记录指纹 清空 而是 确认未见(全卷)"])), {code: stale});
  assert.throws(() => run(machine(["证据链转交 跳过", all, "门禁 跳过", "记录指纹 清空 而是 确认未见(全卷)"])), {code: "EvidenceScopeError"});
});

test("检索结果经过算术、更名及事务后仍携带来源，不能通过裸存证延长时效", () => {
  const scan = "完整检索 旧卷 自 10 共 3 寻找 1";
  const derived = "不是 初判 而是 确认未见(旧卷) " + armor;
  const renamed = "不是 终局批复 而是 初判 * 2 - 1 " + armor;
  const publish = "记录指纹 判定 而是 终局批复";
  const expired = {code: "RenamingIsNotReinspectionError"};
  assert.throws(() => run(machine([scan, derived, renamed, "存证 [1] 而是 1", publish])), expired);
  const vm = machine([scan, derived, renamed, publish], [publish]);
  run(vm);
  assert.equal(vm.output.判定, 1);
  assert.throws(() => run(vm, "心跳"), expired);
  assert.throws(() => run(machine([scan, derived, "存证 [90] 而是 初判"])), {code: "EvidenceScopeError"});
  const rolled = machine([scan, derived, renamed, "备份与恢复演练", "不是 终局批复 而是 9 " + armor,
    "事故归档", "发现异常立即回滚并统一归档"], [publish]);
  run(rolled);
  assert.equal(rolled.vars.get("终局批复"), 1n);
  assert.throws(() => run(rolled, "心跳"), expired);
  const repurposed = machine([scan, derived, renamed, "不是 终局批复 而是 9 " + armor], [publish]);
  run(repurposed);
  run(repurposed, "心跳");
  assert.equal(repurposed.output.判定, 9);
});

test("大区间先拒绝；合法遍历按格预扣工作量并受单帧熔断约束", () => {
  for (const [line, code] of [
    ["完整检索 卷 自 0 共 999999999999999999999999 寻找 1", "QuotaError"],
    ["完整检索 卷 自 -1 共 6 寻找 1", "AddressAuditError"],
    ["局部检索 卷 自 0 共 2 先查 3 寻找 1", "EvidenceScopeError"]
  ]) assert.throws(() => run(machine([line])), {code});
  const vm = machine(["门禁 查至熔断", "完整检索 卷 自 0 共 512 寻找 1", "证据链转交 查至熔断"]);
  assert.throws(() => run(vm), {code: "HeartbeatFuseError"});
  assert.ok(vm.steps < 300);
  assert.ok(vm.work <= Feilong.limits.work);
  const empty = machine(["完整检索 卷 自 0 共 0 寻找 0", "记录指纹 空 而是 确认未见(卷)"]);
  run(empty);
  assert.equal(empty.output.空, 1);
});

test("同义述词按赋值逐次计量，赘述不能替代两项独立声明；事务回滚同步恢复", () => {
  const write = "不是 票数 而是 票数 + 1 " + armor + " " + synonyms;
  assert.throws(() => machine(["不是 x 而是 1 但不能据此定案 且不代表 全局 " + synonyms]), {code: "ExtrapolationPanic"});
  const vm = machine([write, "备份与恢复演练", write, "存证 [88] 而是 22", "事故归档", "发现异常立即回滚并统一归档"], [write]);
  run(vm);
  assert.equal(vm.vars.get("票数"), 1n);
  assert.equal(vm.permits.version, 0);
  assert.deepEqual([vm.audit.readLayers, vm.audit.layers, vm.audit.redundantLayers], [5, 3, 2]);
  run(vm, "心跳");
  assert.deepEqual([vm.audit.readLayers, vm.audit.layers, vm.audit.redundantLayers], [10, 6, 4]);
  assert.throws(() => machine(["备份与恢复演练", sample, "发现异常立即回滚并统一归档"]), {code: "GateCheckFailedError"});
});
