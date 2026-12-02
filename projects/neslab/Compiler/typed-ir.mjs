// NesLab 托管编译配置 ABI。宿主登记词形和框架句型；标准肥龙语程序产生可供 CLR 降低器使用的后缀树。
import {readFile} from "node:fs/promises";
import {loadCompiler} from "../../../language/bootstrap/node.mjs";
import {fence} from "./forms.mjs";
import {isManagedProse, parseManagedProse} from "./managed-prose.mjs";
import {narrativeHeading, parseNarrative} from "./narrative.mjs";

const SCHEMA_BASE = 1024;
const MAX_TOKENS = 1000000; // 最宽工作区为每个词元 10 个整数，低于整数内核的 16M 词上限。
const MAX_MODULE_UNITS = 2 * 1024 * 1024; // 覆盖单份 1 MiB 托管模块和长字面量。
const rawErrors = ["","无效词元","括式未闭合、深度超限或根节点有误","未知托管句首","托管句型操作数不符","调用围栏缺失或十四个词次序有误"];

/** 构造物理位置诊断，定位到客体拒绝的词元或文件末尾。 */
function issue(text, pos, reason) {
  const prefix = text.slice(0, pos);
  const allLines = prefix.split(/\r\n?|\n/);
  const line = allLines.length, column = allLines[line - 1].length + 1;
  return Object.assign(new Error(`托管案卷 L${line}:${column} · ${reason}`), {line, column});
}

/** 单遍取词只提供括号、解码文本与原位置。嵌套、句首、元数和围栏由客体解释。 */
function tokenize(text, names, ids) {
  const values = [], offsets = [];
  const token = /\s+|#[^\n\r]*|[()]|"(?:[^"\\\u0000-\u001f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*"|[^()#"\s]+/gyu;
  let pos = 0;
  while (pos < text.length) {
    const item = token.exec(text);
    if (!item) throw issue(text, pos, "无法读取文字或标点");
    const word = item[0], start = pos;
    pos += word.length;
    if (word[0] === "#" || /^\s/u.test(word)) continue;
    if (values.length === MAX_TOKENS) throw issue(text, start, "模块词元过多");
    let id;
    if (word === "(") id = -1;
    else if (word === ")") id = -2;
    else {
      const atom = word[0] === '"' ? JSON.parse(word) : word;
      id = atomId(atom, names, ids);
    }
    values.push(id);
    offsets.push(start);
  }
  return {values, offsets};
}

/** 给旧括式和中文句段的共用词池登记已经解码的文字。 */
function atomId(atom, names, ids) {
  let id = ids.get(atom);
  if (id === undefined) {
    id = names.length;
    ids.set(atom, id);
    names.push(atom);
  }
  return id;
}

/** 中文句段提供带物理位置的输入词，后续的核验、优化和下放仍由客体完成。 */
function tokenizeProse(text, names, ids, parse) {
  const positions = new WeakMap();
  const lineStarts = [0, ...Array.from(text.matchAll(/\n/g), item => item.index + 1)];
  const root = parse(text, (node, line, column) => {
    positions.set(node, lineStarts[line - 1] + column - 1);
  });
  const values = [], offsets = [];
  const append = (word, offset) => {
    if (values.length === MAX_TOKENS) throw issue(text, offset, "模块词元过多");
    values.push(word);
    offsets.push(offset);
  };
  function visit(node, offset, depth) {
    if (!Array.isArray(node)) {
      append(atomId(node, names, ids), offset);
      return;
    }
    const start = positions.get(node) ?? offset;
    if (depth >= 256) throw issue(text, start, "句段深度超限");
    append(-1, start);
    for (const operand of node) visit(operand, start, depth + 1);
    append(-2, start);
  }
  visit(root, 0, 0);
  return {values, offsets};
}

/** 按客体已经确定的后缀次序物化声明树；宿主此处无需源码，也不参与句型解析。 */
function decode(words, names) {
  const stack = [];
  for (let i = 0; i < words.length;) {
    const word = words[i++];
    if (word > 0) {
      stack.push(names[word]);
      continue;
    }
    const arity = words[i++];
    if (arity < 0 || arity > stack.length) throw new Error("托管后端生成了无效后缀栈");
    const children = stack.splice(stack.length - arity, arity);
    stack.push([names[-word], ...children]);
  }
  if (stack.length !== 1 || !Array.isArray(stack[0])) throw new Error("托管后端未产生完整模块");
  return stack[0];
}

/** 检查一次框架签名表并编译六个托管部门。各文件获得独立 VM；模块级编译实现完全复用同一个机器镜像。 */
export async function createTypedReader(schema) {
  const signatureNames = [null, ...schema.keys()];
  const signatureIds = new Map(signatureNames.slice(1).map((word, i) => [word, i + 1]));
  const arities = new Int32Array(signatureNames.length * 2);
  for (const [word, {min, max}] of schema) {
    if (!Number.isSafeInteger(min) || min < 0 || (max !== Infinity && (!Number.isSafeInteger(max) || max < min))) {
      throw new Error("托管配置的元数无效：" + word);
    }
    const index = signatureIds.get(word) * 2;
    arities[index] = min;
    arities[index + 1] = Math.min(max, MAX_TOKENS);
  }
  const schemaSize = schema.size;
  // 围栏词既可充当叶值，也可能同时是其他句型的名字，均复用相同的文本编号。
  const fenceIds = fence.map(word => {
    if (!signatureIds.has(word)) {
      signatureIds.set(word, signatureNames.length);
      signatureNames.push(word);
    }
    return signatureIds.get(word);
  });
  const source = await readFile(new URL("./typed-ir.feilong", import.meta.url), "utf8");
  const {program} = (await loadCompiler()).compile(source);
  const kernel = FeilongKernel.prepare(program);

  /** 一篇源文获得自己的整数词池和预算；仅用具有预期最后写域的后端输出组装结果。 */
  function read(bodyText) {
    if (bodyText.length > MAX_MODULE_UNITS) throw issue(bodyText, 0, "模块超过源码配额");
    const names = signatureNames.slice(), ids = new Map(signatureIds);
    const parser = narrativeHeading(bodyText) ? parseNarrative : (isManagedProse(bodyText) ? parseManagedProse : undefined);
    const {values, offsets} = parser ? tokenizeProse(bodyText, names, ids, parser) : tokenize(bodyText, names, ids);
    const n = values.length;
    const input = SCHEMA_BASE + arities.length;
    const kinds = input + n, syntax = kinds + n, compact = syntax + 3 * n;
    const emitted = compact + 2 * n, semanticStack = emitted + 2 * n;
    const vm = kernel.create(semanticStack + n + 1);
    vm.importWords(0, [n, schemaSize, ids.get("括定") || 0, ids.get("审计围栏") || 0, ids.get("先灰度再放量") || 0, input, kinds, syntax, compact, emitted]);
    vm.importWords(16, [semanticStack]);
    vm.importWords(32, fenceIds);
    vm.importWords(SCHEMA_BASE, arities);
    vm.importWords(input, values);
    let done;
    do { done = vm.run("初始化"); } while (!done);
    const [err, where] = vm.exportWords(14,16);
    if (err) throw issue(bodyText, offsets[where] ?? bodyText.length, rawErrors[err]);
    const nodes = vm.exportWords(10,11,"托管语法")[0];
    const optimized = vm.exportWords(11,12,"托管优化")[0];
    const wordCount = vm.exportWords(12,13,"托管后端")[0];
    const groupsRemoved = vm.exportWords(13,14,"托管优化")[0];
    const accepted = vm.exportWords(17,18,"托管语义")[0];
    if (accepted !== nodes || optimized + groupsRemoved !== nodes) throw new Error("托管阶段计数无法对账");
    // 逐段核对真实写入者。只保留域名或用调度器代填节点，不能取得这三笔交接回执。
    vm.exportWords(kinds, kinds + n, "托管词形");
    vm.exportWords(syntax, syntax + nodes * 3, "托管语法");
    vm.exportWords(compact, compact + optimized * 2, "托管优化");
    const code = vm.exportWords(emitted, emitted + wordCount, "托管后端");
    return {tree:decode(code, names), audit:vm.audit, groupsRemoved};
  }
  return {read};
}
