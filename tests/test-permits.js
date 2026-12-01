// 肥龙语有限放行验收。每个场景都编译真实客体源文件并经 VM 的公开入口执行。
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
require("../language/engine.js");

const seal = "证据链统一归档";
const clause = "本拍 若 故障数 等同于 1 将致 通道封闭 则撤回 判断 但保留 提案编号";
const assignment = "但不能据此定案 且不代表 全局安全 且不必然导致 永久授信";
const issue = [
  "拟就 通行票 提请有限放行", "所据事实为 座位 >= 0", "另据事实为 故障数 等同于 0",
  "反方举证 若 故障数 等同于 1 将致 通道封闭 则撤回 判断", "但保留 提案编号 取证 座位 + 11",
  "准予 仅限主体 甲 动作 入场 对象 座位 本拍 一次", "案卷签发完毕"
].join("\n");
const copy = "转述 通行票 全文 " + clause;
const use = "用印 通行票 主体 甲 动作 入场 对象 座位";
const call = ["审计围栏", "核验", "探针", "检查", "审计", "评估", "冻结", "快照", "哈希", "夹具", "门禁", "回滚", "进行 dry-run 以检验一致性", "先灰度再放量 经手人"].join("\n");

/** 把指定片段放在初始化或心跳里，可额外附上子程序。 */
function program(init, beat = "", helper = "") {
  return ["门禁 初始化", init, seal, "门禁 心跳", beat, seal, helper].join("\n");
}
/** 每个测试拥有独立的许可和执行现场。 */
function newVM(source) {
  return new Feilong.VM(Feilong.compile(source));
}
/** 只通过宿主入口逐条推进。 */
function run(vm, entry = "初始化") {
  vm.begin(entry, {});
  while (vm.active) vm.step();
  return vm.audit.permit;
}

test("案卷的每个位置都有文法门禁，转述逐词保留本拍、反例、具体后果及留存事实", () => {
  for (const [source, code] of [
    [issue.replace("若 故障数", "若 无关项"), "VacuousObjectionError"],
    [issue.replace("故障数 等同于 1", "故障数 等同于 0"), "VacuousObjectionError"],
    [issue.replace("座位 >= 0", "1"), "VacuousObjectionError"],
    [issue.replace("仅限主体 甲", "仅限主体 仅限动作 甲"), "AmbiguousOnlyError"],
    [issue.replace("另据事实为", "门禁 侧门\n另据事实为"), "GateCheckFailedError"],
    [issue + "\n" + copy.replace("全文 本拍", "全文"), "VerbatimObjectionError"],
    [issue + "\n" + copy.replace("将致 通道封闭 ", ""), "VerbatimObjectionError"],
    [issue + "\n定点撤回 通行票 的 前述一切", "ImpreciseRetractionError"]
  ]) assert.throws(() => newVM(program(source)), {code});
});

test("两个仅锁住不同字段；显式修订另一字段后必须重送完整引文", () => {
  const subject = [issue, copy, "修订 通行票 的 动作 为 登记", copy, use.replace("动作 入场", "动作 登记")].join("\n");
  const admitted = newVM(program(subject));
  assert.equal(run(admitted).status, "已用印");
  const signed = admitted.casebook.lookup(admitted.casebook.summary("permit").latest);
  assert.equal(signed.action, "登记");
  assert.equal(signed.detail.remaining, 0);
  assert.equal(signed.detail.intended, "甲");
  const action = [issue.replace("仅限主体", "仅限动作"), "修订 通行票 的 主体 为 乙", copy, use.replace("主体 甲", "主体 乙")].join("\n");
  assert.equal(run(newVM(program(action))).subject, "乙");
  for (const [form, change] of [[issue, "主体"], [issue.replace("仅限主体", "仅限动作"), "动作"]]) {
    const vm = newVM(program(form + "\n修订 通行票 的 " + change + " 为 另案"));
    assert.throws(() => run(vm), {code: "AmbiguousOnlyError"});
  }
  const noResend = subject.replace("动作 为 登记\n" + copy, "动作 为 登记");
  assert.throws(() => run(newVM(program(noResend))), {code:"VerbatimObjectionError"});
});

test("完整卷可直接充当签发依据和保留事实，局部与过期卷沿用引擎门禁", () => {
  const evidence = ["完整检索 禁行卷 自 0 共 1 寻找 8", "完整检索 空位卷 自 0 共 1 寻找 0"].join("\n");
  const verified = issue.replace("所据事实为 座位 >= 0", "所据事实为 确认未见(禁行卷)")
    .replace("取证 座位 + 11", "取证 已经命中(空位卷)");
  const vm = newVM(program([evidence, verified, copy, use, "复核留存 通行票 的 提案编号 等同于 1"].join("\n")));
  assert.equal(run(vm).value, "1");
  const partial = evidence.replace("完整检索 禁行卷 自 0 共 1", "局部检索 禁行卷 自 0 共 2 先查 1");
  assert.throws(() => newVM(program(partial + "\n" + verified)), {code:"SilenceIsNotClearanceError"});
  const stale = newVM(program(evidence + "\n存证 [0] 而是 8\n" + verified));
  assert.throws(() => run(stale), {code:"RenamingIsNotReinspectionError"});
});

test("别名不复制使用次数，不能延长心跳或显存有效期，已有凭证亦可区分反例与普通前提失效", () => {
  const alias = "更名 通行票 为 复查案";
  const init = [issue, alias, copy, use.replace("用印 通行票", "用印 复查案")].join("\n");
  assert.equal(run(newVM(program(init))).token, false);
  assert.throws(() => run(newVM(program(init + "\n" + use))), {code:"PermitUseError"});
  const stale = newVM(program(issue, alias));
  run(stale);
  assert.throws(() => run(stale, "心跳"), {code:"RenamingIsNotReinspectionError"});
  const staleCopy = [issue, alias, "存证 [0] 而是 9", copy.replace("转述 通行票", "转述 复查案")].join("\n");
  assert.throws(() => run(newVM(program(staleCopy))), {code:"RenamingIsNotReinspectionError"});
  for (const [value, code] of [[1, "CounterexampleSustainedError"], [2, "PermitEvidenceError"]]) {
    const dispute = newVM(program([issue, "不是 故障数 而是 " + value + " " + assignment, copy].join("\n")));
    assert.throws(() => run(dispute), {code});
    if (value === 1) assert.deepEqual([dispute.audit.permit.withdrawn, dispute.audit.permit.value], ["判断", "11"]);
  }
});

test("定点撤回分别作用于本票、原判断、将来签发权限，签发时的具名事实仍可跨拍核对", () => {
  for (const part of ["移动许可", "判断", "签发权限"]) {
    const vm = newVM(program([issue, "定点撤回 通行票 的 " + part].join("\n"), "复核留存 通行票 的 提案编号 等同于 11"));
    const receipt = run(vm);
    assert.equal(receipt.judgment, part !== "判断");
    assert.equal(receipt.token, part === "签发权限");
    assert.equal(receipt.issuer, part !== "签发权限");
    assert.equal(run(vm, "心跳").phase, "复核留存");
    if (part === "签发权限") assert.throws(() => run(vm), {code:"IssuerRevokedError"});
  }
});

test("每一层经手调用都要全文转述，同一返回地址的后续调用不能复用旧签收", () => {
  const init = [issue, copy, call].join("\n");
  const helper = ["门禁 经手人", copy, use, "复核完毕"].join("\n");
  const snapshot = run(newVM(program(init, "", helper)));
  assert.equal(snapshot.copies, 2);
  assert.equal(snapshot.requiredCopies, 2);
  for (const [atCaller, atCallee] of [[init.replace(copy, ""), helper], [init, helper.replace(copy, "")]]) {
    assert.throws(() => run(newVM(program(atCaller, "", atCallee))), {code:"VerbatimObjectionError"});
  }
  const loop = [issue, copy, "门禁 同一调用处", call, "核验 次数 等同于 1 只能证明 同一调用处"].join("\n");
  const reentry = ["门禁 经手人", "不是 次数 而是 次数 + 1 " + assignment, "核验 次数 等同于 2 只能证明 借章",
    copy, "复核完毕", "门禁 借章", use, "复核完毕"].join("\n");
  assert.throws(() => run(newVM(program(loop, "", reentry))), {code:"VerbatimObjectionError"});
});

test("经别名撤销签发权限后，原件可用完、其他案卷可签发、同一案卷不能再签", () => {
  const other = issue.replace("拟就 通行票", "拟就 旁路票");
  const init = [issue, "更名 通行票 为 副本", "定点撤回 副本 的 签发权限", copy, use, other].join("\n");
  const vm = newVM(program(init));
  const snapshot = run(vm);
  assert.equal(snapshot.name, "旁路票");
  assert.equal(snapshot.issuer, true);
  assert.throws(() => run(vm), {code:"IssuerRevokedError"});
});
