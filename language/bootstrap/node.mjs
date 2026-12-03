// Node 引导和离线编译入口。正常编译只读阶段一镜像；显式重建才启动参考前端。
import {readFileSync} from "node:fs";
import {readFile} from "node:fs/promises";
import assert from "node:assert/strict";
import {isDeepStrictEqual} from "node:util";
import "../engine.js";
import "./kernel.js";
import "./grammar-table.js";
import "./compiler.js";

// 构建清单固定物理边界；各分段不可通过删除声明或重复同一域名并入调度器。
const units = [
  ["driver.feilong", "编译调度"], ["lex.feilong", "词法扫描"], ["statements.feilong", "语句解析"],
  ["expr.feilong", "表达式解析"], ["semantic.feilong", "语义核验"], ["optimize.feilong", "代码优化"],
  ["link.feilong", "标签链接"], ["emit.feilong", "后端编码"]
];
const compilerImage = new URL("../../build/compiler-image.json", import.meta.url);
let verificationCompiler; // 只在进程首次重载自然行文时装入阶段一镜像。
/** 固定路径源码统一 LF，使 Windows 与其他平台构建出的偏移和镜像一致。 */
async function read(name) {
  return (await readFile(new URL(name, import.meta.url), "utf8")).replaceAll("\r\n", "\n");
}
export const vocabulary = JSON.parse(await read("tokens.json"));
export const grammar = JSON.parse(await read("grammar.json"));

/** 用正式行文与词表规则核对每个原件的域声明；拼接交付的仍是带原标点的源稿。 */
function verifyUnitDomain(source, filename, domain, lastDeclarationLine) {
  const prose = FeilongProse.read(source, vocabulary);
  const text = prose?.text ?? source;
  const terms = FeilongWords.profile(text, vocabulary);
  const statements = text.split("\n").map((line, i) => ({line:i + 1, text:line.split("#", 1)[0].trim()}))
    .filter(row => row.text && !terms.headers.has(row.line));
  const declarations = statements.filter(row => terms.canonical(row.text.split(/[ \t]+/, 1)[0]) === "门禁域");
  const first = declarations[0];
  const words = (first?.text ?? "").split(/[ \t]+/);
  if (declarations.length !== 1 || first !== statements[0] || words.length !== 2 || words[1] !== domain) {
    throw new Error(filename + " 须独占「" + domain + "」域，并在首条语句前声明。");
  }
  if (lastDeclarationLine && lastDeclarationLine >= (prose?.point(first.line, 1).line ?? first.line)) {
    throw new Error(filename + " 的同义声明应写在本部门首条业务语句之前。");
  }
}

/** 合订八个源段，分别核对各部门的权限声明，汇总共用的计数约定和同名同址的账栏。 */
export function joinCompilerUnits(sections) {
  assert.equal(sections.length, units.length, "编译器源段清单不完整");
  const declarationsAtTop = [];
  const bodies = [];
  const lastDeclarations = [];
  for (const section of sections) {
    const physical = section.split(/\r\n?|\n/);
    let lastDeclaration = 0;
    for (const [index, line] of physical.entries()) {
      if (!FeilongWords.isDeclaration(line)) continue;
      declarationsAtTop.push(line);
      physical[index] = "";
      lastDeclaration = index + 1;
    }
    bodies.push(physical.join("\n").trimEnd());
    lastDeclarations.push(lastDeclaration);
  }
  const header = declarationsAtTop.length ? declarationsAtTop.join("\n") + "\n" : "";
  for (const [i, [filename, domain]] of units.entries()) {
    const lastDeclarationLine = lastDeclarations[i] ? declarationsAtTop.length + lastDeclarations[i] : 0;
    verifyUnitDomain(header + bodies[i], filename, domain, lastDeclarationLine);
  }
  const ledger = new Set();
  const {local, shared} = FeilongProse.countAgreement;
  const chapters = bodies.map(body => body.split("\n"));
  const usesSharedCount = chapters.every(chapter => chapter.includes(local));
  const assembled = chapters.map((chapter, index) => chapter.filter(line => {
    if (usesSharedCount && index > 0 && line === local) return false;
    if (!FeilongReading.isLedgerDeclaration(line)) return true;
    const declaration = line.trim();
    if (ledger.has(declaration)) return false;
    ledger.add(declaration);
    return true;
  }).map(line => usesSharedCount && line === local ? shared : line).join("\n"));
  return header + assembled.join("\n\n") + "\n";
}

/** 返回可直接送入原始或自举编译器的完整肥龙语案卷。 */
export async function compilerSource() {
  return joinCompilerUnits(await Promise.all(units.map(([name]) => read(name))));
}

/** 从开发构建目录装载本地自举镜像；通过 node tools/sync.mjs --compiler-only 可从源码重建。 */
export async function loadCompiler() {
  return fromCompilerImage(await readFile(compilerImage, "utf8"));
}

/** 编译与重载核对使用同一镜像、客体内核、词表和语法表。 */
function fromCompilerImage(text) {
  return FeilongSelf.create(FeilongKernel.fromImage(JSON.parse(text)), vocabulary, grammar);
}

/** 阶段零构建种子，种子编译自身，再由阶段一重复编译。完整比较镜像和两份客体字节码。 */
export async function rebuild() {
  const source = await compilerSource();
  const stage0 = FeilongSelf.create(FeilongKernel.prepare(Feilong.compile(source)), vocabulary, grammar);
  const first = stage0.compile(source, true);
  const image = FeilongKernel.image(first.program);
  const compiler = FeilongSelf.create(FeilongKernel.fromImage(image), vocabulary, grammar);
  const second = compiler.compile(source, true);
  for (const result of [first, second]) {
    const audit = result.audit;
    assert.equal(audit.gateChecks, 11 * audit.calls, "存在未走完十一道门禁的调用");
    assert.equal(audit.dryRuns, audit.calls, "调用数与 dry-run 回执不符");
    assert.equal(audit.localChecks, 11 * (audit.transfers + audit.fallthroughs), "转交缺少逐次门禁");
    assert.equal(audit.localDryRuns, audit.transfers + audit.fallthroughs, "转交缺少 dry-run");
    assert.equal(audit.returnTransfers, audit.calls, "编译器返回数与调用数不符");
    assert.equal(audit.returnChecks, 11 * audit.returnTransfers, "返回缺少逐次门禁");
    assert.equal(audit.dataChecks, 11 * audit.dataTransfers, "数据缺少逐次门禁");
    assert.ok(audit.dataTransfers > 0, "缺少编译数据签收");
    for (const [, domain] of units.slice(1)) {
      assert.ok(audit.byDomain[domain] > 0, "自编译没有通过围栏进入「" + domain + "」");
    }
    assert.ok(audit.localReviews > 0 && audit.transfers >= audit.localReviews, "缺少局部转交的实审记录");
  }
  assert.deepStrictEqual(second.artifact, first.artifact, "两代编译器的 FLBC/2 文件不同");
  assert.deepStrictEqual(FeilongKernel.image(second.program), image, "自举未达到固定点");
  return {source, image, compiler};
}

/** 恢复可执行指令并复核源码引用。自然行文另以阶段一编译结果核对各指令段。 */
export function loadBytecode(artifact) {
  const {format, source, tokens, nodes, rows} = artifact;
  if (!["FLBC/1", "FLBC/2"].includes(format) || typeof source !== "string" || source.length > Feilong.limits.source) {
    throw new Error("不支持的 FLBC 文件版本或源码尺寸。");
  }
  const nodeWidth = format === "FLBC/1" ? 3 : 1;
  for (const [data, width, max] of [[tokens,4,67585],[nodes,nodeWidth,196608 / nodeWidth],[rows,40,2048]]) {
    if (!Array.isArray(data) || data.length % width || data.length > width * max ||
        !data.every(value => Number.isInteger(value) && Math.abs(value) <= 0x7fffffff)) {
      throw new Error("FLBC 指令段的尺寸或整数无效。");
    }
  }
  const prose = FeilongProse.read(source, vocabulary);
  if (prose && format !== "FLBC/2") throw new Error("自然行文须使用 FLBC/2。");
  const program = FeilongSelf.readProgram(source, tokens, nodes, rows, vocabulary, true,
    format === "FLBC/2", artifact.nonzeroRulings, prose);
  if (artifact.proseFingerprint !== (prose ? program.fingerprint : undefined)) {
    throw new Error("FLBC 自然行文与生成字节码时的原文版本不一致。");
  }
  if (prose) verifyProseBytecode(artifact);
  return program;
}

/** 重新走自举编译和裁定，核对源案卷实际应生成的字节码。归档指纹只提供版本标识。 */
function verifyProseBytecode(artifact) {
  verificationCompiler ??= fromCompilerImage(readFileSync(compilerImage, "utf8"));
  const {artifact: expected} = verificationCompiler.compile(artifact.source, true);
  for (const section of ["tokens", "nodes", "rows", "nonzeroRulings"]) {
    if (!isDeepStrictEqual(artifact[section], expected[section])) {
      const message = "FLBC 的 " + section + " 与自然行文的编译结果不一致。";
      throw Object.assign(new Error(message), {name:"GateCheckFailedError", code:"GateCheckFailedError"});
    }
  }
}
