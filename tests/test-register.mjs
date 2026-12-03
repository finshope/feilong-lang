// 自然行文中的控制边、写入和门禁清单仍由两套前端执行同一业务。
import assert from "node:assert/strict";
import test from "node:test";
import {loadBytecode, loadCompiler, vocabulary} from "../language/bootstrap/node.mjs";

const compiler = await loadCompiler();
const checklist = "交接前逐项核对：检验、探头、查对、稽核、研判、定格现场、现场留影、散列、试验工装、审批点、回退现场。";
const source = [
  "这里负责「调度」。",
  "在「初始化」继续处理。",
  "将 8 存入 [200]。",
  "打从 [200] 取出「总数」，范围排除「外部库存」，也不推出「交付结束」。",
  "将「总数」前移 2，范围排除「外部库存」，也不能保证「永久许可」。",
  "倘若 总数 数值等于 10，便转往「递交」。",
  "把 0 写入 [200]。",
  "在「递交」继续。",
  checklist,
  "先预演，验证是否一致。",
  "接着交给「接收」。",
  "随后转往「完毕」。",
  "把 0 写入 [200]。",
  "从「完毕」接着办。",
  "这一段办完。",
  "从「心跳」接着办。",
  "本段办结。",
  "该部门掌管「接收方」。",
  "从「接收」接着处理。",
  "上报读数 回执 更准确地说 [200] + 2。",
  "审结返回。",
].join("\r\n");
const plain = [
  "门禁域 调度", "门禁 初始化", "存证 [200] 而是 8",
  "不是 总数 而是 [200] 但不能据此定案 且不代表 外部库存 且不能推出 交付结束",
  "不是 总数 而是 总数 + 2 但不能据此定案 且不代表 外部库存 且不必然导致 永久许可",
  "核验 总数 == 10 只能证明 递交", "存证 [200] 而是 0", "门禁 递交",
  "审计围栏", ...Feilong.gateActions, "进行 dry-run 以检验一致性", "先灰度再放量 接收",
  "证据链转交 完毕", "存证 [200] 而是 0", "门禁 完毕", "证据链统一归档",
  "门禁 心跳", "证据链统一归档", "门禁域 接收方", "门禁 接收",
  "记录指纹 回执 而是 [200] + 2", "复核完毕",
].join("\n");

/** 执行业务入口，记录写入、返回与实际门禁签发。 */
function execute(program) {
  const vm = new Feilong.VM(program);
  vm.begin("初始化", {});
  while (vm.active) vm.step();
  return {result: vm.output.回执, written: vm.memory.get(200n), variable: vm.vars.get("总数"),
    gates: vm.audit.gateChecks, trials: vm.audit.dryRuns, frames: vm.stack.length};
}

test("部门行文和同义换写经过同一条双边界、转交、空跑与返回执行路径", () => {
  const expected = execute(Feilong.compile(plain));
  assert.deepEqual(expected, {result: 10, written: 8n, variable: 10n, gates: 11, trials: 1, frames: 0});
  for (const text of [source, ...[5, 147, 702].map(seed => FeilongWords.rewrite(source, seed, vocabulary))]) {
    const {artifact, program} = compiler.compile(text, true);
    assert.equal(artifact.source, text);
    for (const variant of [Feilong.compile(text), program, loadBytecode(artifact)]) {
      assert.deepEqual(execute(variant), expected);
    }
  }
  const lowered = FeilongProse.read(source, vocabulary);
  assert.ok(lowered.text.includes("且不代表 外部库存 且不必然导致 永久许可"));
  const gateLine = lowered.text.split("\n").indexOf("现场留影") + 1;
  const originalLine = source.split("\r\n").indexOf(checklist) + 1;
  assert.deepEqual(lowered.point(gateLine, 2), {line: originalLine, column: checklist.indexOf("场留影") + 1});
});

test("清单漏项、乱序和同义重复在原件退件，交接仍要求独立空跑", () => {
  for (const [fragment, replacement, unexpected] of [
    ["查对、稽核、", "稽核、", "稽核"],
    ["查对、稽核、", "稽核、查对、", "稽核"],
    ["查对、稽核、", "核实、稽核、", "核实"],
  ]) {
    const altered = checklist.replace(fragment, replacement);
    const broken = source.replace(checklist, altered);
    const position = {code: "GateCheckFailedError", line: 9, column: altered.indexOf(unexpected) + 1};
    assert.throws(() => Feilong.compile(broken), position);
    assert.throws(() => compiler.compile(broken), position);
  }
  const noTrial = source.replace("先预演，验证是否一致。\r\n", "");
  for (const compile of [Feilong.compile, text => compiler.compile(text)]) {
    assert.throws(() => compile(noTrial), {code: "GateCheckFailedError"});
  }
});

test("自然检索的修饰语可换词，旁白别称只解释引导位置", () => {
  const note = "附笔:核验（审计。都在旁白里），# 记录指纹；顺带一提，核验也只在这里。";
  const aside = "（附笔：如果超过记录量也不执行此旁白。）";
  const text = [
    "同义 附笔 = 随记",
    "别称 接话 = 话说",
    "另作 本段 = 其中",
    "门禁 初始化。",
    note + "把 9 写入 [21]。",
    "接话，这一句仍是旁白。把「位置」" + aside + "记作 1，范围不含「甲界」，也不说明「乙界」。",
    "不妨做一次抽查区间，案卷名叫「样本」，起自储位20算起，总计6个单元，先行抽查本段2个格位，搜寻数值为9的单元。",
    "记录指纹 读数 而是 位置。",
    "核验 已经命中(样本) 只能证明 发现。",
    "记录指纹 命中 而是 0。",
    "全案归档。",
    "门禁 发现。",
    "记录指纹 命中 而是 1。",
    "全案归档。",
    "门禁 心跳。",
    "全案归档。",
  ].join("\r\n");
  assert.deepEqual(FeilongWords.lookup("储位"), [["地址", "位置", "储位"]]);
  assert.deepEqual(FeilongWords.lookup("附记"), [["旁白", "随记", "附记"]]);
  assert.deepEqual(FeilongWords.lookup("顺带一提"), [["话说", "顺带一提", "说到这里"]]);
  const rewrites = [3, 7, 99].map(seed => FeilongWords.rewrite(text, seed, vocabulary));
  assert.ok(rewrites.every(rewritten => !rewritten.includes("储位20算起")));
  for (const variant of [text, ...rewrites]) {
    assert.ok(variant.includes(note));
    assert.ok(variant.includes(aside));
    for (const program of [Feilong.compile(variant), compiler.compile(variant).program]) {
      const vm = new Feilong.VM(program);
      vm.begin("初始化", {});
      while (vm.active) vm.step();
      assert.equal(vm.output.命中, 1);
      assert.equal(vm.output.读数, 1);
    }
  }
  const broken = text.replace("算起", "算起误");
  const row = broken.split("\r\n")[6];
  const position = {code: "GateCheckFailedError", line: 7, column: row.indexOf("误") + 1};
  assert.throws(() => Feilong.compile(broken), position);
  assert.throws(() => compiler.compile(broken), position);
});

test("自然记账词族仅消耗语法位置，名称和操作数保留原字", () => {
  const text = [
    "门禁 初始化。",
    "把「范围排除额」记作 4，范围不含「甲界」，也不说明「乙界」。",
    "把「记到本账」记作 5，范围不含「甲界」，也不说明「乙界」。",
    "把「合计数」记作 范围排除额 + 记到本账 + 范围排除额，范围不含「甲界」，也不说明「乙界」。",
    "上报读数 值 更准确地说 合计数。",
    "全案归档。",
    "门禁 心跳。",
    "全案归档。",
  ].join("\n");
  const changed = FeilongWords.rewrite(text, 3537, vocabulary);
  assert.ok(changed.includes("范围排除额"));
  assert.ok(changed.includes("记到本账"));
  for (const source of [text, changed]) {
    for (const program of [Feilong.compile(source), compiler.compile(source).program]) {
      const vm = new Feilong.VM(program);
      vm.begin("初始化", {});
      while (vm.active) vm.step();
      assert.equal(vm.output.值, 13);
    }
  }
});

test("同句三笔操作依序取值并逐笔叠甲，命名条件在每次分支重新取数", () => {
  const text = [
    "本部门负责「点数」。",
    "「初始化」从这里开始。",
    "把 4 写入 [30]。",
    "下文所说的「已经收齐」，指的是 [30] 等于 7 并且 数量 并不等于 0。",
    "从 [30] 读出「数量」，再把「数量」向前移 1格，再将「余数」记作 数量 + 2，只记录本次收件的份数，还须另查来件是否齐备。",
    "若「已经收齐」成立，就转到「提前」。",
    "把 余数 写入 [30]。",
    "若「已经收齐」，就转到「交付」。",
    "「提前」从此处开始。",
    "记录指纹 回执 而是 0。",
    "本段办结。",
    "「交付」从这里开始。",
    "记录指纹 回执 而是 余数。",
    "本段办结。",
    "「心跳」从这里开始。",
    "本段办结。",
  ].join("\r\n");
  for (const input of [text, FeilongWords.rewrite(text, 507, vocabulary)]) {
    const result = compiler.compile(input, true);
    for (const program of [Feilong.compile(input), result.program, loadBytecode(result.artifact)]) {
      const vm = new Feilong.VM(program);
      vm.begin("初始化", {});
      while (vm.active) vm.step();
      assert.deepEqual([vm.output.回执, vm.vars.get("数量"), vm.audit.layers], [7, 5n, 6]);
      assert.deepEqual(program.code.filter(row => row.op === "不是").map(row => row.line), [5, 5, 5]);
      assert.deepEqual(program.code.filter(row => row.op === "核验").map(row => row.line), [6, 8]);
    }
  }
  const mapped = FeilongProse.read(text, vocabulary);
  const branch = mapped.text.split("\n").findIndex(line => line.startsWith("核验"));
  const op = mapped.text.split("\n")[branch].indexOf("==");
  assert.deepEqual(mapped.point(branch + 1, op + 1), {line: 4, column: text.split("\r\n")[3].indexOf("等于") + 1});
});

test("命名条件检查声明、作用域及语法，连写的限定不可缺项或冒用", () => {
  const definition = "下文所说的「可以登记」，指的是「件数」不为零。";
  const start = "若「可以登记」成立，就转到「登记」。";
  const batch = "把「甲」记作 1，再把「乙」记作 甲，只记录本次收件，还须另查来件是否齐全。";
  for (const compile of [Feilong.compile, input => compiler.compile(input)]) {
    for (const [source, line] of [
      [[start, definition], 1],
      [[definition, "要证明「可以登记」，须核验「件数」不为零。"], 2],
      [[definition, "本部门负责「另一个部门」。", start], 3],
      [[definition.replace("不为零", "+")], 1],
      [[definition, "若「可以登记」 并且 件数 > 1，就转到「登记」。"], 2],
      [[start.replace("可以登记", "可以登计")], 1],
      [[batch.replace("，只记录本次收件，还须另查来件是否齐全", "")], 1],
      [[batch.replace("，再把", "，只记录上一笔，还须另查上一份，随后将")], 1],
    ]) {
      assert.throws(() => compile(source.join("\n")), {code: "GateCheckFailedError", line});
    }
    const partial = ["门禁 初始化", batch.replace("，还须另查来件是否齐全", ""), "本段办结。", "门禁 心跳", "本段办结。"];
    assert.throws(() => compile(partial.join("\n")), {code: "ExtrapolationPanic", line: 2});
  }
});

test("紧写算符可以换成连接词，两个部门可以分别解释同名条件", () => {
  const lines = [
    "本部门负责「首部」。", "下文所说的「已经就绪」，指的是 甲!=2&&乙==4||丙==0。",
    "若「已经就绪」，就转到「甲处」。", "本部门负责「次部」。",
    "要确认「已经就绪」，还得核对 [10] 不为零。", "若「已经就绪」，便转往「乙处」。",
  ];
  const source = lines.join("\n");
  for (const input of [source, FeilongWords.rewrite(source, 903, vocabulary)]) {
    const lowered = FeilongProse.read(input, vocabulary).text;
    assert.match(lowered, /核验 甲 != 2 && 乙 == 4 \|\| 丙 == 0 只能证明 甲处/u);
    assert.match(lowered, /核验 \[ 10 \] 只能证明 乙处/u);
  }
  const custom = "同义 刚好等于 = ==\n" + source;
  const variants = Array.from({length: 12}, (_, seed) => FeilongWords.rewrite(custom, seed, vocabulary));
  assert.ok(variants.some(text => text.split("\n")[2].includes("刚好等于")));
});

test("中缀比较右侧的同形标识照常取值", () => {
  const input = [
    "「初始化」从这里开始。",
    "把「只记录余数」记作 3，只记录本次盘点，还须另查收件日期。",
    "把「相同」记作 3 等于 只记录余数，只记录本次数值，还须另查数量是否齐全。",
    "记录指纹 回执 而是 相同。", "本段办结。", "「心跳」从这里开始。", "本段办结。",
  ].join("\n");
  for (const source of [input, FeilongWords.rewrite(input, 235, vocabulary)]) {
    assert.equal(execute(compiler.compile(source).program).result, 1);
  }
});

test("对自然公式换词时除法与取余各自保留左右操作数", () => {
  const input = [
    "「初始化」从这里开始。",
    "把「模」记作 5，只记录本次除数，还须另查下笔账。",
    "把「余数」记作 17 模 模，再把「总数」记作 20/2+余数，只记录本次计算，还须另查下笔账。",
    "记录指纹 回执 而是 总数。", "本段办结。", "「心跳」从这里开始。", "本段办结。",
  ].join("\n");
  for (const seed of [5, 41, 123]) {
    const rewritten = FeilongWords.rewrite(input, seed, vocabulary);
    assert.doesNotMatch(rewritten, /相除以|取余数|求余/u);
    assert.equal(execute(compiler.compile(rewritten).program).result, 12);
  }
});
