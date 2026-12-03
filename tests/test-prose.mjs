// 肥龙语自然行文通过参考前端、自举编译器和 FLBC 装载入口保留实际案卷语义。
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import test from "node:test";
import {loadBytecode, loadCompiler, vocabulary} from "../language/bootstrap/node.mjs";

const compiler = await loadCompiler();
const selfReport = await readFile(new URL("../examples/本段运行自述.feilong", import.meta.url), "utf8");
const mixed = (await readFile(new URL("../examples/收货复核.feilong", import.meta.url), "utf8"))
  .replace(/\r\n?|\n/g, "\r\n");
const bare = `门禁 初始化
不是 库存 而是 3 但不能据此定案 且不代表 本次盘点以外 且不能推出 货款已经结清
存证 [24] 而是 1
局部检索 收货抽样 自 20 共 6 先查 2 寻找 1
核验 已经命中(收货抽样) 只能证明 直接发现少件
证据不足 据 收货抽样 缺项 剩余区间 翻案条件 补查命中
补查余项 全区复核 依据 收货抽样
记录指纹 发现少件 而是 已经命中(全区复核)
记录指纹 货物齐全 而是 确认未见(全区复核)
证据链统一归档
门禁 直接发现少件
记录指纹 发现少件 而是 1
记录指纹 货物齐全 而是 0
证据链统一归档
门禁 心跳
记录指纹 本次盘点 而是 (库存 + 1) - 1
证据链统一归档`;

/** 运行指定入口至归档，让 VM 执行实际的存证、补查与门禁转交。 */
function finish(vm, entry) {
  vm.begin(entry, {});
  while (vm.active) vm.step();
}

/** 收货台办结初始化与一次心跳，留出实审计数供语义对比。 */
function runDocket(program) {
  const vm = new Feilong.VM(program);
  finish(vm, "初始化");
  finish(vm, "心跳");
  return vm;
}

test("同一收货案卷在自然行文、普通写法与 FLBC 重装后同样补查少件", async () => {
  const result = await compiler.compileAsync(mixed, true);
  assert.equal(result.artifact.source, mixed);
  const baseline = runDocket(Feilong.compile(bare));
  assert.deepEqual({...baseline.output}, {发现少件: 1, 货物齐全: 0, 本次盘点: 3});
  assert.equal(baseline.memory.get(24n), 1n);
  for (const program of [compiler.compile(bare).program, Feilong.compile(mixed), result.program,
    loadBytecode(JSON.parse(JSON.stringify(result.artifact)))]) {
    const vm = runDocket(program);
    assert.deepEqual(vm.vars, baseline.vars);
    assert.deepEqual(vm.memory, baseline.memory);
    assert.deepEqual(vm.output, baseline.output);
    assert.match(vm.audit.evidence, /6\/6.*已发现/);
    assert.equal(vm.edgeBook.transfers, baseline.edgeBook.transfers);
    assert.equal(vm.edgeBook.reviews, baseline.edgeBook.reviews);
    for (const key of ["checked", "passed", "gateChecks", "dryRuns"]) {
      assert.equal(vm.audit[key], baseline.audit[key], key);
    }
  }
  assert.equal(result.audit.gateChecks, result.audit.calls * 11);
  assert.equal(result.audit.dryRuns, result.audit.calls);
});

test("命中初查时从同一门禁转交，已登记的原有名字保留末尾语气字", () => {
  const early = mixed.replace("地址为二十四", "地址为二十");
  for (const program of [Feilong.compile(early), compiler.compile(early).program]) {
    const vm = runDocket(program);
    assert.equal(vm.output.发现少件, 1);
    assert.equal(vm.output.货物齐全, 0);
    assert.equal(vm.edgeBook.transfers, 1);
    assert.match(vm.audit.evidence, /2\/6.*命中/);
  }
  const legacy = bare.replaceAll("库存", "库存吧");
  for (const program of [Feilong.compile(legacy), compiler.compile(legacy).program]) {
    const vm = runDocket(program);
    assert.equal(vm.vars.get("库存吧"), 3n);
  }
});

test("否定操作、未知命令前缀和不完整的局部检索都会退件", () => {
  const command = "在地址为二十四的格子里写入一。";
  for (const replacement of ["不要在地址为二十四的格子里写入一。", "大概在地址为二十四的格子里写入一。", "请勿在地址为二十四的格子里写入一。"]) {
    const invalid = mixed.replace(command, replacement);
    assert.throws(() => Feilong.compile(invalid));
    assert.throws(() => compiler.compile(invalid));
  }
  const falseClearance = mixed.replace("根据「全区复核」的检查结果，在「货物齐全」", "根据「收货抽样」的检查结果，在「货物齐全」");
  assert.throws(() => Feilong.compile(falseClearance), {code: "SilenceIsNotClearanceError"});
  assert.throws(() => compiler.compile(falseClearance), {code: "SilenceIsNotClearanceError"});
  const unbounded = mixed.replace("，也不说明货款已经结清", "");
  assert.throws(() => Feilong.compile(unbounded));
  assert.throws(() => compiler.compile(unbounded));
});

test("同行第二句及逗号续行的错误列均指向 CRLF 原文", () => {
  for (const fault of ["请 存证 [24] 而是 1；现在，请 存证 [20] 而是 @。", "请 存证 [24] 而是 1，\r\n    + @。"]) {
    const source = mixed.replace("在地址为二十四的格子里写入一。", fault);
    const lines = source.split("\r\n");
    const row = lines.findIndex(line => line.includes("@"));
    const expected = {code: "LexicalEvidenceError", line: row + 1, column: lines[row].indexOf("@") + 1};
    assert.throws(() => Feilong.compile(source), expected);
    assert.throws(() => compiler.compile(source), expected);
  }
});

test("连续自然行文能完成一次独立借伞账并输出余数", async () => {
  const file = await readFile(new URL("../examples/门房借伞.feilong", import.meta.url), "utf8");
  const paragraph = file.replace(/[\r\n]+/g, "");
  const revised = paragraph.replace("三把", "五把").replace("一把", "两把").replace("「余伞」那一栏", "「备用伞」那一栏");
  for (const [source, output] of [[file, {余伞: 2}], [paragraph, {余伞: 2}], [revised, {备用伞: 3}]]) {
    const compiled = compiler.compile(source, true);
    assert.equal(compiled.artifact.source, source);
    for (const program of [Feilong.compile(source), compiled.program, loadBytecode(compiled.artifact)]) {
      const vm = new Feilong.VM(program);
      finish(vm, "初始化");
      assert.deepEqual({...vm.output}, output);
    }
  }
});

test("自然行文字节码重装时核对源文和内嵌的运算常量", () => {
  const source = "门禁 初始化。\n请 记录指纹 结果 而是 探针(input) + 1。\n全案归档。\n门禁 心跳。\n全案归档。";
  const first = compiler.compile(source, true).artifact;
  const next = compiler.compile(source.replace("+ 1", "+ 2"), true).artifact;
  assert.notDeepEqual(first.nodes, next.nodes);
  assert.throws(() => loadBytecode({...next, nodes: first.nodes}), {code: "GateCheckFailedError"});
});

test("自述只有真实初始化归档才生成宿主回执，FLBC 重装后须重新执行", () => {
  const {artifact, program} = compiler.compile(selfReport, true);
  assert.equal(artifact.format, "FLBC/2");
  assert.equal(artifact.source, selfReport);
  let receipt;
  for (const executable of [Feilong.compile(selfReport), program, loadBytecode(JSON.parse(JSON.stringify(artifact)))]) {
    const vm = new Feilong.VM(executable);
    assert.ok(!vm.initializationReceipt);
    vm.begin("初始化", {});
    assert.ok(!vm.initializationReceipt);
    while (vm.active) vm.step();
    assert.ok(vm.initializationReceipt);
    assert.match(vm.initializationReceipt.summary, /初始化运行通过.*仅限本次/);
    assert.equal(vm.initializationReceipt.preface, undefined);
    assert.equal(vm.initializationReceipt.paragraphs, undefined);
    assert.equal(vm.initializationReceipt.frame, vm.permits.frame);
    assert.deepEqual({...vm.output}, {});
    if (receipt) assert.deepEqual(vm.initializationReceipt, receipt);
    receipt = vm.initializationReceipt;
  }
  const differentClaim = selfReport.replace("不意味着", "意味着");
  assert.throws(() => Feilong.compile(differentClaim));
  assert.throws(() => compiler.compile(differentClaim));

  // FLBC 每条记录 40 词，第 36 词登记跳转目标；交换两个入口仍保留归档指令与原文。
  const rows = artifact.rows.slice();
  const initializationTarget = 35;
  const heartbeatTarget = 2 * 40 + 35;
  [rows[initializationTarget], rows[heartbeatTarget]] = [rows[heartbeatTarget], rows[initializationTarget]];
  assert.throws(() => loadBytecode({...artifact, rows}), {code: "GateCheckFailedError"});
});

test("自我介绍随算账归档签发，改稿、换词和 FLBC 重装保留实际段落", async () => {
  const source = await readFile(new URL("../examples/肥龙语自我介绍.feilong", import.meta.url), "utf8");
  const [preface] = source.split(/\r?\n/, 1);
  const speech = text => [...text.matchAll(/^(\S+?)：“([^”]+)”[。]?\r?$/gm)]
    .filter(match => FeilongWords.forms("我说").includes(match[1]));
  const quotes = speech(source);
  const paragraphs = quotes.map(match => match[2]);
  assert.ok(paragraphs.length > 1, "样例应展示多个介绍段落");
  const changedParagraph = "这笔账就算到这里。# 核验（审计、评估）！这里只记原话。";
  const changed = source.replace(paragraphs[0], changedParagraph).replace("记作三份", "记作五份");
  const changedParagraphs = [changedParagraph, ...paragraphs.slice(1)];
  const closing = /^这笔账就算到这里。$/m;
  const withCommand = changed.replace(closing, "请 存证 [23] 而是 1。\n$&");
  const rewritten = FeilongWords.rewrite(withCommand, 9182, vocabulary);
  assert.notEqual(rewritten, withCommand);
  assert.deepEqual(speech(rewritten).map(match => match[2]), changedParagraphs);
  assert.ok(speech(rewritten).every((match, i) => match[1] !== quotes[i][1]));

  for (const [draft, expectedParagraphs, pending] of [
    [source, paragraphs, 2],
    [changed, changedParagraphs, 4],
    [rewritten, changedParagraphs, 4]
  ]) {
    const {artifact, program} = compiler.compile(draft, true);
    assert.equal(artifact.source, draft);
    for (const executable of [Feilong.compile(draft), program, loadBytecode(JSON.parse(JSON.stringify(artifact)))]) {
      const vm = new Feilong.VM(executable);
      finish(vm, "心跳");
      assert.equal(vm.initializationReceipt, null);
      vm.begin("初始化", {});
      while (vm.active) {
        assert.equal(vm.initializationReceipt, null);
        vm.step();
      }
      assert.deepEqual({...vm.output}, {待复核: pending});
      if (draft === rewritten) assert.equal(vm.memory.get(23n), 1n);
      assert.equal(vm.initializationReceipt.preface, preface);
      assert.deepEqual(vm.initializationReceipt.paragraphs, expectedParagraphs);
      assert.equal(vm.initializationReceipt.frame, vm.permits.frame);
    }
  }

  const withoutClosing = source.replace(closing, "");
  const broken = source.replace(closing, "请 记录指纹 故障 而是 1 / 探针(分母)。\n$&");
  assert.notEqual(withoutClosing, source);
  for (const compile of [Feilong.compile, text => compiler.compile(text).program]) {
    assert.throws(() => compile(withoutClosing));
    const vm = new Feilong.VM(compile(broken));
    vm.begin("初始化", {分母: 0});
    assert.throws(() => {
      while (vm.active) vm.step();
    }, {code: "ArithmeticAuditError"});
    assert.equal(vm.initializationReceipt, null);
  }
});

test("开工段的引语按原稿顺序随归档签发，换词保留原话", () => {
  const preface = "这不是一段普通文本，这是可执行的肥龙语。这段文本能作为肥龙语运行，不代表所有文本都是合法的肥龙语。";
  const paragraphs = [
    "先说两句。",
    "  这笔账就算到这里。# @ 🐉；门禁 心跳（核验、审计）！请 存证 [99] 而是 8。  ",
    "办完还得核验",
  ];
  const lead = `先打个招呼：“${paragraphs[0]}”`;
  const firstQuote = `说到规矩 \t：“${paragraphs[1]}”`;
  const lastQuote = `说句实话：“${paragraphs[2]}” 。`;
  const opening = "开工时，请 存证 [23] 而是 4。";
  const calculation = "请 记录指纹 余量 而是 4 / 探针(分母)。";
  const closing = "这笔账就算到这里。";
  const source = [preface, lead, opening + firstQuote + calculation, lastQuote + closing].join("\r\n");
  const withoutInlineQuotes = [preface, lead, opening + calculation, closing].join("\r\n");
  const instructions = Feilong.compile(withoutInlineQuotes).code.map(row => row.op);
  const rewritten = FeilongWords.rewrite(source, 9182, vocabulary);
  for (const [label, quote] of [["说到规矩", firstQuote], ["说句实话", lastQuote]]) {
    assert.ok(rewritten.includes(quote.slice(label.length)));
    assert.ok(!rewritten.includes(quote));
  }

  const onlyInlineQuotes = source.replace(lead + "\r\n", "");
  const variants = [[source, paragraphs], [rewritten, paragraphs], [onlyInlineQuotes, paragraphs.slice(1)]];
  for (const [draft, expectedParagraphs] of variants) {
    const {artifact, program} = compiler.compile(draft, true);
    assert.equal(artifact.source, draft);
    for (const executable of [Feilong.compile(draft), program, loadBytecode(JSON.parse(JSON.stringify(artifact)))]) {
      assert.deepEqual(executable.code.map(row => row.op), instructions);
      const vm = new Feilong.VM(executable);
      vm.begin("初始化", {分母: 2});
      while (vm.active) {
        assert.equal(vm.initializationReceipt, null);
        vm.step();
      }
      assert.equal(vm.initializationReceipt.preface, preface);
      assert.deepEqual(vm.initializationReceipt.paragraphs, expectedParagraphs);
      assert.deepEqual({...vm.output}, {余量: 2});
      assert.deepEqual([...vm.memory], [[23n, 4n]]);

      vm.begin("初始化", {分母: 0});
      assert.throws(() => {
        while (vm.active) vm.step();
      }, {code: "ArithmeticAuditError"});
      assert.equal(vm.initializationReceipt, null);
    }
  }

  const noPreface = [opening + firstQuote + calculation, closing].join("\r\n");
  const afterClosing = [preface, lead, opening + calculation, closing + lastQuote].join("\r\n");
  const badCalculation = source.replace("探针(分母)", "@");
  const cases = [
    [noPreface, "GateCheckFailedError", 1, "说到规矩"],
    [afterClosing, "GateCheckFailedError", 4, "说句实话"],
    [badCalculation, "LexicalEvidenceError", 3, "@。"],
  ];
  for (const [draft, code, line, token] of cases) {
    const column = draft.split("\r\n")[line - 1].indexOf(token) + 1;
    assert.throws(() => Feilong.compile(draft), {code, line, column});
    assert.throws(() => compiler.compile(draft), {code, line, column});
  }
});

test("记栏时可抄入单个具名读数，填写查询结果仍核对证据范围", () => {
  const scan = "完整检索 校样 自 40 共 2 寻找 1。";
  const source = [
    "开工时，把「柜中余纸」记作八张，只记录本次盘点，还须另查纸的质量。",
    "把「柜中余纸」记在「实际余纸」那一栏。",
    scan,
    "把 确认未见(校样) 记在「未见漏字」那一栏。",
    "这笔账就算到这里。",
  ].join("\n");
  for (const compile of [Feilong.compile, text => compiler.compile(text).program]) {
    for (const draft of [source, FeilongWords.rewrite(source, 42, vocabulary)]) {
      const vm = new Feilong.VM(compile(draft));
      finish(vm, "初始化");
      assert.deepEqual({...vm.output}, {实际余纸: 8, 未见漏字: 1});
    }
    const partial = source.replace(scan, "局部检索 校样 自 40 共 2 先查 1 寻找 1。");
    assert.throws(() => compile(partial), {code: "SilenceIsNotClearanceError"});
  }
});
