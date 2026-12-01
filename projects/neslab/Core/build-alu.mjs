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

/** 使用已通过域、类型及 IR 审计的赋值序列生成一个无外部状态、无控制转交的纯计算方法。 */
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
  const lines = [
    `    /// <summary>执行 ${name}.feilong 的 2A03 运算，返回打包的结果和状态字节。</summary>`,
    `    public static int ${name}(${args.map(arg => "int " + arg).join(", ")})`,
    "    {"
  ];
  for (const row of body.slice(0, -2)) {
    if (row.op !== "不是") throw new Error("ALU 纯函数中存在 " + row.op);
    const prefix = locals.has(row.key) ? "" : "int ";
    locals.add(row.key);
    lines.push(`        ${prefix}${row.key} = ${expression(row.expr, args)};`);
  }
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
