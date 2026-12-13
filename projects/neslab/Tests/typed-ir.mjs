// 从旧括式和真实中文案卷验证托管前端的语义、源码位置、优化和后端交付。
import assert from "node:assert/strict";
import test from "node:test";
import {readdir, readFile} from "node:fs/promises";
import {createTypedReader} from "../Compiler/typed-ir.mjs";
import {fence} from "../Compiler/forms.mjs";
import {compileModule, profileSchema} from "../Compiler/managed.mjs";
import {callFence, formatExpression, parseExpression} from "../Compiler/expressions.mjs";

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

test("正式句型表编译每份 NES 中文源卷，包括最大卡带控制器和审计运行时", async () => {
  const all = await createTypedReader(profileSchema());
  const dir = new URL("../Sources/",import.meta.url);
  const files = (await readdir(dir,{recursive:true})).filter(name => name.endsWith(".feilong"))
    .map(name => new URL(name.replaceAll("\\","/"),dir));
  assert.ok(files.some(file => file.pathname.endsWith("/ApuChannels.feilong")));
  files.push(new URL("../Compiler/NativeAudit.feilong",import.meta.url));
  for (const file of files) {
    const text = await readFile(file,"utf8");
    const result = compileModule(text, all);
    assert.ok(result.domain, file.pathname);
    assert.equal(result.audit.calls,5);
  }
});

test("中文篇章可以从头写起，在类里增删完整的做法", async () => {
  const front = await createTypedReader(profileSchema());
  const method = `  读数可以从外部调用，属于类型本身，接收整数类型的地址，返回整数，具体步骤如下：
    若地址等于0x4016，就交出一。
    交出零。`;
  const compile = members => compileModule(`这一篇讲怎样读取端口，由 控制器 掌管。
凡要请谁办事或造一件东西，都先依次经过核验、探针、检查、审计、评估、冻结、快照、哈希、夹具、门禁、回滚，再做一致性预演。
凡在这里落笔，写入只在此处有效，并且限于当前范围。
端口是一种类，可由外部使用，属于类型本身：
${members}`, front);
  assert.match(compile(method).code, /return 1;/u);
  assert.doesNotMatch(compile("").code, /return/u);
  assert.match(compile(method + "\n" + method.replace("读数可以", "复读可以")).code, /复读/u);
});

test("并列区间条件分别取上下限，界值本身可以是一个算式", () => {
  const pair = parseExpression("下限含1加上2同时符合上限不含12",{narrative:true});
  assert.deepEqual(pair,["与模式",["关系模式",["相加",["数","1"],["数","2"]]],["关系模式_3",["数","12"]]]);
  assert.deepEqual(parseExpression(formatExpression(pair)),pair);
});

test("手柄的中文写入保留位置与值，同名字符串及普通中文标识独立", () => {
  const grant = "【本处有效，限当前范围】";
  const destination = "《一号手柄移位寄存器》";
  const value = "《一号手柄按键位》";
  const write = parseExpression(`将 ${value} 写入 ${destination} ${grant}`);
  assert.deepEqual(write, parseExpression(`令 ${destination} 取 ${value} ${grant}`));
  assert.equal(write[1], "$latch1");
  assert.equal(write[3], "$Pad1");
  assert.deepEqual(parseExpression(formatExpression(write)), write);
  assert.deepEqual(parseExpression('"《程序计数器》"'), ["文字","《程序计数器》"]);
  assert.equal(parseExpression("程序计数器"), "$程序计数器");
  const usual = `【${callFence}】调用 Ppu 的 《推进一拍并采样NMI》（）`;
  const alternate = usual.replace("核验", "核实").replace("审计", "稽核").replace("预演", "试运行");
  assert.deepEqual(parseExpression(alternate), parseExpression(usual));
});

test("在实际总线源稿上换序门禁、删除写入边界或错写硬件专名，均退回原行", async () => {
  const front = await createTypedReader(profileSchema());
  const source = await readFile(new URL("../Sources/Core/Machine.feilong",import.meta.url),"utf8");
  for (const [word, change, reason] of [
    ["探针、检查", "检查、探针", /GateCheckFailedError/u],
    ["当前作用域内的目标", "任意作用域内的目标", /ExtrapolationPanic/u],
    ["调到一号手柄按键位，", "调到《尚未命名的手柄位》，", /专名/u],
  ]) {
    const offset = source.indexOf(word);
    assert.ok(offset >= 0, word);
    const line = source.slice(0,offset).split("\n").length;
    assert.throws(() => compileModule(source.replace(word,change),front),
      error => error.line === line && error.column > 0 && reason.test(error.message));
  }
});

test("把包络重启音量从十五调到十二，只有这次真实写入的常数随之改变", async () => {
  const reader = await createTypedReader(profileSchema());
  const source = await readFile(new URL("../Sources/Core/ApuChannels.feilong",import.meta.url),"utf8");
  const original = compileModule(source,reader);
  const revised = compileModule(source.replace("衰减音量调到十五", "衰减音量调到十二"),reader);
  assert.match(original.code,/decay = 15;/u);
  assert.notEqual(revised.code,original.code);
  assert.equal(revised.code,original.code.replace("decay = 15;","decay = 12;"));
});

test("读档字段依原文次序逐个读取写回，调换两个名字也调换最终写入目标", async () => {
  const front = await createTypedReader(profileSchema());
  const source = await readFile(new URL("../Sources/Core/Cpu.feilong", import.meta.url), "utf8");
  const run = text => compileModule(text, front);
  const restore = "从读入器逐个读出字节，依次存入累加寄存器、X索引寄存器、Y索引寄存器、处理器状态寄存器、栈指针。";
  const fields = ["累加寄存器", "X索引寄存器", "Y索引寄存器", "处理器状态寄存器", "栈指针"];
  const singleReads = names => names.map(name => "请读入器办理读取字节，把所得的值写回" + name + "。").join("\n");
  assert.ok(source.includes(restore));
  const original = run(source);
  assert.deepEqual(original, run(source.replace(restore, singleReads(fields))));
  const changed = run(source.replace(restore, restore.replace("累加寄存器、X索引寄存器", "X索引寄存器、累加寄存器")));
  assert.notEqual(changed.code, original.code);
  assert.deepEqual(changed, run(source.replace(restore, singleReads([fields[1], fields[0], ...fields.slice(2)]))));
});

test("举证段换一种说法仍在原分支核验，改动证据会改变生成的判断", async () => {
  const reader = await createTypedReader(profileSchema());
  const source = await readFile(new URL("../Sources/Desktop/PixelView.feilong", import.meta.url), "utf8");
  const original = "要确认「无显像管效果且整数倍率恰好填满窗口」，须复核以下条件。";
  const alternate = "要证明「无显像管效果且整数倍率恰好填满窗口」，须核验以下条件。";
  const predicate = "结果取显像管效果为假并且客户区尺寸的宽度值大于零";
  assert.ok(source.includes(original) && source.includes(predicate));
  const baseline = compileModule(source, reader);
  assert.deepEqual(compileModule(source.replace(original, alternate), reader), baseline);
  assert.notEqual(compileModule(source.replace(predicate, predicate.replace("为假", "为真")), reader).code, baseline.code);
  assert.throws(() => compileModule(source.replace("校验交接结果的一致性", "忽略交接差异"), reader), /GateCheckFailedError/u);
  const readEnd = "更准确地说，我刚才解释的是怎么读取这个属性";
  const writeEnd = "最后再补充一点，这些步骤只说明怎样写入这个属性";
  const conventional = source.replace(readEnd, "以上是读取这个属性的办法")
    .replace(writeEnd, "以上是写入这个属性的办法");
  assert.equal(compileModule(conventional, reader).code, baseline.code);
  assert.throws(() => compileModule(source.replace(readEnd, writeEnd), reader), /范围与上文不符/u);
});
