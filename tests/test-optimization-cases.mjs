import assert from "node:assert/strict";
import test from "node:test";
import {readFile} from "node:fs/promises";
import {rebuild, vocabulary, grammar, loadBytecode} from "../language/bootstrap/node.mjs";

const build = await rebuild();
const example = await readFile(new URL("../examples/恒为一重审.feilong",import.meta.url),"utf8");
const result = build.compiler.compile(example,true);
const cases = result.casebook;
const archive = "证据链统一归档";
// 在本次真实编译器的基本语句上定位测试改动，部门采用哪种表述不影响故障注入位置。
const basicText = FeilongProse.read(build.source, vocabulary).text;
const compilerTerms = FeilongWords.profile(basicText, vocabulary);
const compilerListing = basicText.split("\n").map(line =>
  line.split("#", 1)[0].split(" ").map(compilerTerms.canonical).join(" ")).join("\n");

/** 直接驱动一个真实回调，返回已提交的状态和逐笔门禁计数。 */
function stepEntry(vm, name) {
  vm.begin(name,{});
  while (vm.active) vm.step();
}

/** 用实际的阶段零生成变体编译器，以检验改写或签收点退件后的行为。 */
function changed(before,after) {
  assert.equal(compilerListing.split(before).length, 2, "测试改动应恰好命中一处编译操作");
  const source = compilerListing.replace(before,after);
  return FeilongSelf.create(FeilongKernel.prepare(Feilong.compile(source)),vocabulary,grammar);
}

test("未举证的同读常一在零处分叉，重审后后端真正收到带两次读取的常一指令", () => {
  const rulings=cases.list("optimization").map(x=>cases.describe(x.id));
  const refused=rulings.find(x=>x.detail.code==="opt.zero"), granted=rulings.find(x=>x.detail.code==="opt.nonzero");
  assert.equal(granted.parent,refused.id);
  assert.equal(refused.explanation,"基线在 被除数 = 0 时触发除零，候选返回 1。『恒为一』的放量申请已退回。");
  assert.equal(refused.detail.fixture.firstDifference,"异常");
  assert.equal(refused.detail.fixture.input.被除数,"0");
  assert.equal(refused.detail.fixture.left.error,"ArithmeticAuditError");
  assert.equal(refused.detail.fixture.right.value,"1");
  for (const trace of [refused.detail.fixture.left,refused.detail.fixture.right]) {
    assert.deepEqual(trace.events,["registers.被除数","registers.被除数"]);
    assert.equal(trace.gateReads,2);
    assert.equal(trace.gateChecks,22);
  }
  assert.equal(granted.status,"已证实");
  assert.equal(granted.handoff.from,"代码优化");
  assert.equal(granted.handoff.to,"后端编码");
  assert.ok(granted.handoff.revision > 0);
  assert.equal(granted.detail.mechanical,true);
  assert.deepEqual(granted.detail.conditions,["被除数 != 0"]);
  assert.ok(granted.detail.fixtures.some(x=>!x.applicable && x.firstDifference==="异常"));
  const compiled = loadBytecode(result.artifact);
  assert.ok(compiled.code.some(row=>row.expr?.op==="/"));
  assert.ok(compiled.code.some(row=>row.expr?.op==="非零同读常一"));
  const vm = new Feilong.VM(compiled);
  stepEntry(vm,"初始化");
  assert.equal(vm.audit.rollbacks,1);
  stepEntry(vm,"心跳");
  assert.equal(vm.output.已重审,1);
  assert.equal(result.audit.dataChecks,result.audit.dataTransfers*11);
});

test("宿主单步更改非零断言后的值，已编码快路径仍走原除零异常", () => {
  const vm=new Feilong.VM(result.program);
  vm.begin("心跳",{});
  vm.step(); vm.step();
  vm.vars.set("被除数",0n);
  assert.throws(()=>vm.step(),{code:"ArithmeticAuditError"});
});

test("可执行夹具相同而规则无法证明的候选保留原式", () => {
  const anchor="门禁 检查运算能否改写\n";
  const alt=changed(anchor,anchor+[
    "核验 节点操作码 != 105 只能证明 继续原审",
    "不是 节点操作码 而是 106 但不能据此定案 且不代表 甲界 且不能推出 乙界",
    "证据链转交 写入候选节点", "门禁 继续原审", "",
  ].join("\n"));
  const source=["门禁 初始化","记录指纹 结果 而是 x + x",archive,"门禁 心跳",archive].join("\n");
  const checked=alt.compile(source,true);
  assert.equal(checked.program.code[0].expr.op,"+");
  const c=checked.casebook.describe(checked.casebook.list("optimization")[0].id);
  assert.equal(c.status,"待补证");
  assert.equal(c.detail.samples,"样例一致");
  assert.equal(c.detail.mechanical,false);
});

test("不合法常量候选的首次值分叉归档，基线仍可执行", () => {
  const alt=changed("不是 节点实参 而是 左立即数 - 右立即数","不是 节点实参 而是 右立即数 - 左立即数");
  const source=["门禁 初始化","记录指纹 值 而是 7 - 2",archive,"门禁 心跳",archive].join("\n");
  const checked=alt.compile(source);
  const c=checked.casebook.describe(checked.casebook.list("optimization")[0].id);
  assert.equal(c.detail.fixture.firstDifference,"返回值");
  assert.equal(c.detail.fixture.left.value,"5"); assert.equal(c.detail.fixture.right.value,"-5");
  assert.equal(checked.program.code[0].expr.op,"-");
});

test("后端在签收前重写候选，即使等值重写也使裁定失效", () => {
  const anchor="核验 [ 1190000 + 送审索引 ] 只能证明 编码选定的版本";
  const altered=changed(anchor,"存证 [节点读取地址] 而是 [节点读取地址]\n"+anchor);
  assert.throws(()=>altered.compile(example),{code:"StaleRulingError"});
});

test("后端直接绕过裁定读取未经放量的候选，归档时拒绝产物", () => {
  const anchor="核验 [ 1190000 + 送审索引 ] 只能证明 编码选定的版本";
  const altered=changed(anchor,"证据链转交 编码选定的版本");
  assert.throws(()=>altered.compile(example),{code:"StaleRulingError"});
});

test("序列化的常一指令仍须有相邻非零断言与原运算位点", () => {
  const copy=structuredClone(result.artifact);
  const index=copy.nodes.findIndex((op,i)=>op===108 && i+1<copy.nodes.length);
  copy.nodes[index]=-5;
  assert.throws(()=>loadBytecode(copy),{code:"StaleRulingError"});
});

test("随档裁定的签发部门、候选、原件与约束任一变更都须重新审", () => {
  for (const change of [
    file=>{delete file.nonzeroRulings;},
    file=>{file.nonzeroRulings[0].id++;},
    file=>{file.nonzeroRulings[0].issuer="语句解析";},
    file=>{file.nonzeroRulings[0].receiver="标签链接";},
    file=>{file.nonzeroRulings[0].baseline[8]++;},
    file=>{file.nonzeroRulings[0].candidate[6]=108;},
    file=>{file.nonzeroRulings[0].condition[6]=99;},
    file=>{const at=file.nodes.indexOf(-5); file.nodes.splice(at,3,108,file.nodes[at+1]);}
  ]) {
    const file=structuredClone(result.artifact);
    change(file);
    assert.throws(()=>loadBytecode(file),{code:"StaleRulingError"});
  }
});
