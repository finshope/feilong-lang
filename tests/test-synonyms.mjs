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
  for (const seed of [1,2,3,4,5,6,7,8]) {
    const changed = FeilongWords.rewrite(source,seed,vocabulary);
    assert.ok(changed.startsWith(prelude));
    assert.ok(changed.includes(gloss));
    assert.ok(changed.includes(note));
    assert.ok(changed.includes(comment));
    assert.ok(!changed.includes("请 登记数"));
    assert.ok(!changed.includes(" 减去 "));
    assert.ok(!changed.includes(" - "));
    assert.deepEqual(execute(compiler.compile(changed).program),expected);
    assert.deepEqual(execute(Feilong.compile(changed)),expected);
  }
  assert.deepEqual(execute(compiler.compile(source.replace(" 减去 一"," - 一")).program),expected);
});

test("文章换词保留办理动作、算式宾语和先后关系，仍逐项经过调用围栏",async()=>{
  const source = await readFile(new URL("../projects/snake/snake.feilong",import.meta.url),"utf8");
  const baseline = compiler.compile(source).program;
  for (const seed of [1,42,9182]) {
    const copy = FeilongWords.rewrite(source,seed,vocabulary);
    assert.match(copy,/本部门交件前要过十一道关/u);
    assert.equal([...copy.matchAll(/按清单交接，办理「/gu)].length, 4);
    assert.doesNotMatch(copy,/相除以|与之相等|先[把将]「得分」送到|[+*/%]|依次要[^。]*探测器/u);
    assert.deepEqual(execute(compiler.compile(copy).program),execute(baseline));
  }
});

test("印刷间换词时仍在结账段算账、在末段叮嘱",async()=>{
  const source = await example("肥龙语自我介绍·印刷间长篇");
  const revised = FeilongWords.rewrite(source,42,vocabulary);
  assert.match(revised,/(?:现在来算账|该算算账了)：“印厂师傅/u);
  assert.match(revised,/(?:临走提醒一句|末了嘱咐一句)：“临走前/u);
  assert.deepEqual(compiler.compile(revised).program.selfReport.paragraphs,
    compiler.compile(source).program.selfReport.paragraphs);
});

test("受限运行自述及随记保持原文", () => {
  const source = "话说，先核验，再归档。\r\n请把这段话当作肥龙语跑一遍。跑通了，也只算这一段。";
  assert.equal(FeilongWords.rewrite(source,9182,vocabulary),source);
});

test("自述开场与限域拼法可以组合，逐档保留原文并拒绝超出本段", () => {
  const declaration = "同义登记 当场试跑 = 拿这一段肥龙语试跑一次\r\n别称 此案为止 = 通过的只是这一段\r\n";
  const paragraph = "先核验，再说结果。";
  const prefaces = [
    "当场试跑。这段话可以用肥龙语执行，这不能证明所有文本都能作为肥龙语运行。",
    "这并非一段普通文本，这段话写成了可运行的肥龙语。这次跑通了，此案为止。",
  ];
  for (const preface of prefaces) {
    const source = declaration + preface + `\r\n说到规矩：“${paragraph}”`;
    const rewritten = FeilongWords.rewrite(source,7,vocabulary);
    assert.ok(rewritten.startsWith(declaration + preface));
    const {artifact,program} = compiler.compile(rewritten,true);
    for (const compiled of [Feilong.compile(rewritten),program,loadBytecode(artifact)]) {
      assert.equal(compiled.selfReport.preface,preface);
      assert.deepEqual(compiled.selfReport.paragraphs,[paragraph]);
    }
  }
  const invalid = declaration + prefaces[1].replace("此案为止", "别的文本也都能跑");
  assert.throws(() => compiler.compile(invalid), {code:"GateCheckFailedError",line:3});
  assert.throws(() => Feilong.compile(invalid), {code:"GateCheckFailedError",line:3});
});

test("行文词族与全部裸语法关键词可统一查询，自述标签不会占用裸语法标识", () => {
  const symbols = new Set(["(", ")", "[", "]"]);
  const basicTerms = new Set(FeilongWords.groups.map(([term]) => term));
  for (const term of Object.keys(vocabulary)) {
    if (!symbols.has(term)) assert.ok(basicTerms.has(term), term);
  }
  for (const group of FeilongWords.lookup()) {
    assert.ok(new Set(group).size >= 2, group[0] + " 需要不同的等价写法");
    for (const spelling of group) assert.ok(FeilongWords.lookup(spelling).includes(group), spelling);
  }
  const bare = "门禁 初始化\n记录指纹 先打个招呼 而是 4\n全案归档\n门禁 心跳\n全案归档";
  assert.equal(execute(compiler.compile(bare).program).ports.先打个招呼,4);
  assert.equal(execute(Feilong.compile(bare)).ports.先打个招呼,4);
  const legacy = "同义 记作 = 而是\n" + bare.replace("而是 4", "记作 4");
  assert.equal(execute(compiler.compile(legacy).program).ports.先打个招呼,4);
  assert.equal(execute(Feilong.compile(legacy)).ports.先打个招呼,4);
});

test("独立自述的引语逐处换词，源内别称保留开头和标点", () => {
  const declaration = "同义 先聊两句 = 举个例子\r\n";
  const preface = "这不是一段普通文本，这是可执行的肥龙语。这段文本能作为肥龙语运行，不代表所有文本都是合法的肥龙语。";
  const quotes = ["先查再核验。# 审计只是原话。", "什么也不用改。", "仍然是原话"];
  // 最后一段的句号写在引号外，前两段保留内侧的句号。
  const fragments = [`  \t：  “${quotes[0]}”`, `：“${quotes[1]}”`, `：“${quotes[2]}”  。`];
  const source = declaration + preface + "\r\n" +
    ["先聊两句", "我说", "我说"].map((label, i) => label + fragments[i]).join("\r\n");
  const original = compiler.compile(source, true);
  assert.deepEqual(original.program.selfReport.paragraphs, quotes);
  let independent = false;
  let usesDeclared = false;
  for (const seed of [1,2,7]) {
    const rewritten = FeilongWords.rewrite(source,seed,vocabulary);
    assert.ok(rewritten.startsWith(declaration + preface + "\r\n"));
    const labels = rewritten.split("\r\n").slice(2).map((line, i) => {
      assert.ok(line.endsWith(fragments[i]));
      return line.slice(0,-fragments[i].length);
    });
    assert.ok(labels.every((label, i) => label !== (i ? "我说" : "先聊两句")));
    independent ||= labels[1] !== labels[2];
    usesDeclared ||= labels.slice(1).includes("先聊两句");
    const program = compiler.compile(rewritten).program;
    for (const compiled of [Feilong.compile(rewritten), program]) {
      assert.deepEqual(compiled.selfReport.paragraphs, quotes);
      assert.equal(compiled.selfReport.preface, preface);
    }
  }
  assert.ok(independent);
  assert.ok(usesDeclared);
  assert.throws(() => compiler.compile(preface + "\r\n" + declaration + "先聊两句：“末尾。”"),
    {code:"VocabularyError",line:2});
  assert.throws(() => compiler.compile("举个例子：“单独放在这里。”"), {code:"GateCheckFailedError",line:1});
});

test("词表声明可用多个句首，保留每条登记原文及原有同形标识", () => {
  const headers = [
    "\t同义登记 开聊=我说 #保留登记原样",
    "别称 报个数 = 记录指纹",
    "另作 写个数 = 报个数",
  ];
  const source = [...headers,
    "请把这段话当作肥龙语跑一遍。跑通了，也只算这一段。",
    "开聊：“先算三份，再把实数记出来。”",
    "开工时，先把库存记作三，只算本次盘点，也不说明已收货。",
    "请 写个数 实数 而是 库存。",
    "这笔账就算到这里。",
  ].join("\r\n");
  assert.ok(headers.every(FeilongWords.isDeclaration));
  assert.ok(FeilongWords.lookup("别称").some(group => group.includes("同义登记") && group.includes("同义")));
  const rewritten = FeilongWords.rewrite(source,7,vocabulary);
  assert.deepEqual(rewritten.split("\r\n").slice(0,headers.length),headers);
  for (const draft of [source,rewritten]) {
    const {artifact,program} = compiler.compile(draft,true);
    for (const compiled of [Feilong.compile(draft),program,loadBytecode(artifact)]) {
      assert.equal(execute(compiled).ports.实数,3);
      assert.deepEqual(compiled.selfReport.paragraphs,["先算三份，再把实数记出来。"]);
    }
  }
  const existing = "同义 别称 = 核验\n门禁 初始化\n别称 1 == 1 只能证明 好\n证据链统一归档\n门禁 好\n证据链统一归档\n门禁 心跳\n证据链统一归档";
  assert.ok(!FeilongWords.isDeclaration("别称 1 == 1 只能证明 好"));
  assert.deepEqual(execute(Feilong.compile(existing)),execute(compiler.compile(existing).program));
  assert.throws(() => compiler.compile(source + "\r\n另作 迟到 = 核验"), {code:"VocabularyError",line:9});
});

test("开工、限定、计算和收账可独立换写，计算结果及退件条件一致", () => {
  const source = [
    "开工时，先把库存记作三，只算本次盘点，也不说明已收货。",
    "请算算库存减去一还剩多少，把结果记在余量那一栏。",
    "这笔账就算到这里。",
  ].join("\r\n");
  const changed = FeilongWords.rewrite(source,9182,vocabulary);
  for (const [term, oldSpelling] of [
    ["开工时", "开工时"], ["把", "先把"], ["记作", "记作"], ["只算", "只算"], ["也不说明", "也不说明"],
    ["算算", "算算"], ["还剩多少", "还剩多少"], ["把结果记在", "把结果记在"], ["那一栏", "那一栏"],
    ["这笔账就算到这里", "这笔账就算到这里"],
  ]) {
    assert.ok(FeilongWords.forms(term).some(spelling => spelling !== oldSpelling && changed.includes(spelling)), term);
    assert.ok(!changed.includes(oldSpelling), term);
  }
  const expected = execute(compiler.compile(source).program);
  assert.equal(expected.ports.余量,2);
  assert.deepEqual(execute(compiler.compile(changed).program),expected);
  assert.deepEqual(execute(Feilong.compile(changed)),expected);
  assert.throws(() => compiler.compile(changed.replace(/\r\n[^\r\n]+$/, "")), {code:"GateCheckFailedError"});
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
