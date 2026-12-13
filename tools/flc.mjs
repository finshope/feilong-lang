// 肥龙语命令行编译器。编译源码为本地 FLBC，或用同一虚拟机执行已编译文件。
import {open, readFile, rename, stat, unlink, writeFile} from "node:fs/promises";
import path from "node:path";
import {createInterface} from "node:readline/promises";
import {randomBytes, randomUUID} from "node:crypto";
import {spawnSync} from "node:child_process";
import {loadCompiler, loadBytecode, vocabulary} from "../language/bootstrap/node.mjs";

const usage = `用法
  node tools/sync.mjs --compiler-only          首次使用时从八部门源码重建并核对两代自举
  node tools/flc.mjs 文件.feilong [-o 文件.flbc]
  node tools/flc.mjs 设备文章.feilong [-o 后端文件.g.cs]
  node tools/flc.mjs --check 文件.feilong       核验正文，并显示本次编译的门禁数
  node tools/flc.mjs --run 文件.flbc [--frames 心跳数]
                                             自然行文 FLBC 运行前使用本地编译器镜像核对产物
  node tools/flc.mjs --换词 文件.feilong [--seed 42] [-o 新文件.feilong]
  node tools/flc.mjs --词表 [规范词或近义词]
  node tools/flc.mjs --clr projects/neslab/NesLab.Fei.csproj
  node tools/sync.mjs                          生成离线工作台及规范阅读页`;

/** 完整写入临时文件后才替换原目标。两种后端共用相同的文件提交过程。 */
async function writeCompiled(output, contents) {
  const temp = output + "." + randomUUID() + ".tmp";
  const file = await open(temp, "wx");
  let committed = false;
  try {
    try {
      await file.writeFile(contents);
    } finally {
      await file.close();
    }
    await rename(temp, output);
    committed = true;
  } finally {
    if (!committed) await unlink(temp);
  }
}

/** 从篇首署名选择设备编译链；普通程序仍由八部门自举编译器读取。 */
async function compile(args, checkOnly = false) {
  if (args.length !== 1 && !(args.length === 3 && args[1] === "-o" && !checkOnly)) throw new Error(usage);
  const input = path.resolve(args[0]);
  if ((await stat(input)).size > Feilong.limits.source * 4) throw new Error("源码超过编译器长度配额。");
  const source = await readFile(input, "utf8");
  const managed = /^(?:[^\r\n]+\r?\n(?:\r?\n)?本篇由|门禁域[^\r\n]+\r?\n托管案卷)/u.test(source);
  const suffix = managed ? ".g.cs" : ".flbc";
  const output = args[2] ? path.resolve(args[2]) : path.join(path.dirname(input), path.parse(input).name + suffix);
  if (!checkOnly && output.toLowerCase() === input.toLowerCase()) throw new Error("编译产物和源文件须使用不同路径。");
  const start = performance.now();
  let audit, description;
  if (managed) {
    const {compileModule, profileSchema} = await import("../projects/neslab/Compiler/managed.mjs");
    const {createTypedReader} = await import("../projects/neslab/Compiler/typed-ir.mjs");
    const result = compileModule(source, await createTypedReader(profileSchema()));
    audit = result.audit;
    description = result.calls + " 处业务调用，" + result.assignments + " 处写入";
    if (!checkOnly) await writeCompiled(output, result.code + "\n");
  } else {
    const compiler = await loadCompiler();
    const result = compiler.compile(source, true);
    audit = result.audit;
    description = result.program.code.length + " 条指令";
    if (!checkOnly) await writeCompiled(output, JSON.stringify(result.artifact));
  }
  const elapsed = performance.now() - start;
  console.log(`${checkOnly ? input : output}\n${description} · ${elapsed.toFixed(2)} ms`);
  console.log(`编译器实审 ${audit.calls} 次调用 · ${audit.gateChecks} 道门禁 · ${audit.dryRuns} 次 dry-run`);
}

/** 交互终端与管道都按选项原文读取一行。输入结束即保留邀请，不替读者选择。 */
async function answerInvitation(vm, receipt) {
  console.error(receipt.prompt);
  console.error("可选回答 · " + receipt.choices.join(" / "));
  const input = createInterface({input:process.stdin, output:process.stderr});
  try {
    for await (const line of input) {
      const choice = line.trim();
      if (!receipt.choices.includes(choice)) {
        console.error("请回复 " + receipt.choices.join(" 或 "));
        continue;
      }
      console.error(vm.answer(choice).answer);
      break;
    }
  } finally {
    input.close();
  }
}

/** 运行时直接加载 FLBC 指令，普通心跳使用空探针。 */
async function run(args) {
  if (args.length !== 1 && !(args.length === 3 && args[1] === "--frames")) throw new Error(usage);
  const frames = args.length === 3 ? Number(args[2]) : 0;
  if (!Number.isSafeInteger(frames) || frames < 0) throw new Error("心跳数须为非负安全整数。");
  // 码元、词元和 40 字行记录均受源码配额限制，16 MiB 已覆盖最宽的本地数值 JSON。
  if ((await stat(args[0])).size > 16 * 1024 * 1024) throw new Error("FLBC 文件超过尺寸门禁。");
  const vm = new Feilong.VM(loadBytecode(JSON.parse(await readFile(args[0], "utf8"))));
  for (let i = 0; i <= frames; i++) {
    vm.begin(i === 0 ? "初始化" : "心跳", {});
    while (vm.active) vm.step();
  }
  const receipt = vm.initializationReceipt;
  if (receipt) {
    if (receipt.preface) process.stderr.write(receipt.preface + "\n\n");
    for (const paragraph of receipt.paragraphs ?? []) process.stderr.write(paragraph + "\n\n");
    if (receipt.choices) await answerInvitation(vm, receipt);
  }
  console.log(JSON.stringify(vm.output, null, 2));
  if (receipt) console.error(receipt.summary);
}

/** 托管项目的 MSBuild 目标负责调用肥龙语前端，再把已签收产物织入独立桌面程序。 */
function compileClr(args) {
  if (args.length !== 1 || !args[0].endsWith(".Fei.csproj")) throw new Error(usage);
  const result = spawnSync("dotnet", ["build",path.resolve(args[0]),"-c","Release","--nologo"],
    {stdio:"inherit",windowsHide:true});
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error("托管配置构建失败，退出码 " + result.status);
}

/** 输出换写后的源码；种子发到标准错误，可单独重定向源码输出。 */
async function rewriteFile([file,...args]) {
  if (!file) throw Error(usage);
  let seed = randomBytes(4).readUInt32LE(), destination;
  for (let i=0;i<args.length;i+=2) {
    const value=args[i+1];
    if (args[i]==="--seed" && /^\d+$/.test(value) && Number(value)<=0xffffffff) seed=Number(value);
    else if (args[i]==="-o" && value) destination=value;
    else throw Error(usage);
  }
  const source=await readFile(file,"utf8");
  const rewritten=FeilongWords.rewrite(source,seed,vocabulary);
  if (destination) {
    if (path.resolve(destination).toLowerCase()===path.resolve(file).toLowerCase()) throw Error("请为换写副本另取文件名。");
    await writeFile(destination,rewritten);
  } else process.stdout.write(rewritten);
  console.error("换词种子 " + seed);
}

/** 查询客体关键词和自然行文词族。 */
function showWords(term) {
  const groups=FeilongWords.lookup(term);
  if (!groups.length) throw Error("词表中没有登记「"+term+"」。");
  console.log(groups.map(group=>group.join("　")).join("\n"));
}

// 命令行全局边界统一提供文件和行列定位，失败时 shell 接收非零状态。
try {
  const args = process.argv.slice(2);
  if (!args.length || args[0] === "--help") console.log(usage);
  else if (args[0] === "--换词") await rewriteFile(args.slice(1));
  else if (args[0] === "--词表") showWords(args[1]);
  else if (args[0] === "--run") await run(args.slice(1));
  else if (args[0] === "--check") await compile(args.slice(1), true);
  else if (args[0] === "--clr") compileClr(args.slice(1));
  else await compile(args);
} catch (error) {
  console.error("[肥龙语/flc]", error.code || error.name, error.line ? `L${error.line}:${error.column}` : "", error.message);
  process.exitCode = 1;
}
