// 将可朗读的账格、算式和位运算拼法交给整数前端，并保留原稿坐标。
(() => {
  "use strict";
  const name = "[A-Za-z_\\u4e00-\\u9fff][A-Za-z0-9_\\u4e00-\\u9fff]*";
  const count = "(?:[0-9]+|[零一二三四五六七八九十两]+)";
  const contents = "(?:里的值|中的值)?";
  const memory = new RegExp("第(" + count + ")格" + contents, "uy");
  const writeValue = /(?:把|将)([A-Za-z0-9_\u4e00-\u9fff]+?)(写入|存入|录入)(?=第|「|地址为)/uy;
  const writeTarget = /(?:写入|存入|录入)(?=第|「|地址为)/uy;
  const cellName = new RegExp("账本的第(" + count + ")格是「(" + name + ")」栏。", "uy");
  const namedCell = new RegExp("「(" + name + ")」栏" + contents, "uy");
  const pointedCell = new RegExp("「(" + name + ")」指向的格子" + contents, "uy");
  const relativeCell = new RegExp("「(" + name + ")」往(前|后)(" + count + ")格(?:处)?" + contents, "uy");
  const interval = new RegExp("「(" + name + ")」在(" + count + ")至(" + count + ")之间", "uy");
  const input = new RegExp("输入口「(" + name + ")」的读数", "uy");
  const opposite = new RegExp("「(" + name + ")」的相反数","uy");
  const remainder = new RegExp("「(" + name + ")」除以\\s*(" + count + "|「" + name + "」)\\s*后的余数", "uy");
  const endAddress = /的格中的值|的格中(?=读出|取出|读取)|的格子(?:里的值|中的值)?/uy;
  const definition = new RegExp("(?:这里说的|所谓)「(" + name + ")」，(?:指的是|就是)([^。\r\n]+)。|要算出「(" + name + ")」，就取([^。\r\n]+)。","uy");
  const inputPorts = new Map(Object.entries({累加器原值:"a", 操作数字节:"value", 状态原字节:"status", 当前指令编号:"op", 索引寄存器原值:"x",
    最高分记录:"best", 玩家指令:"command", 入口指令:"command", 方向按键:"key"}));
  const outputPorts = new Map(Object.entries({算术回执:"result", 历史最高分:"best", 游戏状态:"state", 本局得分:"score", 蛇身长度:"length",
    食物位置:"food", 移动方向:"direction", 反向拒绝次数:"reverse", 反向转弯请求被拒次数:"reverse", 审查等级:"tier", 本拍抽查次数:"rounds", 引脚电平:"pin", 中断锁存状态:"latched"}));
  const report = new RegExp("送到主机的「(" + name + ")」一栏", "uy");
  const randomBelow = new RegExp("(?:从零起抽一个小于|随机抽一个从零起且小于)「(" + name + ")」的数","uy");
  const evidence = new RegExp("「(" + name + ")」(已经找到目标|已经查完整个范围仍未见到目标)","uy");
  const part = new RegExp("「(" + name + ")」的(低|第)(" + count + ")位", "uy");
  const shift = new RegExp("「(" + name + ")」从第(" + count + ")位起放", "uy");
  const joinedNumber = new RegExp("(加上|减去|乘以|除以|不超过|不低于|不等于|大于|小于|等于|模)(" + count + ")(?=$|[\\s。，；]|加上|减去|乘以|除以|并且|或者)", "uy");
  const common = new RegExp("「(" + name + ")」和「(" + name + ")」从第(" + count + ")位到第(" + count + ")位(?:共有|都置一)的位值", "uy");
  const keptBits = new RegExp("「(" + name + ")」从第(" + count + ")位到第(" + count + ")位保留的位值", "uy");
  const numerals = "零一二三四五六七八九";
  const digitRange = new RegExp("^从第(" + count + ")位到第(" + count + ")位逐位比较「(" + name + ")」和「(" + name + ")」，把两边同为一的位留下，记作「(" + name + ")」。$","u");
  const scaleBit = new RegExp("^把「(" + name + ")」左移(" + count + ")位，所得的位值记作「(" + name + ")」。$","u");
  const readPort = new RegExp("^从「(" + name + ")」输入口读到的数，记作「(" + name + ")」。$","u");
  const byteReceipt = /^回执从低位起依次填入(「[^」]+」(?:、?「[^」]+」)*和「[^」]+」)，每项占一个字节。填好后，(?:送到|签发回执并记在)主机的「([^」]+)」一栏。$/u;
  const flag = new RegExp("^「(" + name + ")」(为零|非负)时，把「(" + name + ")」置一，否则清零。$","u");
  const compareFlag = /^如果「([^」]+)」与「([^」]+)」(相同|不同)，就把「([^」]+)」记为一，否则记为零。$/u;
  const flagValue = /^如果(「[^」]+」(?:除以[^，]+后的余数)?)(等于|不等于)([^，]+)，就把「([^」]+)」记为一，否则记为零。$/u;
  const bothFlags = /^(?:只有|这里有两个前提，只有)「([^」]+)」和「([^」]+)」(?:都成立|这两个判断同时成立)，才把「([^」]+)」置一，其余情况清零。$/u;
  const sum = /^「([^」]+)」是(「[^」]+」(?:、?「[^」]+」)*和「[^」]+」)的和。$/u;
  const difference = /^(?:用|拿)(「[^」]+」|[0-9]+)减去(「[^」]+」|[0-9]+)，差值记作「([^」]+)」。$/u;
  const addTo = /^把「([^」]+)」加到「([^」]+)」上。$/u;
  const drawNumber = /^从零起随机抽一个小于「([^」]+)」的数，再把抽中的数记为「([^」]+)」。$/u;
  const subtractKept = new RegExp("^从「(" + name + ")」的低(" + count + ")位里减去它的低(" + count + ")位，所得的差记作「(" + name + ")」。$","u");
  const articleTitle = /^《([^《》\s。#]+)》$/u;
  let infixPattern;

  /** 两侧已有操作数边界时，识别连写的中缀词。引号中的名称和直接引语整体读取。 */
  function joinedInfix(source, cursor, operandEnd) {
    const last = source[cursor - 1];
    if (operandEnd !== cursor && last !== "」" && !/[0-9零一二三四五六七八九十两]/u.test(last ?? "")) return null;
    if (!infixPattern) {
      const operators = ["+","-","*","/","%","<","<=",">",">=","==","!=","&&","||","等同于","不等于","等于","并不等于","并且","或者","模"];
      const words = new Set(operators.flatMap(op=>FeilongWords.lookup(op).flat()).concat(operators));
      const spellings = [...words].filter(w=>/^\p{Script=Han}+$/u.test(w)).sort((a,b)=>b.length-a.length);
      infixPattern = new RegExp("(?:" + spellings.join("|") + ")(?=「|第|地址为|输入口|[0-9零一二三四五六七八九十两负正])","uy");
    }
    return at(infixPattern,source,cursor);
  }
  const boundaries = /[〈〉]|第(?:[0-9零一二三四五六七八九十两]+格|〈)|输入口「|送到主机的「|从零起抽一个小于|随机抽一个从零起且小于|」的(?:相反数|[低第])|」已|」从第|」和「|」栏|」在|」指向的格子|」往[前后]|地址为|(?:这里说的|所谓|要算出)「/u;

  /** 读取位号和账格中常见的个位、十位或十进制数。 */
  function quantity(word) {
    if (/^[0-9]+$/u.test(word)) return word;
    const text = word.replaceAll("两", "二");
    if (text.length === 1 && numerals.includes(text)) return String(numerals.indexOf(text));
    const tens = /^([一二三四五六七八九]?)十([一二三四五六七八九]?)$/u.exec(text);
    if (!tens) return null;
    return String(10 * (tens[1] ? numerals.indexOf(tens[1]) : 1) + (tens[2] ? numerals.indexOf(tens[2]) : 0));
  }

  /** 匹配当前游标上的一个完整算式片段。 */
  function at(pattern, source, cursor) {
    pattern.lastIndex = cursor;
    return pattern.exec(source);
  }

  /** 判断一整行是否为账栏声明，供多部门原稿合订使用。 */
  function isLedgerDeclaration(line) {
    const text = line.trim();
    return at(cellName, text, 0)?.[0] === text;
  }

  /** 自述、行注释和随记中的句子照录；双引号正文也以原拼法交还归档。 */
  function noteEnd(source, cursor) {
    const end = /[\r\n]/gu;
    end.lastIndex = cursor;
    return end.exec(source)?.index ?? source.length;
  }

  /** 将逐位比对、字节回执等完整句子的各项读数按原顺序交给整数表达式。 */
  function numberSentence(line, problemAt, offset) {
    const range = digitRange.exec(line);
    if (range) return "把「" + range[5] + "」记作「" + range[3] + "」和「" + range[4] + "」从第" + range[1] + "位到第" + range[2] + "位共有的位值。";
    const shifted = scaleBit.exec(line);
    if (shifted) return "把「" + shifted[3] + "」记作「" + shifted[1] + "」从第" + shifted[2] + "位起放。";
    const port = readPort.exec(line);
    if (port) return "把「" + port[2] + "」记作输入口「" + port[1] + "」的读数。";
    const condition = flag.exec(line);
    if (condition) return "把「" + condition[3] + "」记作「" + condition[1] + "」" + (condition[2] === "为零" ? "等于" : "不低于") + "零。";
    const comparison = compareFlag.exec(line);
    if (comparison) return "把「" + comparison[4] + "」记作「" + comparison[1] + "」 " + (comparison[3] === "相同" ? "等于" : "不等于") + " 「" + comparison[2] + "」。";
    const equals = flagValue.exec(line);
    if (equals) return "把「" + equals[4] + "」记作 " + equals[1] + " " + equals[2] + " " + equals[3] + "。";
    const both = bothFlags.exec(line);
    if (both) return "把「" + both[3] + "」记作「" + both[1] + "」 并且 「" + both[2] + "」。";
    const total = sum.exec(line);
    if (total) return "把「" + total[1] + "」记作 " + [...total[2].matchAll(/「([^」]+)」/gu)].map(item=>item[0]).join(" 加上 ") + "。";
    const diff = difference.exec(line);
    if (diff) return "把「" + diff[3] + "」记作 " + diff[1] + " 减去 " + diff[2] + "。";
    const update = addTo.exec(line);
    if (update) return "把「" + update[2] + "」记作「" + update[2] + "」 加上 「" + update[1] + "」。";
    const draw = drawNumber.exec(line);
    if (draw) return "把「" + draw[2] + "」记作从零起抽一个小于「" + draw[1] + "」的数。";
    const kept = subtractKept.exec(line);
    if (kept) return "把「" + kept[4] + "」记作「" + kept[1] + "」的低" + kept[2] + "位 减去 「" + kept[1] + "」的低" + kept[3] + "位。";
    const receipt = byteReceipt.exec(line);
    if (!receipt) return null;
    // 操作数可以来自一般整数程序；逐项截取低八位，负数也按补码字节装入。
    const fields = [...receipt[1].matchAll(/「([^」]+)」/gu)];
    if (fields.length > 32) problemAt("QuotaError","一份整数回执最多能装三十二个字节。",offset);
    const result = fields.map(([_, term], i) =>
      "( ( " + term + " % 256 + 256 ) % 256 ) * " + (1n << BigInt(i * 8))).join(" + ");
    return "在「" + (outputPorts.get(receipt[2]) ?? receipt[2]) + "」一栏记下 " + result + "。";
  }

  /** 可读拼法到基本算式的坐标对应，只在确实出现这种拼法时分配。 */
  function prepare(source, limit, problemAt, cells = new Map(), definitions = new Map()) {
    const numberPhrases = /两边同为一的位留下|所得的位值记作|所得的差记作|差值记作|」加到「|把抽中的数记为|输入口读到的数|回执从低位起依次填入|置一，否则清零|否则记为零|其余情况清零|」的和。|」(?:加上|减去|乘以|除以|不超过|不低于|不等于|大于|小于|等于|模)/u;
    if (!boundaries.test(source) && !numberPhrases.test(source) && !/[」0-9零一二三四五六七八九十两][\p{Script=Han}]/u.test(source) && !definitions.size) return null;
    const chunks = [], offsets = [], protectedRanges = [], groups = [];
    let plain = 0, cursor = 0, lineStart = true;
    let definitionSize = 0, operandEnd = -1;

    function copy(end) {
      chunks.push(source.slice(plain, end));
      for (let i = plain; i < end; i++) offsets.push(i);
    }
    function put(length, text) {
      copy(cursor);
      if (offsets.length + text.length > limit) problemAt("QuotaError", "算式展开后超过源码长度上限。", cursor);
      chunks.push(text);
      for (let i = 0; i < text.length; i++) offsets.push(cursor);
      protectedRanges.push([cursor, cursor + length]);
      cursor += length;
      plain = cursor;
      if (/[\])\d]\s*$/u.test(text)) operandEnd = cursor;
    }
    function valueOf(word) {
      const value = quantity(word);
      if (value === null) problemAt("LexicalEvidenceError", "这个数请用十进制或九十九以内的中文数词来写。", cursor);
      return value;
    }
    function bitOf(word) {
      const bit = Number(valueOf(word));
      if (bit > 255) problemAt("QuotaError", "整数的位号须在零至二百五十五之间。", cursor);
      return bit;
    }
    while (cursor < source.length) {
      const ch = source[cursor];
      if (ch === "\n" || ch === "\r") { lineStart = true; cursor++; continue; }
      if (ch === " " || ch === "\t") { cursor++; continue; }
      if (lineStart && "从把回「如只用拿这".includes(ch)) {
        const end = noteEnd(source,cursor);
        const line = source.slice(cursor,end).trimEnd();
        const rewritten = numberSentence(line,problemAt,cursor);
        if (rewritten) {
          const reduced = prepare(rewritten,limit,(code,message)=>problemAt(code,message,cursor),cells,definitions);
          put(line.length,reduced?.text ?? rewritten);
          continue;
        }
      }
      if (lineStart && ch === "《") {
        const end = noteEnd(source, cursor);
        if (articleTitle.test(source.slice(cursor, end).trimEnd())) {
          cursor = end;
          continue;
        }
      }
      if (lineStart && /^(?:随记|旁白|附记)[：:]/u.test(source.slice(cursor, cursor + 3))) {
        cursor = noteEnd(source, cursor);
        continue;
      }
      if (lineStart && ch === "账") {
        const heading = at(cellName, source, cursor);
        if (heading) {
          const address = valueOf(heading[1]);
          if (cells.has(heading[2]) && cells.get(heading[2]) !== address) {
            problemAt("ExtrapolationPanic", "同名账栏引用了两个地址：" + heading[2], cursor);
          }
          cells.set(heading[2], address);
          put(heading[0].length, "");
          lineStart = false;
          continue;
        }
      }
      if (lineStart && (ch === "这" || ch === "所" || ch === "要")) {
        const contract = at(definition,source,cursor);
        if (contract) {
          const alias = contract[1] ?? contract[3], formula = contract[2] ?? contract[4];
          if (definitions.has(alias) || formula.includes("「" + alias + "」")) problemAt("ExtrapolationPanic","这个算式名称重复或引用了自身：" + alias,cursor);
          const origin = cursor + contract[0].lastIndexOf(formula);
          const expanded = prepare(formula,limit,(code,message,pos) => problemAt(code,message,origin+pos),cells,definitions);
          const meaning = " ( " + (expanded?.text ?? formula) + " ) ";
          definitionSize += meaning.length;
          if (definitionSize > limit) problemAt("QuotaError","本篇各条算式定义合计超过源码长度上限。",cursor);
          definitions.set(alias,meaning);
          put(contract[0].length,"");
          lineStart = false;
          continue;
        }
      }
      lineStart = false;
      if (ch === "#") { cursor = noteEnd(source, cursor); continue; }
      if (ch === "“") {
        const end = source.indexOf("”", cursor + 1);
        cursor = end < 0 ? source.length : end + 1;
        continue;
      }
      const infix = joinedInfix(source,cursor,operandEnd);
      if (infix) { put(infix[0].length," " + infix[0] + " "); continue; }
      if (source[cursor - 1] === "」" || /[0-9零一二三四五六七八九十两]/u.test(source[cursor - 1] ?? "")) {
        const operation = at(joinedNumber, source, cursor);
        if (operation) {
          put(operation[0].length, " " + operation[1] + " " + valueOf(operation[2]) + " ");
          continue;
        }
      }
      if (ch === "把" || ch === "将") {
        const write = at(writeValue, source, cursor);
        if (write) { put(write[0].length, "把 " + write[1] + " " + write[2] + " "); continue; }
      }
      if (ch === "写" || ch === "存" || ch === "录") {
        const target = at(writeTarget, source, cursor);
        if (target) { put(target[0].length, " " + target[0] + " "); continue; }
      }
      if (ch === "输") {
        const port = at(input, source, cursor);
        if (port) { put(port[0].length, " 探针(" + (inputPorts.get(port[1]) ?? port[1]) + ") "); continue; }
      }
      if (ch === "送") {
        const port = at(report,source,cursor);
        if (port) { put(port[0].length," 记在「" + (outputPorts.get(port[1]) ?? port[1]) + "」那一栏"); continue; }
      }
      if (ch === "从" || ch === "随") {
        const sample = at(randomBelow,source,cursor);
        if (sample) { put(sample[0].length," 灰度(" + (definitions.get(sample[1]) ?? sample[1]) + ") "); continue; }
      }
      if (source.startsWith("地址为",cursor)) {
        groups.push({cell:true, article:true, start:cursor});
        put(3," [ ");
        continue;
      }
      if (groups.at(-1)?.article) {
        const closing = at(endAddress, source, cursor);
        if (closing) {
          groups.pop();
          put(closing[0].length, " ] ");
          continue;
        }
      }
      if (source.startsWith("取相反数〈", cursor)) {
        groups.push({cell:false, start:cursor});
        put(5, " - ( ");
        continue;
      }
      if (ch === "「") {
        const residue = at(remainder, source, cursor);
        if (residue) {
          const dividend = definitions.get(residue[1]) ?? residue[1];
          const divisor = residue[2].startsWith("「") ? residue[2].slice(1, -1) : valueOf(residue[2]);
          put(residue[0].length, " ( " + dividend + " % " + (definitions.get(divisor) ?? divisor) + " ) ");
          continue;
        }
        const fact = at(evidence, source, cursor);
        if (fact) {
          const query = fact[2] === "已经找到目标" ? "已经命中" : "确认未见";
          put(fact[0].length, " " + query + "(" + fact[1] + ") ");
          continue;
        }
        const neg = at(opposite,source,cursor);
        if (neg) { put(neg[0].length," ( - " + (definitions.get(neg[1]) ?? neg[1]) + " ) "); continue; }
        const range = at(interval, source, cursor);
        if (range) {
          const low = valueOf(range[2]), high = valueOf(range[3]);
          put(range[0].length, " (" + range[1] + " >= " + low + " && " + range[1] + " <= " + high + ") ");
          continue;
        }
        const field = at(namedCell, source, cursor);
        if (field) {
          if (!cells.has(field[1])) problemAt("LexicalEvidenceError", "请先给这个账栏登记地址：" + field[1], cursor);
          put(field[0].length, " [ " + cells.get(field[1]) + " ] ");
          continue;
        }
        const location = at(pointedCell, source, cursor);
        if (location) { put(location[0].length, " [ " + (definitions.get(location[1]) ?? location[1]) + " ] "); continue; }
        const nearby = at(relativeCell, source, cursor);
        if (nearby) {
          const direction = nearby[2] === "前" ? " - " : " + ";
          put(nearby[0].length, " [ " + nearby[1] + direction + valueOf(nearby[3]) + " ] ");
          continue;
        }
        const shifted = at(shift, source, cursor);
        if (shifted) {
          const weight = String(1n << BigInt(bitOf(shifted[2])));
          put(shifted[0].length, " (" + shifted[1] + " * " + weight + ") ");
          continue;
        }
        const pair = at(common, source, cursor);
        if (pair) {
          const low = bitOf(pair[3]), high = bitOf(pair[4]);
          if (high < low) problemAt("LexicalEvidenceError", "请从低位开始，写到较高的位号。", cursor);
          const terms = [];
          for (let i = low; i <= high; i++) {
            const weight = String(1n << BigInt(i));
            terms.push("(" + pair[1] + " / " + weight + " % 2) * (" + pair[2] + " / " + weight + " % 2) * " + weight);
          }
          put(pair[0].length, " (" + terms.join(" + ") + ") ");
          continue;
        }
        const kept = at(keptBits, source, cursor);
        if (kept) {
          const low = bitOf(kept[2]);
          const high = bitOf(kept[3]);
          if (high < low) problemAt("LexicalEvidenceError", "请从低位开始，写到较高的位号。", cursor);
          const from = 1n << BigInt(low);
          const through = 1n << BigInt(high + 1);
          put(kept[0].length, " ( " + kept[1] + " % " + through + " - " + kept[1] + " % " + from + " ) ");
          continue;
        }
        const bits = at(part, source, cursor);
        if (bits) {
          const weight = String(1n << BigInt(bitOf(bits[3])));
          const formula = bits[2] === "低" ? bits[1] + " % " + weight : bits[1] + " / " + weight + " % 2";
          put(bits[0].length, " (" + formula + ") ");
          continue;
        }
        const end = source.indexOf("」", cursor + 1);
        const meaning = end < 0 ? undefined : definitions.get(source.slice(cursor+1,end));
        if (meaning !== undefined) { put(end+1-cursor,meaning); continue; }
        cursor = end < 0 ? source.length : end + 1;
        continue;
      }
      if (ch === "第") {
        if (source[cursor + 1] === "〈") {
          groups.push({cell:true, start:cursor});
          put(2, " [ ");
          continue;
        }
        const cell = at(memory, source, cursor);
        if (cell) { put(cell[0].length, " [ " + valueOf(cell[1]) + " ] "); continue; }
      }
      if (ch === "〈") {
        groups.push({cell:false, start:cursor});
        put(1, " ( ");
        continue;
      }
      if (ch === "〉") {
        const group = groups.pop();
        if (!group) problemAt("LexicalEvidenceError", "这个算式没有对应的左书名号。", cursor);
        if (group.cell && source[cursor + 1] !== "格") problemAt("LexicalEvidenceError", "账格的地址应以「〉格」收尾。", cursor);
        let length = group.cell ? 2 : 1;
        if (group.cell && (source.startsWith("里的值",cursor+2) || source.startsWith("中的值",cursor+2))) length += 3;
        put(length, group.cell ? " ] " : " ) ");
        continue;
      }
      cursor++;
    }
    if (groups.length) problemAt("LexicalEvidenceError", "这个算式还没有收尾。", groups.at(-1).start);
    if (!protectedRanges.length) return null;
    copy(source.length);
    if (offsets.length > limit) problemAt("QuotaError", "算式展开后超过源码长度上限。", source.length);
    offsets.push(source.length);
    return {text:chunks.join(""), offset:index => offsets[index], protectedRanges};
  }
  globalThis.FeilongReading = {prepare, articleTitle, isLedgerDeclaration};
})();
