// 用肥龙语 VM 执行 NesLab 算术与逻辑案卷，对照 2A03 寄存器及标志位预期。
import assert from "node:assert/strict";
import {compileAlu} from "../Core/build-alu.mjs";

const {programs} = await compileAlu();
const vectors = [0, 1, 0x3f, 0x40, 0x7e, 0x7f, 0x80, 0x81, 0xfe, 0xff];

/** 执行肥龙语源码编出的真实 VM 案卷；各主调入口使用相同的整数端口契约。 */
function run(vm, inputs) {
  vm.begin("初始化", inputs);
  while (vm.active) vm.step();
  return vm.output.result;
}

/** 按 2A03 整数运算规则计算本组输入的寄存器和标志位预期。 */
function expected(name, a, value, status, op, x) {
  const nz = n => { status = (status & ~130) | (n & 128) | (n === 0 ? 2 : 0); return n; };
  const carry = flag => { status = (status & 254) | Number(flag); };
  const add = operand => {
    const sum = a + operand + (status & 1);
    carry(sum > 255);
    status = (status & ~64) | (((a ^ sum) & (operand ^ sum) & 128) >> 1);
    a = nz(sum & 255);
  };
  const compare = operand => { carry(a >= operand); nz((a - operand) & 255); };
  if (name === "Add") add(value);
  if (name === "Compare") compare(value);
  if (name === "Nz") return nz(value) | (status << 8);
  if (name === "Logic") {
    const and = a & value;
    switch (op) {
      case 31: a = nz(a | value); break;
      case 32: a = nz(and); break;
      case 33: a = nz(a ^ value); break;
      case 45: status = (status & ~194) | (value & 192) | (and === 0 ? 2 : 0); break;
      case 46: a = nz(and); carry(a >= 128); break;
      case 47: carry(Boolean(and & 1)); a = nz(and >> 1); break;
      case 48:
        a = nz((and >> 1) | ((status & 1) << 7));
        carry(Boolean(a & 64));
        status = (status & ~64) | ((a ^ (a << 1)) & 64);
        break;
      case 49: a = nz((a | 0xee) & x & value); break;
      case 50: carry((a & x) >= value); x = nz(((a & x) - value) & 255); break;
    }
    return a | (x << 8) | (status << 16);
  }
  if (name !== "Modify") return a | (status << 8);
  const kind = (op - 19) % 6;
  const result = [value << 1, (value << 1) | (status & 1), value >> 1, (value >> 1) | ((status & 1) << 7), value - 1, value + 1][kind] & 255;
  if (kind < 2) carry(value >= 128);
  else if (kind < 4) carry((value & 1) !== 0);
  nz(result);
  if (op === 25) a = nz(a | result);
  if (op === 26) a = nz(a & result);
  if (op === 27) a = nz(a ^ result);
  if (op === 28) add(result);
  if (op === 29) compare(result);
  if (op === 30) add(result ^ 255);
  return result | (a << 8) | (status << 16);
}

let samples = 0;
for (const [name, program] of programs) {
  const vm = new Feilong.VM(program);
  for (const a of vectors) for (const value of vectors) for (const status of [0,1,8,63,64,128,254,255]) {
    if (name === "Logic") {
      for (const x of vectors) for (const op of [31,32,33,45,46,47,48,49,50]) {
        assert.equal(run(vm, {a,x,value,status,op}), expected(name,a,value,status,op,x), JSON.stringify({name,op,a,x,value,status}));
        samples++;
      }
      continue;
    }
    for (let op = 19; op <= (name === "Modify" ? 30 : 19); op++) {
      assert.equal(run(vm, {a, value, status, op}), expected(name, a, value, status, op), JSON.stringify({name,a,value,status,op}));
      samples++;
    }
  }
}
console.log("自举编译后由标准肥龙语 VM 执行：" + samples + " 组边界样本一致。");
