// 肥龙语托管配置。将带边界声明的运算、结构控制、调用围栏和 CLR 声明编译为 .NET 后端输入。
import { binaryOperators, assignmentOperators, unaryOperators, fence, armor } from "./forms.mjs";
import layouts from "./clr-layouts.json" with { type: "json" };
import { memberLayouts } from "./managed-prose.mjs";
import { narrativeHeading } from "./narrative.mjs";
const primitives = new Set(
  "bool byte sbyte short ushort int uint long ulong char double float decimal string object void".split(
    " ",
  ),
);
const identifier = /^@?[\p{L}_][\p{L}\p{N}\p{M}_]*$/u;

/** 给肥龙语托管前端登记可用运算及静态参数个数；可变长项由上下文进一步核对。 */
export function profileSchema() {
  const schema = new Map();
  const put = (name, min, max = min) => schema.set(name, { min, max });
  for (const [name, layout] of Object.entries(layouts))
    put(name, layout.filter((p) => p === null).length);
  for (const [name, layout] of memberLayouts)
    put(name, layout.headCount, Infinity);
  for (const name of binaryOperators.keys()) put(name, 2);
  for (const name of assignmentOperators.keys()) put(name, 3 + armor.length);
  for (const [name, entry] of unaryOperators)
    put(name, ["++", "--"].includes(entry.op) ? 1 + armor.length : 1);
  for (const name of [
    "型",
    "数",
    "字符",
    "文字",
    "八位文字",
    "原文段",
    "括定",
    "执行",
    "事故值",
    "异议",
    "设计器仅运行",
  ])
    put(name, 1);
  for (const name of ["本体", "父类", "成立", "不成立", "默认值", "空引用", "退出本轮", "转至下轮"])
    put(name, 0);
  for (const name of ["转型", "成员", "取格", "复验循环", "批准构造"]) put(name, 2);
  for (const name of ["实参组", "下标组", "顺序", "插值文字"]) put(name, 0, 65536);
  put("审计围栏", fence.length);
  put("变量主权", 1 + armor.length);
  put("先灰度再放量", 3);
  put("复核完毕", 0, 1);
  put("事故提交", 0, 1);
  put("核验", 2, 3);
  put("按条件取值", 3);
  return schema;
}

/** 头部声明托管配置和物理域，后续按原稿语法进入同一个受检读取器。 */
function readModule(source, reader, fileDomain) {
  const chapter = narrativeHeading(source, fileDomain);
  if (chapter) return { domain: chapter[2], ...reader.read(source) };
  const header = /^(?:[ \t]*#[^\n]*\r?\n)*门禁域[ \t]+([^\s()]+)[ \t]*\r?\n托管案卷 1[ \t]*\r?\n/u.exec(
    source,
  );
  if (!header) throw Error("缺少托管案卷头或物理门禁域");
  const parsed = reader.read(
    "\n".repeat(header[0].split("\n").length - 1) + source.slice(header[0].length),
  );
  return { domain: header[1], ...parsed };
}

/** 核对显式的隔离文案；将数值和文字降为安全的 CLR 常量。 */
function exact(actual, expected, detail) {
  if (actual.length !== expected.length || actual.some((v, i) => v !== expected[i])) throw Error(detail);
}
function number(value) {
  if (
    typeof value !== "string" ||
    !/^(?:0[xX][0-9a-fA-F_]+|0[bB][01_]+|(?:\d[\d_]*(?:\.[\d_]*)?|\.\d[\d_]*)(?:[eE][+-]?[\d_]+)?)[uUlLfFdDmM]*$/.test(
      value,
    )
  )
    throw Error("数值常量非法");
  return value;
}
function text(value) {
  if (typeof value !== "string") throw Error("文字含有未计算的表达式");
  return JSON.stringify(value).replaceAll("\u2028", "\\u2028").replaceAll("\u2029", "\\u2029");
}

/** 正常构建只读肥龙语；通用句型表仅有关键词、标点与参数空位，不含程序数据或方法正文。 */
export function compileModule(source, reader, fileDomain) {
  const { domain, tree, audit } = readModule(source, reader, fileDomain);
  if (!identifier.test(domain)) throw Error("部门名称非法");
  const root = tree[0];
  if (!/^模块(?:_\d+)?$/.test(root) && memberLayouts.get(root)?.family !== "模块")
    throw Error("托管案卷的根须为模块声明");
  let calls = 0,
    assignments = 0;
  function emit(term, authorization) {
    if (typeof term === "string") {
      if (!term.startsWith("$") || !identifier.test(term.slice(1)))
        throw Error("裸名不是合法标识 " + term);
      return term.slice(1);
    }
    const [op, ...a] = term,
      v = (i) => emit(a[i]),
      all = () => a.map(emit);
    if (/^(构造实例|按声明构造)(?:_\d+)?$/.test(op) && authorization !== "批准构造")
      throw Error("GateCheckFailedError：构造请求缺少围栏");
    if (/^登记变量(?:_\d+)?$/.test(op) && authorization !== "变量主权")
      throw Error("ExtrapolationPanic：登记变量缺少隔离声明");
    if (binaryOperators.has(op)) return "(" + v(0) + " " + binaryOperators.get(op) + " " + v(1) + ")";
    if (assignmentOperators.has(op)) {
      if (a[1] !== "而是") throw Error("赋值缺少而是");
      exact(a.slice(3), armor, "ExtrapolationPanic：赋值的隔离凭证不完整");
      assignments++;
      return v(0) + " " + assignmentOperators.get(op) + " " + v(2);
    }
    if (unaryOperators.has(op)) {
      const p = unaryOperators.get(op);
      exact(a.slice(1), ["++", "--"].includes(p.op) ? armor : [], "一元写回缺少隔离凭证");
      return p.after ? v(0) + p.op : p.op + v(0);
    }
    switch (op) {
      case "变量主权":
        exact(a.slice(1), armor, "ExtrapolationPanic：变量声明缺少边界");
        if (!Array.isArray(a[0]) || !/^登记变量(?:_\d+)?$/.test(a[0][0]))
          throw Error("变量主权只能用于变量声明");
        return emit(a[0], op);
      case "批准构造":
        exact(a[0], ["审计围栏", ...fence], "构造业务缺少围栏");
        if (!Array.isArray(a[1]) || !/^(构造实例|按声明构造)(?:_\d+)?$/.test(a[1][0]))
          throw Error("构造围栏的业务类型不符");
        calls++;
        return emit(a[1], op);
      case "设计器仅运行":
        return (
          "[global::System.ComponentModel.DesignerSerializationVisibility(global::System.ComponentModel.DesignerSerializationVisibility.Hidden)] " +
          v(0)
        );
      case "型":
        if (!primitives.has(a[0])) throw Error("未知原生值类型 " + a[0]);
        return a[0];
      case "数":
        return number(a[0]);
      case "字符":
        if (a[0].length !== 1) throw Error("字符宽度非法");
        return "((char)" + a[0].charCodeAt(0) + ")";
      case "文字":
        return text(a[0]);
      case "八位文字":
        return text(a[0]) + "u8";
      case "插值文字":
        return (
          '$"' +
          a
            .map((part) => {
              if (part[0] === "原文段")
                return text(part[1]).slice(1, -1).replaceAll("{", "{{").replaceAll("}", "}}");
              if (!/^插值段(?:_\d+)?$/.test(part[0])) throw Error("插值文字段未登记");
              return (
                "{" +
                part
                  .slice(1)
                  .map((item, i) => {
                    if (i === 0) return emit(item);
                    if (item[0].startsWith("格式串")) {
                      const format = item[1][1];
                      if (typeof format !== "string" || !/^[\w .,;:+#%\-]+$/.test(format))
                        throw Error("格式串不属于托管配置允许的格式");
                      return ":" + format;
                    }
                    if (item[0].startsWith("对齐宽度")) return "," + emit(item[1]);
                    throw Error("插值格式错误");
                  })
                  .join("") +
                "}"
              );
            })
            .join("") +
          '"'
        );
      case "成立":
        return "true";
      case "不成立":
        return "false";
      case "空引用":
        return "null";
      case "默认值":
        return "default";
      case "本体":
        return "this";
      case "父类":
        return "base";
      case "括定":
        return "(" + v(0) + ")";
      case "转型":
        return "((" + v(0) + ")" + v(1) + ")";
      case "成员":
        return v(0) + "." + v(1);
      case "取格":
        return v(0) + v(1);
      case "实参组":
        return "(" + all().join(", ") + ")";
      case "下标组":
        return "[" + all().join(", ") + "]";
      case "按条件取值":
        return "(" + v(0) + " ? " + v(1) + " : " + v(2) + ")";
      case "先灰度再放量":
        exact(a[0], ["审计围栏", ...fence], "GateCheckFailedError：业务调用缺少完整围栏与 dry-run");
        if (a.length !== 3) throw Error("调用签名错误");
        calls++;
        return v(1) + v(2);
      case "顺序":
        return "{\n" + all().join("\n") + "\n}";
      case "核验":
        return "if (" + v(0) + ") " + v(1) + (a.length === 3 ? " " + v(2) : "");
      case "异议":
        return "else " + v(0);
      case "复验循环":
        return "while (" + v(0) + ") " + v(1);
      case "复核完毕":
        return a.length ? "return " + v(0) + ";" : "return;";
      case "执行":
        return v(0) + ";";
      case "转至下轮":
        return "continue;";
      case "退出本轮":
        return "break;";
      case "事故提交":
        return "throw " + all().join(" ") + ";";
      case "事故值":
        return "throw " + v(0);
    }
    const members = memberLayouts.get(op);
    if (members) {
      let next = 0;
      const header = members.prefix.map(piece => piece === null ? v(next++) : piece);
      const separator = members.family === "枚举" ? ", " : " ";
      const body = a.slice(members.headCount).map(entry => emit(entry)).join(separator);
      return [...header, body, ...members.suffix].filter(piece => piece.length > 0).join(" ");
    }
    if (!Object.hasOwn(layouts, op)) throw Error("未登记的托管句首 " + op);
    const layout = layouts[op];
    let i = 0;
    const parts = layout.map((piece) => (piece === null ? v(i++) : piece));
    if (i !== a.length) throw Error("托管句型的操作数不匹配 " + op);
    if (op.startsWith("有值时访问")) return parts.join(""); // ?. 和 ?[ 必须与接收对象相连。
    return parts.join(" ");
  }
  return { code: emit(tree), domain, calls, assignments, audit };
}
