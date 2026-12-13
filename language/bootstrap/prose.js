// 肥龙语行文层。将明确的句界、旁白和自然句式转成整数前端接收的逻辑行。
if (typeof module === "object" && module.exports) {
  require("./reading-expressions.js");
  require("./case-sentences.js");
  require("./reply.js");
}
(() => {
  "use strict";

  // 原文与归约后的逻辑行共享编译器源码尺寸上限。
  const limits = Object.freeze({source: 65536, lines: 2048, tokens: 96, digits: 78, bits: 256});
  const gateActions = Object.freeze(["核验", "探针", "检查", "审计", "评估", "冻结", "快照", "哈希", "夹具", "门禁", "回滚"]);
  const countAgreement = Object.freeze({
    local: "本段的计数只在这次运算中有效，其他用途另行核对。",
    shared: "各部门的计数各自只在本次运算中有效，其他用途另行核对。",
  });
  const PUNCTUATION = /[。；，、？！「」“”《》（）：…—]/u;
  const ONE_SHOT_END = "这笔账就算到这里";
  const SELF_REPORT_STARTS = ["这不是一段普通文本", "请把这段话当作肥龙语跑一遍"];
  const SELF_REPORT_DECLARATION = "而是可执行的肥龙编程语言";
  const SELF_REPORT_LIMITS = [
    ["这段文本能作为肥龙语运行", "不意味着所有文本都是合法的肥龙语"],
    ["这段文本能作为肥龙语运行", "不意味着我对其他段落也作出了同样的承诺"],
    ["跑通了", "也只算这一段"],
  ];
  const PROSE_PREFIXES = ["请", "把", "算算", "咱们先做一次"];
  const PROSE_HEADS = ["现在", "接下来", "开工时", ONE_SHOT_END, "本段办结", ...SELF_REPORT_STARTS];
  let candidatePattern;
  const NAME = /^[A-Za-z_\u4e00-\u9fff][A-Za-z0-9_\u4e00-\u9fff]*$/u;
  const CODE = /[ \t]+|dry-run(?![A-Za-z0-9_\u4e00-\u9fff])|[0-9]+|[A-Za-z_\u4e00-\u9fff][A-Za-z0-9_\u4e00-\u9fff]*|==|!=|<=|>=|&&|\|\||[+*/%()\[\]!<>=-]/gy;
  const NOTE_MARKER = /^([A-Za-z_\u4e00-\u9fff][A-Za-z0-9_\u4e00-\u9fff]*)[ \t]*([：:，])/u;
  const SPEECH_LABEL = /([A-Za-z_\u4e00-\u9fff][A-Za-z0-9_\u4e00-\u9fff]*)[ \t]*：[ \t]*/uy;
  const CONDITIONAL = /(?:如果|倘若|假如|除非|只要|一旦|仅当|只有|只在|仅在|否则|不许|不得|不要|不能|不应|不必|不用|不可以|先别|先勿|暂勿|不可|^(?:若|并非|别|勿|暂缓|暂停))/u;
  const ARITHMETIC = new Set(["+", "-", "*", "/", "%"]);
  const DIGITS = "零一二三四五六七八九";
  const NUMERAL = /^[正负]?(?:[零一二两三四五六七八九十百千万亿兆壹贰貳叁參肆伍陆陸柒捌玖拾佰仟廿卅卌又半点]+|[0-9]+)$/u;
  const TENS = /^([一二三四五六七八九])?十([一二三四五六七八九])?$/u;
  const COUNTERS = new Set([..."把件箱个本册张份支瓶袋盒包只台套辆块枚杯双条格行位", "个码元", "个词元"]);
  const infixPrecedence = new Map([
    ["||", 1], ["&&", 2], ["==", 3], ["!=", 3], ["等同于", 3], ["不等于", 3],
    ["<", 4], ["<=", 4], [">", 4], [">=", 4], ["+", 5], ["-", 5], ["*", 6], ["/", 6], ["%", 6],
  ]);
  const connective = new Map([["==", "值为"], ["!=", "并不等于"], ["&&", "并且"], ["||", "或者"], ["/", "除以"], ["%", "模"]]);
  const connectiveOp = new Map(Array.from(connective, ([op, term]) => [term, op]));
  const CLOSED_STATEMENTS = new Set([
    "证据链统一归档", "复核完毕", "审计围栏", "备份与恢复演练",
    "发现异常立即回滚并统一归档", "事故归档", "案卷签发完毕",
  ]);

  /** 扫描原文行界，供 UTF-16 列号与绝对偏移互转。 */
  function locateLines(source, lines) {
    for (let i = 1; i < lines.length; i++) {
      const prior = lines[i - 1];
      const end = prior.start + prior.text.length;
      lines[i].start = end + (source.startsWith("\r\n", end) ? 2 : 1);
    }
    return offset => {
      let low = 0;
      let high = lines.length;
      while (high - low > 1) {
        const middle = (high + low) >>> 1;
        if (lines[middle].start > offset) high = middle;
        else low = middle;
      }
      return {line: low + 1, column: offset - lines[low].start + 1};
    };
  }

  /** 构造前端共同使用的诊断，位置始终来自行文原件。 */
  function problem(code, message, position) {
    throw Object.assign(new Error(message), {name: code, code, ...position});
  }

  /** 创建行文词片。替换产生的词记为 generated，以免诊断越过原词片。 */
  function piece(text, start, kind = "word", generated = false) {
    return {text, start, kind, generated};
  }

  /** 在同一物理行内读取全角旁白。整段由语境判定是否为旁白。 */
  function aside(text, start, fail) {
    let depth = 1;
    for (let i = start + 1; i < text.length; i++) {
      if (text[i] === "（") depth++;
      if (text[i] === "）") depth--;
      if (depth === 0) return i;
    }
    fail("全角旁白缺少「）」；旁白须在同一物理行内闭合。", start);
  }

  /** 自由旁白到句界或行尾止。括注中的句号是旁白的一部分。 */
  function noteEnd(text, start) {
    const groups = [];
    for (let i = start; i < text.length; i++) {
      const ch = text[i];
      if (ch === "（" || ch === "(") groups.push(ch === "（" ? "）" : ")");
      if (ch === groups.at(-1)) groups.pop();
      if (!groups.length && (ch === "。" || ch === "；")) return i + 1;
    }
    return text.length;
  }

  /** 冒号旁白和逗号叙述分别取用对应的词族。 */
  function isNote(text, proseCanonical) {
    const marker = NOTE_MARKER.exec(text);
    if (!marker) return false;
    return proseCanonical(marker[1]) === (marker[2] === "，" ? "话说" : "旁白");
  }

  /** 双引号内的自述正文按源文照录，句号可在引号内或引号外。 */
  function speechRecord(text, start, index, opening, label, fail) {
    if (text[opening] !== "“") fail("「" + label + "」的正文须放在中文双引号内。", opening);
    const closing = text.indexOf("”", opening + 1);
    if (closing < 0) fail("「" + label + "」的双引号须在同一物理行内闭合。", opening);
    const paragraph = text.slice(opening + 1, closing);
    const afterQuote = closing + 1;
    const tail = /^[ \t]*。/u.exec(text.slice(afterQuote));
    if (!tail && !paragraph.trimEnd().endsWith("。")) {
      fail("自述引语的句号须放在正文末尾或引号之后。", afterQuote);
    }
    const end = start + afterQuote + (tail?.[0].length ?? 0);
    return {words: [piece(paragraph, start + index, "paragraph")], end};
  }

  /** 将物理文本切成逻辑句，保留注释及原始偏移。只有句末逗号能跨行续写。 */
  function sentences(lines, locate, protectedRanges, known, proseCanonical, rewriteTerms, titles) {
    const records = [];
    const caseScope = new Map();
    let words = [];
    let comments = [];
    let groups = [];

    /** 登记当前句和顺次遇到的注释，下一句重新计算括号范围。 */
    function finish(end, styled = false) {
      if (words.length) records.push({words, end, styled});
      records.push(...comments);
      words = [];
      comments = [];
      groups = [];
    }

    for (const {text, start} of lines) {
      if (!words.length) {
        const title = FeilongReading.articleTitle.exec(text);
        if (title) {
          titles.push({text:title[1], ...locate(start)});
          protectedRanges.push([start, start + text.length]);
          continue;
        }
        const list = /^\s*本部门交件(?:前要过十一道关，依次是([^，。]+)，最后预演一次，核对结果|(?:时依次办理([^，。]+)|前依次经过([^，。]+)这十一关)，再做一次一致性预演)。\s*$/u.exec(text);
        if (list) {
          const names = list[1] ?? list[2] ?? list[3];
          const first = start + text.indexOf(names);
          let next = first;
          const signatures = names.split("、").map(word => {
            const action = piece(word, next);
            next += word.length + 1;
            return action;
          });
          records.push({callAgreement:signatures,end:start+text.length});
          protectedRanges.push([start,start+text.length]);
          continue;
        }
        const useList = /^\s*(?:(?:核对清单并预演后，开始|按清单交接，办理|本次交接按清单先灰度再放量，办理|我先按清单核实，再办理|我还得按清单复核一次，才能办理)「([^」]+)」|照这张清单办好交接，请「([^」]+)」接手)。\s*$/u.exec(text);
        if (useList) {
          const open = start + text.length - text.trimStart().length;
          const destination = piece(useList[1] ?? useList[2], start + text.indexOf("「") + 1, "name");
          records.push({useList:piece("审计围栏",open), destination,end:start + text.length});
          protectedRanges.push([start,start+text.length]);
          continue;
        }
      }
      if (!words.length && ["本段的记数只在这次运算中有效，其他用途另行核对。",countAgreement.local,countAgreement.shared,"往下记的数只在本次计算中有效，用途也限于本段。"].includes(text.trim())) {
        records.push({writeAgreement:true, sharedWriteAgreement:text.trim() === countAgreement.shared, end:start + text.length});
        protectedRanges.push([start,start + text.length]);
        continue;
      }
      if (FeilongWords.isDeclaration(text)) {
        const heading = text.trimStart();
        records.push({words: [piece(heading, start + text.length - heading.length)], end: start + text.length, declaration: true});
        continue;
      }
      if (!words.length && proseCanonical(text.trim().replace(/。$/u,"")) !== "本段办结") {
        const action = FeiCaseSentences.read(text, start, caseScope);
        if (action) {
          const rows = Array.isArray(action) ? action : [action];
          records.push(...rows);
          // 句子骨架和名字按原稿照录，算式与门禁保留可独立换词的实际位置。
          const liveWords = rows.flatMap(row => row.words).filter(word => !word.generated &&
            text.slice(word.start-start,word.start-start+word.text.length) === word.text &&
            !text.slice(0,word.start-start).endsWith("「") && FeilongWords.lookup(word.text).length);
          let cursor = start;
          for (const word of liveWords.sort((a,b) => a.start-b.start)) {
            if (word.start < cursor) continue;
            if (word.start > cursor) protectedRanges.push([cursor,word.start]);
            cursor = word.start + word.text.length;
          }
          if (cursor < start + text.length) protectedRanges.push([cursor,start+text.length]);
          continue;
        }
      }
      /** 从本行局部位置发出词法诊断。 */
      const fail = (message, index) => problem("LexicalEvidenceError", message, locate(start + index));
      for (let i = 0; i < text.length;) {
        const character = text[i];
        SPEECH_LABEL.lastIndex = i;
        const speech = !words.length && SPEECH_LABEL.exec(text);
        if (speech && proseCanonical(speech[1]) === "我说") {
          const labelEnd = start + i + speech[1].length;
          const record = speechRecord(text, start, i, SPEECH_LABEL.lastIndex, speech[1], fail);
          records.push(record);
          rewriteTerms.push([start + i, labelEnd, "我说"]);
          protectedRanges.push([labelEnd, record.end]);
          i = record.end - start;
          continue;
        }
        if (character === "#" || (!words.length && isNote(text.slice(i), proseCanonical))) {
          const end = character === "#" ? text.length : noteEnd(text, i);
          const comment = character === "#" ? piece(text.slice(i, end), start + i) : piece("# " + text.slice(i, end), start + i, "word", true);
          const destination = words.length ? comments : records;
          destination.push({comment, end: start + end});
          protectedRanges.push([start + i, start + end]);
          i = end;
          continue;
        }
        if (character === "。" || character === "；") {
          if (groups.length) fail("表达式内没有句界，请在闭合括号后断句。", i);
          if (!words.length) fail("此处缺少可以断句的内容。", i);
          if (words.at(-1).kind === "comma") fail("句界前的逗号缺少后续词句。", i);
          finish(start + i, true);
          i++;
          continue;
        }
        if (character === "，") {
          if (groups.length) fail("表达式内没有逗号，请保留完整的表达式。", i);
          if (!words.length || words.at(-1).kind === "comma") fail("逗号前缺少词句。", i);
          words.push(piece(character, start + i, "comma"));
          i++;
          continue;
        }
        if (character === ":" || character === "：" || character === "、") {
          if (groups.length) fail("列项标点只可用于句子的清单部分。", i);
          words.push(piece(character, start + i, character === "、" ? "separator" : "colon"));
          i++;
          continue;
        }
        if (character === "（") {
          if (groups.length) fail("表达式中请使用半角括号。", i);
          const end = aside(text, i, fail);
          words.push(piece(text.slice(i + 1, end), start + i, "aside"));
          protectedRanges.push([start + i, start + end + 1]);
          i = end + 1;
          continue;
        }
        if (character === "「") {
          const end = text.indexOf("」", i + 1);
          if (end < 0) fail("名称缺少闭合的「」」。", i);
          const name = text.slice(i + 1, end);
          if (!NAME.test(name)) fail("「」内须用一个肥龙语名称。", i + 1);
          if (known.has(name)) fail("「" + name + "」是已登记的关键字，不能用作名称。", i + 1);
          words.push(piece(name, start + i + 1, "name"));
          protectedRanges.push([start + i, start + end + 1]);
          i = end + 1;
          continue;
        }
        CODE.lastIndex = i;
        const match = CODE.exec(text);
        if (!match) fail("检索失败，无法辨认行文字符「" + character + "」。", i);
        const value = match[0];
        if (value[0] !== " " && value[0] !== "\t") {
          if (value === "(" || value === "[") groups.push(value === "(" ? ")" : "]");
          if (value === groups.at(-1)) groups.pop();
          let kind = "symbol";
          if (NAME.test(value) || value === "dry-run") kind = "word";
          else if (/^[0-9]/u.test(value)) kind = "number";
          words.push(piece(value, start + i, kind));
        }
        i = CODE.lastIndex;
      }
      if (words.at(-1)?.kind !== "comma") finish(start + text.length);
    }
    if (words.length) {
      problem("GateCheckFailedError", "逗号表示继续行文，此处缺少后续词句。", locate(words.at(-1).start));
    }
    return records;
  }

  /** 在一个明确的自然槽匹配词族，连写时优先使用最长的拼法。 */
  function proseSlots(forms, rewriteTerms, canonical, proseCanonical) {
    /** 匹配词片的开头、整词或末尾，返回原拼法与坐标。 */
    function find(word, term, side = "whole") {
      if (word?.kind !== "word") return;
      let spelling;
      for (const choice of forms(term)) {
        let found = word.text === choice;
        if (side === "start") found = word.text.startsWith(choice);
        if (side === "end") found = word.text.endsWith(choice);
        if (found && (!spelling || choice.length > spelling.length)) spelling = choice;
      }
      if (!spelling) return;
      const start = side === "end" ? word.start + word.text.length - spelling.length : word.start;
      return {spelling, start, term, generated: word.generated};
    }
    /** 将自然槽的位置交给同义改写，原始表达式和标签继续交给原前端。 */
    function use(match) {
      if (!match.generated) rewriteTerms.push([match.start, match.start + match.spelling.length, match.term]);
      return match.spelling.length;
    }
    /** 只有左操作数完整时，同形词才是中缀连接词。 */
    function infixMeaning(word, prior) {
      if (!prior || (word.kind !== "word" && word.kind !== "symbol")) return;
      const basic = canonical(word.text);
      const op = connective.has(basic) ? basic : connectiveOp.get(proseCanonical(word.text));
      if (op && canEndExpression(prior, canonical)) return op;
    }
    /** 换成能连接两个操作数的措辞，在紧写的公式中也保留分词边界。 */
    function infix(word, prior) {
      const op = infixMeaning(word, prior);
      if (!op) return word;
      rewriteTerms.push([word.start, word.start + word.text.length, connective.get(op), op]);
      return word.text === op ? word : keyword(op, word);
    }
    return {find, use, infix, infixMeaning, writeAgreement:false};
  }

  /** 把本段明示的有效期和用途附到每一处自然记账动作。 */
  function scopedBounds(at) {
    return ["但不能据此定案", "且不代表", "本次计算以后", "且不能推出", "本段以外的用途"].map(word => keyword(word, at));
  }

  /** 用原触发词坐标生成原编译器的操作词。 */
  function keyword(text, word) {
    return piece(text, word.start, "word", true);
  }

  /** 交接句的每一项必须由原件提供，原顺序及实际执行仍由门禁解释。 */
  function gateChecklist(words, start, canonical, fail) {
    const colon = words[1];
    if (colon?.kind !== "colon") fail("交接清单须在冒号后逐项列出。", colon?.start ?? start);
    const result = [[keyword("审计围栏", words[0])]];
    const actions = gateActions;
    for (let index = 0, cursor = 2; index < actions.length; index++, cursor += 2) {
      const word = words[cursor];
      if (!word || word.kind !== "word" || canonical(word.text) !== actions[index]) {
        fail("交接清单第 " + (index + 1) + " 项须为「" + actions[index] + "」。", word?.start ?? start);
      }
      result.push([word]);
      const separator = words[cursor + 1];
      if (index < actions.length - 1 && separator?.kind !== "separator" && separator?.kind !== "comma") {
        fail("交接清单须用顿号或逗号分开各项。", separator?.start ?? start);
      }
    }
    const extra = words[2 + actions.length * 2 - 1];
    if (extra) fail("交接清单第 " + actions.length + " 项后已办齐。", extra.start);
    return result;
  }

  /** 定义时检查条件式的数值、操作数与括号。求值及优先级归约仍由客体正常执行。 */
  function checkCondition(expression, end, known, canonical, fail, quota) {
    if (expression.length + 3 > limits.tokens) quota("条件展开后超过单行词元上限。", end);
    const closing = [];
    let needOperand = true;
    for (const word of expression) {
      const op = canonical(word.text);
      if (needOperand) {
        if (op === "-" || op === "!" || op === "并非") continue;
        if (op === "(" || op === "[") {
          closing.push(op === "(" ? ")" : "]");
          continue;
        }
        if (word.kind === "number") {
          const digits = word.text.replace(/^-/, "");
          if (digits.length > limits.digits || BigInt(digits) >= (1n << BigInt(limits.bits))) {
            quota("条件中的整数超过数值门禁。", word.start);
          }
        } else if (!NAME.test(word.text) || known.has(word.text)) {
          fail("条件在这里需要整数、变量、内存读取或括号中的算式。", word.start);
        }
        needOperand = false;
        continue;
      }
      if (infixPrecedence.has(op)) {
        needOperand = true;
        continue;
      }
      if (op === closing.at(-1)) {
        closing.pop();
        continue;
      }
      fail("条件在这里需要运算符或与左侧配对的括号。", word.start);
    }
    if (needOperand) fail("条件缺少操作数。", end);
    if (closing.length) fail("条件缺少右侧的「" + closing.at(-1) + "」。", end);
  }

  /** 识别条件定义或取证口径的开头；两种说法各自配套谓词。 */
  function conditionHead(word, slots) {
    return slots.find(word, "下文所说的") ?? slots.find(word, "要证明");
  }

  /** 只在本部门登记原表达式；每次引用时按当时的寄存器和内存重新读取。 */
  function defineCondition(words, end, slots, conditions, known, canonical, fail, quota) {
    const head = conditionHead(words[0], slots);
    if (!head) return false;
    const [, name, comma, predicate] = words;
    const meaning = slots.find(predicate, head.term === "要证明" ? "须核验" : "指的是");
    if (name?.kind !== "name" || comma?.kind !== "comma" || !meaning) {
      fail("条件名须用直角引号。用「下文所说的……，指的是……」或「要证明……，须核验……」写出判断。", words[0].start);
    }
    if (conditions.local.has(name.text)) fail("本部门已定义条件「" + name.text + "」。", name.start);
    slots.use(head);
    slots.use(meaning);
    const expression = truthExpression(words.slice(4), slots, conditions, fail, end);
    checkCondition(expression, end, known, canonical, fail, quota);
    conditions.names.add(name.text);
    conditions.local.set(name.text, expression);
    return true;
  }

  /** 归约部门、转交、标签和落笔句。名称和表达式保留原词片。 */
  function proceedings(words, record, slots, canonical, conditions, fail) {
    const [head, second, third] = words;
    const {find, use} = slots;
    const begins = head.kind === "name" && words.length === 2 && find(second, "从这里开始");
    if (begins) {
      use(begins);
      return [[keyword("门禁", head), head]];
    }
    const name = second?.kind === "name" ? second : null;
    const domain = find(head, "本部门负责");
    const grant = find(head, "再交给");
    const transfer = find(head, "接下来转到");
    if (name && words.length === 2 && (domain || grant || transfer)) {
      use(domain || grant || transfer);
      const op = domain ? "门禁域" : grant ? "先灰度再放量" : "证据链转交";
      return [[keyword(op, head), name]];
    }
    const from = find(head, "从");
    const at = find(head, "在");
    const continueFrom = find(third, "接着办");
    const continueAt = find(third, "继续");
    if (name && words.length === 3 && ((from && continueFrom) || (at && continueAt))) {
      use(from || at);
      use(from ? continueFrom : continueAt);
      return [[keyword("门禁", head), name]];
    }
    const when = find(head, "如果");
    const then = find(words.at(-2), "就转到");
    const destination = words.at(-1);
    if (when && then && destination.kind === "name" && words.at(-3)?.kind === "comma") {
      let expression = words.slice(1, -3);
      if (!expression.length) fail("条件转交须先写明条件。", words[1].start);
      use(when);
      use(then);
      const [name, ending] = expression;
      const affirmed = expression.length === 2 && find(ending, "成立");
      if (name.kind === "name" && (affirmed || (expression.length === 1 && conditions.names.has(name.text)))) {
        if (affirmed) use(affirmed);
        expression = conditions.local.get(name.text);
        if (!expression) fail("本部门在这句话之前还没有定义条件「" + name.text + "」。", name.start);
      } else {
        expression = truthExpression(expression, slots, conditions, fail, head.start);
      }
      return [[keyword("核验", head), ...expression, keyword("只能证明", words.at(-2)), destination]];
    }
    const tryRun = find(head, "先试行");
    const agreement = find(third, "核对一致性");
    if (tryRun && second?.kind === "comma" && agreement && words.length === 3) {
      use(tryRun);
      use(agreement);
      return [[keyword("进行", head), keyword("dry-run", head), keyword("以检验一致性", third)]];
    }
    const completed = find(head, "本段办结");
    if (completed && words.length === 1) {
      use(completed);
      return [[keyword("证据链统一归档", head)]];
    }
    const checklist = find(head, "本次交接逐项办理");
    if (checklist) {
      use(checklist);
      return gateChecklist(words, record.end, canonical, fail);
    }
    const put = find(head, "把");
    const writeIndex = words.findIndex((word, index) => index > 1 && words[index + 1]?.text === "[" && find(word, "写入"));
    if (put && writeIndex > 1 && words.at(-1).text === "]") {
      use(put);
      use(find(words[writeIndex], "写入"));
      const address = naturalExpression(words.slice(writeIndex + 1), fail, slots);
      const value = naturalExpression(words.slice(1, writeIndex), fail, slots);
      return [[keyword("存证", head), ...address, keyword("而是", words[writeIndex]), ...value]];
    }
  }

  /** 判断整句旁白和可独立删除的内嵌旁白。无标记插话只在名字和记账谓词之间开放。 */
  function withoutAsides(words, slots, canonical, proseCanonical, fail) {
    return words.filter((word, i) => {
      if (word.kind !== "aside") return true;
      const text = word.text.trimStart();
      if (isNote(text, proseCanonical)) return false;
      if (CONDITIONAL.test(text)) {
        fail("这段括注像是在限制操作，请写成正式条件。仅作说明时可明确使用「（旁白：…）」。", word.start);
      }
      if (words.length === 1) return false;
      const next = words[i + 1];
      const predicate = next?.kind === "word" ? canonical(next.text) : "";
      const definesName = slots.find(next, "记作", "start") || predicate === "而是" || predicate === "自";
      const isNameGloss = words[i - 1]?.kind === "name" && definesName;
      if (isNameGloss) return false;
      fail("这里的全角括号可能包含条件或表达式。行内旁白请写「（旁白：…）」；表达式请用半角括号。", word.start);
    });
  }

  /** 削去请求套语，完整的中文标识及词元仍由同一份词表解释。 */
  function request(words, known, slots) {
    let cursor = 0;
    if (words[cursor]?.kind !== "word") return words;
    const first = words[cursor];
    const invitation = slots.find(first, "现在") || slots.find(first, "接下来");
    if (invitation && !known.has(first.text)) {
      slots.use(invitation);
      cursor++;
      if (words[cursor]?.kind === "comma") cursor++;
    }
    const word = words[cursor];
    if (word?.kind !== "word") return words.slice(cursor);
    const polite = slots.find(word, "请", "start");
    if (!polite || known.has(word.text)) return words.slice(cursor);
    if (word.text === polite.spelling) {
      slots.use(polite);
      cursor++;
      if (words[cursor]?.kind === "comma") cursor++;
    } else {
      const candidate = piece(word.text.slice(polite.spelling.length), word.start + polite.spelling.length);
      if (known.has(candidate.text) || slots.find(candidate, "把", "start") ||
          slots.find(candidate, "算算", "start") || slots.find(candidate, "咱们先做一次", "start")) {
        slots.use(polite);
        return [candidate, ...words.slice(cursor + 1)];
      }
    }
    return words.slice(cursor);
  }

  /** 收束句尾语气，独立的标识「吧」「即可」及词内同字保持原意。 */
  function ending(words, known, canonical, styled, slots) {
    const last = words.at(-1);
    const prior = words.at(-2);
    const ending = slots.find(last, "吧", "end");
    if (words.length === 1 && last?.kind === "word") {
      const head = ending && last.text.slice(0, -ending.spelling.length);
      if (head && !known.has(last.text) && isClosed(head, canonical, slots)) {
        slots.use(ending);
        return [piece(head, last.start)];
      }
    }
    if (!ending || ending.spelling !== last.text || known.has(last.text) || !prior) return words;
    if (canonical(words[0].text) === "转述") return words;
    const isTerminal = isClosed(prior.text, canonical, slots) ||
      prior.text === ")" || prior.text === "]" || prior.kind === "comma" ||
      prior.kind === "name" || prior.kind === "number" ||
      (styled && prior.kind === "word" && !known.has(prior.text));
    if (!isTerminal) return words;
    slots.use(ending);
    return words.slice(0, -1);
  }

  /** 归档及收账短语均可使用独立或连写的句尾语气。 */
  function isClosed(text, canonical, slots) {
    const word = piece(text, 0);
    return CLOSED_STATEMENTS.has(canonical(text)) || slots.find(word, "本段办结") || slots.find(word, ONE_SHOT_END);
  }

  /** 把出现在明示位置的自然短语转换为检索槽；表达式与其余关键字仍交给原语法。 */
  function scan(words, slots, canonical, fail) {
    const head = words[0];
    if (head?.kind !== "word") return words;
    const invitation = canonical(head.text) === head.text ? slots.find(head, "咱们先做一次", "start") : null;
    const opener = invitation?.spelling;
    let op = head;
    let cursor = 1;
    if (opener === head.text && words[1]?.kind === "word") op = words[cursor++];
    else if (opener) op = piece(head.text.slice(opener.length), head.start + opener.length);
    const operation = canonical(op.text);
    if (operation !== "局部检索" && operation !== "完整检索") return words;
    if (invitation) slots.use(invitation);
    const label = words[cursor];
    const prefix = [op];
    const named = slots.find(label, "卷名叫");
    if (named && words[cursor + 1]?.kind === "name") {
      slots.use(named);
      cursor++;
    }
    if (words[cursor]) prefix.push(words[cursor++]);
    const clauses = [["自", "地址", "起"], ["共", "", "格"]];
    if (operation === "局部检索") clauses.push(["先查", "其中", "格"]);
    clauses.push(["寻找", "值为", "的格子"]);
    for (let i = 0; i < clauses.length; i++) {
      const [key, decoration, tail] = clauses[i];
      const match = scanKeyword(words[cursor], key, decoration, tail, slots, canonical);
      if (!match) break;
      const start = words[cursor].start;
      if (match.badSuffix !== undefined) fail("检索的「" + key + "」有未登记的数值后缀。", start + match.badSuffix);
      prefix.push(piece(match.spelling, start));
      if (match.number) prefix.push(piece(match.number, start + match.numberOffset, "number"));
      if (match.decoration) slots.use(match.decoration);
      if (match.tail) slots.use(match.tail);
      cursor++;
      const begin = cursor;
      const next = clauses[i + 1];
      while (cursor < words.length) {
        const prior = words[cursor - 1];
        const complete = cursor === begin ? !!match.number : canEndExpression(prior, canonical);
        if (next && complete && scanKeyword(words[cursor], ...next, slots, canonical)) break;
        cursor++;
      }
      let end = cursor;
      const final = words[end - 1];
      const operand = words[end - 2];
      const closesOperand = operand?.kind === "number" || operand?.kind === "name" || operand?.text === ")" || operand?.text === "]";
      const ending = slots.find(final, tail);
      if (end - begin > 1 && closesOperand && ending) {
        slots.use(ending);
        end--;
      }
      prefix.push(...words.slice(begin, end));
    }
    return [...prefix, ...words.slice(cursor)];
  }

  /** 只有已经看到表达式末尾，连写关键词才有资格开启下一检索槽。 */
  function canEndExpression(word, canonical) {
    if (word.kind === "number" || word.kind === "name" || word.text === ")" || word.text === "]") return true;
    if (word.kind !== "word") return false;
    const operator = canonical(word.text);
    return !/[!+*/%<>=&|-]/u.test(operator) && operator !== "并非" && operator !== "等同于" && operator !== "不等于";
  }

  /** 查找当前检索槽的旧词或这个槽专用的自然前缀。 */
  function scanKeyword(word, key, decoration, tail, slots, canonical) {
    if (word?.kind !== "word") return null;
    if (canonical(word.text) === key) return {spelling: word.text};
    const joined = /^([\u4e00-\u9fff]+)([0-9]+)([\u4e00-\u9fff]*)$/u.exec(word.text);
    const lead = joined ? joined[1] : word.text;
    const marker = slots.find(piece(lead, word.start), decoration, "end");
    const spelling = marker ? lead.slice(0, -marker.spelling.length) : lead;
    if (canonical(spelling) !== key) return null;
    if (!joined) return {spelling, decoration: marker};
    const suffixOffset = lead.length + joined[2].length;
    const suffix = piece(joined[3], word.start + suffixOffset);
    const ending = slots.find(suffix, tail);
    if (suffix.text && !ending) {
      const prefix = slots.find(suffix, tail, "start");
      return {badSuffix: suffixOffset + (prefix?.spelling.length ?? 0)};
    }
    return {spelling, number: joined[2], numberOffset: lead.length, decoration: marker, tail: ending};
  }

  /** 用作主语的账目也能说明初值或新值，仍由同一套赋值和范围检查接手。 */
  function subjectAssignment(words) {
    const [subject, verb] = words;
    if (subject?.kind !== "name" || verb?.kind !== "word") return words;
    const count = /^从([零一二三四五六七八九十两0-9]+)起算$/u.exec(verb.text);
    if (count) {
      const value = piece(count[1], verb.start + 1, /^\d/u.test(count[1]) ? "number" : "word");
      return [keyword("把", subject), subject, keyword("记作", verb), value, ...words.slice(2)];
    }
    const predicate = /^(暂取|此时取|起初是)/u.exec(verb.text);
    if (!predicate) return words;
    const value = verb.text.slice(predicate[0].length);
    const rest = words.slice(2);
    if (value) rest.unshift(piece(value, verb.start + predicate[0].length, /^\d/u.test(value) ? "number" : "word"));
    return [keyword("把", subject), subject, keyword("记作", verb), ...rest];
  }

  /** 翻译记账句式；两个明确的自然边界分别保留，缺项仍由原有边界门禁拒绝。 */
  function assignment(words, slots, canonical, fail) {
    const [head, name, verb] = words;
    const {find, use} = slots;
    const from = find(head, "从");
    if (from && name?.text === "[") {
      const readIndex = words.findIndex((word, i) => i > 2 && words[i - 1].text === "]" && find(word, "读出"));
      if (readIndex > 0) {
        const target = words[readIndex + 1];
        if (target?.kind !== "name") fail("读出地址后须明确写入的「名称」。", target?.start ?? words[readIndex].start);
        use(from);
        use(find(words[readIndex], "读出"));
        return assigned(head, target, words[readIndex], words.slice(1, readIndex), words.slice(readIndex + 2),
          slots, canonical, fail);
      }
    }
    if (head?.kind !== "word" || head.text !== "把") return words;
    if (!name || !NAME.test(name.text)) fail("请用「名称」指定要记账的变量。", name?.start ?? head.start);
    if (verb?.text === "加一" || verb?.text === "减一") {
      const op = verb.text === "加一" ? "+" : "-";
      return assigned(head, name, verb, [name, keyword(op,verb),piece("1",verb.start,"number",true)], words.slice(3), slots, canonical, fail);
    }
    const advance = find(verb, "推进", "start");
    if (advance) {
      const length = use(advance);
      const operands = [name, keyword("+", verb)];
      if (length < verb.text.length) {
        const amount = piece(verb.text.slice(length), verb.start + length);
        const count = naturalNumber(amount, fail);
        if (count === amount) fail("「推进」后请写明距离或个数。", amount.start);
        operands.push(count);
      }
      return assigned(head, name, verb, operands, words.slice(3), slots, canonical, fail);
    }
    const book = find(verb, "记作", "start");
    if (!book) fail("记账名称后须使用「记作」。", verb?.start ?? name.start);
    const length = use(book);
    const expression = [];
    const attached = verb.text.slice(length);
    if (attached) {
      if (/^[0-9]+$/u.test(attached)) expression.push(piece(attached, verb.start + length, "number"));
      else {
        const operand = piece(attached, verb.start + length);
        const number = naturalNumber(operand, fail);
        if (number === operand) fail("「记作」后可紧接数值或「名称」，也可另写一个表达式。", operand.start);
        expression.push(number);
      }
    }
    return assigned(head, name, verb, expression, words.slice(3), slots, canonical, fail);
  }

  /** 明示双边界的各种记账形式归约到同一条赋值，保留边界类型与证据名。 */
  function assigned(head, name, verb, expression, words, slots, canonical, fail) {
    const result = [keyword("不是", head), name, keyword("而是", verb)];
    const boundaries = [];
    const {find, use} = slots;
    let readingExpression = true;
    for (let i = 0; i < words.length; i++) {
      const word = words[i];
      const prior = expression.at(-1);
      // 表达式还在等待操作数时，与限定词同形的名称照常求值。
      const afterOperand = prior && canEndExpression(prior, canonical) && !slots.infixMeaning(prior, expression.at(-2));
      const canStartBoundary = !readingExpression || afterOperand;
      const within = canStartBoundary && (find(word, "只记录", "start") || find(word, "只算", "start"));
      const excludes = canStartBoundary && find(word, "范围不含", "start");
      const inference = canStartBoundary && (find(word, "还须另查", "start") || find(word, "也不说明", "start"));
      const consequence = canStartBoundary && find(word, "也不因此产生", "start");
      if (within || excludes) {
        const scope = boundaryName(words, i, use(within || excludes), fail);
        i += scope.consumed;
        readingExpression = false;
        const scopedName = within ? keyword(scope.name.text + "以外", scope.name) : scope.name;
        boundaries.push(keyword("但不能据此定案", word), keyword("且不代表", word), scopedName);
      } else if (inference || consequence) {
        const claim = boundaryName(words, i, use(inference || consequence), fail);
        i += claim.consumed;
        readingExpression = false;
        boundaries.push(keyword(inference ? "且不能推出" : "且不必然导致", word), claim.name);
      } else {
        if (word.kind === "word" && canonical(word.text) === "但不能据此定案") readingExpression = false;
        const destination = readingExpression ? expression : boundaries;
        destination.push(word);
      }
    }
    return [...result, ...naturalExpression(expression, fail, slots), ...boundaries];
  }

  /** 将自然限定词后的原句内容作为一份有名称的边界证据。 */
  function boundaryName(words, index, prefixLength, fail) {
    const word = words[index];
    const remainder = word.text.slice(prefixLength);
    if (remainder) return {name: piece(remainder, word.start + prefixLength), consumed: 0};
    const following = words[index + 1];
    if (!following || !NAME.test(following.text)) fail("须写明本条限定的具体范围。", word.start + prefixLength);
    return {name: following, consumed: 1};
  }

  /** 拆解明确的把字句。引号围起的名称不分词，连写时只在记作谓词上分界。 */
  function bookWords(words, known, slots) {
    const first = words[0];
    if (first?.kind !== "word" || known.has(first.text)) return words;
    const start = slots.find(first, "把", "start");
    if (!start) return words;
    const length = slots.use(start);
    const result = [keyword("把", first)];
    const rest = first.text.slice(length);
    if (!rest) return [...result, ...words.slice(1)];
    const offset = first.start + length;
    let predicate = -1;
    if (!slots.find(words[1], "记作", "start")) {
      for (let i = 1; i < rest.length; i++) {
        if (slots.find(piece(rest.slice(i), offset + i), "记作", "start")) {
          predicate = i;
          break;
        }
      }
    }
    if (predicate < 0) return [...result, piece(rest, offset), ...words.slice(1)];
    return [...result, piece(rest.slice(0, predicate), offset), piece(rest.slice(predicate), offset + predicate), ...words.slice(1)];
  }

  /** 「再把／再从」连接按原顺序办理的各笔赋值。只读一次句末双界，再逐笔交给赋值门禁。 */
  function coordinatedAssignments(words, end, slots, known, canonical, fail, quota) {
    let start = 0;
    let nextHead;
    const actions = [];
    for (let i = 1; i < words.length - 1; i++) {
      if (words[i].kind !== "comma") continue;
      const joiner = words[i + 1];
      const move = slots.find(joiner, "再把");
      const read = slots.find(joiner, "再从");
      if (!move && !read) continue;
      const action = words.slice(start, i);
      if (nextHead) action[0] = nextHead;
      actions.push(action);
      slots.use(move || read);
      nextHead = keyword(move ? "把" : "从", joiner);
      start = i + 1;
    }
    if (!actions.length) return null;
    const last = words.slice(start);
    last[0] = nextHead;
    actions.push(last);
    const rows = actions.map(action => {
      const clause = action.filter(word => word.kind !== "comma");
      const booked = bookWords(clause, known, slots);
      const row = assignment(booked, slots, canonical, fail);
      if (row === booked) fail("连写的每一项都须写明赋值、移位或读数动作。", clause[0].start);
      return row;
    });
    const boundary = word => canonical(word.text) === "但不能据此定案";
    const lastRow = rows.at(-1);
    const index = lastRow.findIndex(boundary);
    if (index < 0 && !slots.writeAgreement) fail("连写的各笔赋值须在句末共同写明两项不同的限定。", end);
    const shared = index < 0 ? scopedBounds(lastRow[0]) : lastRow.slice(index);
    if (index < 0) lastRow.push(...shared);
    if (shared.length * rows.length > limits.source) quota("共同限定展开后超过源码上限。", end);
    for (const row of rows.slice(0, -1)) {
      const early = row.find(boundary);
      if (early) fail("这笔赋值有自己的限定，请在此处断句后再写下一笔。", early.start);
      row.push(...shared);
    }
    return rows;
  }

  /** 识别自然表达式中的常用整数。引号内的名称以及普通标识照旧。 */
  function naturalNumber(word, fail) {
    if (word.kind !== "word") return word;
    let numeral = word.text;
    if (numeral.endsWith("个码元") || numeral.endsWith("个词元")) numeral = numeral.slice(0, -3);
    else if (COUNTERS.has(numeral.at(-1))) numeral = numeral.slice(0, -1);
    if (!NUMERAL.test(numeral)) return word;
    const text = numeral.replace(/^[正负]/u, "");
    const sign = numeral.startsWith("负") ? "-" : "";
    let value;
    if (/^[0-9]+$/u.test(text)) value = text;
    else if (text === "两") value = 2;
    else if (text.length === 1 && DIGITS.includes(text)) value = DIGITS.indexOf(text);
    else {
      const match = TENS.exec(text);
      if (!match) fail("这里的中文数词须为零到九十九的整数，可以加「负」。更大的整数请用阿拉伯数字。", word.start);
      const tens = match[1] ? DIGITS.indexOf(match[1]) : 1;
      const units = match[2] ? DIGITS.indexOf(match[2]) : 0;
      value = tens * 10 + units;
    }
    return piece(sign + value, word.start, "number", true);
  }

  /** 数字与紧贴的量词可能由旧词法分开，归约只在自然表达式的数字位置进行。 */
  function naturalExpression(words, fail, slots) {
    const result = [];
    for (let i = 0; i < words.length; i++) {
      const word = words[i];
      const counter = words[i + 1];
      if (word.kind === "number" && !word.generated && counter?.kind === "word" &&
          COUNTERS.has(counter.text) && counter.start === word.start + word.text.length) i++;
      result.push(naturalNumber(slots.infix(word, result.at(-1)), fail));
    }
    return result;
  }

  /** 条件本来就按非零取真。「不为零」把谓语读全，仍在分支处只计算一次原式。 */
  function truthExpression(words, slots, conditions, fail, end) {
    const nested = words.find(word => word.kind === "name" && conditions.names.has(word.text));
    if (nested) fail("「" + nested.text + "」是命名条件，请整项引用，或在此写出它所指的条件式。", nested.start);
    const predicate = slots.find(words.at(-1), "不为零");
    if (!predicate) return naturalExpression(words, fail, slots);
    if (words.length === 1) fail("「不为零」之前须写明要检查的量。", end);
    slots.use(predicate);
    return naturalExpression(words.slice(0, -1), fail, slots);
  }

  /** 读取两种自然记栏句式共有的输出端口，列名按原有标识规则核验。 */
  function outputColumn(words, mark, marker, slots, fail) {
    const memo = words[mark];
    const length = slots.use(marker);
    const attached = memo.text.slice(length);
    const tail = words.slice(mark + 1);
    if (attached) tail.unshift(piece(attached, memo.start + length));
    const [first, ending] = tail;
    const separated = slots.find(ending, "那一栏");
    if (tail.length === 2 && NAME.test(first.text) && separated) {
      slots.use(separated);
      return first;
    }
    const joined = slots.find(first, "那一栏", "end");
    if (tail.length === 1 && joined) {
      const name = first.text.slice(0, -joined.spelling.length);
      if (NAME.test(name)) {
        slots.use(joined);
        return piece(name, first.start);
      }
    }
    fail("请写明结果落在「记在名称那一栏」的哪一栏。", memo.start);
  }

  /** 抄数和计算都使用同一条输出指令，带括号的查询照原表达式语法核对。 */
  function calculation(words, operators, known, slots, fail) {
    const head = words[0];
    const asking = slots.find(head, "算算", "start");
    if (!asking && head?.text !== "把") return words;
    // 名称和记账谓词已定时，值表达式中的同形词由赋值句式处理。
    if (!asking && NAME.test(words[1]?.text ?? "") &&
        (slots.find(words[2], "记作", "start") || slots.find(words[2], "推进"))) return words;
    const marker = asking ? "把结果记在" : "记在";
    const firstMarker = asking ? 1 : 2;
    const mark = words.findLastIndex((word, i) => i >= firstMarker && slots.find(word, marker, "start"));
    if (mark < 0) {
      if (asking) fail("算完后请用「把结果记在名称那一栏」指定输出。", head.start);
      return words;
    }
    const target = outputColumn(words, mark, slots.find(words[mark], marker, "start"), slots, fail);
    const expr = words.slice(1, mark);
    if (asking) {
      const length = slots.use(asking);
      const attached = head.text.slice(length);
      if (attached) expr.unshift(piece(attached, head.start + length));
      const last = expr.at(-1);
      const remainder = slots.find(last, "还剩多少", "end");
      if (!remainder) {
        fail("请在算式后写「还剩多少」，再指定输出栏。", last?.start ?? head.start);
      }
      expr.pop();
      const body = last.text.slice(0, -slots.use(remainder));
      if (body) expr.push(piece(body, last.start));
      if (!expr.length) fail("「算算」后须有一个表达式。", head.start);
    }
    const hasOperator = expr.some((word, i) => {
      if (word.kind === "symbol") return ARITHMETIC.has(word.text);
      if (word.kind !== "word" || !operators.includes(word.text)) return false;
      return known.has(word.text) || (i > 0 && i + 1 < expr.length);
    });
    const namedValue = expr.length === 1 && expr[0].kind === "name";
    const query = expr[1]?.text === "(" && known.has(expr[0].text) && expr.at(-1).text === ")";
    if (!namedValue && !query && !hasOperator && !splitJoinedOperation(expr, operators, fail) && !asking) {
      fail("记栏时请用「」标出要抄的名称，或写明要查询或计算的式子。", expr[0]?.start ?? head.start);
    }
    const condition = expr.find(word => word.kind === "word" && !known.has(word.text) && CONDITIONAL.test(word.text));
    if (condition) fail("算式中发现条件或否定。请写成肥龙语表达式，或用「」标出名称。", condition.start);
    return [piece("记录指纹", head.start, "word", true), target, piece("而是", words[mark].start, "word", true),
      ...naturalExpression(expr, fail, slots)];
  }

  /** 仅在运算词连写且切分唯一时拆词。多处可切分的名称可用「」消歧。 */
  function splitJoinedOperation(expr, operators, fail) {
    let match;
    for (let i = 0; i < expr.length; i++) {
      const word = expr[i];
      if (word.kind !== "word") continue;
      for (const spelling of operators) {
        const boundary = word.text.indexOf(spelling);
        if (boundary < 0) continue;
        if (match || word.text.indexOf(spelling, boundary + spelling.length) >= 0) {
          fail("连写的运算有多个可能词界，请用空格分开运算，或用「」标出名称。", word.start + boundary);
        }
        match = {index: i, word, spelling, boundary};
      }
    }
    if (!match) return false;
    const {index, word, spelling, boundary} = match;
    const tail = boundary + spelling.length;
    const pieces = [];
    if (boundary) pieces.push(piece(word.text.slice(0, boundary), word.start));
    pieces.push(piece(spelling, word.start + boundary));
    if (tail < word.text.length) pieces.push(piece(word.text.slice(tail), word.start + tail));
    expr.splice(index, 1, ...pieces);
    return true;
  }

  /** 单次业务段显式开工且显式收账。空心跳仅适配宿主所需的第二入口。 */
  function oneShot(records, slots, known, canonical, fail, eof,
    first = records.find(record => record.words?.length && !record.declaration)) {
    const head = first?.words[0];
    const opening = slots.find(head, "开工时");
    if (!opening || canonical(head.text) !== head.text) return null;
    slots.use(opening);
    const begins = first.words[1]?.kind === "comma" ? 2 : 1;
    records.splice(records.indexOf(first), 0, {
      words: [piece("门禁", head.start, "word", true), piece("初始化", head.start, "word", true)],
      end: head.start,
      generatedEntry: true,
    });
    first.words = first.words.slice(begins);
    let closing = null;
    for (const record of records.slice(records.indexOf(first))) {
      if (record.generatedEntry || !record.words?.length) continue;
      const token = record.words[0];
      if (closing !== null) fail("已经收账，后面只能写旁白或注释。", token.start);
      if (!slots.find(token, ONE_SHOT_END, "start")) continue;
      const finished = ending(record.words, known, canonical, record.styled, slots);
      const closed = slots.find(finished[0], ONE_SHOT_END);
      if (finished.length === 1 && closed) {
        slots.use(closed);
        record.words = [piece("证据链统一归档", token.start, "word", true)];
        closing = token.start;
      }
    }
    if (closing === null) fail("开工段缺少收账句「这笔账就算到这里」。", eof);
    records.push(
      {words: [piece("门禁", eof, "word", true), piece("心跳", eof, "word", true)], end: eof, generatedEntry: true},
      {words: [piece("证据链统一归档", eof, "word", true)], end: eof},
    );
    return {opening: head.start, closing};
  }

  /** 范围声明放在案首。引语可穿插在业务句之间，按原文顺序随收账回执签发。 */
  function selfRequest(records, slots, known, canonical, proseCanonical, fail, eof) {
    const sentences = records.filter(record => record.words?.length && !record.declaration);
    const first = sentences[0]?.words[0];
    if (!first) return null;
    const text = record => {
      if (!record?.words.every(word => word.kind === "word" || word.kind === "comma")) return "";
      return record.words.map(word => word.text).join("");
    };
    const begin = text(sentences[0]);
    const end = text(sentences[1]);
    const opening = begin.split("，").map(proseCanonical);
    const [statement, request] = SELF_REPORT_STARTS;
    const declares = opening.length === 2 && opening[0] === statement && opening[1] === SELF_REPORT_DECLARATION;
    const requests = opening.length === 1 && opening[0] === request;
    if (!declares && !requests) return null;
    const scope = end.split("，").map(proseCanonical);
    const bounded = SELF_REPORT_LIMITS.some(([run, limit]) => scope.length === 2 && scope[0] === run && scope[1] === limit);
    if (!bounded) {
      const site = sentences[2]?.words[0] ?? sentences[1]?.words[0] ?? first;
      fail("自述申请须闭合在当前这段源码的单次运行范围。", site.start);
    }
    const preface = `${begin}。${end}。`;
    const body = sentences.slice(2);
    const firstAction = body.find(record => record.words[0].kind !== "paragraph");
    let business = null;
    if (firstAction) {
      business = oneShot(records, slots, known, canonical, fail, eof, firstAction);
      if (!business) fail("自述中的第一条业务语句须以「开工时」开头。", firstAction.words[0].start);
      sentences[0].words = [];
      sentences[1].words = [];
    } else {
      for (const [record, entry] of [[sentences[0], "初始化"], [sentences[1], "心跳"]]) {
        const start = record.words[0].start;
        const label = [piece("门禁", start, "word", true), piece(entry, start, "word", true)];
        const end = [piece("证据链统一归档", start, "word", true)];
        records.splice(records.indexOf(record), 1, {words: label, end: record.end}, {words: end, end: record.end});
      }
    }
    // 先核对收账位置，让写在收账之后的引语仍在原处报错，再从指令流中取走正文。
    const paragraphs = [];
    for (const record of body) {
      const quote = record.words[0];
      if (quote?.kind !== "paragraph") continue;
      paragraphs.push(quote.text);
      record.words = [];
    }
    return {closing: business?.closing ?? first.start, preface, paragraphs, business};
  }

  /** 自述案首逐行照录，引语标签是唯一可以换词的部分。 */
  function protectPreface(lines, ranges, rewriteTerms, opening) {
    const preface = [];
    const labels = rewriteTerms.filter(([start, , term]) => start < opening && term === "我说");
    let nextLabel = 0;
    for (const {text, start} of lines) {
      if (start >= opening) break;
      const end = Math.min(start + text.length, opening);
      let cursor = start;
      while (nextLabel < labels.length && labels[nextLabel][0] < end) {
        const [labelStart, labelEnd] = labels[nextLabel++];
        if (cursor < labelStart) preface.push([cursor, labelStart]);
        cursor = labelEnd;
      }
      if (cursor < end) preface.push([cursor, end]);
    }
    return preface.concat(ranges.filter(([start]) => start >= opening));
  }

  /** 编织逻辑行与逐 UTF-16 列映射。改写关键字映射到原触发词，行尾映射到原句界。 */
  function render(records, locate) {
    const lines = [];
    const offsets = [];
    let size = 0;
    for (const record of records) {
      const words = record.comment ? [record.comment] : record.words;
      if (!words.length) continue;
      if (lines.length === limits.lines) problem("QuotaError", "案卷超过逻辑行数上限。", locate(words[0].start));
      if (lines.length) size++;
      const spans = [];
      let length = 0;
      for (const word of words) {
        if (length) {
          spans.push(word.start);
          size++;
        }
        if (size + word.text.length > limits.source) {
          const withinWord = word.generated ? 0 : Math.max(0, limits.source - size);
          problem("QuotaError", "归约后的案卷超过源码长度上限。", locate(word.start + withinWord));
        }
        size += word.text.length;
        for (let i = 0; i < word.text.length; i++) spans.push(word.start + (word.generated ? 0 : i));
        length += word.text.length + Number(length > 0);
      }
      spans.push(record.end);
      offsets.push(spans);
      lines.push(words.map(word => word.text).join(" "));
    }
    return {text: lines.join("\n"), offsets};
  }

  /** 收集整行声明交给共享词表，词序与行列以物理源文件为准。 */
  function vocabularyFor(lines, vocabulary) {
    if (!vocabulary) return FeilongWords.profile("", vocabulary);
    const headers = lines.map(({text}) => FeilongWords.isDeclaration(text) ? text : "");
    return FeilongWords.profile(headers.join("\n"), vocabulary);
  }

  /** 判断当前物理行有行文标记，已登记的完整拼法优先于自然句首套语。 */
  function usesProse(text, canonical, forms, proseCanonical) {
    const code = text.split("#", 1)[0].trim();
    if (PUNCTUATION.test(code) || isNote(code, proseCanonical)) return true;
    const head = code.split(/[ \t]/, 1)[0];
    if (canonical(head) !== head) return false;
    if (PROSE_PREFIXES.some(term => forms(term).some(word => head.startsWith(word)))) return true;
    if (PROSE_HEADS.some(term => forms(term).includes(head))) return true;
    return forms("吧").some(word => {
      if (!code.endsWith(word)) return false;
      const closing = code.slice(0, -word.length).trimEnd();
      return CLOSED_STATEMENTS.has(canonical(closing)) ||
        forms("本段办结").includes(closing) || forms(ONE_SHOT_END).includes(closing);
    });
  }

  /** 先一遍扫描注释外的候选标记，普通案卷直接交还原编译器，不为其复制物理行。 */
  function hasCandidate(source) {
    if (!candidatePattern) {
      const prefixes = PROSE_PREFIXES.flatMap(FeilongWords.forms).join("|");
      const heads = PROSE_HEADS.flatMap(FeilongWords.forms).join("|");
      const endings = FeilongWords.forms("吧").join("|");
      const declarationWords = FeilongWords.forms("同义").join("|");
      const notes = FeilongWords.forms("旁白").join("|");
      candidatePattern = new RegExp(
        String.raw`#[^\r\n]*|${PUNCTUATION.source}|^[ \t]*(?:(?:${declarationWords})(?=[ \t#\r\n]|$)|${prefixes}|(?:${heads})(?=[ \t#\r\n]|$)|(?:${notes})[ \t]*:)|(?:${endings})[ \t]*(?=#|[\r\n]|$)`,
        "gmu",
      );
    }
    for (const match of source.matchAll(candidatePattern)) {
      if (match[0][0] !== "#") return true;
    }
    return false;
  }

  /** 未使用行文写法时返回 null，由原入口完整处理；行文原件和归约结果都受配额约束。 */
  function read(original, vocabulary) {
    if (original.length > limits.source) problem("QuotaError", "案卷超过源码长度上限。", {line: 1, column: 1});
    if (!hasCandidate(original)) return null;
    const originalLines = original.split(/\r\n|\r|\n/).map(text => ({text, start:0}));
    const originalPosition = locateLines(original, originalLines);
    if (originalLines.length > limits.lines) problem("QuotaError", "案卷超过物理行数上限。", {line: 1, column: 1});
    const reply = FeilongReply.read(originalLines, originalPosition,
      (detail, offset) => problem("GateCheckFailedError", detail, originalPosition(offset)));
    if (reply) {
      return compiledProse(original, reply.records, originalPosition, reply, reply.ranges, reply.terms);
    }
    const reading = FeilongReading.prepare(original, limits.source,
      (code, detail, offset) => problem(code, detail, originalPosition(offset)));
    const source = reading ? reading.text : original;
    const lines = reading ? source.split(/\r\n|\r|\n/).map(text => ({text, start:0})) : originalLines;
    const {canonical, custom, forms, proseCanonical, headers} = vocabularyFor(lines, vocabulary);
    if (!lines.some(({text}) => usesProse(text, canonical, forms, proseCanonical))) return null;
    if (reading) locateLines(source, lines);
    const locate = reading ? pos => originalPosition(reading.offset(pos)) : originalPosition;
    let protectedRanges = [];
    const known = new Set([...FeilongWords.groups.flat(), ...Object.keys(vocabulary ?? {}), ...(custom?.keys() ?? [])]);
    const rewriteTerms = [];
    const slots = proseSlots(forms, rewriteTerms, canonical, proseCanonical);
    const titles = [];
    const records = sentences(lines, locate, protectedRanges, known, proseCanonical, rewriteTerms, titles);
    if (headers.size) {
      const firstBody = records.find(record => record.words?.length && !record.declaration);
      const lateHeader = firstBody && records.find(record => record.declaration && record.words[0].start > firstBody.words[0].start);
      if (lateHeader) problem("VocabularyError", "同义声明应写在第一条业务语句之前。", locate(lateHeader.words[0].start));
    }
    const fail = (message, offset) => problem("GateCheckFailedError", message, locate(offset));
    const quota = (message, offset) => problem("QuotaError", message, locate(offset));
    const operators = FeilongWords.groups.filter(group => ARITHMETIC.has(group[0])).flatMap(group => group.slice(1));
    operators.push(...forms("除以"), ...forms("模"));
    if (custom) {
      for (const [alias, word] of custom) {
        if (ARITHMETIC.has(word)) operators.push(alias);
      }
    }
    for (const record of records) {
      if (record.words) record.words = withoutAsides(record.words, slots, canonical, proseCanonical, fail);
    }
    const conditions = {names: new Set(), local: new Map()};
    for (const {words} of records) {
      if (words?.[1]?.kind === "name" && conditionHead(words[0], slots)) conditions.names.add(words[1].text);
    }
    const introduction = selfRequest(records, slots, known, canonical, proseCanonical, fail, source.length);
    const oneTime = introduction ? introduction.business : oneShot(records, slots, known, canonical, fail, source.length);
    let selfReport = null;
    if (introduction) {
      selfReport = locate(introduction.closing);
      if (introduction.paragraphs.length) {
        selfReport.preface = introduction.preface;
        selfReport.paragraphs = introduction.paragraphs;
      }
      if (oneTime) {
        selfReport.business = true;
      }
      protectedRanges = protectPreface(lines, protectedRanges, rewriteTerms, oneTime?.opening ?? source.length);
    }
    let callAgreement;
    let sharedWriteAgreement = false;
    const logical = introduction && !oneTime ? records : records.flatMap(record => {
      if (record.callAgreement) {
        const list = record.callAgreement;
        for (let i = 0; i < gateActions.length; i++) {
          if (!list[i] || canonical(list[i].text) !== gateActions[i]) fail("交接清单第 " + (i + 1) + " 项应是「" + gateActions[i] + "」。", list[i]?.start ?? record.end);
        }
        if (list.length !== gateActions.length) fail("回滚办完后就该预演了，清单里多写了一项。",list[gateActions.length].start);
        callAgreement = list;
        return [];
      }
      if (record.useList) {
        if (!callAgreement) fail("这个部门还没有登记交接清单。",record.useList.start);
        const here = record.useList;
        const rows = [[here], ...callAgreement.map(action => [keyword(action.text,here)]),
          ["进行","dry-run","以检验一致性"].map(word => keyword(word,here)),
          [keyword("先灰度再放量",here),record.destination]];
        return rows.map(words => ({words,end:record.end}));
      }
      if (record.writeAgreement) {
        slots.writeAgreement = true;
        if (record.sharedWriteAgreement) sharedWriteAgreement = true;
        return [];
      }
      if (record.declaration || !record.words?.length) return [record];
      if (record.words[0].kind === "paragraph") {
        fail("写引语前，请先写自述开场和本次运行的范围声明。", record.words[0].start);
      }
      const requested = request(record.words, known, slots);
      const styled = record.styled || requested.length !== record.words.length || requested[0] !== record.words[0] ||
        requested.some(word => word.kind === "comma" || word.kind === "name");
      const sentence = ending(requested, known, canonical, styled, slots);
      const finished = subjectAssignment(sentence);
      if (!finished.length) fail("请求句缺少可执行语句。", record.end);
      if (defineCondition(finished, record.end, slots, conditions, known, canonical, fail, quota)) return [];
      const coordinated = coordinatedAssignments(finished, record.end, slots, known, canonical, fail, quota);
      if (coordinated) return coordinated.map(words => ({words, end: record.end}));
      const proceedingsLines = proceedings(finished, record, slots, canonical, conditions, fail);
      const words = proceedingsLines?.[0] ?? finished.filter(word => word.kind !== "comma");
      if (canonical(words[0].text) === "门禁域") {
        conditions.local.clear();
        slots.writeAgreement = sharedWriteAgreement;
        callAgreement = undefined;
      }
      if (oneTime && !record.generatedEntry && ["门禁", "门禁域"].includes(canonical(words[0].text))) {
        fail("开工段使用本次业务入口，不能另外声明门禁或门禁域。", words[0].start);
      }
      if (proceedingsLines) return proceedingsLines.map(words => ({words, end: record.end}));
      let body = words;
      if (words[0].kind === "word" && !known.has(words[0].text)) {
        const booked = bookWords(words, known, slots);
        body = calculation(booked, operators, known, slots, fail);
        if (body === booked) {
          body = assignment(booked, slots, canonical, fail);
          if (body !== booked && !body.some(word => canonical(word.text) === "但不能据此定案")) {
            if (slots.writeAgreement) body.push(...scopedBounds(body[0]));
            else if (finished !== sentence) {
              problem("ExtrapolationPanic", "这笔记数缺少本次运算和用途两项限定。", locate(body[0].start));
            }
          }
        }
      }
      record.words = scan(body, slots, canonical, fail);
      return [record];
    });
    if (reading) {
      // 合并同一原句的保护区，排除由展开词产生的空区间和重叠的同义改写位置。
      const mapped = protectedRanges.map(([a,b]) => [reading.offset(a),reading.offset(b)]);
      protectedRanges = [];
      for (const range of mapped.concat(reading.protectedRanges).sort((a,b) => a[0]-b[0])) {
        if (range[0] === range[1]) continue;
        const previous = protectedRanges.at(-1);
        if (previous && range[0] <= previous[1]) previous[1] = Math.max(previous[1],range[1]);
        else protectedRanges.push(range);
      }
      const terms = rewriteTerms.map(([a,b,...term]) => [reading.offset(a),reading.offset(b),...term]);
      terms.sort((a,b) => a[0]-b[0]);
      let protection = 0;
      rewriteTerms.length = 0;
      for (const term of terms) {
        if (term[0] >= term[1]) continue;
        while (protection < protectedRanges.length && protectedRanges[protection][1] <= term[0]) protection++;
        if (protection === protectedRanges.length || protectedRanges[protection][0] >= term[1]) rewriteTerms.push(term);
      }
    }
    return compiledProse(original, logical, locate, {selfReport, titles}, protectedRanges, rewriteTerms, originalPosition);
  }

  /** 对话、普通文章和自述共用逻辑行配额与原稿坐标。 */
  function compiledProse(original, logical, locate, {selfReport, titles}, protectedRanges, rewriteTerms, position = locate) {
    const {text, offsets} = render(logical, locate);
    return {
      source:original, text, selfReport, titles, protectedRanges, rewriteTerms,
      /** 将逻辑行中的坐标还原为物理行列。末尾哨兵指向原句界。 */
      point(line, column) {
        const spans = offsets[line - 1];
        if (!spans) return position(original.length);
        return locate(spans[Math.min(column, spans.length) - 1]);
      },
    };
  }

  globalThis.FeilongProse = {read, limits, gateActions, infixPrecedence, countAgreement};
})();
