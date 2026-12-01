// 肥龙语门禁域法则回归：两种前端和独立 FLBC 装载器共用相同的编译期边界。
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
require("../language/engine.js");

const close = "证据链统一归档";
const gate = ["审计围栏", ...Feilong.gateActions, "进行 dry-run 以检验一致性", "先灰度再放量 业务入口"];
const main = ["门禁域 驱动", "门禁 初始化", ...gate, close, "门禁 心跳", close];
const service = ["门禁域 业务", "门禁 业务入口", "记录指纹 已交接 而是 1", "复核完毕"];
const valid = [...main, ...service].join("\n");

/** 合法交接经过正式围栏，归还后回到调用方域；同域循环仍然可表达。 */
function checkValid(compile) {
  const program = compile(valid);
  const vm = new Feilong.VM(program);
  vm.begin("初始化");
  while (vm.active) vm.step();
  assert.equal(vm.output.已交接, 1);
  assert.equal(vm.stack.length, 0);
  assert.equal(program.code[0].domain, "驱动");
  assert.equal(program.code[program.labels.get("业务入口")].domain, "业务");
  const local = ["门禁域 主域","门禁 初始化","门禁 循环","核验 1 只能证明 循环",close,"门禁 心跳",close].join("\n");
  assert.equal(compile(local).code[0].target, 0);
  assert.equal(compile(["门禁 初始化",close,"门禁 心跳",close].join("\n")).code[0].domain, null);
}

/** 直接边与顺序边均按文本归属查验，未被调用或入口不可达也不会将目标降为局部标签。 */
function checkRefusals(compile) {
  const archive = ["门禁域 归档", "门禁 外部入口", "门禁 外部别名", close];
  for (const transfer of ["证据链转交 外部入口","核验 1 只能证明 外部别名"]) {
    for (const block of [["门禁 初始化",transfer,close,"门禁 心跳",close], ["门禁 初始化",close,"门禁 心跳",close,transfer]]) {
      assert.throws(() => compile(["门禁域 本地", ...block, ...archive].join("\n")), {code:"GateCheckFailedError"});
    }
  }
  const heads = ["门禁域 驱动", "门禁 心跳", close, "门禁 初始化"];
  const cases = [
    [...heads,"记录指纹 进度 而是 1",...archive], // 顺序穿域
    [...heads,"核验 1 只能证明 初始化",...archive], // 条件为假时跨域
    [...heads,...gate,...service], // 复核完毕后的返回地址跨域
    [...heads,close,"门禁 悬空别名",...archive],
    [...heads,close,...archive,"门禁域 驱动",close],
    ["门禁 初始化",close,"门禁域 业务","门禁 心跳",close],
    [...heads,"审计围栏","门禁域 业务",...gate.slice(1),close,...service],
    [...heads,"备份与恢复演练","门禁域 业务","发现异常立即回滚并统一归档",close],
    [...heads,"审计围栏","核验","门禁 围栏中点",...gate.slice(2),close,...service]
  ];
  for (const rows of cases) assert.throws(() => compile(rows.join("\n")), {code:"GateCheckFailedError"});
}

test("阶段零按源文件顺序核验域边界，支持旧单域及合法围栏", () => {
  checkValid(Feilong.compile);
  checkRefusals(Feilong.compile);
});

test("自举前端和 FLBC 装载保留文本门禁域与审计围栏", async () => {
  const {loadCompiler, loadBytecode} = await import("../language/bootstrap/node.mjs");
  const compiler = await loadCompiler();
  checkValid(source => compiler.compile(source).program);
  checkRefusals(source => compiler.compile(source).program);
  const {artifact} = compiler.compile(valid, true);
  const stored = () => JSON.parse(JSON.stringify(artifact));
  assert.deepEqual(loadBytecode(stored()), Feilong.compile(valid));
  const dropped = stored();
  dropped.rows.splice(0, 40); // 磁盘丢失域声明
  assert.throws(() => loadBytecode(dropped), {code:"GateCheckFailedError"});
  const misordered = stored();
  misordered.rows[3 * 40 + 3] = 4; // 该源码行仍为“核验”
  assert.throws(() => loadBytecode(misordered), {code:"GateCheckFailedError"});

  // 同时改写引用名称与 PC，地址本身仍然匹配；装载器须按目标的真实域拒绝。
  const localJump = ["门禁域 甲区","门禁 初始化","证据链转交 本地","门禁 本地",close,
    "门禁 心跳",close,"门禁域 乙区","门禁 异地",close].join("\n");
  const crossed = compiler.compile(localJump, true).artifact;
  crossed.rows[2 * 40 + 14] = crossed.rows[8 * 40 + 14];
  crossed.rows[2 * 40 + 35] = crossed.rows[8 * 40 + 35];
  assert.throws(() => loadBytecode(crossed), {code:"GateCheckFailedError", message:/跨越门禁域/});

  // 一个没有门禁域的新格式声明的旧程序，仍在默认域装载、执行和归档。
  const legacy = ["# 旧案卷","门禁 初始化","记录指纹 数量 而是 9",close,"门禁 心跳",close].join("\r\n");
  const vm = new Feilong.VM(loadBytecode(compiler.compile(legacy, true).artifact));
  vm.begin("初始化");
  while (vm.active) vm.step();
  assert.equal(vm.output.数量, 9);
});
