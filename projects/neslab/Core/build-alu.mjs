// NesLab 2A03 的整数 AOT 适配器。以肥龙语自举编译器产生的程序为输入，生成 .NET 静态方法。
import {readFile, writeFile} from "node:fs/promises";
import {resolve} from "node:path";
import {fileURLToPath} from "node:url";
import {loadCompiler} from "../../../language/bootstrap/node.mjs";

// 托管侧 ABI 的参数顺序。算法、表达式、赋值顺序全部来自同名肥龙语文件。
export const methods = new Map([
  ["Add", ["a", "value", "status"]],
  ["Compare", ["a", "value", "status"]],
  ["Nz", ["value", "status"]],
  ["Modify", ["op", "value", "a", "status"]],
  ["Logic", ["op", "a", "x", "value", "status"]]
]);
const binary = new Set(["+", "-", "*", "/", "%"]);
const compares = new Map([["==","=="], ["等同于","=="], ["!=","!="], ["不等于","!="], ["<","<"], ["<=","<="], [">",">"], [">=",">="]]);

/** ALU 的输入与中间值均可用 int32 精确表达；不在此配置内的运算在生成时直接拒绝。 */
function expression(node, args) {
  if (node.op === "literal") {
    if (node.value > 2147483647n) throw new Error("ALU 常量超过有符号 32 位范围。");
    return node.value.toString();
  }
  if (node.op === "input") {
    if (!args.includes(node.key)) throw new Error("ALU 输入不在方法签名内：" + node.key);
    return node.key;
  }
  if (node.op === "var") return node.key;
  if (node.op === "neg") return "(-" + expression(node.child, args) + ")";
  if (node.op === "not") return "(" + expression(node.child, args) + " == 0 ? 1 : 0)";
  const left = expression(node.left, args);
  const right = expression(node.right, args);
  if (binary.has(node.op)) return `(${left} ${node.op} ${right})`;
  if (compares.has(node.op)) return `(${left} ${compares.get(node.op)} ${right} ? 1 : 0)`;
  // 肥龙语逻辑两侧均会求值；C# 布尔 & / | 保留这一约定。
  if (node.op === "&&") return `((${left} != 0) & (${right} != 0) ? 1 : 0)`;
  if (node.op === "||") return `((${left} != 0) | (${right} != 0) ? 1 : 0)`;
  throw new Error("ALU AOT 不支持表达式 " + node.op);
}

/** 对只有前向边的流程倒序找汇合点。两个去向都必经的第一条指令接在 if/else 后面。 */
function joinsFor(rows) {
  const join = new Array(rows.length + 1);
  join[rows.length] = rows.length;
  for (let i = rows.length - 1; i >= 0; i--) {
    const row = rows[i];
    if (row.op === "证据链转交") { join[i] = row.target; continue; }
    if (row.op === "不是") { join[i] = i + 1; continue; }
    let a = i + 1, b = row.target;
    while (a !== b) {
      if (a < b) a = join[a];
      else b = join[b];
    }
    join[i] = a;
  }
  return join;
}

/** 生成普通有界分支，保留客体判断的求值次序。生成量遵循前端的一次工作预算。 */
function emitSteps(rows, args, lines) {
  const joins = joinsFor(rows);
  let emitted = 0;
  function section(start, end, indent) {
    for (let pc = start; pc < end;) {
      const row = rows[pc];
      if (++emitted > Feilong.limits.work) throw Error("算术单元的分支展开超过工作预算。");
      if (row.op === "不是") {
        lines.push(indent + row.key + " = " + expression(row.expr, args) + ";");
        pc++;
      } else if (row.op === "证据链转交") {
        pc = row.target;
      } else {
        const merge = joins[pc], onTrue = row.target, onFalse = pc + 1;
        const omitTrue = onTrue === merge;
        const guard = expression(row.expr, args) + (omitTrue ? " == 0" : " != 0");
        lines.push(indent + "if (" + guard + ")", indent + "{");
        section(omitTrue ? onFalse : onTrue, merge, indent + "    ");
        if (!omitTrue && onFalse !== merge) {
          lines.push(indent + "}", indent + "else", indent + "{");
          section(onFalse, merge, indent + "    ");
        }
        lines.push(indent + "}");
        pc = merge;
      }
    }
  }
  section(0, rows.length, "        ");
}

/** 将算术单元已核验的前向分支和赋值降低为无外部状态、单一出口的纯计算方法。 */
function lower(name, args, program) {
  if (program.code.some(row => row.domain !== "算术单元"))
    throw new Error(name + " 的指令不全属于托管输出所登记的算术单元。");
  const locals = new Set();
  const start = program.labels.get("初始化");
  const end = program.labels.get("心跳");
  const body = program.code.slice(start, end);
  if (start !== 0 || end + 1 !== program.code.length || body.at(-1)?.op !== "证据链统一归档" ||
      program.code[end].op !== "证据链统一归档" || body.at(-2)?.op !== "记录指纹" || body.at(-2).key !== "result") {
    throw new Error(name + " 不符合单一出口的 2A03 纯函数配置。");
  }
  const resultIndex = end - 2;
  const operations = body.slice(0, resultIndex);
  for (const [index, row] of operations.entries()) {
    if (row.op === "不是") {
      locals.add(row.key);
      continue;
    }
    if (row.op !== "核验" && row.op !== "证据链转交") {
      throw new Error("ALU 纯函数中存在 " + row.op);
    }
    const target = Feilong.localTarget(program, index);
    if (target !== row.target || target <= index || target > resultIndex) {
      throw new Error(name + " 的分支应转到本次计算中稍后办理的段落。");
    }
  }
  const lines = [
    `    /// <summary>执行 ${name}.feilong 的 2A03 运算，返回打包的结果和状态字节。</summary>`,
    `    public static int ${name}(${args.map(arg => "int " + arg).join(", ")})`,
    "    {"
  ];
  for (const local of locals) lines.push(`        int ${local};`);
  emitSteps(operations, args, lines);
  lines.push(`        return ${expression(body.at(-2).expr, args)};`, "    }");
  return lines.join("\n");
}

/** 按原版自举前端编译实际源文件；提供给托管构建与 Node 差分测试共用。 */
export async function compileAlu() {
  const compiler = await loadCompiler();
  const programs = new Map();
  const descriptions = [];
  for (const [name, args] of methods) {
    const source = await readFile(new URL(name + ".feilong", import.meta.url), "utf8");
    const {program} = compiler.compile(source);
    programs.set(name, program);
    descriptions.push(lower(name, args, program));
  }
  const cs = "// 由真实肥龙语 ALU 源码生成。修改 Feilong/Core/*.feilong 后重新生成。\n" +
    "namespace NesLab.Feilong;\n\n/// <summary>NesLab 的无总线副作用 2A03 算术内核。</summary>\n" +
    "public static class CpuAlu\n{\n" + descriptions.join("\n\n") + "\n}\n";
  return {programs, cs};
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.length !== 3) throw new Error("用法：node build-alu.mjs 目标CpuAlu.g.cs");
  await writeFile(process.argv[2], (await compileAlu()).cs, "utf8");
}
