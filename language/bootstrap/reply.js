// 肥龙语对话式行文。把代问、收支和汇总还原为普通整数指令，答复随本次初始化归档。
(() => {
  "use strict";

  const openings = new Set(["我先简单介绍一下自己。", "我先给你一个简短的结论。", "我先直接回答你的问题。"]);
  const counter = /^为了避免混淆，我把(替你问的问题|最后补充的内容)单独记在「([A-Za-z_一-鿿][A-Za-z0-9_一-鿿]*)」里。$/u;
  const changeable = new Set(["你可能会问", "一句话总结", "最后再补充一点", "更准确地说"]);
  const invitation = /^如果你愿意，我还可以.+。$/u;
  const answer = /^如果你说“([^”]+)”，我就回答“([^”]+[。？！])”$/u;
  // 这些句首只引出给读者看的正文。算式、选择和提问各有独立的完整句型。
  const speech = /^(?:你好|先说结论|当然|举个例子|更准确地说|严格一点说|更严谨地说|你说得对|这里有个细节|严格来说|换句话说|我想强调的是|我需要纠正一下|这句话的意思是|如果你问的是|之所以这么说|是的|很简单|不过|具体来说|顺带一提|事实上|可以|不会|会)[，。].+[。？！]$/u;

  /** 保留用户输入的原句，明确开头、正文、总结和可选的追问各自在哪里结束。 */
  function read(lines, locate, fail) {
    const content = lines.filter(line => line.text.trim());
    const titles = [];
    const title = FeilongReading.articleTitle.exec(content[0]?.text);
    if (title) {
      const heading = content.shift();
      titles.push({text:title[1], ...locate(heading.start)});
    }
    const first = content.shift();
    if (!openings.has(first?.text)) return null;

    const records = [];
    const paragraphs = [];
    const choices = [];
    const outputs = new Set();
    const counters = new Map();
    const ranges = [];
    const terms = [];
    let summaryAt;
    let closing;
    let prompt;
    emit(records, first, "门禁 初始化");

    for (const line of content) {
      const {text, start} = line;
      const lead = text.split("，", 1)[0];
      const kind = FeilongWords.proseCanonical(lead);
      let from = start;
      if (changeable.has(kind)) {
        from += lead.length;
        terms.push([start, from, kind]);
      }
      ranges.push([from, start + text.length]);
      if (prompt) {
        const choice = answer.exec(text);
        if (!choice) fail("邀请之后请写明每种选择对应的回答。", start);
        if (choices.some(item => item.label === choice[1])) fail("同一个选项只能回答一次。", start);
        choices.push({label:choice[1], text:choice[2]});
        continue;
      }
      if (invitation.test(text)) {
        if (!closing) fail("先用「一句话总结」说完你的回答，再问我要不要继续。", start);
        prompt = text;
        continue;
      }
      if (closing) {
        if (kind !== "最后再补充一点" || !/，.+。$/u.test(text)) {
          fail("已经总结过了。还有话可以用「最后再补充一点」接着说。", start);
        }
        const extra = counters.get("最后补充的内容");
        if (extra) count(records, line, extra, extra + " + 1");
        closing = line;
      } else if (kind === "一句话总结" && /，.+。$/u.test(text)) {
        closing = line;
        summaryAt = paragraphs.length;
      } else {
        readBody(line, kind, records, counters, outputs, fail);
      }
      paragraphs.push(text);
    }
    if (!closing) fail("说好的简短结论呢？请用「一句话总结」收尾。", first.start);
    if (prompt && choices.length < 2) fail("既然问了我愿不愿意，请至少给我两种回答。", content.at(-1).start);
    for (const name of counters.values()) emit(records, closing, "记录指纹 " + name + " 而是 " + name);
    emit(records, closing, "证据链统一归档");
    emit(records, closing, "门禁 心跳");
    emit(records, closing, "证据链统一归档");
    const selfReport = { ...locate(closing.start), business:true, preface:first.text, paragraphs,
      summaryAt, results:[...outputs], prompt, choices };
    return {records, titles, selfReport, ranges, terms};
  }

  /** 读入对话正文。事实、算式与断言复用普通文章的句型，只有明确的引导词才引出原话。 */
  function readBody(line, kind, records, counters, outputs, fail) {
    const {text, start} = line;
    const tally = counter.exec(text);
    if (tally) {
      const [, topic, name] = tally;
      if (counters.has(topic) || outputs.has(name)) fail("这项统计已经有自己的栏目了。", start);
      counters.set(topic, name);
      outputs.add(name);
      count(records, line, name, "0");
      return;
    }
    if (kind === "你可能会问" && /，.+？$/u.test(text)) {
      const name = counters.get("替你问的问题");
      if (!name) fail("这句是我替你问的。请先交代把它记在哪一栏。", start);
      count(records, line, name, name + " + 1");
      return;
    }
    if (speech.test(text)) return;
    const action = FeiCaseSentences.read(text, start);
    const op = action?.words?.[0].text;
    if (!["不是", "记录指纹", "审计"].includes(op)) {
      fail("这句话还没有说清是要计算、提问，还是补充说明。", start);
    }
    if (op === "记录指纹") outputs.add(action.words[1].text);
    records.push(action);
  }

  /** 每次代问或追加说明都按原文位置记账，次数只属于本次回答。 */
  function count(records, line, name, value) {
    const statement = "不是 " + name + " 而是 " + value + " 但不能据此定案 且不代表 读者实际提问 且不必然导致 下次仍需补充";
    emit(records, line, statement);
  }

  /** 将生成的入口、计数和出口指令定位到触发它的那一句。 */
  function emit(records, line, statement) {
    const words = statement.split(" ").map(text => ({text, start:line.start, generated:true}));
    records.push({words, end:line.start + line.text.length});
  }

  globalThis.FeilongReply = {read};
})();
