// 自举编译器的部门验收：分别检查语义退件、真实常量折叠、压缩后端，以及核心产物的写入来源。
import assert from "node:assert/strict";
import test from "node:test";
import {compilerSource, grammar, vocabulary, loadBytecode, rebuild} from "../language/bootstrap/node.mjs";

const build = await rebuild();
const compile = source => build.compiler.compile(source, true);

/** 用标准两个入口构造可验证、可运行的小案卷。 */
function fixture(body) {
  return ["门禁 初始化", ...body, "证据链统一归档", "门禁 心跳", "证据链统一归档"].join("\n");
}

/** 完成初始化并返回 VM，保留错误、费用、指纹和全部输出供比较。 */
function execute(program) {
  const vm = new Feilong.VM(program);
  vm.begin("初始化", {});
  while (vm.active) vm.step();
  return vm;
}

test("八个独立文件和具名域均参与真实自举，控制、返回与跨部门数据全有十一项回执", async () => {
  const source = await compilerSource();
  const {program, audit, folds} = compile(source);
  const domains = [...new Set(program.code.map(row => row.domain))];
  assert.deepEqual(domains, ["编译调度","词法扫描","语句解析","表达式解析","语义核验","代码优化","标签链接","后端编码"]);
  assert.ok(folds > 0);
  for (const name of domains.slice(1)) assert.ok(audit.byDomain[name]);
  assert.ok(audit.dataTransfers > audit.calls);
  assert.equal(audit.gateChecks, 11 * audit.calls);
  assert.equal(audit.dataChecks, 11 * audit.dataTransfers);
  assert.equal(audit.returnTransfers, audit.calls);
  assert.equal(audit.returnChecks, 11 * audit.returnTransfers);
});

test("语义部门在宿主解码之前完成静态名字、证据作用域与反向兼容性核验", t => {
  t.mock.method(Feilong, "assemble", () => assert.fail("无效案卷抵达了宿主验证器"));
  const cases = [
    [["局部检索 单据 自 0 共 5 先查 2 寻找 1", "记录指纹 yes 而是 确认未见(单据)"],"SilenceIsNotClearanceError"],
    [["记录指纹 yes 而是 已经命中(不存在的卷)"],"EvidenceScopeError"],
    [["补查余项 结论 依据 不存在的卷"],"EvidenceScopeError"],
    [["证据不足 据 含混资料 缺项 剩余区间 翻案条件 补查命中"],"UnsubstantiatedUncertaintyError"],
    [["记录指纹 yes 而是 甲界","不是 x 而是 1 但不能据此定案 且不代表 甲界 且不能推出 乙界"],"ExtrapolationPanic"]
  ];
  for (const [lines, code] of cases) assert.throws(() => compile(fixture(lines)), {code});
});

test("优化后常量树变为一个立即数，原行费用不减，错误及其源码列号保持", () => {
  const source = fixture(["记录指纹 计算 而是 (6 + 1) * (9 - 3)"]);
  const result = compile(source);
  const original = Feilong.compile(source);
  assert.equal(result.folds, 3);
  assert.equal(result.artifact.format, "FLBC/2");
  assert.equal(result.artifact.nodes.length, 3);
  assert.equal(result.program.code[0].expr.op, "literal");
  assert.equal(result.program.code[0].expr.value, 42n);
  assert.equal(result.program.code[0].cost, original.code[0].cost);
  assert.equal(execute(loadBytecode(result.artifact)).output.计算, 42);
  const fault = fixture(["记录指纹 失效 而是 0 * (1 / (2 - 2))"]);
  const position = fault.split("\n")[1].indexOf("/") + 1;
  for (const program of [compile(fault).program, Feilong.compile(fault)]) {
    assert.throws(() => execute(program), {code:"ArithmeticAuditError",line:2,column:position});
  }
  const large = (1n << 255n).toString();
  const full = compile(fixture(["不是 大数 而是 " + large + " 但不能据此定案 且不代表 甲界 且不能推出 乙界"]));
  assert.equal(execute(full.program).vars.get("大数"), BigInt(large));
});

test("FLBC/2 后端编码真实的变长节点，拒绝损坏的布局并支持旧 FLBC/1 固定宽度", () => {
  const source = fixture(["记录指纹 大数 而是 10000 + 探针(输入)"]);
  const {artifact,program} = compile(source);
  // 一个普通字面量、一个带端口的操作数和一个二元操作，占 2+3+2 词。
  assert.equal(artifact.nodes.length, 7);
  const legacy = structuredClone(artifact);
  legacy.format = "FLBC/1";
  legacy.nodes = [legacy.nodes[0],legacy.nodes[1],0,...legacy.nodes.slice(2,5),...legacy.nodes.slice(5),0];
  assert.deepEqual(loadBytecode(legacy), program);
  const bad = structuredClone(artifact);
  bad.rows[39]++;
  assert.throws(() => loadBytecode(bad), {code:"GateCheckFailedError"});
  const cut = structuredClone(artifact);
  cut.nodes.pop();
  assert.throws(() => loadBytecode(cut), /截断/);
});

test("保留八个部门名字并在调度域代写后端指令，导出时因实际写者不符退件", () => {
  const {program} = compile(build.source);
  const backend = program.labels.get("编码指令文件");
  const handoff = program.code.find(row => row.domain === "编译调度" &&
    row.op === "先灰度再放量" && row.target === backend);
  assert.ok(handoff);
  const lines = build.source.split("\n");
  lines.splice(handoff.line, 0, "存证 [1300000] 而是 [1300000]");
  const falsified = lines.join("\n");
  const image = FeilongKernel.prepare(Feilong.compile(falsified));
  const candidate = FeilongSelf.create(image, vocabulary, grammar);
  assert.throws(() => candidate.compile(fixture(["记录指纹 数量 而是 1"])), /后端编码.*写入凭证/);
});
