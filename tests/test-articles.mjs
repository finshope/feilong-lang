// 从未登记过的篇名和算式起步，确认读者改动中文时，两条编译链都执行原句。
import assert from "node:assert/strict";
import {readFile, readdir} from "node:fs/promises";
import test from "node:test";
import {loadCompiler, vocabulary} from "../language/bootstrap/node.mjs";
import {compileModule, profileSchema} from "../projects/neslab/Compiler/managed.mjs";
import {createTypedReader} from "../projects/neslab/Compiler/typed-ir.mjs";
import {parseExpression} from "../projects/neslab/Compiler/expressions.mjs";

const river = `《记下第三格的水位》
这件事由「水位观察」掌管。
往下记的数只在本次计算中有效，用途也限于本段。
从「初始化」开始。
「河面」起初是三。
所谓「明天的预报」，就是「河面」加上二。
把「明天的预报」写入第三格。
「河面」此时取四。
在「旧预报」一栏记下第三格。
在「新预报」一栏记下「明天的预报」。
这一轮到这里就办完了。
从「心跳」开始。
这一轮到这里就办完了。`;

test("记栏的对照措辞可以打趣，只有而是之后的算式参与求值", async () => {
  const compiler = await loadCompiler();
  const original = "在「新预报」一栏记下「明天的预报」。";
  for (const aside of ["门房今天的心情", "一除以零"]) {
    const source = river.replace(original, `「新预报」一栏记的不是${aside}，而是「河面」加上三。`);
    for (const program of [Feilong.compile(source), compiler.compile(source).program]) {
      const vm = new Feilong.VM(program);
      vm.begin("初始化", {});
      while (vm.active) vm.step();
      assert.deepEqual({...vm.output}, {"旧预报": 5, "新预报": 7});
    }
  }
});

test("篇名照录，算式按引用当时的水位计算，主语在句首时仍要核对写入权限", async () => {
  const compiler = await loadCompiler();
  const paper = FeilongProse.read(river,vocabulary);
  assert.deepEqual(paper.titles,[{text:"记下第三格的水位",line:1,column:1}]);
  const quote = "往下记的数只在本次计算中有效，用途也限于本段。";
  for (const compile of [src=>Feilong.compile(src),src=>compiler.compile(src).program]) {
    for (const [source,future] of [[river,6],[river.replace("此时取四","暂取七"),9]]) {
      const vm = new Feilong.VM(compile(source));
      vm.begin("初始化",{});
      while (vm.active) vm.step();
      assert.deepEqual({...vm.output},{"旧预报":5,"新预报":future});
    }
    assert.throws(()=>compile(river.replace(quote,"")),error=>error.line===5&&error.code==="ExtrapolationPanic");
  }
  assert.throws(()=>FeilongProse.read(river.replace("就是「河面」","就是「明天的预报」"),vocabulary),
    {code:"ExtrapolationPanic",line:6});
});

test("回执按低位在前装入字节，同一篇用 Windows 或旧式行尾都能执行",async()=>{
  const posted = river.replace("「河面」此时取四。","「河面」此时取负一。\n「涨幅」暂取二。")
    .replace("在「旧预报」一栏记下第三格。","回执从低位起依次填入「河面」和「涨幅」，每项占一个字节。填好后，送到主机的「算术回执」一栏。");
  const compiler = await loadCompiler();
  for (const newline of ["\n","\r\n","\r"]) {
    const {program} = compiler.compile(posted.replaceAll("\n",newline));
    const vm = new Feilong.VM(program);
    vm.begin("初始化",{});
    while (vm.active) vm.step();
    assert.equal(vm.output.result,767);
  }
});

test("新写的设备文章可以自取篇题、声明部件，后端由中文决定字段的类型和名字",async()=>{
  const reader = await createTypedReader(profileSchema());
  const paper = `温度计怎样留下最近的读数

本篇由硬件模拟组负责。
调用操作或创建对象前，依次通过核验、探针、检查、审计、评估、冻结、快照、哈希、夹具、门禁、回滚十一道关卡。
接着预演一次，核对结果是否一致。
本篇只在本次执行中授权写入，而且只能写到当前作用域内的目标。

温度计是一种结构体，仅供本程序集使用。
用整数来保存刻度，仅由本类型维护。`;
  const initial = compileModule(paper,reader);
  assert.match(initial.code,/int 刻度/u);
  const changed = compileModule(paper.replace("整数来保存刻度","字节来保存水温"),reader);
  assert.equal(changed.code,initial.code.replace("int 刻度","byte 水温"));
  const retitled = compileModule(paper.replace("温度计怎样留下最近的读数","温度是怎样记下来的"),reader,"硬件_温度计");
  assert.equal(retitled.domain,"硬件_温度计");
  assert.equal(retitled.code,initial.code);
  assert.throws(()=>compileModule(paper,reader,"桌面_温度计"),/篇首的部门与编译绑定不一致/u);
});

test("中文引号里的逗号和句号随文字一起交付，空引号表示空串",()=>{
  assert.deepEqual(parseExpression("“按X键，暂停。”",{narrative:true}),["文字","按X键，暂停。"]);
  assert.deepEqual(parseExpression("“”",{narrative:true}),["文字",""]);
});

test("每份原稿按自然句连写，键名照键帽书写，冒号只引出自然引语",async()=>{
  const sources = [];
  async function collect(directory) {
    for (const entry of await readdir(directory,{withFileTypes:true})) {
      const child = new URL(encodeURIComponent(entry.name) + (entry.isDirectory()?"/":""),directory);
      if (entry.isDirectory() && !["obj","bin","build"].includes(entry.name)) await collect(child);
      else if (entry.isFile() && entry.name.endsWith(".feilong")) sources.push(child);
    }
  }
  for (const dir of ["examples","language","projects"]) await collect(new URL("../"+dir+"/",import.meta.url));
  assert.ok(sources.some(url=>url.href.endsWith("/ApuChannels.feilong")));
  for (const file of sources) {
    const lines = (await readFile(file,"utf8")).split(/\r?\n/u);
    for (const [i,line] of lines.entries()) {
      const where = decodeURIComponent(file.pathname) + ":" + (i+1);
      assert.doesNotMatch(line,/[\p{Zs}\p{Cf}\t_#$()（）<>〈〉［］\[\]{}=+*/%|&:]/u,where);
      assert.doesNotMatch(line,/文字是「|埃克斯字母键|贼德字母键|[左右]换挡键/u,where);
      assert.doesNotMatch(line,/：(?!“)/u,where);
    }
  }
});
