// NesLab 托管表达式的中文词法、优先级和凭证语法。读写共用词表，底层节点仍交给标准肥龙语前端。
import "../../../language/bootstrap/words.js";
import layouts from "./clr-layouts.json" with { type: "json" };
import { armor, fence } from "./forms.mjs";
import { formatNesIdentifier, parseNesIdentifier } from "./identifier-vocabulary.mjs";

export const localBoundary = "本处有效，限当前范围";
const localFence = `【${localBoundary}】`;
const gateActions = fence.slice(0, 11);
export const callFence = `逐一通过${gateActions.join("、")}，完成一致性预演后`;
const callPermit = `【${callFence}】`;
const readOps = new Map();
const writeOps = new Map();

const identifiers = /^@?[\p{L}_][\p{L}\p{N}\p{M}_]*$/u;
const numberToken = /^(?:0[xX][0-9a-fA-F_]+|0[bB][01_]+|(?:\d[\d_]*(?:\.[\d_]*)?|\.\d[\d_]*)(?:[eE][+-]?[\d_]+)?)[uUlLfFdDmM]*/u;
const MAX_DEPTH = 256;
const MAX_ITEMS = 65536; // 托管配置中实参、下标和插值列表的最大项数。
const CHOICE = 1;
const UNARY = 13;
const ACCESS = 16;
const ATOM = 20;

const primitives = new Map([
  ["bool", "布尔"], ["byte", "字节"], ["sbyte", "有符号字节"], ["short", "短整数"],
  ["ushort", "无符号短整数"], ["int", "整数"], ["uint", "无符号整数"],
  ["long", "长整数"], ["ulong", "无符号长整数"], ["char", "字符类型"], ["double", "双精度"],
  ["float", "单精度"], ["decimal", "十进制数"], ["string", "字符串"], ["object", "对象"],
  ["void", "无返回值"],
]);
const primitiveNames = new Map([...primitives].map(([id, name]) => [name, id]));
const constants = new Map([
  ["真", "成立"], ["假", "不成立"], ["空引用", "空引用"], ["默认值", "默认值"],
  ["自身", "本体"], ["基类", "父类"], ["任意情况", "默认模式"], ["推断长度", "推断维度"],
  ["返回值", "注解目标"], ["有值", "属性条件组"],
]);
const constantNames = new Map([...constants].map(([name, id]) => [id, name]));

const binary = new Map([
  ["若为空则取", ["缺省取值", 2]], ["或者", ["其一成立", 3]], ["并且", ["同时成立", 4]],
  ["按位或", ["位或", 5]], ["按位异或", ["位异或", 6]], ["按位与", ["位与", 7]],
  ["等于", ["等同于", 8]], ["不等于", ["不等于", 8]],
  ["小于", ["小于", 9]], ["大于", ["大于", 9]], ["至多", ["至多", 9]], ["至少", ["至少", 9]],
  ["类型是", ["型别为", 9]], ["符合", ["匹配模式", 9]], ["是下列任一情形", ["或模式", 3]],
  ["同时符合", ["与模式", 4]], ["向左移", ["左移", 10]], ["向右移", ["右移", 10]],
  ["+", ["相加", 11]], ["-", ["相减", 11]], ["×", ["相乘", 12]], ["÷", ["相除", 12]], ["余", ["取余", 12]],
  ["的", ["成员", ACCESS]], [".", ["限定名", ACCESS]], ["限定到", ["别名限定", ACCESS]],
  ["有值时取", ["有值时访问", ACCESS]], ["到", ["区段_3", 10]],
]);
const binaryNames = new Map([...binary].map(([word, [id, power]]) => [id, [word, power]]));
const writes = new Map([
  ["取", "不是"], ["加上", "累加"], ["减去", "递减写回"], ["按位并入", "位或写回"],
  ["按位保留", "位与写回"], ["按位异或", "异或写回"], ["左移", "左移写回"], ["右移", "右移写回"],
]);
const writeNames = new Map([...writes].map(([word, id]) => [id, word]));
const writeLocations = new Set(["成员", "取格", "隐式下标", "先灰度再放量"]);
const mutations = new Map([
  ["先取后加一", "取后递增"], ["先取后减一", "取后递减"],
  ["加一后取", "递增后取"], ["减一后取", "递减后取"],
]);
const mutationNames = new Map([...mutations].map(([word, id]) => [id, word]));

/** 登记带固定词序的表达式。点位的数字给出读写子项的最低优先级。 */
function phrase(id, syntax, power = ATOM) {
  const parts = syntax.split(" ").map((part) => part.startsWith("@") ? Number(part.slice(1)) : part);
  writeOps.set(id, { parts, power });
  readOps.set(parts[0], { id, rest: parts.slice(1) });
}

phrase("并非", "非 @13", UNARY);
phrase("按位取反", "逐位取反 @13", UNARY);
phrase("取负", "负 @13", UNARY);
phrase("核定非空", "确定非空 @16", UNARY);
phrase("按条件取值", "若 @1 则取 @1 否则取 @1", CHOICE);
phrase("转型", "把 @13 转为 @16", UNARY);
phrase("绑定成员", "其中的 @17", ACCESS);
phrase("事故值", "抛出 @13", UNARY);
phrase("型别宽度", "类型大小 （ @1 ）");
phrase("栈上数组", "栈上分配 @16", UNARY);
phrase("检查溢出", "检查溢出的 （ @1 ）");
phrase("环绕运算", "允许溢出回绕的 （ @1 ）");
phrase("分配数组", "分配 @16 结成数组", UNARY);
phrase("分配数组_2", "按指定大小分配 @16 数组并填入 @16", UNARY);
phrase("推断数组", "按初值确定数组大小 @16", UNARY);
phrase("初值", "初始取 @1", CHOICE);
phrase("实参_3", "输出到 @1", CHOICE);
phrase("实参_4", "按引用传入 @1", CHOICE);
phrase("就地登记", "就地声明 @16 命名为 @16", UNARY);
phrase("捕获变量", "存为 @17", UNARY);
phrase("关系模式", "下限含 @1", CHOICE);
phrase("关系模式_2", "上限含 @1", CHOICE);
phrase("关系模式_3", "上限不含 @1", CHOICE);
phrase("关系模式_4", "下限不含 @1", CHOICE);
phrase("常量模式", "恰为 @9", 9);
phrase("括定模式", "把情形括作 （ @1 ）");
phrase("反向模式", "排除 @13", UNARY);
phrase("区段", "开头到 @11", 10);
phrase("区段_2", "从 @11 到末尾", 10);
phrase("类型模式", "类型为 @16 并 @16", UNARY);
phrase("元组字段_2", "一项为 @16", UNARY);
phrase("附带条件", "另需 @1", CHOICE);
phrase("绑定名", "名为 @17", UNARY);
phrase("临时记录字段", "设字段 @16 取 @1", CHOICE);
phrase("平台注解参数_2", "指定 @16 取 @1", CHOICE);
phrase("形参_2", "接收 @17", UNARY);
phrase("形参", "接收类型 @16 名为 @17", UNARY);
phrase("形参_3", "通常接收类型 @16 名为 @17 @1", CHOICE);
phrase("形参_4", "输出形参类型 @16 名为 @17", UNARY);
phrase("形参_5", "接收若干参数为 @16 名为 @17", UNARY);
phrase("形参_6", "引用形参类型 @16 名为 @17", UNARY);
phrase("父类型", "父类型为 @16", UNARY);
phrase("父类型表", "继承自 @16", UNARY);
phrase("枚举成员", "枚举名为 @17", UNARY);
phrase("单式正文", "求得 @1", CHOICE);
phrase("格式串", "格式采用 @1", CHOICE);
phrase("对齐宽度", "对齐宽度取 @1", CHOICE);
phrase("命名实参", "给形参 @17", UNARY);
phrase("实参_2", "向 @16 传 @1", CHOICE);
phrase("引用类型位", "引用到 @16 的位置", UNARY);
phrase("引用位置", "取位置引用 @16", UNARY);

const listStyles = new Map([
  ["传入", { id: "实参组", wrap: "实参" }],
  ["下标", { id: "下标组", wrap: "实参" }],
  ["类型参数", { id: "类型实参" }],
  ["集合依次为", { id: "集合", wrap: "元素" }],
  ["按顺序组成元组", { id: "元组", wrap: "实参" }],
  ["元组各项类型为", { id: "元组类型" }],
  ["各格初值为", { id: "数组初值" }],
  ["各成员初值为", { id: "成员初值" }],
  ["接收参数", { id: "参数表" }],
  ["注明", { id: "注解组" }],
  ["注解参数", { id: "注解参数表", wrap: "平台注解参数" }],
  ["临时记录", { id: "临时记录", permit: true }],
  ["依次拆到", { id: "解构绑定" }],
  ["拼接文字", { id: "插值文字" }],
]);
const listNames = new Map([...listStyles].map(([word, style]) => [style.id, [word, style]]));
const literals = new Map([["字符", "字符"], ["八位文本", "八位文字"]]);
const literalNames = new Map([...literals].map(([word, id]) => [id, word]));
const wrapperNames = new Set(["实参", "元素", "平台注解参数"]);

/** 从现有后端模板取得长度对应的内部句型。 */
function variantsOf(base) {
  const variants = new Map();
  for (const [id, layout] of Object.entries(layouts)) {
    if (id !== base && !id.startsWith(base + "_")) continue;
    variants.set(layout.filter((part) => part === null).length, id);
  }
  return variants;
}

const families = new Map();
for (const base of [...listNames.keys(), "选择值", "数组类型"]) {
  families.set(base, variantsOf(base));
}
const separators = new Set(["（", "）", "〈", "〉", "、", "+", "-", "×", "÷", ".", "【", "】", "「", "」", '"']);
const tokenPattern = /\s+|"(?:\\.|[^"\\\n\r])*"|【[^】\r\n]*】|《[^》\r\n]*》|[（）〈〉、+\-×÷.]|@?[\p{L}_][\p{L}\p{N}\p{M}_]*/uy;
const reserved = new Set([
  ...primitiveNames.keys(), ...constants.keys(), ...binary.keys(), ...writes.keys(), ...mutations.keys(),
  ...literals.keys(), ...listStyles.keys(), "名称", "令", "调用", "构造", "按声明构造", "交由本类构造",
  "带初值", "插入", "数组", "数组长度为", "可为空", "应用类型参数", "根据", "从下列情形取值",
  "遇到", "给出", "注解", "执行此过程", "退回", "依次办理", "按下标", "以下标", "原样", "名叫",
  "非空并", "逐行文字", "将", "写入",
]);
for (const { parts } of writeOps.values()) {
  for (const part of parts) {
    if (typeof part === "string") reserved.add(part);
  }
}

/** 中文原稿的位置随原词传到调用方，列号从 1 开始。 */
function syntaxError(message, line, column) {
  return Object.assign(new Error(`L${line}:${column} ${message}`), { line, column });
}

/** 扫描引号内的过程正文，跳过字符串中的引号和嵌套的过程正文。 */
function findBodyEnd(source, start) {
  let depth = 1;
  let quote = false;
  for (let index = start + 1; index < source.length; index++) {
    const ch = source[index];
    if (quote && ch === "\\") {
      index++;
      continue;
    }
    if (ch === '"') quote = !quote;
    if (quote) continue;
    if (ch === "「") depth++;
    if (ch === "」" && --depth === 0) return index;
  }
  return -1;
}

/** 逐个读取表达式词形；审批与过程正文各自保留原始文本。 */
function tokenize(source, line, column) {
  const tokens = [];
  for (let offset = 0; offset < source.length;) {
    const char = source[offset];
    let word;
    if (char === "「") {
      const end = findBodyEnd(source, offset);
      if (end < 0) throw syntaxError("过程正文缺少右引号", line, column);
      word = source.slice(offset, end + 1);
    } else {
      const number = (char === "." || /[0-9]/u.test(char)) && numberToken.exec(source.slice(offset));
      tokenPattern.lastIndex = offset;
      word = number ? number[0] : tokenPattern.exec(source)?.[0];
    }
    if (word === undefined) throw syntaxError("表达式中无法识别 " + char, line, column);
    if (word.trim() !== "") tokens.push({ word, line, column });
    offset += word.length;
    const lines = word.split(/\r\n?|\n/u);
    if (lines.length === 1) {
      column += word.length;
    } else {
      line += lines.length - 1;
      column = lines.at(-1).length + 1;
    }
  }
  tokens.push({ word: "", line, column });
  return tokens;
}

/** 已收录的 NES 名称用书名号标明；与句式关键词重名的标识用引号。 */
function identifierSource(name) {
  if (!identifiers.test(name)) throw Error("非法标识 " + name);
  return reserved.has(name) ? "名称 " + JSON.stringify(name) : formatNesIdentifier(name);
}

/** 核对声明或写回的内部凭证，格式化旧稿时也拒绝缺字或颠倒顺序。 */
function checkWords(actual, expected, label) {
  if (!Array.isArray(actual) || actual.length !== expected.length || actual.some((word, index) => word !== expected[index]))
    throw Error(label + "不完整");
}

/** 内读围栏以原词表逐位验门和预演；句式以外的文字与标识保持各自的拼写。 */
function hasCallPermit(text) {
  const proof = /^【逐一通过([^，]+)，完成一致性([^】]+)后】$/u.exec(text);
  if (!proof) return false;
  const actions = proof[1].split("、");
  const { canonical } = globalThis.FeilongWords;
  return actions.length === gateActions.length
    && actions.every((action, index) => canonical(action) === gateActions[index])
    && canonical(proof[2]) === "dry-run";
}

/** 展开列表项的默认角色，书写时直接保留值。 */
function unwrapped(item, wrapper) {
  return item[0] === wrapper ? item[1] : item;
}

/** 括住同一句式的各项；排版入口只决定列表的空白与换行。 */
function enclosed(values, id, formatList) {
  const contents = formatList?.(id, values) ?? values.join("、");
  return "（" + contents + "）";
}

/** 把类型、值或可嵌入的语法结点写成中文；圆括号保留显式分组，尖括号保存优先级。 */
function render(node, minimum, options) {
  const { formatBody, formatList, formatText } = options;
  if (typeof node === "string") {
    if (!node.startsWith("$")) throw Error("表达式缺少标识前缀 " + node);
    return identifierSource(node.slice(1));
  }
  const [id, ...args] = node;
  const base = id.replace(/_\d+$/u, "");
  const val = (index, limit = CHOICE) => render(args[index], limit, options);
  const wrap = (source, power) => power >= minimum ? source : "〈" + source + "〉";
  const list = (listNode, childWrapper) => enclosed(
    listNode.slice(1).map((item) => render(childWrapper ? unwrapped(item, childWrapper) : item, CHOICE, options)),
    listNode[0],
    formatList,
  );
  if (constantNames.has(id)) return constantNames.get(id);
  if (binaryNames.has(id)) {
    const [word, power] = binaryNames.get(id);
    const space = word === "." ? "" : " ";
    return wrap(val(0, power) + space + word + space + val(1, power + 1), power);
  }
  if (writeNames.has(id)) {
    if (args[1] !== "而是") throw Error("赋值缺少而是");
    checkWords(args.slice(3), armor, "赋值边界");
    return wrap(`令 ${val(0, ACCESS)} ${writeNames.get(id)} ${val(2)} ${localFence}`, CHOICE);
  }
  if (mutationNames.has(id)) {
    checkWords(args.slice(1), armor, "递增或递减的边界");
    return `${mutationNames.get(id)} ${val(0, ACCESS)} ${localFence}`;
  }
  if (listNames.has(base)) {
    const [word, style] = listNames.get(base);
    const prefix = style.permit ? callPermit : "";
    return prefix + word + list(node, style.wrap);
  }
  if (wrapperNames.has(id)) return val(0, minimum);
  if (literalNames.has(id)) return literalNames.get(id) + " " + JSON.stringify(args[0]);
  if (base === "插值段")
    return "插入" + enclosed(args.map((item) => render(item, CHOICE, options)));
  if (base === "选择值")
    return `根据 ${val(0)} 从下列情形取值`
      + enclosed(args.slice(1).map((item) => render(item, CHOICE, options)), id, formatList);
  if (base === "匹配分支") {
    if (args.length === 3) return `遇到 ${val(0)} ${val(1)} 给出 ${val(2)}`;
    return `遇到 ${val(0)} 给出 ${val(1)}`;
  }
  if (base === "数组类型") {
    const elementType = val(0, ACCESS);
    const lengths = args.slice(1).map((item) => item[1]);
    if (lengths.length === 1 && lengths[0][0] === "推断维度")
      return wrap(elementType + " 数组", ACCESS);
    const dimensions = enclosed(lengths.map((length) => render(length, CHOICE, options)));
    return wrap(elementType + " 数组长度为" + dimensions, ACCESS);
  }
  if (base === "平台注解") {
    const parameters = args.length === 2 ? " " + val(1) : "";
    return "注解 " + val(0, ACCESS) + parameters;
  }
  if (id === "原文段") return "原样 " + JSON.stringify(args[0]);
  if (id === "元组字段") return wrap(`一项为 ${val(0, ACCESS)} 名叫 ${val(1, ACCESS + 1)}`, UNARY);
  if (id === "转型") return wrap(`把 ${val(1, UNARY)} 转为 ${val(0, ACCESS)}`, UNARY);
  if (writeOps.has(id)) {
    const { parts, power } = writeOps.get(id);
    let index = 0;
    const text = parts.map((part) => typeof part === "number" ? val(index++, part) : part).join(" ");
    return wrap(text, power);
  }
  switch (id) {
    case "型": return primitives.get(args[0]);
    case "数": return args[0];
    case "文字": {
      const text = args[0];
      if (formatText?.(text) && /(?:^|\n)[^ \t\n]/u.test(text) && !/["「」\r]/u.test(text))
        return "逐行文字「\n" + text + "\n」";
      return JSON.stringify(text);
    }
    case "括定": return enclosed([val(0)]);
    case "数组维度": return "数组长度为" + enclosed([val(0)]);
    case "可空类型": return wrap(val(0, ACCESS) + " 可为空", ACCESS);
    case "泛型名": return wrap(val(0, ACCESS) + " 应用" + val(1), ACCESS);
    case "取格": return wrap(val(0, ACCESS) + " 按下标" + list(args[1], "实参"), ACCESS);
    case "隐式下标": return "以下标" + list(args[0], "实参");
    case "按属性匹配": return wrap("非空并 " + val(1, ACCESS), UNARY);
    case "先灰度再放量":
      checkWords(args[0], ["审计围栏", ...fence], "调用凭证");
      return callPermit + "调用 " + val(1, ACCESS) + list(args[2], "实参");
    case "本类委托构造": return callPermit + "交由本类构造" + list(args[0], "实参");
    case "批准构造": {
      checkWords(args[0], ["审计围栏", ...fence], "构造凭证");
      const [kind, ...parts] = args[1];
      const withType = kind.startsWith("构造实例");
      const type = withType ? " " + render(parts.shift(), ACCESS, options) : "";
      const parameters = parts[0][0] === "实参组" ? list(parts.shift(), "实参") : "";
      const initial = parts.length === 1 ? " 带初值 " + render(parts[0], CHOICE, options) : "";
      return callPermit + (withType ? "构造" : "按声明构造") + type + parameters + initial;
    }
    case "单参过程":
    case "委托过程": {
      let body;
      if (args[1][0] === "顺序") {
        if (!formatBody) throw Error("嵌入过程需要语句格式化入口");
        body = "依次办理「" + formatBody(args[1]) + "」";
      } else {
        body = "退回 " + val(1);
      }
      return wrap("执行此过程 " + val(0) + " " + body, CHOICE);
    }
    default: throw Error("未登记的中文表达式 " + id);
  }
}

/** 生成保留原求值顺序的中文表达式。 */
export function formatExpression(term, options = {}) {
  return render(term, CHOICE, options);
}

/** 逐词读取一段表达式，登记结点位置并共享当前嵌套深度。 */
class ExpressionReader {
  /** 将词形、源码物理坐标和委托正文入口绑定到当前表达式。 */
  constructor(source, { line, column, locate, parseBody }) {
    this.tokens = tokenize(source, line, column);
    this.locate = locate;
    this.parseBody = parseBody;
    this.cursor = 0;
    this.depth = 0;
  }

  /** 取得当前位置的词及列号。 */
  here() {
    return this.tokens[this.cursor];
  }

  /** 查看下一个词。 */
  peek() {
    return this.here().word;
  }

  /** 按原来的行列号终止读取。 */
  fail(message, token = this.here()) {
    throw syntaxError(message, token.line, token.column);
  }

  /** 取出下一个词，文件结束处给出定位错误。 */
  take() {
    const token = this.here();
    if (token.word === "") this.fail("表达式提前结束", token);
    this.cursor++;
    return token;
  }

  /** 在当前位置接收指定标点或词。 */
  accept(word) {
    if (this.peek() !== word) return false;
    this.cursor++;
    return true;
  }

  /** 读取本句要求的标点、关键词或凭证。 */
  expect(word, message = "此处需要 " + word) {
    if (!this.accept(word)) this.fail(message);
  }

  /** 构造后端结点并登记原词位置。 */
  node(token, id, ...args) {
    const term = [id, ...args];
    this.locate?.(term, token.column, token.line);
    return term;
  }

  /** 按实际项数选取现有托管后端句型。 */
  variant(token, base, args) {
    const id = families.get(base).get(args.length);
    if (!id) this.fail(`${base}不支持 ${args.length} 项`, token);
    return this.node(token, id, ...args);
  }

  /** 解码双引号文字。 */
  quoted() {
    const token = this.take();
    if (!token.word.startsWith('"')) this.fail("此处需要带双引号的文字", token);
    // 词法只辨认引号边界，JSON 的错误仍定位到该段文字在原稿的首列。
    if (!/^"(?:[^"\\\x00-\x1f]|\\(?:["\\/bfnrt]|u[\da-fA-F]{4}))*"$/u.test(token.word))
      this.fail("文字转义非法", token);
    return JSON.parse(token.word);
  }

  /** 移除逐行文字的边框和公共缩进，保留每一行的内容与相对列。 */
  textRows() {
    const token = this.take();
    const block = /^「\r?\n([\s\S]*)\r?\n[ \t]*」$/u.exec(token.word);
    if (!block) this.fail("逐行文字的首尾各占一行", token);
    const rows = block[1].split(/\r?\n/u);
    const visible = rows.filter((row) => /[^ \t]/u.test(row));
    if (visible.length === 0) return rows.join("\n");
    const indent = visible.reduce((minimum, row) => Math.min(minimum, row.match(/^[ \t]*/u)[0].length), Infinity);
    return rows.map((row) => row.slice(indent)).join("\n");
  }

  /** 依次读取括号中的各项。 */
  readList() {
    this.expect("（");
    const args = [];
    if (this.accept("）")) return args;
    do {
      if (args.length === MAX_ITEMS) this.fail("列表超过 " + MAX_ITEMS + " 项");
      args.push(this.read());
    } while (this.accept("、"));
    this.expect("）");
    return args;
  }

  /** 读取调用实参或下标。 */
  argumentList(token, id = "实参组") {
    return this.node(token, id, ...this.readList().map((item) => this.wrapItem(token, item, "实参")));
  }

  /** 给未标记的列表项登记默认用途。 */
  wrapItem(token, item, wrapper) {
    if (wrapper === "实参" && ["实参_2", "实参_3", "实参_4"].includes(item[0])) return item;
    if (wrapper === "平台注解参数" && item[0] === "平台注解参数_2") return item;
    return this.node(token, wrapper, item);
  }

  /** 按列表的语法登记各项。 */
  readStyle(token, style) {
    const args = this.readList();
    const items = style.wrap ? args.map((item) => this.wrapItem(token, item, style.wrap)) : args;
    if (families.get(style.id).size === 0) return this.node(token, style.id, ...items);
    return this.variant(token, style.id, items);
  }

  /** 逐位核对调用凭证，再读取调用目标或构造项。 */
  readPermitted(token) {
    if (!hasCallPermit(token.word)) this.fail("GateCheckFailedError：调用须逐项列出十一门，并完成一致性预演", token);
    const operation = this.take();
    const proof = this.node(token, "审计围栏", ...fence);
    if (operation.word === "调用") {
      const target = this.read(ACCESS);
      return this.node(operation, "先灰度再放量", proof, target, this.argumentList(operation));
    }
    if (operation.word === "交由本类构造") return this.node(operation, "本类委托构造", this.argumentList(operation));
    if (operation.word === "临时记录") return this.readStyle(operation, listStyles.get(operation.word));
    if (operation.word !== "构造" && operation.word !== "按声明构造")
      this.fail("调用凭证后应有调用或构造", operation);
    const args = [];
    const withType = operation.word === "构造";
    if (withType) args.push(this.read(ACCESS));
    if (this.peek() === "（") args.push(this.argumentList(operation));
    if (this.accept("带初值")) args.push(this.read(ATOM));
    const kind = withType ? "构造实例" : "按声明构造";
    if (args.length < (withType ? 2 : 1)) this.fail("构造需要实参或成员初值", operation);
    const id = args.length === (withType ? 3 : 2) ? kind + "_2" : kind;
    return this.node(operation, "批准构造", proof, this.node(operation, id, ...args));
  }

  /** 核对写回使用的两段边界文字。 */
  requireLocal() {
    this.expect(localFence, "ExtrapolationPanic：写回应声明本处有效，限当前范围");
  }

  /** 先登记目标再登记值，使两种赋值写法使用同一后端求值顺序。 */
  finishAssignment(token, id, target, value) {
    this.requireLocal();
    return this.node(token, id, target, "而是", value, ...armor);
  }

  /** 读取“将值写入位置”；调用作为目标时由 CLR 检查是否返回可写引用。 */
  readWriteInto(token) {
    const value = this.read();
    this.expect("写入");
    const start = this.here();
    const target = this.read(ACCESS);
    let location = target;
    while (location[0] === "括定") location = location[1];
    if (typeof location !== "string" && !writeLocations.has(location[0]))
      this.fail("写入需要变量、成员、下标或可写引用", start);
    return this.finishAssignment(token, "不是", target, value);
  }

  /** 从首词确定字面量、单目运算或带角色词的表达式。 */
  prefix(token) {
    const { word } = token;
    if (word === "〈") {
      const value = this.read();
      this.expect("〉");
      return value;
    }
    if (word === "（") {
      const value = this.read();
      this.expect("）");
      return this.node(token, "括定", value);
    }
    if (word.startsWith("【")) return this.readPermitted(token);
    if (/^(?:调用|构造|按声明构造|交由本类构造|临时记录)$/u.test(word))
      this.fail("GateCheckFailedError：操作缺少十一门与预演凭证", token);
    if (word === "将") return this.readWriteInto(token);
    if (word === "令") {
      const target = this.read(ACCESS);
      const operation = this.take();
      const id = writes.get(operation.word);
      if (!id) this.fail("未知的写回操作 " + operation.word, operation);
      const value = this.read();
      return this.finishAssignment(token, id, target, value);
    }
    if (mutations.has(word)) {
      const target = this.read(ACCESS);
      this.requireLocal();
      return this.node(token, mutations.get(word), target, ...armor);
    }
    if (primitiveNames.has(word)) return this.node(token, "型", primitiveNames.get(word));
    if (constants.has(word)) return this.node(token, constants.get(word));
    if (literals.has(word)) {
      const at = this.here();
      const value = this.quoted();
      if (word === "字符" && value.length !== 1) this.fail("字符须占一组 UTF-16 码元", at);
      return this.node(token, literals.get(word), value);
    }
    if (word.startsWith('"')) {
      this.cursor--;
      return this.node(token, "文字", this.quoted());
    }
    if (word === "逐行文字") return this.node(token, "文字", this.textRows());
    if (word === "非空并") {
      const properties = this.node(token, "属性条件组");
      return this.node(token, "按属性匹配", properties, this.read(ACCESS));
    }
    if (numberToken.exec(word)?.[0] === word) return this.node(token, "数", word);
    if (word === "名称") {
      const name = this.quoted();
      if (!identifiers.test(name)) this.fail("非法标识 " + name, token);
      return "$" + name;
    }
    if (listStyles.has(word)) return this.readStyle(token, listStyles.get(word));
    if (word === "以下标") return this.node(token, "隐式下标", this.argumentList(token, "下标组"));
    if (word === "数组长度为") {
      const args = this.readList();
      if (args.length !== 1) this.fail("数组长度只能有一项", token);
      return this.node(token, "数组维度", args[0]);
    }
    if (word === "原样") return this.node(token, "原文段", this.quoted());
    if (word === "插入") {
      const args = this.readList();
      if (args.length < 1 || args.length > 2) this.fail("插入点应有取值及至多一项格式", token);
      return this.node(token, args.length === 1 ? "插值段_2" : "插值段", ...args);
    }
    if (word === "根据") {
      const subject = this.read();
      this.expect("从下列情形取值");
      return this.variant(token, "选择值", [subject, ...this.readList()]);
    }
    if (word === "遇到") {
      const pattern = this.read();
      const guard = this.peek() === "另需" ? this.read() : null;
      this.expect("给出");
      const value = this.read();
      if (guard) return this.node(token, "匹配分支_2", pattern, guard, value);
      return this.node(token, "匹配分支", pattern, value);
    }
    if (word === "一项为") {
      const type = this.read(ACCESS);
      if (this.accept("名叫")) return this.node(token, "元组字段", type, this.read(ACCESS + 1));
      return this.node(token, "元组字段_2", type);
    }
    if (word === "注解") {
      const name = this.read(ACCESS);
      if (this.peek() === "注解参数") return this.node(token, "平台注解_2", name, this.read());
      return this.node(token, "平台注解", name);
    }
    if (word === "执行此过程") {
      const params = this.read();
      const id = params[0] === "形参_2" ? "单参过程" : "委托过程";
      if (this.accept("退回")) return this.node(token, id, params, this.read());
      this.expect("依次办理");
      const body = this.take();
      if (!body.word.startsWith("「")) this.fail("依次办理之后需要正文引号", body);
      if (!this.parseBody) this.fail("嵌入过程需要语句读取入口", token);
      const block = this.parseBody(body.word.slice(1, -1), {
        line: body.line,
        column: body.column + 1,
        locate: this.locate,
      });
      return this.node(token, id, params, block);
    }
    const expression = readOps.get(word);
    if (expression) {
      const args = [];
      for (const part of expression.rest) {
        if (typeof part === "number") args.push(this.read(part));
        else this.expect(part);
      }
      if (expression.id === "转型") args.reverse();
      return this.node(token, expression.id, ...args);
    }
    const name = parseNesIdentifier(word);
    if (name === undefined) this.fail("未登记的 NES 专名 " + word, token);
    if (reserved.has(word) || separators.has(word) || !identifiers.test(name))
      this.fail("此处需要表达式，遇到 " + word, token);
    return "$" + name;
  }

  /** 在最低优先级允许的范围内接续运算符。 */
  read(minimum = CHOICE) {
    this.depth++;
    if (this.depth > MAX_DEPTH) this.fail("表达式嵌套超过 " + MAX_DEPTH + " 层");
    let lhs = this.prefix(this.take());
    while (minimum <= ACCESS) {
      const token = this.here();
      if (this.accept("按下标")) {
        lhs = this.node(token, "取格", lhs, this.argumentList(token, "下标组"));
        continue;
      }
      if (this.accept("可为空")) {
        lhs = this.node(token, "可空类型", lhs);
        continue;
      }
      if (this.accept("应用类型参数")) {
        const types = this.readStyle(token, listStyles.get("类型参数"));
        lhs = this.node(token, "泛型名", lhs, types);
        continue;
      }
      if (this.accept("数组")) {
        const inferred = this.node(token, "推断维度");
        const dimension = this.node(token, "数组维度", inferred);
        lhs = this.node(token, "数组类型", lhs, dimension);
        continue;
      }
      if (this.accept("数组长度为")) {
        const dimensions = this.readList().map((item) => this.node(token, "数组维度", item));
        lhs = this.variant(token, "数组类型", [lhs, ...dimensions]);
        continue;
      }
      const operator = binary.get(token.word);
      if (!operator || operator[1] < minimum) break;
      this.take();
      lhs = this.node(token, operator[0], lhs, this.read(operator[1] + 1));
    }
    this.depth--;
    return lhs;
  }

  /** 完整读取一个表达式，原行内的每个词都必须有明确用途。 */
  parse() {
    const expression = this.read();
    if (this.peek() !== "") this.fail("表达式末尾有多余内容 " + this.peek());
    return expression;
  }
}

/** 将中文表达式读为托管编译树，同时保留原文位置。 */
export function parseExpression(source, { line = 1, column = 1, locate, parseBody } = {}) {
  return new ExpressionReader(source, { line, column, locate, parseBody }).parse();
}
