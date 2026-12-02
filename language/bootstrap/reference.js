// 肥龙语阶段零参考前端，仅供 Node 建立种子、兼容旧调用及独立差分验证。
"use strict";

/** 将参考词法/句法前端接到运行时共同的验证器，返回原有 compile(source) 接口。 */
module.exports = function createReference({assemble, limits, diagnostic, tooLarge, gateActions, proofQueries}) {
  require("./words.js");
  const vocabulary = require("./tokens.json");
  const reserved = new Set(Object.keys(vocabulary));
  const lineGrammar = require("./grammar.json");
  const modifiers = new Set(["且不代表", "且不必然导致", "且不能推出", "且不足以证明"]);
  const safetyPhrases = new Set(["不保证安全", "无法承诺安全", "安全性未获保证"]);
  const scopes = ["仅限主体", "仅限动作"];
  const withdrawals = ["移动许可", "判断", "签发权限"];
  const precedence = new Map([
    ["||", 1], ["&&", 2], ["==", 3], ["!=", 3], ["等同于", 3], ["不等于", 3],
    ["<", 4], ["<=", 4], [">", 4], [">=", 4],
    ["+", 5], ["-", 5], ["*", 6], ["/", 6], ["%", 6],
  ]);

  /** 定点解析有限枚举，避免“仅”或“撤回前述一切”随意扩大作用域。 */
  function choose(p, choices, code, message) {
    const token = p.peek();
    if (!choices.includes(token.value)) throw diagnostic(code, message, token);
    p.index++;
    return token.value;
  }

  /** 额外前提和反例使用相同的整数变量、不同的整数值；数字仍走引擎原本的宽度门禁。 */
  function readPredicate(p, row) {
    const name = p.name();
    row.condition = name.value;
    row.conditionSite = name;
    p.expect("等同于");
    const start = p.peek();
    let negated = false;
    if (start.value === "-") {
      p.index++;
      negated = true;
    }
    if (!/^\d+$/.test(p.peek().value)) throw diagnostic("VacuousObjectionError", "反事实必须给出可代入的具体整数。", start);
    const value = p.operand().value;
    row.value = negated ? -value : value;
    row.witnessTokens = p.tokens.slice(negated ? p.index - 2 : p.index - 1, p.index).map(token => token.value);
  }

  /** 读取许可方言里的单行，表达式统一留给宿主语法器计费和校验。 */
  function parsePermit(p, row) {
    switch (row.op) {
      case "拟就":
        row.deed = p.name().value;
        p.expect("提请有限放行");
        break;
      case "所据事实为":
        row.expr = p.expression();
        break;
      case "另据事实为":
        readPredicate(p, row);
        // 使该变量同样接受引擎的隔离名与证据类型检查。
        row.expr = {op: "var", key: row.condition, token: row.conditionSite};
        break;
      case "反方举证":
        p.expect("若");
        readPredicate(p, row);
        if (p.peek().value === "将致") {
          p.index++;
          row.consequence = p.name().value;
        }
        p.expect("则撤回");
        row.part = choose(p, withdrawals, "VacuousObjectionError", "异议须指明具体撤回层级。");
        break;
      case "但保留":
        row.fact = p.name().value;
        p.expect("取证");
        row.expr = p.expression();
        break;
      case "准予":
        if (p.tokens.filter(token => scopes.includes(token.value)).length !== 1) {
          throw diagnostic("AmbiguousOnlyError", "一张票必须选择恰好一个仅字作用域。", row);
        }
        row.scope = choose(p, scopes, "AmbiguousOnlyError", "仅须明确限定主体或动作中的一项。");
        row.subject = p.name().value;
        p.expect("动作");
        row.action = p.name().value;
        p.expect("对象");
        row.expr = p.expression();
        p.expect("本拍");
        p.expect("一次");
        break;
      case "案卷签发完毕": break;
      case "转述":
        row.deed = p.name().value;
        p.expect("全文");
        // 引文按词元逐字校验。空白与注释遵循原语言词法。
        row.quote = p.tokens.slice(p.index, -1).map(t => t.value).join(" ");
        p.index = p.tokens.length - 1;
        break;
      case "更名":
        row.deed = p.name().value;
        p.expect("为");
        row.alias = p.name().value;
        break;
      case "修订":
        row.deed = p.name().value;
        p.expect("的");
        row.field = choose(p, ["主体", "动作"], "AmbiguousOnlyError", "修订必须只指定主体或动作。");
        p.expect("为");
        row.revision = p.name().value;
        break;
      case "定点撤回":
        row.deed = p.name().value;
        p.expect("的");
        row.part = choose(p, withdrawals, "ImpreciseRetractionError", "请指明移动许可、判断或签发权限，并保留取得的事实。");
        break;
      case "复核留存":
        row.deed = p.name().value;
        p.expect("的");
        row.fact = p.name().value;
        p.expect("等同于");
        row.expr = p.expression();
        break;
      case "用印":
        row.deed = p.name().value;
        p.expect("主体");
        row.subject = p.name().value;
        p.expect("动作");
        row.action = p.name().value;
        p.expect("对象");
        row.expr = p.expression();
        break;
      default:
        throw diagnostic("GateCheckFailedError", "未登记的句首「" + row.op + "」。", row);
    }
  }

  /** 将物理行切成带坐标的词元。粘连词按最长词匹配，拒绝未识别字符。 */
  function lex(source, line, words, point) {
    const pattern = /[ \t]+|#[^\n]*|dry-run(?![A-Za-z0-9_\u4e00-\u9fff])|[0-9]+|[A-Za-z_\u4e00-\u9fff][A-Za-z0-9_\u4e00-\u9fff]*|==|!=|<=|>=|&&|\|\||[+*/%()\[\]!<>-]/gy;
    const tokens = [];
    let offset = 0;
    while (offset < source.length) {
      const match = pattern.exec(source);
      const column = offset + 1;
      if (!match) {
        throw diagnostic("LexicalEvidenceError", "检索失败，无法辨认字符「" + source[offset] + "」。", point(line, column));
      }
      offset = pattern.lastIndex;
      const value = match[0];
      if (value.startsWith("#")) break;
      if (/^[ \t]/.test(value)) continue;
      if (tokens.length === limits.tokens) {
        throw diagnostic("QuotaError", "本行超过词元门禁上限。", point(line, column));
      }
      tokens.push({ value:words.canonical(value), ...point(line, column) });
    }
    tokens.push({ value: "", ...point(line, source.length + 1) });
    return tokens;
  }

  /** 逐行解析并生成表达式树。行词元数同时约束语法嵌套深度。 */
  class Parser {
    /** 记录本行输入、扫描位置以及表达式计费节点数。 */
    constructor(tokens) {
      this.tokens = tokens;
      this.index = 0;
      this.cost = 0;
    }

    /** 返回当前位置的词元，末尾是行终止哨兵。 */
    peek() { return this.tokens[this.index]; }

    /** 核验固定句式并消费指定词元。 */
    expect(value) {
      const token = this.peek();
      if (token.value !== value) {
        throw diagnostic("GateCheckFailedError", "句式门禁缺少「" + (value || "行尾") + "」。", token);
      }
      this.index++;
    }

    /** 读取非保留标识，保留位置以报告标签及端口诊断。 */
    name() {
      const token = this.peek();
      if (!/^[A-Za-z_\u4e00-\u9fff][A-Za-z0-9_\u4e00-\u9fff]*$/.test(token.value) || reserved.has(token.value)) {
        throw diagnostic("GateCheckFailedError", "此处须登记一个非保留名称。", token);
      }
      this.index++;
      return token;
    }

    /** 在左右分隔符之间解析一个完整表达式。 */
    enclosed(left, right) {
      this.expect(left);
      const node = this.expression();
      this.expect(right);
      return node;
    }

    /** 读取常量、变量、前缀运算、端口、内存、随机源或分组。 */
    operand() {
      const token = this.peek();
      const op = token.value;
      if (op === "(") return this.enclosed("(", ")");
      this.cost++;
      if (op === "[") return { op: "load", child: this.enclosed("[", "]"), token };
      if (op === "-" || op === "!" || op === "并非") {
        this.index++;
        return { op: op === "-" ? "neg" : "not", child: this.operand(), token };
      }
      if (op === "探针") {
        this.index++;
        this.expect("(");
        const key = this.name().value;
        this.expect(")");
        return { op: "input", key, token };
      }
      if (proofQueries.has(op)) {
        this.index++;
        this.expect("(");
        const proof = this.name().value;
        this.expect(")");
        return {op, proof, token};
      }
      if (op === "灰度") {
        this.index++;
        return { op: "random", child: this.enclosed("(", ")"), token };
      }
      if (/^[0-9]/.test(op)) {
        if (op.length > limits.digits || tooLarge(BigInt(op))) {
          throw diagnostic("QuotaError", "整数字面量超过数值门禁。", token);
        }
        this.index++;
        return { op: "literal", value: BigInt(op), token };
      }
      return { op: "var", key: this.name().value, token };
    }

    /** 优先级爬升。相同优先级左结合，右子树须从更高优先级开始。 */
    expression(minimum = 1) {
      let left = this.operand();
      while (precedence.has(this.peek().value)) {
        const token = this.peek();
        const level = precedence.get(token.value);
        if (level < minimum) break;
        this.index++;
        this.cost++;
        const right = this.expression(level + 1);
        left = { op: token.value, left, right, token };
      }
      return left;
    }

    /** 将边界类型保留为编译标记；标签永远没有可求值的运行期表示。 */
    boundaries(row) {
      const used = new Set();
      const labels = new Set();
      while (modifiers.has(this.peek().value)) {
        const modifier = this.tokens[this.index++];
        const tag = this.peek();
        if (used.has(modifier.value) || reserved.has(tag.value) ||
            !/^[A-Za-z_\u4e00-\u9fff][A-Za-z0-9_\u4e00-\u9fff]*$/.test(tag.value) || labels.has(tag.value)) {
          throw diagnostic("ExtrapolationPanic", "隔离修饰符和边界凭证必须逐项独立登记。", tag);
        }
        this.index++;
        used.add(modifier.value);
        labels.add(tag.value);
      }
      let readings = 0;
      while (safetyPhrases.has(this.peek().value)) {
        readings++;
        this.index++;
      }
      if (used.size < 2 || this.peek().value) {
        throw diagnostic("ExtrapolationPanic", "赋值须具备至少两类独立隔离声明，不得继续外推。", this.peek());
      }
      row.tags = [...labels];
      row.readLayers = labels.size + readings;
      row.layers = labels.size + Number(readings > 0);
    }

    /** 检索表达式按地址、全域、可选前缀和待找值登记，实际读取在 VM 中逐格计费。 */
    scan(row) {
      row.proof = this.name().value;
      this.expect("自");
      row.address = this.expression();
      this.expect("共");
      row.total = this.expression();
      if (row.op === "局部检索") {
        this.expect("先查");
        row.prefix = this.expression();
      }
      this.expect("寻找");
      row.expr = this.expression();
    }

    /** 不确定性仅接受可验证的缺口与反证条件。错误统一定位到缺失的具体项。 */
    uncertainty(row) {
      const fail = () => { throw diagnostic("UnsubstantiatedUncertaintyError", "须登记实际抽查卷、未查区间及补查命中的翻案条件。", this.peek()); };
      if (this.peek().value !== "据") fail();
      this.index++;
      if (!/^[A-Za-z_\u4e00-\u9fff]/.test(this.peek().value) || reserved.has(this.peek().value)) fail();
      row.basis = this.name().value;
      for (const word of ["缺项", "剩余区间", "翻案条件", "补查命中"]) {
        if (this.peek().value !== word) fail();
        this.index++;
      }
      if (this.peek().value) fail();
    }

    /** 装配一条门禁记录或可执行指令，附上调试行列及实际表达式成本。 */
    statement() {
      const token = this.peek();
      this.index++;
      const row = { op: token.value, line: token.line, column: token.column };
      switch (row.op) {
        case "门禁域":
          row.domain = this.name().value;
          break;
        case "门禁": case "证据链转交": case "先灰度再放量":
          row.label = this.name().value;
          break;
        case "不是": case "记录指纹":
          row.key = this.name().value;
          this.expect("而是");
          row.expr = this.expression();
          if (row.op === "不是") {
            this.expect("但不能据此定案");
            this.boundaries(row);
          }
          break;
        case "存证":
          row.address = this.enclosed("[", "]");
          this.expect("而是");
          row.expr = this.expression();
          break;
        case "核验":
          row.expr = this.expression();
          this.expect("只能证明");
          row.label = this.name().value;
          break;
        case "审计":
          row.expr = this.expression();
          this.expect("否则冻结证据链");
          break;
        case "局部检索": case "完整检索": this.scan(row); break;
        case "投递公报": case "投递可补偿公报": case "申请原样恢复":
          row.action = this.name().value;
          if (row.op === "投递可补偿公报") {
            this.expect("出险补发");
            row.fact = this.name().value;
          }
          break;
        case "证据不足": this.uncertainty(row); break;
        case "补查余项":
          row.proof = this.name().value;
          this.expect("依据");
          row.basis = this.name().value;
          break;
        case "审计围栏": case "备份与恢复演练": case "发现异常立即回滚并统一归档":
        case "事故归档": case "复核完毕": case "证据链统一归档": break;
        default:
          if (globalThis.FeilongLineCases.operations.has(row.op)) {
            for (const item of lineGrammar[row.op]) {
              if (item.startsWith("name:")) row[item.slice(5)] = this.name().value;
              else if (item.startsWith("expr:")) row[item.slice(5)] = this.expression();
              else this.expect(item);
            }
          } else parsePermit(this, row);
      }
      this.expect("");
      row.cost = this.cost + 1;
      return row;
    }
  }

  /** 每条动作是可单步执行的独立指令。装配期间不接受标签或其他可跳入的地址。 */
  function parseGateRow(tokens, index) {
    const parser = new Parser(tokens);
    const token = tokens[0];
    if (index === gateActions.length + 1) {
      parser.expect("先灰度再放量");
      const label = parser.name().value;
      parser.expect("");
      return {op: "先灰度再放量", label, line: token.line, column: token.column, cost: 1};
    }
    if (index === gateActions.length) {
      for (const word of ["进行", "dry-run", "以检验一致性"]) parser.expect(word);
    } else {
      parser.expect(gateActions[index]);
    }
    parser.expect("");
    return {op: "围栏动作", stage: index, line: token.line, column: token.column, cost: 1};
  }

  /** 引导专用的原始前端。每次产生一条源指令，保留阶段零诊断顺序。 */
  function* referenceRows(source, point) {
    const origin = { line: 1, column: 1 };
    const lines = source.split(/\r\n|[\n\r]/);
    if (lines.length > limits.lines) throw diagnostic("QuotaError", "案卷超过物理行数上限。", origin);
    const words = FeilongWords.profile(source,vocabulary);
    let stage = -1;
    for (let i = 0; i < lines.length; i++) {
      if (words.headers.has(i + 1)) continue;
      const tokens = lex(lines[i], i + 1, words, point);
      if (!tokens[0].value) continue;
      const row = stage < 0 ? new Parser(tokens).statement() : parseGateRow(tokens, stage);
      if (stage >= 0) stage = row.op === "先灰度再放量" ? -1 : stage + 1;
      else if (row.op === "审计围栏") stage = 0;
      yield row;
    }
  }

  return function compile(source) {
    if (source.length > limits.source) {
      throw diagnostic("QuotaError", "案卷超过源码长度上限。", {line: 1, column: 1});
    }
    const prose = FeilongProse.read(source, vocabulary);
    const point = prose?.point ?? ((line, column) => ({line, column}));
    return assemble(source, referenceRows(prose?.text ?? source, point), prose?.selfReport);
  };
};
