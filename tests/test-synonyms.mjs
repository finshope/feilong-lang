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
