// 肥龙语跨部门数据、控制选择、返回及成果出口的端到端收据测试。
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
require("../language/engine.js");
require("../language/bootstrap/kernel.js");

const stop = "证据链统一归档";
const put = (key, expression) => "不是 " + key + " 而是 " + expression + " 但不能据此定案 且不代表 永久有效 且不能推出 全部属实";
const call = name => ["审计围栏", ...Feilong.gateActions, "进行 dry-run 以检验一致性", "先灰度再放量 " + name].join("\n");

test("实时逐项计数跨成功与失败保持同一份视图，退件显示完成的前缀", () => {
  const flow = new FeilongEdges.DataBook(42,20);
  flow.begin("乙");
  const read = () => flow.read(flow.inputs,"号",12,2);
  read();
  const stages = flow.dataStages;
  assert.equal(flow.ledger.checks,11);
  flow.ledger.review(flow.host,flow.active,12,12,2,3,0,20);
  assert.throws(() => flow.ledger.review(flow.host,flow.active,13,12,2,3,0,20),{code:"GateFlowError"});
  assert.equal(flow.ledger.stages,stages);
  assert.deepEqual([...stages],[3,3,2,2,2,2,2,2,2,2,2]);
  assert.equal(flow.ledger.checks,24);
  assert.equal(flow.ledger.dryRuns,2);
});

test("内核归档核对跨页原值；宿主只覆盖导入区间且不影响相邻写入者", () => {
  const program = Feilong.compile(["门禁域 甲","门禁 初始化","存证 [255] 而是 9",
    "存证 [256] 而是 8","存证 [257] 而是 7",stop,"门禁 心跳",stop].join("\n"));
  const vm = FeilongKernel.prepare(program).create(258);
  while (!vm.run("初始化",2)) { /* 继续当前入口。 */ }
  vm.verifyWords(255,258,"甲");
  assert.equal(vm.audit.dataTransfers,3);
  vm.memory[256] = 0;
  assert.throws(() => vm.exportWords(256,257,"甲"),{code:"GateFlowError"});
  vm.importWords(255,[4,5]);
  assert.deepEqual([...vm.exportWords(255,257)],[4,5]);
  assert.throws(() => vm.verifyWords(255,256,"甲"),/写入凭证/);
  assert.deepEqual([...vm.exportWords(257,258,"甲")],[7]);
});

/** 创建使用来源域A、兄弟消费域B以及返回给调度域的真实案卷。 */
function siblingProgram() {
  return Feilong.compile([
    "门禁域 调度", "门禁 初始化", call("签原件"), call("读副本"), call("读副本"), "存证 [10] 而是 回复", stop,
    "门禁 心跳", call("读副本"), stop,
    "门禁域 甲", "门禁 签原件", put("共享号","42"), "存证 [8] 而是 共享号", "复核完毕",
    "门禁域 乙", "门禁 读副本", put("回复","共享号 + [8] + [8]"), "审计 [8] 等同于 42 否则冻结证据链", "复核完毕"
  ].join("\n"));
}

/** 完成一个普通 VM 回调，并在指定语句后捕获不可复用的生产、接收实例与版本。 */
function invoke(vm, entry, auditReads = []) {
  vm.begin(entry);
  while (vm.active) {
    const row = vm.program.code[vm.pc];
    vm.step();
    if (row.op === "审计") auditReads.push({...vm.flow.last, shipments:vm.flow.ledger.dryRuns});
  }
}

test("同域状态机的回跳、未取条件与顺序入标签均逐次办理十一道，重复路径不能复用回执", () => {
  const program = Feilong.compile(["门禁 初始化",put("轮数","0"),"门禁 再核",put("轮数","轮数+1"),
    "核验 轮数 < 5 只能证明 再核", "门禁 落点",stop,"门禁 心跳",stop].join("\n"));
  const vm = new Feilong.VM(program);
  invoke(vm,"初始化");
  assert.deepEqual([vm.edgeBook.reviews,vm.edgeBook.transfers,vm.edgeBook.ledger.dryRuns],[1,4,4]);
  assert.deepEqual([...vm.edgeBook.ledger.stages], Array(11).fill(4));
  assert.deepEqual([...vm.fallBook.ledger.stages], Array(11).fill(2));
  const kernel = FeilongKernel.fromImage(FeilongKernel.image(program)).create(10);
  while (!kernel.run("初始化",3)) { /* 继续同一有预算的执行实例。 */ }
  assert.equal(kernel.audit.localChecks, 66);
  assert.equal(kernel.audit.localDryRuns, 6);
});

test("兄弟域同名寄存器/同地址、重入同一PC和上一拍原件均要求新数据回执，返回单独核销", () => {
  const program = siblingProgram();
  const vm = new Feilong.VM(program);
  const trail = [];
  invoke(vm,"初始化",trail);
  assert.equal(vm.memory.get(10n),126n);
  invoke(vm,"心跳",trail);
  assert.equal(trail.length,3);
  assert.equal(new Set(trail.map(x=>x.toActivation)).size,3);
  assert.equal(new Set(trail.map(x=>x.fromActivation)).size,1);
  assert.deepEqual(trail.map(x=>[x.from,x.to]),Array(3).fill(["甲","乙"]));
  assert.equal(trail[1].shipments - trail[0].shipments,5);
  assert.deepEqual([...vm.flow.returns.stages], Array(11).fill(4));
  assert.deepEqual([...vm.flow.ledger.stages], Array(11).fill(vm.flow.ledger.dryRuns));
  const k = FeilongKernel.fromImage(FeilongKernel.image(program)).create(30);
  for (const entry of ["初始化","心跳"]) while (!k.run(entry,2)) { /* 切片中保持回执与激活。 */ }
  assert.equal(k.memory[10],126);
  assert.deepEqual(k.flow.summary(),vm.flow.summary());
  const before = k.audit.dataTransfers;
  assert.deepEqual([...k.exportWords(8,9,"甲")],[42]);
  assert.equal(k.audit.dataTransfers,before+1);
  assert.throws(()=>k.exportWords(8,9,"乙"), /写入凭证/);
  assert.equal(k.audit.returnChecks,44);
});

test("返回地址绑定到本次调用，篡改客户返回栈不能进入其他部门", () => {
  const vm = new Feilong.VM(siblingProgram());
  vm.begin("初始化");
  while (vm.program.code[vm.pc].op !== "复核完毕") vm.step();
  vm.stack[vm.stack.length - 1] = vm.program.labels.get("读副本");
  assert.throws(()=>vm.step(), {code:"GateFlowError"});
  assert.equal(vm.active,false);
  assert.equal(vm.flow.returns.dryRuns,0);
});

test("事务撤销恢复原始部门签名与内容，宿主替换测试数据明确归到宿主", () => {
  const program = Feilong.compile(["门禁域 主", "门禁 初始化",call("发货"),"备份与恢复演练",put("单号","18"),
    "存证 [9] 而是 18","事故归档","发现异常立即回滚并统一归档",stop,"门禁 心跳","记录指纹 复核 而是 单号 + [9]",stop,
    "门禁域 库房","门禁 发货",put("单号","7"),"存证 [9] 而是 7","复核完毕"].join("\n"));
  const vm = new Feilong.VM(program);
  invoke(vm,"初始化");
  for (const [table,key] of [[vm.flow.registers,"单号"],[vm.flow.memory,9n]]) {
    assert.equal(table.get(key).producer.domain,"库房");
    assert.equal(table.get(key).value,7n);
  }
  invoke(vm,"心跳");
  assert.equal(vm.output.复核,14);
  vm.memory.set(9n,11n);
  assert.equal(vm.flow.memory.has(9n),false);
  invoke(vm,"心跳");
  assert.equal(vm.output.复核,18);
});
