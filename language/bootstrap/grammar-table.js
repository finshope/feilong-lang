// 肥龙语自举编译器的只读句型表装载器。主机将表中的符号替换为整数，不接触客体待编译的任何源码。
(() => {
  "use strict";
  // 每条物理语句占 40 个 i32。首词地址、物理行、围栏标记、阶段和费用使用槽 0..4。
  // 表达式槽成对保存后缀节点区间（左闭右开），名字和枚举槽保存原始词元地址。
  const slots = {
    expr: 5, address: 7, total: 9, prefix: 11,
    key: 13, label: 14, proof: 15, basis: 16, deed: 17, condition: 18, value: 19,
    part: 20, consequence: 21, fact: 22, scope: 23, subject: 24, action: 25,
    alias: 26, field: 27, revision: 28, domain: 36
  };
  // 引文词元区间使用 29..30，隔离修饰符词元区间使用 31..32，朗读与有效计数使用 33..34。
  // 谓词整数字面量由槽 19 的词元定位，负数将地址取负；数字正文始终保留原精度。
  const specials = {
    predicate: 400, consequence: 401, boundaries: 402, quote: 403, part: 404, scope: 405, field: 406
  };

  /** 为一个声明式模式项编码。正整数关键字直接匹配；200 与 300 段分别是标识捕获和表达式捕获。 */
  function encode(item, tokens) {
    if (Object.hasOwn(tokens, item)) return tokens[item];
    const [kind, field] = item.split(":");
    if (kind === "name" || kind === "expr") {
      if (!Object.hasOwn(slots, field)) throw new Error("句型表未知字段 " + field);
      return (kind === "name" ? 200 : 300) + slots[field];
    }
    if (!Object.hasOwn(specials, kind)) throw new Error("句型表未知操作 " + kind);
    return specials[kind];
  }

  /** 在本次编译任务的独立内存中安装三段常量：句首索引、围栏次序和零结尾的模式项。 */
  function install(memory, tokens, grammar) {
    [...Feilong.gateActions, "进行", "先灰度再放量"].forEach((word, i) => { memory[1200200 + i] = tokens[word]; });
    let cursor = 1201000;
    for (const [word, pattern] of Object.entries(grammar)) {
      if (!Object.hasOwn(tokens, word)) throw new Error("句型表未知句首 " + word);
      memory[1200000 + tokens[word]] = cursor;
      for (const item of pattern) memory[cursor++] = encode(item, tokens);
      memory[cursor++] = 0;
    }
  }

  globalThis.FeilongGrammar = {install};
})();
