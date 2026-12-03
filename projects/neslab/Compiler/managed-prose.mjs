// NesLab 托管行文的句法。将声明和可独立阅读的步骤变成受检的托管操作。
import layouts from "./clr-layouts.json" with { type: "json" };
import { localBoundary, parseExpression } from "./expressions.mjs";
import { findArticleCallback } from "./article-callback.mjs";
import { findArticleExpressionBlock } from "./article-expressions.mjs";
import { armor } from "./forms.mjs";

const modifiers = new Map([
  ["程序集内", "internal"], ["公开", "public"], ["私有", "private"], ["受保护", "protected"],
  ["静态", "static"], ["常量", "const"], ["只读", "readonly"], ["密封", "sealed"],
  ["分部", "partial"], ["外部", "extern"], ["重写", "override"], ["栈上", "ref"],
]);
const declarationKinds = new Map([
  ["类", ["托管类", ["class"]]], ["结构", ["值类型", ["struct"]]],
  ["接口", ["接口", ["interface"]]], ["枚举", ["枚举", ["enum"]]],
  ["值记录", ["值记录", ["record", "struct"]]], ["引用记录", ["引用记录", ["record"]]],
]);
const statements = new Map([
  ["引入命名空间", "importNamespace"], ["以下内容归入命名空间", "namespace"],
  ["登记局部变量", "local"], ["登记局部常量", "localConstant"], ["领用资源", "localResource"],
  ["如果", "conditional"], ["若", "conditional"], ["假如", "conditional"],
  ["只要", "whileLoop"], ["先登记", "countedLoop"],
  ["逐项读取", "each"], ["逐项拆开", "eachTuple"], ["至少执行一次", "doLoop"],
  ["按", "switchOn"], ["尝试执行", "tryBody"], ["另起一段", "standaloneBlock"],
  ["归还", "returnValue"], ["返回", "returnValue"], ["交还控制", "returnVoid"], ["执行", "execute"],
  ["抛出", "throwValue"], ["重新抛出", "throwAgain"], ["跳过这一轮", "continueLoop"],
  ["退出当前循环或分支", "breakLoop"], ["枚举列出", "enumMember"],
]);
const memberKinds = ["类", "结构", "接口", "枚举", "值记录", "引用记录", "方法", "局部方法", "构造", "属性", "字段"];
const directAction = /^(?:(?:令|将|先取后加一|先取后减一|加一后取|减一后取)\s|【)/u;
const punctuationPairs = new Map([["（", "）"], ["【", "】"], ["〔", "〕"], ["〈", "〉"], ["《", "》"]]);
const quotationPairs = new Map([['"', '"'], ["“", "”"], ["「", "」"]]);
const maxDepth = 256;
const sentencesStart = "本案由以下内容组成：";
const punctuation = new Set(["。", "："]);
const registry = new Map();
const typesWithMembers = new Set(Array.from(declarationKinds.values(), ([family]) => family));
const memberRegistry = new Map();
export const memberLayouts = new Map();
for (const [name, layout] of Object.entries(layouts)) {
  const family = name.split("_")[0];
  const shape = shapeKey(family, layout);
  if (!registry.has(shape)) registry.set(shape, name);

  let prefix;
  let suffix;
  if (family === "模块") {
    prefix = [];
    suffix = [""];
  } else if (family === "所属命名空间") {
    prefix = layout.slice(0, 3);
    suffix = [];
  } else if (typesWithMembers.has(family)) {
    prefix = layout.slice(0, layout.indexOf("{") + 1);
    suffix = ["}"];
  } else continue;

  const key = shapeKey(family, prefix);
  if (!memberRegistry.has(key)) {
    const op = name + "_成员";
    const headCount = prefix.filter(piece => piece === null).length;
    const memberLayout = { op, family, prefix, headCount, suffix };
    memberRegistry.set(key, memberLayout);
    memberLayouts.set(op, memberLayout);
  }
}

/** 以 CLR 句型和空位次序查询既有操作，旧布局的内部编号不进入原稿。 */
function shapeKey(family, pieces) {
  return JSON.stringify([family, ...pieces]);
}

/** 为布局的连续操作数分配空位。 */
export function slots(count) {
  return Array(count).fill(null);
}

/** 为 CLR 逗号列表生成布局，与旧句型的标点及空位逐个对应。 */
export function commaList(count) {
  return Array.from({ length: count }, (_, index) => index ? [",", null] : [null]).flat();
}

/** 查找句子顶部的标点，跳过文字和成对的内联表达式。 */
export function scanTop(text, visit) {
  const closers = [];
  let quotationEnd;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quotationEnd) {
      if (quotationEnd === '"' && char === "\\") i++;
      else if (char === quotationEnd) quotationEnd = undefined;
      continue;
    }
    quotationEnd = quotationPairs.get(char);
    if (quotationEnd) {
      continue;
    }
    const callback = findArticleCallback(text, i);
    if (callback) {
      i = callback.end - 1;
      continue;
    }
    const expression = findArticleExpressionBlock(text, i);
    if (expression) {
      i = expression.end - 1;
      continue;
    }
    if (char === "#" && !closers.length) {
      let end = text.indexOf("\n", i + 1);
      if (end === -1) end = text.length;
      visit("#", i, end);
      i = end - 1;
    } else if (punctuationPairs.has(char)) closers.push(punctuationPairs.get(char));
    else if (closers.length) {
      if (char === closers.at(-1)) closers.pop();
    } else visit(char, i);
  }
}

/** 保存表达式片段及它在本段文字里的实际起点。 */
export function fragment(text, start) {
  const leading = text.search(/\S/u);
  return { text: text.trim(), start: start + Math.max(0, leading) };
}

/** 按不属于表达式内部的标点拆分独立短句或参数。 */
export function split(fragmentValue, separator) {
  const { text, start } = fragmentValue;
  const pieces = [];
  let from = 0;
  scanTop(text, (_, index) => {
    if (index < from || !text.startsWith(separator, index)) return;
    pieces.push(fragment(text.slice(from, index), start + from));
    from = index + separator.length;
  });
  pieces.push(fragment(text.slice(from), start + from));
  return pieces;
}

/** 留出标题与分句的原始位置，同时跳过标题间的源注释。 */
function sentences(text) {
  const result = [];
  let from = 0;
  scanTop(text, (char, index, end) => {
    if (char === "#" && !text.slice(from, index).trim()) {
      from = end;
      return;
    }
    if (!punctuation.has(char)) return;
    const item = fragment(text.slice(from, index), from);
    result.push({ ...item, ending: char });
    from = index + 1;
  });
  if (text.slice(from).trim()) result.push({ ...fragment(text.slice(from), from), ending: "" });
  return result;
}

/** 在有效分句中去掉引导词，保留参数在原稿中的列。 */
export function after(part, prefix) {
  return fragment(part.text.slice(prefix.length), part.start + prefix.length);
}

/** 将一个托管文章或委托正文读成带原位置的受检操作。 */
export class ProseReader {
  constructor(text, locate, originLine = 1, originColumn = 1) {
    this.text = text;
    this.locate = locate;
    this.originLine = originLine;
    this.originColumn = originColumn;
    this.offsets = [0, ...Array.from(text.matchAll(/\n/g), item => item.index + 1)];
    this.sentences = sentences(text);
    this.cursor = 0;
    this.depth = 0;
  }

  /** 根据偏移计算物理位置，段内委托正文也保留外层行列。 */
  point(start) {
    let left = 0;
    let right = this.offsets.length;
    while (left + 1 < right) {
      const middle = (left + right) >>> 1;
      if (this.offsets[middle] <= start) left = middle;
      else right = middle;
    }
    return {
      line: this.originLine + left,
      column: start - this.offsets[left] + (left === 0 ? this.originColumn : 1),
    };
  }

  /** 通过统一诊断给出语法错误的源位置。 */
  fail(part, reason) {
    const { line, column } = this.point(part?.start ?? this.text.length);
    throw Object.assign(new Error(`托管案卷 L${line}:${column} · ${reason}`), { line, column });
  }

  /** 取当前句子前的关键字，用于选择下一段落。 */
  peek() {
    return this.sentences[this.cursor]?.text;
  }

  /** 消费并检验完整句子或段落界线。 */
  take(text, ending = "。") {
    const item = this.sentences[this.cursor];
    if (item?.text !== text || item.ending !== ending) this.fail(item, `这里应写“${text}${ending}”`);
    this.cursor++;
    return item;
  }

  /** 为生成的内部操作记录原稿词元所在位置。 */
  term(part, name, ...children) {
    return this.located(part, [name, ...children]);
  }

  /** 为可变长度的操作登记位置，成员直接存入操作数数组。 */
  located(part, node) {
    const { line, column } = this.point(part.start);
    this.locate(node, line, column);
    return node;
  }

  /** 用已有后端布局登记结构操作。 */
  form(part, family, children, shape = slots(children.length)) {
    const name = registry.get(shapeKey(family, shape));
    if (!name) this.fail(part, `${family}的修饰、正文或成员数量超出了当前托管配置`);
    return this.term(part, name, ...children);
  }

  /** 在原有声明头下登记任意数量的成员，已有固定句型继续使用原词。 */
  members(part, family, head, entries, prefix) {
    const shape = memberRegistry.get(shapeKey(family, prefix));
    if (!shape) this.fail(part, `${family}的修饰或声明头超出了当前托管配置`);
    const memberSlots = family === "枚举" ? commaList(entries.length) : slots(entries.length);
    const fixed = registry.get(shapeKey(family, [...prefix, ...memberSlots, ...shape.suffix]));
    return this.located(part, [fixed ?? shape.op, ...head, ...entries]);
  }

  /** 读取表达式与嵌套委托，其标点互不越出自己的层次。 */
  expression(part) {
    const { line, column } = this.point(part.start);
    const term = parseExpression(part.text, {
      line,
      column,
      locate: (node, nodeColumn, nodeLine) => this.locate(node, nodeLine ?? line, nodeColumn),
      parseBody: (text, origin) => {
        const body = new ProseReader(text, this.locate, origin.line, origin.column);
        body.depth = this.depth;
        const steps = body.sequence();
        return body.term({ start: 0 }, "顺序", ...steps);
      },
    });
    return term;
  }

  /** 读取一篇案卷，确认模块入口和结尾各出现一次。 */
  module() {
    const opening = this.take(sentencesStart.slice(0, -1), "：");
    const members = this.sequence("本案内容结束");
    if (this.peek() !== undefined) this.fail(this.sentences[this.cursor], "案卷结束后仍有内容");
    return this.members(opening, "模块", [], members, []);
  }

  /** 按前后次序读完一段，结束词由各类行文明确给出。 */
  sequence(end) {
    const steps = [];
    while (this.peek() !== end) steps.push(this.statement());
    if (end) this.take(end);
    return steps;
  }

  /** 读取声明或执行句，并保持与案卷解析相同的深度上限。 */
  statement() {
    const item = this.sentences[this.cursor++];
    if (!item || !item.ending) this.fail(item, "句尾应有句号或段首冒号");
    if (++this.depth > maxDepth) this.fail(item, "句段深度超限");
    const parts = split(item, "，");
    const first = parts[0];
    const head = first.text.split(" ", 1)[0];
    const method = statements.get(head);
    let result;
    if (method) result = this[method](item, after(first, head), parts.slice(1));
    else if (directAction.test(first.text)) result = this.execute(item, first, parts.slice(1));
    else result = this.declaration(item, parts);
    this.depth--;
    return result;
  }

  /** 检验句尾及分句数量，错字和多余分句均定位到当前句。 */
  require(item, parts, ending, count = 0) {
    if (item.ending !== ending || parts.length !== count) this.fail(item, "句尾或分句数量不符");
  }

  /** 检验当前分句的引导词并保留其参数片段。 */
  clause(part, prefix) {
    if (!part?.text.startsWith(prefix)) this.fail(part, `这里应写“${prefix.trim()}”分句`);
    return after(part, prefix);
  }

  /** 读取命名空间导入及其编译模块中的名称。 */
  importNamespace(item, first, parts) {
    this.require(item, parts, "。");
    return this.form(item, "引入命名空间", [this.expression(first)], ["using", null, ";"]);
  }

  /** 界定一个文件作用域名称空间内的声明。 */
  namespace(item, first, parts) {
    this.require(item, parts, "：");
    const members = this.sequence("命名空间结束");
    return this.members(item, "所属命名空间", [this.expression(first)], members, ["namespace", null, ";"]);
  }

  /** 按变量类型和逐个列出的初值办理字段或局部登记。 */
  binding(type, values) {
    const binders = values.map(part => {
      const clauses = split(part, "；");
      if (clauses.length !== 2) this.fail(part, "登记需要声明边界");
      const [value, boundary] = clauses;
      this.clause(boundary, "边界 ");
      const field = value.text.match(/^([^\s]+)(?: 初值为 )?/u);
      if (!field) this.fail(value, "登记需要标识名称");
      const children = [this.expression(fragment(field[1], value.start))];
      if (field[0].length < value.text.length) {
        if (field[0] === field[1]) this.fail(value, "变量名称后应写初值");
        children.push(this.form(value, "初值", [this.expression(after(value, field[0]))], ["=", null]));
      }
      const declared = this.form(value, "登记变量", children);
      const signed = after(boundary, "边界 ");
      if (signed.text !== `【${localBoundary}】`) this.fail(signed, "ExtrapolationPanic：变量声明的边界应注明本处有效与当前范围");
      return this.term(part, "变量主权", declared, ...armor);
    });
    return this.form(type, "定型", [this.expression(type), ...binders], [null, ...commaList(binders.length)]);
  }

  /** 读取局部变量、常量或在作用域结束时自动释放的资源。 */
  local(item, first, parts, modifier = []) {
    if (item.ending !== "。" || !parts.length) this.fail(item, "登记应列明类型与变量");
    return this.form(item, "局部登记", [this.binding(first, parts)], [...modifier, null, ";"]);
  }
  localConstant(item, first, parts) {
    return this.local(item, first, parts, ["const"]);
  }
  localResource(item, first, parts) {
    return this.local(item, first, parts, ["using"]);
  }

  /** 读取旧 CLR 所区分的复合正文与仅含下一句的正文。 */
  body(item, parts, end) {
    if (!parts.length) return this.term(item, "顺序", ...this.sequence(end));
    if (parts.length !== 1 || parts[0].text !== "只做下一步") this.fail(item, "正文标记应为“只做下一步”");
    const step = this.statement();
    if (end) this.take(end);
    return step;
  }

  /** 读取若条件成立与否则两个路径。 */
  conditional(item, first, parts) {
    if (item.ending !== "：" || parts.length > 1 || (parts.length && parts[0].text !== "只做下一步"))
      this.fail(item, "条件句应以冒号引出正文，单步分支注明“只做下一步”");
    const condition = this.expression(first);
    let yes;
    if (parts.length) {
      yes = this.statement();
    } else {
      const steps = [];
      while (!["否则", "否则只做下一步", "结束条件"].includes(this.peek())) steps.push(this.statement());
      yes = this.term(item, "顺序", ...steps);
    }
    const children = [condition, yes];
    if (this.peek() === "否则" || this.peek() === "否则只做下一步") {
      const title = this.peek();
      const branch = this.take(title, "：");
      const extra = title === "否则" ? [] : [{ ...branch, text: "只做下一步" }];
      children.push(this.term(branch, "异议", this.body(branch, extra, "结束条件")));
    } else this.take("结束条件");
    return this.term(item, "核验", ...children);
  }

  /** 读取每轮开始前核对条件的循环。 */
  whileLoop(item, first, parts) {
    if (item.ending !== "：" || parts.shift()?.text !== "就重复") this.fail(item, "循环需列明继续条件");
    return this.term(item, "复验循环", this.expression(first), this.body(item, parts, "结束循环"));
  }

  /** 读取具有初始化、继续条件、轮末动作的计数循环。 */
  countedLoop(item, first, parts) {
    const binders = [];
    while (parts.length && !parts[0].text.startsWith("只要 ")) binders.push(parts.shift());
    const condition = this.expression(this.clause(parts.shift(), "只要 "));
    const step = this.expression(this.clause(parts.shift(), "每轮结束时 "));
    if (item.ending !== "：" || parts.shift()?.text !== "就重复" || !binders.length) this.fail(item, "计数循环的分句不完整");
    const children = [this.binding(first, binders), condition, step, this.body(item, parts, "结束循环")];
    return this.form(item, "计数循环", children, ["for", "(", null, ";", null, ";", null, ")", null]);
  }

  /** 读取逐项循环，包括当前位置的具名绑定。 */
  each(item, first, parts) {
    const name = this.expression(first);
    const type = this.expression(this.clause(parts.shift(), "类型为 "));
    const source = this.expression(this.clause(parts.shift(), "取自 "));
    if (item.ending !== "：") this.fail(item, "逐项循环需打开正文");
    return this.form(item, "逐项检查", [type, name, source, this.body(item, parts, "结束循环")],
      ["foreach", "(", null, null, "in", null, ")", null]);
  }

  /** 读取逐项解构，把各分量在当前轮绑定到相应名称。 */
  eachTuple(item, first, parts) {
    const names = split(first, "、").map(value => this.form(value, "捕获变量", [this.expression(value)]));
    const tuple = this.form(first, "解构绑定", names, ["(", ...commaList(names.length), ")"]);
    const captureType = this.expression(this.clause(parts.shift(), "变量类型为 "));
    const binding = this.form(first, "就地登记", [captureType, tuple]);
    const source = this.expression(this.clause(parts.shift(), "取自 "));
    if (item.ending !== "：") this.fail(item, "逐项解构需打开正文");
    return this.form(item, "逐项解构", [binding, source, this.body(item, parts, "结束循环")],
      ["foreach", "(", null, "in", null, ")", null]);
  }

  /** 读取执行后才核对继续条件的循环。 */
  doLoop(item, first, parts) {
    if (item.ending !== "：" || first.text) this.fail(item, "后验循环需打开正文");
    const body = this.body(item, parts, "一轮结束");
    const condition = this.sentences[this.cursor++];
    if (!condition || condition.ending !== "。") this.fail(condition, "后验循环需要结束条件");
    return this.form(item, "先执行后核验", [body, this.expression(this.clause(condition, "满足下述条件就重来 "))],
      ["do", null, "while", "(", null, ")", ";"]);
  }

  /** 读取逐项列出的常量标签、带守卫的模式和缺省分支。 */
  switchOn(item, first, parts) {
    if (item.ending !== "：" || parts.length !== 1 || parts[0].text !== "选择分支") this.fail(item, "分支句应写出判定值");
    const subject = this.expression(first);
    const branches = [];
    while (this.peek() !== "结束分支选择") {
      const title = this.take("这一支", "：");
      const labels = [];
      while (/^(值为 |符合模式 |其余情况$)/u.test(this.peek() ?? "")) {
        const label = this.sentences[this.cursor++];
        if (label.ending !== "。") this.fail(label, "分支标签需用句号结束");
        const [value, guard, extra] = split(label, "，");
        if (extra) this.fail(extra, "分支标签只能写一个附加条件");
        if (value.text === "其余情况") {
          if (guard) this.fail(guard, "缺省分支无附加条件");
          labels.push(this.form(value, "缺省分支", [], ["default", ":"]));
        } else {
          const pattern = value.text.startsWith("符合模式 ");
          const subject = this.expression(after(value, pattern ? "符合模式 " : "值为 "));
          const operands = [subject];
          if (guard) operands.push(this.form(guard, "附带条件", [this.expression(this.clause(guard, "并且 "))], ["when", null]));
          labels.push(this.form(value, pattern ? "分支模式" : "分支值", operands, ["case", ...slots(operands.length), ":"]));
        }
      }
      if (!labels.length) this.fail(title, "一支至少列出一条匹配条件");
      branches.push(this.form(title, "分支正文", [...labels, ...this.sequence("这一支结束")]));
    }
    this.take("结束分支选择");
    return this.form(item, "分支核验", [subject, ...branches], ["switch", "(", null, ")", "{", ...slots(branches.length), "}"]);
  }

  /** 读取 CLR 的异常处理与统一善后条款。 */
  tryBody(item, first, parts) {
    this.require(item, first.text ? [first, ...parts] : parts, "：");
    const steps = this.term(item, "顺序", ...this.sequence("尝试段落结束"));
    const handler = this.sentences[this.cursor];
    if (handler?.text === "无论结果都要善后") {
      this.take("无论结果都要善后", "：");
      const block = this.term(handler, "顺序", ...this.sequence("结束异常处理"));
      const finish = this.form(handler, "统一善后", [block], ["finally", null]);
      return this.form(item, "备份与恢复演练", [steps, finish], ["try", null, null]);
    }
    if (!handler?.text.startsWith("若捕获 ") || handler.ending !== "：") this.fail(handler, "尝试段需要异常处理或善后");
    this.cursor++;
    const [type, name, extra] = split(handler, "，");
    if (extra) this.fail(extra, "异常处理只声明捕获类型与名称");
    const captured = this.form(handler, "捕获型别",
      [this.expression(after(type, "若捕获 ")), this.expression(this.clause(name, "记作 "))], ["(", null, null, ")"]);
    const block = this.term(handler, "顺序", ...this.sequence("结束异常处理"));
    const recover = this.form(handler, "发现异常立即回滚并统一归档", [captured, block], ["catch", null, null]);
    return this.form(item, "备份与恢复演练", [steps, recover], ["try", null, null]);
  }

  /** 明确开始拥有独立作用域的一组步骤。 */
  standaloneBlock(item, first, parts) {
    this.require(item, first.text ? [first, ...parts] : parts, "：");
    return this.term(item, "顺序", ...this.sequence("结束这一段"));
  }

  /** 读取函数返回值或无值返回。 */
  returnValue(item, first, parts) {
    this.require(item, parts, "。");
    return this.term(item, "复核完毕", this.expression(first));
  }
  returnVoid(item, first, parts) {
    this.require(item, first.text ? [first, ...parts] : parts, "。");
    return this.term(item, "复核完毕");
  }

  /** 执行一个有副作用或需要求值的操作。 */
  execute(item, first, parts) {
    this.require(item, parts, "。");
    return this.term(item, "执行", this.expression(first));
  }

  /** 抛出指定异常或继续传递当前异常。 */
  throwValue(item, first, parts) {
    this.require(item, parts, "。");
    return this.term(item, "事故提交", this.expression(first));
  }
  throwAgain(item, first, parts) {
    this.require(item, first.text ? [first, ...parts] : parts, "。");
    return this.term(item, "事故提交");
  }

  /** 跳过当前轮，或离开最近的可中断循环或分支。 */
  continueLoop(item, first, parts) {
    this.require(item, first.text ? [first, ...parts] : parts, "。");
    return this.term(item, "转至下轮");
  }
  breakLoop(item, first, parts) {
    this.require(item, first.text ? [first, ...parts] : parts, "。");
    return this.term(item, "退出本轮");
  }

  /** 读取枚举项的声明。 */
  enumMember(item, first, parts) {
    this.require(item, parts, "。");
    return this.form(item, "枚举成员", [this.expression(first)]);
  }

  /** 读取 CLR 声明的修饰语、名称、注解和该类声明专有的分句。 */
  declaration(item, [header, ...parts]) {
    let head = header;
    let designed = false;
    if (head.text.startsWith("运行时专用 ")) {
      head = after(head, "运行时专用 ");
      designed = true;
    }
    const modifiersUsed = [];
    let kind = head.text.split(" ", 1)[0];
    while (modifiers.has(kind)) {
      modifiersUsed.push(modifiers.get(kind));
      head = after(head, kind);
      kind = head.text.split(" ", 1)[0];
    }
    if (!memberKinds.includes(kind)) this.fail(header, "未知托管句首");
    if (designed && kind !== "属性") this.fail(header, "运行时专用声明适用于属性");
    const name = after(head, kind);
    const annotations = [];
    const clauses = parts.filter(part => {
      if (!part.text.startsWith("附注解 ")) return true;
      annotations.push(this.expression(after(part, "附注解 ")));
      return false;
    });
    const preamble = { item, kind, name, clauses, annotations, modifiersUsed };
    if (declarationKinds.has(kind)) return this.type(preamble);
    if (kind === "字段") return this.field(preamble);
    if (kind === "属性") {
      const declared = this.property(preamble);
      return designed ? this.term(item, "设计器仅运行", declared) : declared;
    }
    return this.method(preamble);
  }

  /** 根据父类型和记录主参数读出类型声明及成员区。 */
  type({ item, kind, name, clauses, annotations, modifiersUsed }) {
    if (item.ending !== "：") this.fail(item, "类型声明需要打开成员段");
    const [family, clrKind] = declarationKinds.get(kind);
    const prefix = [...annotations, this.expression(name)];
    const baseClause = ["继承 ", "实现 ", "底层类型为 "].find(prefix => clauses[0]?.text.startsWith(prefix));
    if (baseClause) {
      const clause = clauses.shift();
      const base = this.expression(after(clause, baseClause));
      const parent = this.form(clause, "父类型", [base]);
      prefix.push(this.form(clause, "父类型表", [parent], [":", null]));
    }
    if (clauses[0]?.text.startsWith("接收 ") || clauses[0]?.text === "不接收参数") {
      prefix.push(this.parameters(clauses.shift()));
    }
    this.require(item, clauses, "：");
    const members = this.sequence("类型结束");
    const declaration = [
      ...slots(annotations.length), ...modifiersUsed, ...clrKind, ...slots(prefix.length - annotations.length), "{",
    ];
    return this.members(item, family, prefix, members, declaration);
  }

  /** 读取类型固定的字段声明。 */
  field({ item, name, clauses, annotations, modifiersUsed }) {
    if (item.ending !== "。" || name.text || clauses.length < 2) this.fail(item, "字段需列明类型与声明边界");
    const type = this.clause(clauses.shift(), "类型为 ");
    return this.form(item, "字段", [...annotations, this.binding(type, clauses)],
      [...slots(annotations.length), ...modifiersUsed, null, ";"]);
  }

  /** 读取以表达式实现的属性及包含访问器的属性。 */
  property({ item, name, clauses, annotations, modifiersUsed }) {
    if (annotations.length) this.fail(item, "属性注解超出了当前托管配置");
    const type = this.expression(this.clause(clauses.shift(), "类型为 "));
    const property = this.expression(name);
    if (item.ending === "。") {
      this.require(item, clauses, "。", 1);
      const result = this.expression(this.clause(clauses[0], "取值为 "));
      const expressionBody = this.form(item, "单式正文", [result], ["=>", null]);
      return this.form(item, "属性", [type, property, expressionBody], [...modifiersUsed, null, null, null, ";"]);
    }
    const accessors = [];
    while (this.peek() !== "结束属性") accessors.push(this.accessor());
    this.take("结束属性");
    const accessorGroup = this.form(item, "访问器", accessors, ["{", ...slots(accessors.length), "}"]);
    const children = [type, property, accessorGroup];
    if (clauses.length) {
      this.require(item, clauses, "：", 1);
      const value = this.expression(this.clause(clauses[0], "初值为 "));
      children.push(this.form(item, "初值", [value], ["=", null]));
    }
    return this.form(item, "属性", children, [...modifiersUsed, ...slots(children.length), ...(children.length === 4 ? [";"] : [])]);
  }

  /** 读取 CLR 的自动、限权或带正文的属性访问器。 */
  accessor() {
    const text = this.peek();
    if (text?.startsWith("读取时直接给出 ")) {
      const item = this.sentences[this.cursor++];
      const [result, ...tail] = split(item, "，");
      this.require(item, tail, "。", 1);
      const annotation = this.expression(this.clause(tail[0], "附注解 "));
      const expression = this.expression(after(result, "读取时直接给出 "));
      const body = this.form(result, "单式正文", [expression], ["=>", null]);
      return this.form(item, "读取属性", [annotation, body], [null, "get", null, ";"]);
    }
    if (text === "自动读取") {
      const item = this.take(text);
      return this.form(item, "读取属性", [], ["get", ";"]);
    }
    if (text === "自动写入" || text === "仅允许私有写入") {
      const item = this.take(text);
      const access = text === "仅允许私有写入" ? ["private"] : [];
      return this.form(item, "写入属性", [], [...access, "set", ";"]);
    }
    if (text !== "读取时" && text !== "写入时") this.fail(this.sentences[this.cursor], "这里应列出属性访问器");
    const item = this.take(text, "：");
    const body = this.term(item, "顺序", ...this.sequence("结束访问器"));
    if (text === "读取时") return this.form(item, "读取属性", [body], ["get", null]);
    return this.form(item, "写入属性", [body], ["set", null]);
  }

  /** 将参数分句读成显式参数表，保留缺省值及传参方式。 */
  parameters(part) {
    const parameters = part?.text === "不接收参数" ? [] : split(this.clause(part, "接收 "), "、").map(value => {
      const match = /^(?:(输出|引用|变长) )?([^\s（）]+)（/u.exec(value.text);
      if (!match || !value.text.endsWith("）")) this.fail(value, "形参需写明名称，并在括号内注明类型");
      const [, mode, name] = match;
      const pieces = split(fragment(value.text.slice(match[0].length, -1), value.start + match[0].length), "，");
      if (pieces.length > 2) this.fail(value, "形参只能声明一个默认值");
      const type = this.expression(pieces[0]);
      const children = [type, this.expression(fragment(name, value.start + (mode ? mode.length + 1 : 0)))];
      if (pieces.length === 2) {
        const defaultValue = this.expression(this.clause(pieces[1], "默认为 "));
        children.push(this.form(pieces[1], "初值", [defaultValue], ["=", null]));
      }
      const modeWords = { 输出: "out", 引用: "ref", 变长: "params" };
      return this.form(value, "形参", children, [...(mode ? [modeWords[mode]] : []), ...slots(children.length)]);
    });
    return this.form(part, "参数表", parameters, ["(", ...commaList(parameters.length), ")"]);
  }

  /** 登记 CLR 泛型方法声明的类型形参。 */
  genericParameters(part) {
    const names = split(this.clause(part, "用类型参数 "), "、").map(name => {
      return this.form(name, "类型形参", [this.expression(name)]);
    });
    return this.form(part, "声明泛型形参", names, ["<", ...commaList(names.length), ">"]);
  }

  /** 绑定某一具名类型形参的引用类型约束。 */
  genericConstraint(part) {
    const constraint = /^(限定 )([^\s]+) 为引用类型$/u.exec(part.text);
    if (!constraint) this.fail(part, "类型限制应写作“限定 类型参数 为引用类型”");
    const name = this.expression(fragment(constraint[2], part.start + constraint[1].length));
    const limit = this.form(part, "限用引用类型", [], ["class"]);
    return this.form(part, "约束类型形参", [name, limit], ["where", null, ":", null]);
  }

  /** 读取方法和构造的签名、可选委托以及实际正文。 */
  method({ item, kind, name, clauses, annotations, modifiersUsed }) {
    const constructing = kind === "构造";
    const children = [...annotations];
    const methodName = this.expression(name);
    const generics = clauses[0]?.text.startsWith("用类型参数 ") ? this.genericParameters(clauses.shift()) : undefined;
    const parameterTable = this.parameters(clauses.shift());
    if (!constructing) {
      const output = clauses.shift();
      children.push(output?.text === "不返回值"
        ? this.term(output, "型", "void")
        : this.expression(this.clause(output, "返回")));
    }
    children.push(methodName);
    if (generics) children.push(generics);
    children.push(parameterTable);
    if (clauses[0]?.text.startsWith("限定 ")) children.push(this.genericConstraint(clauses.shift()));
    if (constructing && clauses[0]?.text.startsWith("先 ")) children.push(this.expression(after(clauses.shift(), "先 ")));
    let semicolon = false;
    if (item.ending === "：") {
      this.require(item, clauses, "：");
      children.push(this.term(item, "顺序", ...this.sequence("例程结束")));
    } else {
      semicolon = true;
      this.require(item, clauses, "。", 1);
      if (clauses[0].text !== "只声明签名") {
        const operation = this.clause(clauses[0], "直接办理 ");
        children.push(this.form(operation, "单式正文", [this.expression(operation)], ["=>", null]));
      }
    }
    let family = "业务方法";
    if (constructing) family = modifiersUsed[0] === "static" ? "静态构造" : "构造";
    if (kind === "局部方法") family = "局部业务";
    return this.form(item, family, children,
      [...slots(annotations.length), ...modifiersUsed, ...slots(children.length - annotations.length), ...(semicolon ? [";"] : [])]);
  }
}

/** 语句版案卷经由现有词池进入同一肥龙语托管检查流程。 */
export function isManagedProse(text) {
  const leading = /^\s*(?:#[^\r\n]*\r?\n\s*)*/u.exec(text)[0];
  return text.startsWith(sentencesStart, leading.length);
}

/** 解析托管原稿，并向调用方交回树与每个操作的源位置。 */
export function parseManagedProse(text, locate) {
  return new ProseReader(text, locate).module();
}
