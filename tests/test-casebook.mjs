// 肥龙语共享案卷与真实宿主事务的回归：核对现值、接收端调用次数和脱敏归档。
import assert from "node:assert/strict";
import test from "node:test";
import {readFile} from "node:fs/promises";
import "../language/engine.js";

const source = await readFile(new URL("../examples/公报回滚.feilong", import.meta.url), "utf8");
function frame(vm, entry) {
  vm.begin(entry);
  while (vm.active) vm.step();
}

test("宿主回执保留；客体写集撤销，锁存值不会提前公开，业务补偿单独投递", () => {
  const external = [];
  const vm = new Feilong.VM(Feilong.compile(source), Math.random, event => external.push(event));
  frame(vm, "初始化");
  vm.begin("心跳");
  while (vm.active) {
    vm.step();
    assert.equal(vm.output.已核库存, 7);
  }
  assert.equal(vm.vars.get("库存"), 7n);
  assert.equal(vm.memory.get(12n), 3n);
  assert.deepEqual(external.map(e => e.port), ["暂停受理", "窗口已鸣铃", "恢复受理"]);
  const row = vm.casebook.describe(vm.casebook.summary("transaction").latest);
  assert.equal(row.blocker, "HostDeliveryIrreversible");
  assert.deepEqual(row.detail.restored, [{kind:"寄存器",count:1}, {kind:"显存",count:1}]);
  assert.deepEqual(row.detail.delivered, external.slice(0,2));
  assert.deepEqual(row.detail.compensated, external.slice(2));
  assert.equal(row.detail.compensated[0].compensates, external[0].id);
  assert.equal(row.detail.refused[0].id, external[1].id);
  assert.equal(row.detail.discardedPorts, 1);
  assert.ok(vm.redacted);
});

test("宿主补偿未签收单列未知结果，异常及内部字段不传出", () => {
  const vm = new Feilong.VM(Feilong.compile(source), Math.random, event => {
    if (event.phase === "补偿") throw Error("不能出现在回执中的测试秘密");
  });
  frame(vm, "初始化");
  frame(vm, "心跳");
  const row = vm.casebook.describe(1);
  assert.equal(row.detail.compensated.length, 0);
  assert.equal(row.detail.uncertain[0].port, "恢复受理");
  assert.doesNotMatch(JSON.stringify(row), /测试秘密|\[12\]|99/);
  assert.equal(vm.fault, null);
});

test("编译期核对事务和原投递；成功提交只公布最后一版端口", () => {
  const editable = source.replaceAll("\r\n", "\n");
  assert.throws(() => Feilong.compile(editable.replace("把「窗口已鸣铃」公报发出去。\n", "")), {code:"HostReceiptError"});
  assert.throws(() => Feilong.compile(editable.replace("为了避免我稍后需要纠正自己，先保留目前的结果。\n", "")), {code:"GateCheckFailedError"});
  const vm = new Feilong.VM(Feilong.compile(source.replace("请求将「窗口已鸣铃」公报的投递状态还原到发出前。", "在「已核库存」一栏记下 5。")));
  frame(vm,"初始化");
  frame(vm,"心跳");
  assert.equal(vm.output.已核库存,5);
  assert.deepEqual(vm.hostEvents.map(e => e.phase),["交付","交付"]);
  assert.equal(vm.casebook.describe(1).subject,"事务提交");
});

test("裁定绑定基线、候选、适用条件、签收双方及唯一一次签发", () => {
  const book = new FeilongCases.Book();
  const id = book.record({kind:"optimization", issuer:"代码优化", receiver:"后端编码", subject:"整数加法",
    scope:"有界字面量", action:"折叠", overturn:"任一版本变化", evidence:[1], status:"已证实"});
  const binding = {issuer:"代码优化",receiver:"后端编码",baseline:[1,2],candidate:3,conditions:{version:1}};
  book.issue(id,binding);
  assert.ok(book.verify(id,binding));
  assert.throws(() => book.verify(id,{...binding,baseline:{0:1,1:2}}), {code:"StaleRulingError"});
  for (const key of Object.keys(binding)) assert.throws(() => book.verify(id,{...binding,[key]:0}), {code:"StaleRulingError"});
  binding.baseline.push(4);
  assert.throws(() => book.verify(id,binding), {code:"StaleRulingError"});
  assert.throws(() => book.issue(id,binding), {code:"StaleRulingError"});
});
