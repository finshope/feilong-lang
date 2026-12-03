// 肥龙语自举端到端验收。参考编译器只提供对照结果和初代种子，游戏回放装入实写出的字节码。
import assert from "node:assert/strict";
import test from "node:test";
import {readFile, readdir} from "node:fs/promises";
import checkSnakeProgram from "./test-snake.js";
import {loadCompiler, loadBytecode, rebuild, compilerSource, joinCompilerUnits, vocabulary, grammar} from "../language/bootstrap/node.mjs";

const compiler = await loadCompiler();
const archive = "证据链统一归档";
const armor = " 但不能据此定案 且不代表 永久有效 且不必然导致 无条件通行";

/** 以真实的八份部门源码检验跨文件合并；每份保留原行及其顺序。 */
async function departmentSources() {
  const files = ["driver", "lex", "statements", "expr", "semantic", "optimize", "link", "emit"];
  return Promise.all(files.map(name =>
    readFile(new URL("../language/bootstrap/" + name + ".feilong", import.meta.url), "utf8")));
}

/** 将一段待测程序装入初始化入口，允许选择 CRLF、CR 和 LF。 */
function initial(statements, eol = "\n") {
  return ["门禁 初始化", ...statements, archive, "门禁 心跳", archive].join(eol);
}

/** 执行真实 VM 入口直至归档；返回整机以检查端口、审计与回滚。 */
function run(program, entry = "初始化", inputs = {}) {
  const machine = new Feilong.VM(program, () => .25);
  machine.begin(entry, inputs);
  while (machine.active) machine.step();
  return machine;
}

test("种子独立重建达到 Stage1/Stage2 固定点，本地生成的种子再次编译自身产生相同的镜像", async () => {
  const build = await rebuild();
  const source = await compilerSource();
  assert.equal(build.source, source);
  assert.deepEqual(FeilongKernel.image(compiler.compile(source).program), build.image);
  assert.deepEqual(FeilongKernel.image(build.compiler.compile(source).program), build.image);
});

test("八份中文原稿各有篇名，正文逐行参与编译，单值条件具备谓语", async () => {
  const source = await compilerSource();
  const lines = source.split("\n");
  const prose = FeilongProse.read(source, vocabulary);
  const proseText = source.replace(/^.*预演的英文保留字写作.*$/mu, line => line.replace(/「(?:dry-run|dry|run)」/gu, ""));
  assert.doesNotMatch(proseText, /[A-Za-z#：:〈〉()（）]|^[ \t]+\S/mu);
  assert.equal(lines.filter(line => line === FeilongProse.countAgreement.shared).length, 1);
  assert.ok(!lines.includes(FeilongProse.countAgreement.local));
  assert.equal(prose.titles.length, 8);
  assert.equal(new Set(prose.titles.map(heading => heading.text)).size, 8);
  const titleLines = new Set(prose.titles.map(heading => heading.line));
  const executableLines = new Set();
  for (const [index, logical] of prose.text.split("\n").entries()) {
    if (!logical.startsWith("#")) executableLines.add(prose.point(index + 1, 1).line);
  }
  const definitions = [...FeilongWords.forms("下文所说的"), ...FeilongWords.forms("要证明"), "这里说的", "所谓", "要算出"];
  const notes = FeilongWords.forms("旁白");
  const names = new Set();
  for (const [index, text] of lines.entries()) {
    const sentence = text.trim();
    if (!sentence) continue;
    if (titleLines.has(index + 1)) {
      assert.match(sentence, /^《[^《》]+》$/u);
      continue;
    }
    assert.ok(sentence.endsWith("。"), "部门原稿缺句号：" + sentence);
    if (notes.some(note => sentence.startsWith(note + "："))) continue;
    const ledger = /^账本的第([0-9]+)格是「([^」]+)」栏。$/u.exec(sentence);
    if (ledger) {
      assert.ok(prose.text.includes(`[ ${ledger[1]} ]`), "账栏没有对应到数字格址：" + sentence);
      assert.ok(!prose.text.includes("「" + ledger[2] + "」栏"), "账栏没有归约：" + sentence);
      continue;
    }
    if (sentence === FeilongProse.countAgreement.shared) {
      assert.ok(prose.text.includes("且不代表 本次计算以后 且不能推出 本段以外的用途"));
      continue;
    }
    const checklist = /^本部门交件(?:前要过十一道关，依次是|前依次经过)([^，]+)，/u.exec(sentence);
    if (checklist) {
      const actions = checklist[1].replace(/这十一关$/u, "").split("、");
      assert.equal(actions.length, 11);
      assert.ok(prose.text.includes("审计围栏\n" + actions.join("\n")));
      continue;
    }
    if (definitions.some(head => sentence.startsWith(head + "「"))) {
      names.add(sentence.match(/「([^」]+)」/u)[1]);
      continue;
    }
    assert.ok(executableLines.has(index + 1), "这句没有归约到可执行语句：" + sentence);
  }
  for (const row of compiler.compile(source).program.code) {
    if (row.op !== "核验" || !["var", "load"].includes(row.expr.op)) continue;
    const clause = lines[row.line - 1].split("，", 1)[0];
    const named = clause.match(/「([^」]+)」$/u);
    const explicit = FeilongWords.forms("不为零").some(predicate => clause.endsWith(predicate));
    assert.ok(explicit || (named && names.has(named[1])), "条件只写了名称或地址：" + clause);
  }
});

test("整部编译器换一种说法后仍能两代自举，编出的蛇字节码相同", async () => {
  const original = await compilerSource();
  const rewritten = FeilongWords.rewrite(original, 812447, vocabulary);
  assert.notEqual(rewritten, original);
  const first = compiler.compile(rewritten, true);
  const rewrittenCompiler = FeilongSelf.create(FeilongKernel.prepare(first.program), vocabulary, grammar);
  const second = rewrittenCompiler.compile(rewritten, true);
  assert.deepEqual(second.artifact, first.artifact);
  assert.deepEqual(FeilongKernel.image(second.program), FeilongKernel.image(first.program));

  const snake = await readFile(new URL("../projects/snake/snake.feilong", import.meta.url), "utf8");
  const before = compiler.compile(snake, true);
  const after = rewrittenCompiler.compile(snake, true);
  assert.deepEqual(after.artifact, before.artifact);
  assert.deepEqual(after.audit, before.audit);
});

test("关闭阶段零编译入口后，本地种子仍能编译并重新装载可运行的产物", async t => {
  t.mock.method(Feilong, "compile", () => assert.fail("正常编译路径调用了参考前端"));
  const released = await loadCompiler();
  const result = released.compile(initial(["记录指纹 已运行 而是 7 * 6"]), true);
  assert.equal(run(await loadBytecode(result.artifact)).output.已运行, 42);
});

test("物理编译源段不可并域，实际编译按物理行、表达式与收尾独立核销调用", async () => {
  const parts = await departmentSources();
  const stripped = parts.slice();
  stripped[0] = "随记：只剩入口。\n从「初始化」接着办。\n本段办结。";
  assert.throws(() => joinCompilerUnits(stripped), /独占/);
  const renamed = parts.slice();
  renamed[3] = parts[2];
  assert.throws(() => joinCompilerUnits(renamed), /expr.feilong/);

  const sample = initial(["记录指纹 答案 而是 6 * 7"]);
  const {audit, program} = compiler.compile(sample);
  const lines = sample.split("\n").length;
  assert.deepEqual(audit.byDomain, {"词法扫描":lines, "语句解析":lines, "表达式解析":1, "语义核验":2,"代码优化":1, "标签链接":1,"后端编码":1});
  assert.equal(audit.calls, lines * 2 + 6);
  assert.equal(audit.gateChecks, audit.calls * 11);
  assert.equal(audit.dryRuns, audit.calls);
  assert.ok(audit.transfers >= audit.localReviews && audit.localReviews > 0);
  assert.equal(run(program).output.答案, 42);
});

test("部门原件共用文件头别称，仍须各自独占一个实际域", async () => {
  const parts = await departmentSources();
  parts[0] = "随记：先说明称呼。\n别称 轮值科室 = 本部门负责\n" + parts[0];
  const domainIntro = /^.*这部分工作由「表达式解析」负责。$/mu;
  assert.match(parts[3], domainIntro);
  parts[3] = "另作 经手单位 = 轮值科室\n" + parts[3].replace(domainIntro, "经手单位「表达式解析」。");
  const source = joinCompilerUnits(parts);
  assert.ok(source.startsWith("别称 轮值科室 = 本部门负责\n另作 经手单位 = 轮值科室\n"));
  assert.equal(compiler.compile(source).program.code[0].domain, "编译调度");
  const late = parts.slice();
  late[0] += "\n另作 后补称呼 = 轮值科室";
  assert.throws(() => joinCompilerUnits(late), /同义声明.*之前/);
  parts[0] += "\n经手单位「别的部门」。";
  assert.throws(() => joinCompilerUnits(parts), /driver\.feilong.*独占/);
});

test("默认单域状态机没有业务调用也须签发局部转交，每次回跳照常核票", () => {
  const sample = initial([
    "不是 件数 而是 0" + armor, "证据链转交 条件核对", "门禁 增加一件",
    "不是 件数 而是 件数 + 1" + armor, "门禁 条件核对", "核验 件数 < 4 只能证明 增加一件"
  ]);
  const {program} = compiler.compile(sample);
  const machine = run(program);
  assert.equal(machine.edgeBook.reviews, 2);
  assert.equal(machine.edgeBook.transfers, 5);
  assert.equal(machine.vars.get("件数"), 4n);
  const branch = program.code.find(row => row.op === "核验");
  branch.target = program.labels.get("心跳");
  assert.throws(() => run(program), {code:"GateFlowError"});
});

test("自举产物经过 JSON 保存与装载后，在游戏 VM 中完成 599 拍满盘与边界回放", async () => {
  const source = await readFile(new URL("../projects/snake/snake.feilong", import.meta.url), "utf8");
  const {program, steps, artifact} = compiler.compile(source, true);
  assert.ok(steps > program.code.length);
  const loaded = await loadBytecode(JSON.parse(JSON.stringify(artifact)));
  assert.deepEqual(Array.from(loaded.labels), Array.from(program.labels));
  checkSnakeProgram(loaded);
});

test("256 位以内的字面量在装载后保留每一位；超额常量从编译入口退件", async () => {
  const high = 1n << 255n;
  const maximum = (1n << 256n) - 1n;
  const value = initial([
    "存证 [0] 而是 " + maximum,
    "存证 [1] 而是 " + high,
    "存证 [2] 而是 -" + maximum,
    "存证 [3] 而是 " + "0".repeat(77) + "1",
    "存证 [4] 而是 [" + maximum + "]"
  ], "\r\n");
  const saved = compiler.compile(value, true).artifact;
  const actual = run(await loadBytecode(JSON.parse(JSON.stringify(saved))));
  assert.deepEqual(actual.memory, run(Feilong.compile(value)).memory);
  assert.equal(actual.memory.get(0n), maximum);
  assert.equal(actual.memory.get(1n), high);
  assert.equal(actual.memory.get(2n), -maximum);
  assert.equal(actual.memory.get(3n), 1n);
  for (const number of [String(1n << 256n), "9".repeat(78), "0".repeat(79)]) {
    assert.throws(() => compiler.compile(initial(["存证 [0] 而是 " + number])), {code: "QuotaError"});
  }
});

test("引导与自举入口对 Unicode、括号、前缀操作、优先级、行列、显存和费用给出相同结果", () => {
  const source = initial([
    "\t# 空白和注释不形成指令，中文字符按 UTF-16 定位",
    "   不是 甲 而是 -11 / 4" + armor, "存证 [3] 而是 -甲 + 5 * 2",
    "存证 [2] 而是 3", "记录指纹 结论 而是 并非 !([[2]] >= 10 && 甲 % 2 不等于 0) || (9 < 1)",
    "记录指纹 随机证据 而是 灰度(20) + 探针(command)", "核验 甲 等同于 -2 只能证明 后文",
    "存证 [1] 而是 0", "门禁 后文", "存证 [4] 而是 8 - 3 - 1"
  ], "\r");
  const host = Feilong.compile(source);
  const guest = compiler.compile(source).program;
  const coordinates = program => program.code.map(row => [row.op, row.line, row.column, row.cost, row.target]);
  assert.deepEqual(coordinates(guest), coordinates(host));
  const a = run(guest, "初始化", {command: 3});
  const b = run(host, "初始化", {command: 3});
  assert.deepEqual(a.memory, b.memory);
  assert.deepEqual(a.vars, b.vars);
  assert.deepEqual(a.output, b.output);
  assert.deepEqual(a.audit, b.audit);
  assert.equal(a.steps, b.steps);
  assert.equal(a.work, b.work);
});

test("编译期同类退件覆盖词法和结构、门禁跳转、声明外推、调用围栏与证据类型", () => {
  const cases = [
    [initial(["存证 [0] 而是 @"]), "LexicalEvidenceError"],
    ...["=", "&", "|"].map(symbol => [initial(["存证 [0] 而是 1 " + symbol + " 2"]), "LexicalEvidenceError"]),
    [initial(["存证 [0] 而是 1 +"]), "GateCheckFailedError"],
    [initial(["门禁 初始化"]), "GateCheckFailedError"],
    [initial(["核验 1 只能证明 未登记"]), "GateCheckFailedError"],
    [initial(["不是 x 而是 1 但不能据此定案"]), "ExtrapolationPanic"],
    [initial(["记录指纹 x 而是 永久有效", "不是 y 而是 1" + armor]), "ExtrapolationPanic"],
    [initial(["先灰度再放量 初始化"]), "GateCheckFailedError"],
    [initial(["审计围栏", "核验", "检查"]), "GateCheckFailedError"],
    [initial(["局部检索 单据 自 0 共 5 先查 2 寻找 1", "记录指纹 yes 而是 确认未见(单据)"]), "SilenceIsNotClearanceError"],
    [initial(["证据不足 据 空卷 缺项 剩余区间 翻案条件 补查命中"]), "UnsubstantiatedUncertaintyError"],
    [initial(["备份与恢复演练", "证据链转交 初始化", "发现异常立即回滚并统一归档"]), "GateCheckFailedError"],
    [initial(["存证 [0] 而是 " + "0+".repeat(52) + "1"]), "QuotaError"]
  ];
  for (const [source, code] of cases) {
    assert.throws(() => Feilong.compile(source), {code});
    assert.throws(() => compiler.compile(source), error => {
      assert.equal(error.code, code, source);
      assert.ok(error.line >= 1 && error.column >= 1);
      return true;
    });
  }
});

test("全部随附示例在两个编译入口具有一致的文书行为和审计结果", async () => {
  const folder = new URL("../examples/", import.meta.url);
  for (const name of (await readdir(folder)).filter(file => file.endsWith(".feilong"))) {
    const source = await readFile(new URL(name, folder), "utf8");
    if (name.startsWith("退件")) {
      assert.throws(() => compiler.compile(source), {code: "SilenceIsNotClearanceError"});
      continue;
    }
    const host = run(Feilong.compile(source));
    const guest = run(compiler.compile(source).program);
    assert.deepEqual(guest.output, host.output, name);
    assert.deepEqual(guest.audit, host.audit, name);
    assert.equal(guest.steps, host.steps, name);
    assert.equal(guest.work, host.work, name);
  }
});
