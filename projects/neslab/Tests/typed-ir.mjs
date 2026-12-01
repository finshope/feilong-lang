// 独立验证标准肥龙语前端的括式编译、语义、优化、预算和后端交付。
import assert from "node:assert/strict";
import test from "node:test";
import {readdir, readFile} from "node:fs/promises";
import {createTypedReader} from "../Compiler/typed-ir.mjs";
import {fence} from "../Compiler/forms.mjs";
import {compileModule, profileSchema} from "../Compiler/managed.mjs";

const shape = [["模块",0,Infinity],["数",1,1],["文字",1,1],["括定",1,1],["并非",1,1],
  ["先灰度再放量",3,3],["审计围栏",14,14],["实参组",0,Infinity]];
const schema = new Map(shape.map(([name,min,max]) => [name,{min,max}]));
const reader = await createTypedReader(schema);

test("桌面编译入口要求模块根、变量边界及构造审批", async () => {
  const actual = await createTypedReader(profileSchema());
  const compile = body => compileModule("门禁域 测试\n托管案卷 1\n" + body, actual);
  assert.throws(() => compile("(数 7)"), /根须为模块/);
  assert.throws(() => compile("(模块_2 (登记变量 (型 int) $x))"), /ExtrapolationPanic/);
  assert.throws(() => compile("(模块_2 (构造实例 $A (实参组)))"), /GateCheckFailedError/);
});

test("嵌套语法、注释和字符串均保持物理边界；后端树由标准肥龙语真实签发", () => {
  const result = reader.read('(模块 # 首行\n (文字 "a(\\")#") (数 42) $原子)');
  assert.deepEqual(result.tree, ["模块",["文字",'a(")#'],["数","42"],"$原子"]);
  assert.equal(Object.keys(result.audit.byDomain).length,5);
  assert.equal(result.audit.calls,5);
  assert.equal(result.audit.dataChecks,result.audit.dataTransfers * 11);
  assert.equal(result.audit.gateChecks,55);
  assert.equal(result.audit.returnChecks,55);
  assert.ok(result.audit.dataTransfers > 5);
});

test("重复括定只保留内层，可能有重载的一元运算保持原次数", () => {
  const result = reader.read("(模块 (括定 (括定 (括定 (并非 (并非 $x))))))");
  assert.deepEqual(result.tree, ["模块",["括定",["并非",["并非","$x"]]]]);
  assert.equal(result.groupsRemoved,2);
});

test("语义分析逐字审查业务调用围栏；漏字、换序及替换首参数均退件", () => {
  const makeCall = words => "(模块 (先灰度再放量 (审计围栏 " + words.join(" ") + ") $函数 (实参组)))";
  assert.equal(reader.read(makeCall(fence)).tree[1][0],"先灰度再放量");
  assert.throws(() => reader.read(makeCall(fence.slice(1))), /元数|操作数/);
  const changed = fence.slice();
  [changed[2],changed[3]] = [changed[3],changed[2]];
  assert.throws(() => reader.read(makeCall(changed)), /十四个词/);
  assert.throws(() => reader.read("(先灰度再放量 $伪造章 $函数 (实参组))"), /调用围栏/);
});

test("未知句首、元数、多个根、超深嵌套和截断均给出退件", () => {
  for (const [source, error] of [
    ["(未知)","未知托管句首"],["(数)","操作数"],["(数 1 2)","操作数"],
    ["(模块) (模块)","括式"],["((数 1))","括式"],["(模块\n  (数 2)","L2:"],
    ['(文字 "\\q")',"L1:5"],
    ["(模块 ".repeat(257) + ")".repeat(257),"深度"]
  ]) assert.throws(() => reader.read(source), new RegExp(error));
});

test("超过 1 MiB 的可变长模块保持原顺序和全部操作数", () => {
  const children = 28000;
  const child = '(文字 "甲乙丙丁戊己庚辛壬癸")';
  const source = "(模块 " + (child + "\n").repeat(children) + ")";
  assert.ok(Buffer.byteLength(source) > 1024 * 1024);
  const {tree, audit} = reader.read(source);
  assert.equal(tree.length, children + 1);
  assert.deepEqual(tree[1], ["文字","甲乙丙丁戊己庚辛壬癸"]);
  assert.deepEqual(tree.at(-1), tree[1]);
  assert.ok(audit.dataTransfers > children);
});

test("正式句型表编译全套 NES 托管源模块，包括最大卡带板控制器", async () => {
  const all = await createTypedReader(profileSchema());
  const dir = new URL("../Sources/",import.meta.url);
  const files = (await readdir(dir,{recursive:true})).filter(name => name.endsWith(".clr.feilong"));
  assert.ok(files.length >= 38);
  for (const name of files) {
    const text = await readFile(new URL(name.replaceAll("\\","/"),dir),"utf8");
    const header = /^(?:[ \t]*#[^\n]*\r?\n)*门禁域[ \t]+[^\s()]+[ \t]*\r?\n托管案卷 1[ \t]*\r?\n/u.exec(text);
    assert.ok(header, name);
    const result = all.read(text.slice(header[0].length));
    assert.match(result.tree[0],/^模块(?:_\d+)?$/);
    assert.equal(result.audit.calls,5);
  }
});
