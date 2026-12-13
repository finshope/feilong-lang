// 肥龙语对话从原稿重新编译，在普通 VM 内结账，选择题只交付用户实际选中的回答。
import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {loadBytecode, loadCompiler, vocabulary} from "../language/bootstrap/node.mjs";

const compiler = await loadCompiler();
const [intro, meal, last, readme] = await Promise.all([
  "examples/肥龙语自我介绍.feilong", "examples/菜喵的烤肠.feilong", "examples/最后再补充一点.feilong", "README.md"
].map(async path => (await readFile(new URL("../" + path, import.meta.url), "utf8")).replaceAll("\r\n", "\n")));

/** 同一份用户输入分别从参考前端、自举镜像和序列化后的字节码进入。 */
function programs(text) {
  const {program, artifact} = compiler.compile(text, true);
  return [Feilong.compile(text), program, loadBytecode(JSON.parse(JSON.stringify(artifact)))];
}

/** 执行到最后一句归档，在此之前不能提前拿到答复。 */
function initialize(program) {
  const vm = new Feilong.VM(program);
  vm.begin("初始化");
  while (vm.active) {
    assert.equal(vm.initializationReceipt, null);
    vm.step();
  }
  return vm;
}

test("首页原文能运行，换词不改次数，多问一句就多算一次，空心跳不替用户答复", () => {
  assert.ok(readme.includes(intro));
  const more = intro.replace("一句话总结，", "你也许会问，那我不运行呢？\n一句话总结，");
  const revised = FeilongWords.rewrite(more, 42, vocabulary);
  assert.notEqual(revised, more);
  for (const [source, count] of [[intro, 2], [more, 3], [revised, 3]]) {
    for (const program of programs(source)) {
      const vm = initialize(program);
      const statement = vm.initializationReceipt;
      assert.equal(vm.output.主动补充, count);
      assert.ok(statement.paragraphs.at(-2).includes("替你问了" + count + "个问题"));
      assert.deepEqual(statement.choices, ["愿意", "不用"]);
      vm.begin("心跳");
      while (vm.active) vm.step();
      assert.equal(vm.initializationReceipt, statement);
      assert.throws(() => vm.answer("随便"), {code:"HostContractError"});
      assert.equal(vm.answer("愿意").answer, "肥龙语是一门能用中文写程序的语言。");
      assert.throws(() => vm.answer("不用"), {code:"HostContractError"});
      assert.match(initialize(program).answer("不用").answer, /不替你回答/u);
    }
  }
});

test("删掉一句最后，出口和统计一起前移，换行及换词不改变结果", () => {
  const less = last.trimEnd().split("\n").slice(0,-1).join("\r\n");
  for (const [source, count] of [[last,17], [less,16], [FeilongWords.rewrite(last,13,vocabulary),17]]) {
    for (const program of programs(source)) {
      const vm = initialize(program);
      assert.equal(vm.output.补充次数, count);
      assert.equal(vm.output.两只手里的银币总数, 2);
      assert.equal(vm.initializationReceipt.line, source.trimEnd().split("\n").length);
    }
  }
});

test("同一篇改动花销会改写结论，缺少总结、重复选项和越过总结的赋值均指回原句", () => {
  for (const program of programs(meal.replace("钱」是五枚。这并不能证明「每根", "钱」是三枚。这并不能证明「每根"))) {
    const vm = initialize(program);
    assert.equal(vm.output.这笔钱还剩多少, 2);
    assert.ok(vm.initializationReceipt.paragraphs.some(text => text.includes("还剩2枚")));
  }
  for (const [before, after] of [
    ["如果你说“不用”", "如果你说“愿意”"],
    ["一句话总结，", "我还没总结，"],
    ["最后还有一点，", "在「越界」一栏记下一。"],
    ["你可能会问，", "你可能会问错，"]
  ]) {
    const source = before.startsWith("你") ? intro : meal;
    const line = source.split("\n").findIndex(text => text.startsWith(before)) + 1;
    assert.ok(line > 0);
    assert.throws(() => compiler.compile(source.replace(before,after)), {code:"GateCheckFailedError", line});
  }
});
