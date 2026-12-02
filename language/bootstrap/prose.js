// 肥龙语行文层。将明确的句界、旁白和自然句式转成旧编译器接收的逻辑行。
(() => {
  "use strict";

  // 原文与归约后的逻辑行共享编译器源码尺寸上限。
  const limits = Object.freeze({source: 65536, lines: 2048});
  const PUNCTUATION = /[。；，、？！「」“”《》（）：…—]/u;
  const CALCULATE = "算算";
  const opener = String.raw`(?:现在(?=[ \t请])|接下来(?=[ \t])|请|先?把|${CALCULATE}|(?:咱们|我们)(?:先|再)?做一次|这不是一段普通文本|开工时|这笔账就算到这里)`;
  const OPENER = new RegExp("^" + opener, "u");
  const CANDIDATE = new RegExp(
    String.raw`#[^\r\n]*|${PUNCTUATION.source}|^[ \t]*(?:${opener}|(?:旁白|随记)[ \t]*:)|(?:吧|即可)[ \t]*(?=#|[\r\n]|$)`,
    "gmu",
  );
  const NAME = /^[A-Za-z_\u4e00-\u9fff][A-Za-z0-9_\u4e00-\u9fff]*$/u;
  const CODE = /[ \t]+|dry-run(?![A-Za-z0-9_\u4e00-\u9fff])|[0-9]+|[A-Za-z_\u4e00-\u9fff][A-Za-z0-9_\u4e00-\u9fff]*|==|!=|<=|>=|&&|\|\||[+*/%()\[\]!<>=-]/gy;
  const NOTE = /^(?:(?:旁白|随记)[ \t]*[：:]|话说[ \t]*，)/u;
  const SAY = /^我说[ \t]*：[ \t]*/u;
  const SCAN_REQUEST = /^(?:咱们|我们)(?:先|再)?做一次/u;
  const CONDITIONAL = /(?:如果|倘若|假如|除非|只要|一旦|仅当|只有|只在|仅在|否则|不许|不得|不要|不能|不应|不必|不用|不可以|先别|先勿|暂勿|不可|^(?:若|并非|别|勿|暂缓|暂停))/u;
  const END_WORDS = new Set(["吧", "即可"]);
  const ARITHMETIC = new Set(["+", "-", "*", "/", "%"]);
  const DIGITS = "零一二三四五六七八九";
  const NUMERAL = /^[正负]?(?:[零一二两三四五六七八九十百千万亿兆壹贰貳叁參肆伍陆陸柒捌玖拾佰仟廿卅卌又半点]+|[0-9]+)$/u;
  const TENS = /^([一二三四五六七八九])?十([一二三四五六七八九])?$/u;
  const COUNTERS = new Set("把件箱个本册张份支瓶袋盒包只台套辆块枚杯双条");
  const REMAINDER_QUESTION = "还剩多少";
  const OUTPUT_COLUMN = "那一栏";
  const ONE_SHOT_END = "这笔账就算到这里";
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

  /** 双引号内的自述正文按源文照录，句号可在引号内或引号外。 */
  function speechRecord(text, start, index, opening, fail) {
    if (text[opening] !== "“") fail("「我说」的正文须放在中文双引号内。", opening);
    const closing = text.indexOf("”", opening + 1);
    if (closing < 0) fail("「我说」的双引号须在同一物理行内闭合。", opening);
    const paragraph = text.slice(opening + 1, closing);
    const afterQuote = closing + 1;
    const tail = /^[ \t]*。/u.exec(text.slice(afterQuote));
    if (!tail && !paragraph.trimEnd().endsWith("。")) {
      fail("「我说」的句号须放在正文末尾或引号之后。", afterQuote);
    }
    const end = start + afterQuote + (tail?.[0].length ?? 0);
    return {words: [piece(paragraph, start + index, "paragraph")], end};
  }

  /** 将物理文本切成逻辑句，保留注释及原始偏移。只有句末逗号能跨行续写。 */
  function sentences(lines, locate, protectedRanges, known) {
    const records = [];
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
      /** 从本行局部位置发出词法诊断。 */
      const fail = (message, index) => problem("LexicalEvidenceError", message, locate(start + index));
      for (let i = 0; i < text.length;) {
        const character = text[i];
        const speech = !words.length && character === "我" && SAY.exec(text.slice(i));
        if (speech) {
          const record = speechRecord(text, start, i, i + speech[0].length, fail);
          records.push(record);
          protectedRanges.push([start + i, record.end]);
          i = record.end - start;
          continue;
        }
        if (character === "#" || (!words.length && NOTE.test(text.slice(i)))) {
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

  /** 判断整句旁白和可独立删除的内嵌旁白。无标记插话只在名字和记账谓词之间开放。 */
  function withoutAsides(words, canonical, fail) {
    return words.filter((word, i) => {
      if (word.kind !== "aside") return true;
      const text = word.text.trimStart();
      if (NOTE.test(text)) return false;
      if (CONDITIONAL.test(text)) {
        fail("这段括注像是在限制操作，请写成正式条件。仅作说明时可明确使用「（旁白：…）」。", word.start);
      }
      if (words.length === 1) return false;
      const next = words[i + 1];
      const predicate = next?.kind === "word" ? canonical(next.text) : "";
      const definesName = /^记作/u.test(predicate) || predicate === "而是" || predicate === "自";
      const isNameGloss = words[i - 1]?.kind === "name" && definesName;
      if (isNameGloss) return false;
      fail("这里的全角括号可能包含条件或表达式。行内旁白请写「（旁白：…）」；表达式请用半角括号。", word.start);
    });
  }

  /** 削去请求套语，完整的中文标识及词元仍由同一份词表解释。 */
  function request(words, known) {
    let cursor = 0;
    if (words[cursor]?.kind !== "word") return words;
    const first = words[cursor].text;
    if (!known.has(first) && (first === "现在" || first === "接下来")) {
      cursor++;
      if (words[cursor]?.kind === "comma") cursor++;
    }
    const word = words[cursor];
    if (word?.kind !== "word") return words.slice(cursor);
    if (!known.has(word.text) && word.text === "请") {
      cursor++;
      if (words[cursor]?.kind === "comma") cursor++;
    } else if (!known.has(word.text) && word.text.startsWith("请")) {
      const head = word.text.slice(1);
      if (known.has(head) || head.startsWith("把") || head.startsWith(CALCULATE) || SCAN_REQUEST.test(head)) {
        return [piece(head, word.start + 1), ...words.slice(cursor + 1)];
      }
    }
    return words.slice(cursor);
  }

  /** 收束句尾语气，独立的标识「吧」「即可」及词内同字保持原意。 */
  function ending(words, known, canonical, styled) {
    const last = words.at(-1);
    const prior = words.at(-2);
    if (words.length === 1 && last?.kind === "word") {
      const head = last.text.replace(/(?:吧|即可)$/u, "");
      if (head !== last.text && !known.has(last.text) && CLOSED_STATEMENTS.has(canonical(head))) return [piece(head, last.start)];
    }
    if (last?.kind !== "word" || !END_WORDS.has(last.text) || known.has(last.text) || !prior) return words;
    if (canonical(words[0].text) === "转述") return words;
    const isTerminal = CLOSED_STATEMENTS.has(canonical(prior.text)) ||
      prior.text === ")" || prior.text === "]" || prior.kind === "comma" ||
      prior.kind === "name" || prior.kind === "number" ||
      (styled && prior.kind === "word" && !known.has(prior.text));
    return isTerminal ? words.slice(0, -1) : words;
  }

  /** 把出现在明示位置的自然短语转换为检索槽；表达式与其余关键字仍交给原语法。 */
  function scan(words, canonical, fail) {
    const head = words[0];
    if (head?.kind !== "word") return words;
    const opener = canonical(head.text) === head.text ? head.text.match(SCAN_REQUEST)?.[0] : undefined;
    let op = head;
    let cursor = 1;
    if (opener === head.text && words[1]?.kind === "word") op = words[cursor++];
    else if (opener) op = piece(head.text.slice(opener.length), head.start + opener.length);
    const operation = canonical(op.text);
    if (operation !== "局部检索" && operation !== "完整检索") return words;
    const named = /^(?:卷名叫|案卷名叫|名叫)$/u;
    const label = words[cursor];
    const prefix = [op];
    if (label?.kind === "word" && named.test(label.text) && words[cursor + 1]?.kind === "name") cursor++;
    if (words[cursor]) prefix.push(words[cursor++]);
    const clauses = [["自", "地址", "起"], ["共", "", "格"]];
    if (operation === "局部检索") clauses.push(["先查", "其中", "格"]);
    clauses.push(["寻找", "值为", "的格子"]);
    for (let i = 0; i < clauses.length; i++) {
      const [key, decoration, tail] = clauses[i];
      const match = scanKeyword(words[cursor], key, decoration, tail, canonical);
      if (!match) break;
      const start = words[cursor].start;
      if (match.badSuffix !== undefined) fail("检索的「" + key + "」有未登记的数值后缀。", start + match.badSuffix);
      prefix.push(piece(match.spelling, start));
      if (match.number) prefix.push(piece(match.number, start + match.numberOffset, "number"));
      cursor++;
      const begin = cursor;
      const next = clauses[i + 1];
      while (cursor < words.length) {
        const prior = words[cursor - 1];
        const complete = cursor === begin ? !!match.number : canEndExpression(prior, canonical);
        if (next && complete && scanKeyword(words[cursor], ...next, canonical)) break;
        cursor++;
      }
      let end = cursor;
      const final = words[end - 1];
      const operand = words[end - 2];
      const closesOperand = operand?.kind === "number" || operand?.kind === "name" || operand?.text === ")" || operand?.text === "]";
      if (end - begin > 1 && closesOperand && final.kind === "word" && final.text === tail) end--;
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
  function scanKeyword(word, key, decoration, tail, canonical) {
    if (word?.kind !== "word") return null;
    if (canonical(word.text) === key) return {spelling: word.text};
    const joined = /^([\u4e00-\u9fff]+)([0-9]+)([\u4e00-\u9fff]*)$/u.exec(word.text);
    const lead = joined ? joined[1] : word.text;
    let spelling = lead;
    if (decoration && lead.endsWith(decoration)) spelling = lead.slice(0, -decoration.length);
    if (canonical(spelling) !== key) return null;
    if (!joined) return {spelling};
    if (joined[3] && joined[3] !== tail) {
      const knownTail = joined[3].startsWith(tail) ? tail.length : 0;
      return {badSuffix: lead.length + joined[2].length + knownTail};
    }
    return {spelling, number: joined[2], numberOffset: lead.length};
  }

  /** 翻译记账句式；两个明确的自然边界分别保留，缺项仍由原有边界门禁拒绝。 */
  function assignment(words, canonical, fail) {
    const [head, name, verb] = words;
    if (head?.kind !== "word" || head.text !== "把") return words;
    if (!name || !NAME.test(name.text)) fail("请用「名称」指定要记账的变量。", name?.start ?? head.start);
    if (verb?.kind !== "word" || !/^记作/u.test(verb.text)) fail("记账名称后须使用「记作」。", verb?.start ?? name.start);
    const result = [piece("不是", head.start, "word", true), name, piece("而是", verb.start, "word", true)];
    const expression = [];
    const boundaries = [];
    const attached = verb.text.slice(2);
    if (attached) {
      if (/^[0-9]+$/u.test(attached)) expression.push(piece(attached, verb.start + 2, "number"));
      else {
        const operand = piece(attached, verb.start + 2);
        const number = naturalNumber(operand, fail);
        if (number === operand) fail("「记作」后可紧接数值或「名称」，也可另写一个表达式。", operand.start);
        expression.push(number);
      }
    }
    let readingExpression = true;
    for (let i = 3; i < words.length; i++) {
      const word = words[i];
      if (word.kind === "word" && /^(?:只算|仅算)/u.test(word.text)) {
        const scope = boundaryName(words, i, 2, fail);
        i += scope.consumed;
        readingExpression = false;
        boundaries.push(piece("但不能据此定案", word.start, "word", true), piece("且不代表", word.start, "word", true),
          piece(scope.name.text + "以外", scope.name.start, "word", true));
      } else if (word.kind === "word" && word.text.startsWith("也不说明")) {
        const claim = boundaryName(words, i, 4, fail);
        i += claim.consumed;
        readingExpression = false;
        boundaries.push(piece("且不能推出", word.start, "word", true), claim.name);
      } else {
        if (word.kind === "word" && canonical(word.text) === "但不能据此定案") readingExpression = false;
        const destination = readingExpression ? expression : boundaries;
        destination.push(word);
      }
    }
    return [...result, ...naturalExpression(expression, fail), ...boundaries];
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
  function bookWords(words, known) {
    const first = words[0];
    if (first?.kind !== "word" || known.has(first.text)) return words;
    const start = first.text.startsWith("先把") ? "先把" : "把";
    if (!first.text.startsWith(start)) return words;
    const result = [piece("把", first.start + start.length - 1)];
    const rest = first.text.slice(start.length);
    if (!rest) return [...result, ...words.slice(1)];
    const predicate = words[1]?.text.startsWith("记作") ? -1 : rest.indexOf("记作", 1);
    if (predicate < 0) return [...result, piece(rest, first.start + start.length), ...words.slice(1)];
    const offset = first.start + start.length;
    return [...result, piece(rest.slice(0, predicate), offset), piece(rest.slice(predicate), offset + predicate), ...words.slice(1)];
  }

  /** 识别自然表达式中的常用整数。引号内的名称以及普通标识照旧。 */
  function naturalNumber(word, fail) {
    if (word.kind !== "word") return word;
    const numeral = COUNTERS.has(word.text.at(-1)) ? word.text.slice(0, -1) : word.text;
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
  function naturalExpression(words, fail) {
    const result = [];
    for (let i = 0; i < words.length; i++) {
      const word = words[i];
      const counter = words[i + 1];
      if (word.kind === "number" && !word.generated && counter?.kind === "word" &&
          COUNTERS.has(counter.text) && counter.start === word.start + word.text.length) i++;
      result.push(naturalNumber(word, fail));
    }
    return result;
  }

  /** 读取两种自然记栏句式共有的输出端口，列名按原有标识规则核验。 */
  function outputColumn(words, mark, marker, fail) {
    const memo = words[mark];
    const attached = memo.text.slice(marker.length);
    const tail = words.slice(mark + 1);
    if (attached) tail.unshift(piece(attached, memo.start + marker.length));
    const [first, ending] = tail;
    if (tail.length === 2 && NAME.test(first.text) && ending.kind === "word" && ending.text === OUTPUT_COLUMN) return first;
    if (tail.length === 1 && first.kind === "word" && first.text.endsWith(OUTPUT_COLUMN)) {
      const name = first.text.slice(0, -OUTPUT_COLUMN.length);
      if (NAME.test(name)) return piece(name, first.start);
    }
    fail("请写明结果落在「记在名称那一栏」的哪一栏。", memo.start);
  }

  /** 两种自然记栏句式统一发出原有输出指令，求值仍走原表达式解析器。 */
  function calculation(words, operators, known, fail) {
    const head = words[0];
    const asking = head?.kind === "word" && head.text.startsWith(CALCULATE);
    if (!asking && head?.text !== "把") return words;
    const marker = asking ? "把结果记在" : "记在";
    const firstMarker = asking ? 1 : 2;
    const mark = words.findLastIndex((word, i) => i >= firstMarker && word.kind === "word" && word.text.startsWith(marker));
    if (mark < 0) {
      if (asking) fail("算完后请用「把结果记在名称那一栏」指定输出。", head.start);
      return words;
    }
    const target = outputColumn(words, mark, marker, fail);
    const expr = words.slice(1, mark);
    if (asking) {
      const attached = head.text.slice(CALCULATE.length);
      if (attached) expr.unshift(piece(attached, head.start + CALCULATE.length));
      const last = expr.at(-1);
      if (last?.kind !== "word" || !last.text.endsWith(REMAINDER_QUESTION)) {
        fail("请在算式后写「还剩多少」，再指定输出栏。", last?.start ?? head.start);
      }
      expr.pop();
      const body = last.text.slice(0, -REMAINDER_QUESTION.length);
      if (body) expr.push(piece(body, last.start));
      if (!expr.length) fail("「算算」后须有一个表达式。", head.start);
    }
    const hasOperator = expr.some(word => (word.kind === "symbol" && ARITHMETIC.has(word.text)) ||
      (word.kind === "word" && operators.includes(word.text)));
    if (!hasOperator && !splitJoinedOperation(expr, operators, fail) && !asking) {
      fail("计算结果前须写明要做的运算。", expr[0]?.start ?? head.start);
    }
    const condition = expr.find(word => word.kind === "word" && !known.has(word.text) && CONDITIONAL.test(word.text));
    if (condition) fail("算式中发现条件或否定。请写成肥龙语表达式，或用「」标出名称。", condition.start);
    return [piece("记录指纹", head.start, "word", true), target, piece("而是", words[mark].start, "word", true),
      ...naturalExpression(expr, fail)];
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
  function oneShot(records, canonical, fail, eof,
    first = records.find(record => record.words?.length && record.words[0].text !== "同义")) {
    const head = first?.words[0];
    if (head?.kind !== "word" || head.text !== "开工时" || canonical(head.text) !== head.text) return null;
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
      if (record.words.length === 1 && token.kind === "word" && token.text === ONE_SHOT_END) {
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

  /** 自述的范围声明和正文属于案首。没有开工段时沿用独立自述的归档指令。 */
  function selfRequest(records, canonical, fail, eof) {
    const sentences = records.filter(record => record.words?.length);
    const first = sentences[0]?.words[0];
    if (!first) return null;
    const text = record => {
      if (!record?.words.every(word => word.kind === "word" || word.kind === "comma")) return "";
      return record.words.map(word => word.text).join("");
    };
    const begin = text(sentences[0]);
    const end = text(sentences[1]);
    let expected;
    if (/^这不是一段普通文本，(?:而是|这是)可执行的肥龙(?:编程语言|语)$/u.test(begin)) {
      expected = /^这段文本能作为肥龙语运行，(?:不意味着|不代表)所有文本都是合法的肥龙语$/u;
    } else if (/^请把(?:这段话|这段文本)当作肥龙语(?:跑一遍|运行一次)$/u.test(begin)) {
      expected = /^(?:跑通了|运行成功了)，(?:也|仍然)只算(?:这一段|这段文本)$/u;
    }
    if (!expected) return null;
    if (!expected.test(end)) {
      const site = sentences[2]?.words[0] ?? sentences[1]?.words[0] ?? first;
      fail("自述申请须闭合在当前这段源码的单次运行范围。", site.start);
    }
    const preface = `${begin}。${end}。`;
    const paragraphs = [];
    let nextIndex = 2;
    for (; sentences[nextIndex]?.words[0].kind === "paragraph"; nextIndex++) {
      const record = sentences[nextIndex];
      paragraphs.push(record.words[0].text);
      record.words = [];
    }
    const next = sentences[nextIndex]?.words[0];
    if (next) {
      sentences[0].words = [];
      sentences[1].words = [];
      const business = oneShot(records, canonical, fail, eof, sentences[nextIndex]);
      if (!business) {
        fail("自述正文之后只可接一个「开工时」段。", next.start);
      }
      return {closing: business.closing, preface, paragraphs, business};
    }
    const second = sentences[1].words[0];
    for (const [record, site, entry] of [[sentences[0], first, "初始化"], [sentences[1], second, "心跳"]]) {
      const label = [piece("门禁", site.start, "word", true), piece(entry, site.start, "word", true)];
      const end = [piece("证据链统一归档", site.start, "word", true)];
      records.splice(records.indexOf(record), 1, {words: label, end: record.end}, {words: end, end: record.end});
    }
    return {closing: first.start, preface, paragraphs, business: null};
  }

  /** 自述案首逐物理行原样照录，其后的业务语句沿用常规换词。 */
  function protectPreface(lines, ranges, opening) {
    const preface = [];
    for (const {text, start} of lines) {
      if (start >= opening) break;
      const end = Math.min(start + text.length, opening);
      if (start < end) preface.push([start, end]);
    }
    return preface.concat(ranges.filter(([start]) => start >= opening));
  }

  /** 编织逻辑行与逐 UTF-16 列映射。改写关键字映射到原触发词，行尾映射到原句界。 */
  function render(records, locate) {
    const lines = [];
    const offsets = [];
    for (const record of records) {
      const words = record.comment ? [record.comment] : record.words;
      if (!words.length) continue;
      const spans = [];
      let length = 0;
      for (const word of words) {
        if (length) spans.push(word.start);
        for (let i = 0; i < word.text.length; i++) spans.push(word.start + (word.generated ? 0 : i));
        length += word.text.length + Number(length > 0);
      }
      spans.push(record.end);
      offsets.push(spans);
      lines.push(words.map(word => word.text).join(" "));
    }
    return {text: lines.join("\n"), offsets};
  }

  /** 按原物理列交给共享词表识别精确的源内声明，声明顺序仍由原编译器核验。 */
  function vocabularyFor(lines, vocabulary) {
    if (!vocabulary || !lines.some(({text}) => /^[ \t]*同义[ \t]/u.test(text))) return FeilongWords;
    const headers = lines.map(({text}) => /^[ \t]*同义[ \t]/u.test(text) ? text : "");
    return FeilongWords.profile(headers.join("\n"), vocabulary);
  }

  /** 判断当前物理行有行文标记，已登记的完整拼法优先于自然句首套语。 */
  function usesProse(text, canonical) {
    const code = text.split("#", 1)[0].trim();
    if (PUNCTUATION.test(code) || NOTE.test(code)) return true;
    const head = code.split(/[ \t]/, 1)[0];
    if (canonical(head) === head && OPENER.test(code)) return true;
    const closing = code.replace(/[ \t]*(?:吧|即可)$/u, "");
    return closing !== code && canonical(code) === code && CLOSED_STATEMENTS.has(canonical(closing));
  }

  /** 先一遍扫描注释外的候选标记，普通案卷直接交还原编译器，不为其复制物理行。 */
  function hasCandidate(source) {
    for (const match of source.matchAll(CANDIDATE)) {
      if (match[0][0] !== "#") return true;
    }
    return false;
  }

  /** 未使用行文写法时返回 null，由原入口完整处理；行文原件和归约结果都受配额约束。 */
  function read(source, vocabulary) {
    if (source.length > limits.source) problem("QuotaError", "案卷超过源码长度上限。", {line: 1, column: 1});
    if (!hasCandidate(source)) return null;
    const lines = source.split(/\r\n|\r|\n/).map(text => ({text, start: 0}));
    if (!lines.some(({text}) => usesProse(text, FeilongWords.canonical))) return null;
    if (lines.length > limits.lines) problem("QuotaError", "案卷超过物理行数上限。", {line: 1, column: 1});
    const {canonical, custom} = vocabularyFor(lines, vocabulary);
    if (custom && !lines.some(({text}) => usesProse(text, canonical))) return null;
    const locate = locateLines(source, lines);
    let protectedRanges = [];
    const known = new Set([...FeilongWords.groups.flat(), ...Object.keys(vocabulary ?? {}), ...(custom?.keys() ?? [])]);
    const records = sentences(lines, locate, protectedRanges, known);
    const fail = (message, offset) => problem("GateCheckFailedError", message, locate(offset));
    const operators = FeilongWords.groups.filter(group => ARITHMETIC.has(group[0])).flatMap(group => group.slice(1));
    if (custom) {
      for (const [alias, word] of custom) {
        if (ARITHMETIC.has(word)) operators.push(alias);
      }
    }
    for (const record of records) {
      if (record.words) record.words = withoutAsides(record.words, canonical, fail);
    }
    const introduction = selfRequest(records, canonical, fail, source.length);
    const oneTime = introduction ? introduction.business : oneShot(records, canonical, fail, source.length);
    let selfReport = null;
    if (introduction) {
      selfReport = locate(introduction.closing);
      if (introduction.paragraphs.length) {
        selfReport.preface = introduction.preface;
        selfReport.paragraphs = introduction.paragraphs;
      }
      if (oneTime) {
        selfReport.business = true;
        protectedRanges = protectPreface(lines, protectedRanges, oneTime.opening);
      }
    }
    if (!introduction || oneTime) {
      for (const record of records) {
        if (!record.words?.length) continue;
        if (record.words[0].kind === "paragraph") {
          fail("「我说」须写在自述范围声明之后、开工之前。", record.words[0].start);
        }
        const requested = request(record.words, known);
        const styled = record.styled || requested.length !== record.words.length || requested[0] !== record.words[0] ||
          requested.some(word => word.kind === "comma" || word.kind === "name");
        const words = ending(requested, known, canonical, styled).filter(word => word.kind !== "comma");
        if (!words.length) fail("请求句缺少可执行语句。", record.end);
        if (oneTime && !record.generatedEntry && ["门禁", "门禁域"].includes(canonical(words[0].text))) {
          fail("开工段使用本次业务入口，不能另外声明门禁或门禁域。", words[0].start);
        }
        let body = words;
        if (words[0].kind === "word" && !known.has(words[0].text)) {
          const booked = bookWords(words, known);
          body = calculation(booked, operators, known, fail);
          if (body === booked) body = assignment(booked, canonical, fail);
        }
        record.words = scan(body, canonical, fail);
      }
    }
    const {text, offsets} = render(records, locate);
    if (offsets.length > limits.lines) {
      problem("QuotaError", "案卷超过逻辑行数上限。", locate(offsets[limits.lines][0]));
    }
    if (text.length > limits.source) {
      let remaining = limits.source;
      for (const spans of offsets) {
        if (remaining < spans.length) problem("QuotaError", "归约后的案卷超过源码长度上限。", locate(spans[remaining]));
        remaining -= spans.length;
      }
    }
    return {
      source, text, selfReport, protectedRanges,
      /** 将逻辑行中的坐标还原为物理行列。末尾哨兵指向原句界。 */
      point(line, column) {
        const spans = offsets[line - 1];
        if (!spans) return locate(source.length);
        return locate(spans[Math.min(column, spans.length) - 1]);
      },
    };
  }

  globalThis.FeilongProse = {read, limits};
})();
