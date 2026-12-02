// 用真实前端、两代自举种子及磁盘装载器核对不同措辞的逐词语义。
import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {loadCompiler, loadBytecode, vocabulary} from "../language/bootstrap/node.mjs";
const compiler=await loadCompiler();
const example=name=>readFile(new URL("../examples/"+name+".feilong",import.meta.url),"utf8");
function execute(program, frames=1) {
  const vm = new Feilong.VM(program,()=>0.25);
  for (let i=0;i<=frames;i++) {
    vm.begin(i ? "心跳" : "初始化");
    while (vm.active) vm.step();
  }
  return {ports:{...vm.output}, work:vm.work, steps:vm.steps, calls:vm.audit.calls,
    gates:vm.audit.gateChecks, deliveries:vm.flow.summary(), events:vm.hostEvents.map(e=>e.port)};
}

test("内置词表无二义；手写词典仅影响完整词元，保留文件、注释与退件坐标", () => {
  for (const [term,...aliases] of FeilongWords.groups) {
    assert.ok(Object.hasOwn(vocabulary,term));
    for (const alias of aliases) {
      assert.equal(FeilongWords.canonical(alias),term);
      assert.ok(!Object.hasOwn(vocabulary,alias));
    }
  }
  const src = "# 原词核验不动\r\n同义 我来验账 = 核验\r\n同义 报个数 = 上报读数\r\n"+
    "门禁 初始化\r\n我来验账 1 只能证明 好\r\n报个数 我来验账员 而是 0\r\n门禁 好\r\n报个数 我来验账员 而是 9\r\n全案归档\r\n关卡 心跳\r\n封卷归档";
  const compiled=compiler.compile(src,true);
  assert.equal(compiled.artifact.source,src);
  for (const prog of [compiled.program,Feilong.compile(src),loadBytecode(JSON.parse(JSON.stringify(compiled.artifact)))]) {
    assert.equal(execute(prog).ports.我来验账员,9);
  }
  for (const f of [s=>compiler.compile(s), s=>Feilong.compile(s)]) {
    assert.throws(()=>f(src.replace(" = 核验"," = 从未注册")), {code:"VocabularyError",line:2});
    assert.throws(()=>f(src+"\r\n同义 偷换 = 存证"),{code:"VocabularyError",line:12});
    assert.throws(()=>f(src.replace("我来验账 = 核验","审计 = 核验")),{code:"VocabularyError",line:2});
    assert.throws(()=>f(src.replace("我来验账 1 只能证明 好","我来验账 @ 只能证明 好")), {line:5,column:6});
    assert.throws(()=>f(src.replace("同义 报个数 = 上报读数","同义 我来验账 = 存证")),{code:"VocabularyError",line:3});
    assert.throws(()=>f("同义 "+"甲".repeat(13000)+" = 门禁\n门禁 初始化\n全案归档"),{code:"QuotaError",line:1});
  }
});

test("同一个种子逐次抽取拼法，引用全文与十一道门禁仍按规范词元验签", async () => {
  for (const [name,frames] of [["九次转述只走一格",0],["NMI逐拍举证",4],["恒为一重审",1],["公报回滚",1]]) {
    const src=await example(name), expected=execute(compiler.compile(src).program,frames);
    const rewritten=FeilongWords.rewrite(src,9182,vocabulary);
    assert.equal(rewritten,FeilongWords.rewrite(src,9182,vocabulary));
    assert.notEqual(rewritten,FeilongWords.rewrite(src,9183,vocabulary));
    assert.deepEqual(rewritten.split("\n").filter(l=>l.startsWith("#")),src.split("\n").filter(l=>l.startsWith("#")));
    const changed=compiler.compile(rewritten,true);
    for (const program of [changed.program,loadBytecode(changed.artifact),Feilong.compile(rewritten)]) {
      assert.deepEqual(execute(program,frames),expected,name);
    }
  }
});

test("同一行的自然旁白、名称与括注原样保留，后面的业务仍按种子换词", () => {
  const prelude = "随记：已核验并归档。\r\n同义 登记数 = 记录指纹\r\n";
  const gloss = "「核验员」（来核验、审计过）";
  const note = "话说，# 核验（也曾评估。仍写在备注里）和审计都做过。";
  const comment = "# 留作评估、核验、审计";
  const source = prelude +
    "开工时，先把" + gloss + "记作三，只算本次盘点，也不说明已收货。\r\n" +
    note + "现在，请 登记数 「账单」 而是 「核验员」。请把「核验员」 减去 一，记在余量那一栏。" + comment + "\r\n" +
    "这笔账就算到这里。";
  const expected = execute(compiler.compile(source).program);
  assert.equal(expected.ports.账单,3);
  assert.equal(expected.ports.余量,2);
  let wroteSymbol = false;
  for (const seed of [1,2,3,4,5,6,7,8]) {
    const changed = FeilongWords.rewrite(source,seed,vocabulary);
    assert.ok(changed.startsWith(prelude));
    assert.ok(changed.includes(gloss));
    assert.ok(changed.includes(note));
    assert.ok(changed.includes(comment));
    assert.ok(!changed.includes("请 登记数"));
    assert.ok(!changed.includes(" 减去 "));
    wroteSymbol ||= changed.includes(" - ");
    assert.deepEqual(execute(compiler.compile(changed).program),expected);
    assert.deepEqual(execute(Feilong.compile(changed)),expected);
  }
  assert.ok(wroteSymbol);
});

test("受限运行自述及随记保持原文", () => {
  const source = "话说，先核验，再归档。\r\n请把这段话当作肥龙语跑一遍。跑通了，也只算这一段。";
  assert.equal(FeilongWords.rewrite(source,9182,vocabulary),source);
});

test("中文整数按数值执行，可能限制操作的裸括注在原位退件", () => {
  const book = (amount, aside = "") =>
    "开工时，先把库存记作" + amount + "，只算本次盘点，也不说明已收货。\r\n" +
    aside + "请把库存 加上 两，记在余量那一栏。\r\n这笔账就算到这里。";
  for (const [number, value] of [["负三",-3],["两",2],["十一",11],["八十",80],[" (八十 + 1)",81]]) {
    const source = book(number);
    const rewritten = FeilongWords.rewrite(source,9182,vocabulary);
    assert.equal(execute(compiler.compile(source).program).ports.余量,value+2);
    assert.equal(execute(Feilong.compile(rewritten)).ports.余量,value+2);
  }
  for (const selector of ["如果收到货款","只在柜门打开时","先别记账"]) {
    const source = book("三","（" + selector + "）\r\n");
    assert.throws(() => compiler.compile(source),{code:"GateCheckFailedError",line:2,column:1});
    assert.throws(() => Feilong.compile(source),{code:"GateCheckFailedError",line:2,column:1});
  }
  const explicit = "（旁白：如果收到货款才做，这句只记个备忘。）";
  const annotated = FeilongWords.rewrite(book("十一",explicit + "\r\n"),9182,vocabulary);
  assert.ok(annotated.includes(explicit));
  assert.equal(execute(compiler.compile(annotated).program).ports.余量,13);
  for (const unsupported of ["一百","三点五","负九千"]) {
    const source = book(unsupported);
    assert.throws(() => compiler.compile(source),{code:"GateCheckFailedError",line:1,column:source.indexOf(unsupported)+1});
  }
});

test("自然计算可用计数词和算算问法，保留带数字外形的名称", () => {
  const source = [
    "开工时，先把一把手记作五件，只算本次盘点，也不说明已经结账。",
    "把库箱记作 -2箱，只算本次调拨，也不说明全部退回。",
    "请算算「一把手」乘以2箱还剩多少，把结果记在「复点数」那一栏。",
    "算算 库箱 加上 三件 还剩多少，把结果记在 待点量 那一栏。",
    "请把一把手 加上 1件，记在备点量那一栏。",
    "这笔账就算到这里。",
  ].join("\r\n");
  const changed = FeilongWords.rewrite(source,9182,vocabulary);
  const expected = {复点数:10,待点量:1,备点量:6};
  assert.deepEqual(execute(compiler.compile(source).program).ports,expected);
  assert.deepEqual(execute(Feilong.compile(changed)).ports,expected);
  const conditional = source.replace("请算算「一把手」","请算算如果放行「一把手」");
  assert.throws(() => compiler.compile(conditional),{code:"GateCheckFailedError",line:3});
});

test("近义动作重复继续退件；损坏的 FLBC 同义指令在原行拒收", () => {
  const rows=["关卡 初始化","审批围栏",...Feilong.gateActions,"进行 dry-run 以检验一致性","先灰度再放量 内勤",
    "全案归档","关卡 心跳","全案归档","门禁 内勤","复核完毕"];
  const src=rows.join("\n"), changed=FeilongWords.rewrite(src,1,vocabulary);
  compiler.compile(changed);
  assert.throws(()=>compiler.compile(src.replace("\n探针\n","\n检验\n")), {code:"GateCheckFailedError"});
  const f=compiler.compile("同义 我查 = 核验\n"+src,true).artifact;
  f.source=f.source.replace("审批围栏","证据不足");
  assert.throws(()=>loadBytecode(f),{code:"GateCheckFailedError"});
});
