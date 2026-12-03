// 肥龙语线路案卷通过真正的自举前端、FLBC 装载器和主机心跳，验证三态、权限及跨域回执。
import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {rebuild,loadBytecode} from "../language/bootstrap/node.mjs";

const mixed = (await readFile(new URL("../examples/NMI逐拍举证.feilong",import.meta.url),"utf8")).replaceAll("\r\n","\n");
// 变异反例定位规范词；第一项实际编译、装载并运行叙述原文。
const source = FeilongProse.read(mixed).text
  .replace(/#[^\n]*|dry-run|[\p{L}_][\p{L}\p{N}_]*/gu, word => FeilongWords.canonical(word));
const compiler = (await rebuild()).compiler;
const sign = source.split("\n").find(line => line.startsWith("签发边沿票"));
const relay = source.split("\n").find(line => line.startsWith("逐级转签"));
const use = source.split("\n").find(line => line.startsWith("核销边沿票"));
const scenarios = source.replace(/\( 拍序 % 4 \) (?:!=|不等于) 3/u,"探针(level)");
const gate = label => ["审计围栏",...Feilong.gateActions,"进行 dry-run 以检验一致性","先灰度再放量 "+label].join("\n");

/** 用自编译产物的磁盘格式回装，与 CLI 使用同一个入口。 */
function machine(text) {
  const compiled = compiler.compile(text,true);
  return new Feilong.VM(loadBytecode(compiled.artifact));
}
/** 一拍包含全部已获准的部门调用，终端记录返回 CPU 的实际处理路径。 */
function tick(vm,inputs) {
  vm.begin(vm.permits.frame ? "心跳" : "初始化",inputs);
  while (vm.active) vm.step();
  return vm.casebook.describe(vm.casebook.list("nmi",1)[0]?.id);
}
function refuses(text, pattern) {
  assert.throws(() => Feilong.compile(text),pattern);
  assert.throws(() => compiler.compile(text,true),pattern);
}

test("高、高、低、高的真实总线案卷经过三级，四拍产生三态和一次锁存", () => {
  const vm = machine(mixed);
  const first = tick(vm);
  assert.equal(first.status,"待补证");
  assert.equal(first.blocker,"你证明了线路当前是高的。请补交它上一拍是低的。");
  assert.equal(first.path,"延期");
  assert.equal(vm.output.pin,1);
  assert.equal(vm.output.latched,0);
  const second = tick(vm);
  assert.equal(second.status,"已证伪");
  assert.match(second.blocker,/上一拍实测为高/);
  assert.equal(tick(vm).status,"已证伪");
  const last = tick(vm);
  assert.equal(last.status,"已证实");
  assert.equal(last.receiver,"CPU");
  assert.equal(vm.output.latched,1);
  const docs = vm.casebook.list("nmi",60).map(r => vm.casebook.describe(r.id));
  for (const [from,to] of [["PPU","总线"],["总线","CPU"]]) {
    assert.ok(docs.some(row => row.action === "签收原件" && row.issuer === from && row.receiver === to && row.detail.version > 0));
  }
  assert.equal(vm.audit.gateChecks,vm.audit.calls*11);
  assert.equal(vm.flow.summary().dataChecks,vm.flow.summary().dataTransfers*11);
});

test("自然句可混用十一道关的登记别称，逐关次序和实测结果保持一致", () => {
  const variant = mixed.replace("依次办理核验、探针、检查、审计、评估、冻结、快照、哈希、夹具、门禁、回滚",
    "依次办理核对、探针、检查、稽核、评估、冻结、现场留影、哈希、夹具、关卡、回退现场");
  assert.notEqual(variant, mixed);
  const vm = machine(variant);
  const statuses = Array.from({length: 4}, () => tick(vm).status);
  assert.deepEqual(statuses, ["待补证", "已证伪", "已证伪", "已证实"]);
  assert.equal(vm.output.latched, 1);
  assert.equal(vm.audit.gateChecks, vm.audit.calls * 11);
});

test("断拍不能充当相邻证据，封存的前一拍经查档可以在同一案件中重审", () => {
  let text = scenarios.replace("只能证明 电平卷","核验 探针(skip) 只能证明 不采集\n只能证明 电平卷")
    .replace("\n门禁域 总线","\n门禁 不采集\n复核完毕\n\n门禁域 总线");
  const gap = machine(text);
  tick(gap,{level:0});
  tick(gap,{skip:1});
  assert.equal(tick(gap,{level:1}).status,"待补证");
  assert.equal(gap.output.latched,0);

  text = text.replace("门禁 不采集\n复核完毕","门禁 不采集\n封存电平 NMI 取证 线值\n复核完毕")
    .replace("相邻两拍 待补证则 延期","相邻两拍 待补证则 补查");
  const vm = machine(text);
  tick(vm,{level:0,skip:1});
  assert.equal(tick(vm,{level:1}).status,"已证实");
  const checked = vm.casebook.list("nmi").find(r => r.path === "补查后重审");
  assert.equal(vm.casebook.lookup(checked.parent).status,"待补证");
  assert.equal(vm.output.latched,1);
});

test("每个不确定调用点须交代去向；电平不能直接签票，转签不得扩大用途或写范围", () => {
  refuses(mixed.replace("。缺证就「延期」", ""), {code:"GateCheckFailedError"});
  refuses(mixed.replace("探针、检查", "检查、探针"), {code:"GateCheckFailedError"});
  for (const line of [sign,relay,use]) refuses(source.replace(line,line.replace(" 待补证则 延期","")),/待补证则|句型/);
  refuses(source.replace("相邻两拍 待补证则 延期","相邻两拍 待补证则 猜测"),/待补证/);
  refuses(source.replace("原票 依据 边沿卷","原票 依据 电平卷"),/你证明了线路当前是高的/);
  refuses(source.replace(relay,relay.replace("仅供 CPU","仅供 PPU")),/接收方/);
  refuses(source.replace(relay,relay.replace("动作 锁存NMI","动作 清除内存")),/转述越权/);
  refuses(source.replace(relay,relay.replace("仅准 待处理中断","仅准 程序计数器")),/转述越权/);
  refuses(source.replace(use,use.replace("仅准 待处理中断","仅准 程序计数器")),/核销越权/);
  const readonly = source.replace(relay,relay.replace("动作 锁存NMI 仅准 待处理中断","动作 仅查阅 仅准 无写入"));
  assert.doesNotThrow(() => compiler.compile(readonly.replace(use,"记录指纹 只读 而是 0")));
  refuses(readonly,/核销越权/);
  refuses(source.replace(use,"不是 待处理中断 而是 1 但不能据此定案 且不代表 甲界 且不能推出 乙界"),/只能由带票/);
  refuses(source.replace(use,"不是 复印件 而是 转签票 但不能据此定案 且不代表 甲界 且不能推出 乙界"),/转换|整数|凭证/);
});

test("更名不增加使用次数，同拍重采使旧证据版本失效", () => {
  const vm = machine(scenarios.replace(use,"更名 转签票 为 副本\n"+use+"\n"+use.replace("转签票","副本")));
  tick(vm,{level:0});
  assert.throws(() => tick(vm,{level:1}),/已经核销/);
  const changed = machine(scenarios.replace(sign,sign+"\n只能证明 修订卷 线路 NMI 取证 线值"));
  assert.throws(() => tick(changed,{level:1}),/证据版本已更新/);
});

test("跨拍转交与同拍的旁路接收激活均被真实身份/时限退件", () => {
  const dispatch = scenarios.replace("门禁 心跳\n","门禁 心跳\n核验 探针(old) 只能证明 复审旧票\n")
    .replace("\n门禁域 PPU","\n门禁 复审旧票\n"+gate("接收边沿")+"\n证据链统一归档\n门禁域 PPU")
    .replace(relay,relay+"\n核验 探针(hold) 只能证明 暂缓签收")
    .replace("\n门禁域 CPU","\n门禁 暂缓签收\n复核完毕\n门禁域 CPU");
  const expired = machine(dispatch);
  tick(expired,{level:0});
  tick(expired,{level:1,hold:1});
  assert.throws(() => tick(expired,{old:1}),/许可已过期/);

  const wrongCaller = machine(dispatch.replace("记录指纹 latched 而是","核验 探针(hold) 只能证明 复审旧票\n记录指纹 latched 而是"));
  tick(wrongCaller,{level:0});
  assert.throws(() => tick(wrongCaller,{level:1,hold:1}),/直接受理现场/);
});
