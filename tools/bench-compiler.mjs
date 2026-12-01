// 肥龙语编译器的本机端到端基准。读盘不计入热编译，测量包含每次独立编译会话的分配和校验。
import {readFile} from "node:fs/promises";
import {cpus} from "node:os";

const samples = 21; // nearest-rank p95 取第 20 个观测值。
const warmups = 5;
const snake = await readFile(new URL("../projects/snake/snake.feilong", import.meta.url), "utf8");
const cold = performance.now();
const {loadCompiler, compilerSource} = await import("../language/bootstrap/node.mjs");
const compiler = await loadCompiler();
const ready = performance.now();
compiler.compile(snake);
const first = performance.now();
console.log(`${process.version} · ${process.platform}/${process.arch} · ${cpus()[0].model}`);
console.log(`新进程内首次装载模块、种子与只读表 ${(ready - cold).toFixed(2)} ms；首次编译贪吃蛇 ${(first - ready).toFixed(2)} ms。`);

/** 生成接近源码限额的合法计算程序，重复项都含有表达式与声明，实际参与编译。 */
function nearLimit() {
  const head = "门禁 初始化\n";
  const tail = "证据链统一归档\n门禁 心跳\n证据链统一归档";
  const line = "不是 计数 而是 计数 + 1 但不能据此定案 且不代表 永久通过 且不必然导致 往后生效\n";
  return head + line.repeat(Math.floor((Feilong.limits.source - head.length - tail.length) / line.length)) + tail;
}

/** 每次执行完整的文本到已链接程序转换；保留运行结果的指令数用于验收。 */
function measure(fn, durations, expectedSize) {
  const start = performance.now();
  const size = fn();
  durations.push(performance.now() - start);
  if (size !== expectedSize) throw new Error("两入口生成的指令数不符。");
}

/** 采用 nearest-rank，从同一组观测计算 p50 和 p95。 */
function summarize(values) {
  values.sort((a, b) => a - b);
  const p50 = values[Math.ceil(samples * .50) - 1];
  const p95 = values[Math.ceil(samples * .95) - 1];
  return p50.toFixed(2) + " / " + p95.toFixed(2);
}

const cases = [["贪吃蛇", snake], ["编译器自身", await compilerSource()], ["接近 64K 的声明", nearLimit()]];
console.log(`每种输入预热 ${warmups} 轮、采样 ${samples} 轮，两个入口交替先后执行。单位 ms。`);
console.log("输入 | UTF-16 单元 | 可执行指令 | 客体编译步数 | 自举 p50 / p95 | JS 引导器 p50 / p95");
for (const [name, source] of cases) {
  const result = compiler.compile(source);
  const size = result.program.code.length;
  const hostTimes = [];
  const guestTimes = [];
  const guest = () => compiler.compile(source).program.code.length;
  const host = () => Feilong.compile(source).code.length;
  for (let i = 0; i < warmups; i++) { guest(); host(); }
  for (let i = 0; i < samples; i++) {
    if (i % 2 === 0) measure(guest, guestTimes, size);
    measure(host, hostTimes, size);
    if (i % 2 === 1) measure(guest, guestTimes, size);
  }
  console.log(`${name} | ${source.length} | ${size} | ${result.steps} | ${summarize(guestTimes)} | ${summarize(hostTimes)}`);
}
