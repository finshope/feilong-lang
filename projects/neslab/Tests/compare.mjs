// 在彼此独立的临时目录比较原/新桌面程序集。两端使用内置演示卡与合成诊断，玩家的 Data 不会被复制。
import assert from "node:assert/strict";
import {execFile} from "node:child_process";
import {createHash} from "node:crypto";
import {copyFile, mkdir, mkdtemp, readFile, readdir, rm, writeFile} from "node:fs/promises";
import path from "node:path";
import {tmpdir} from "node:os";
import {promisify} from "node:util";

const exec = promisify(execFile);
const [candidate, reference] = process.argv.slice(2);
if (!candidate || !reference) throw new Error("用法：node Tests/compare.mjs <新版DLL路径> <自备参考版DLL路径>");
const temp = path.resolve(tmpdir());
const dir = await mkdtemp(path.join(temp, "neslab-rewrite-check-"));
const env = {...process.env, DOTNET_CLI_HOME:dir, DOTNET_CLI_TELEMETRY_OPTOUT:"1", DOTNET_NOLOGO:"1",
  DOTNET_SKIP_FIRST_TIME_EXPERIENCE:"1", DOTNET_CLI_WORKLOAD_UPDATE_NOTIFY_DISABLE:"true",
  DOTNET_ROLL_FORWARD:"Major", NUGET_PACKAGES:path.join(dir, "packages")};

/** 用本机运行时执行诊断。子进程非零退出时 Node 保留标准输出和错误。 */
async function dotnet(args, cwd) {
  const result = await exec("dotnet", args, {cwd, env, windowsHide:true, maxBuffer:4 * 1024 * 1024});
  return result.stdout.trim();
}

/** 只搬运构建产物的运行时依赖，避免加载 DLL 旁边的用户存档、按键配置与抓图。 */
async function stage(file, label) {
  const source = path.resolve(file), folder = path.dirname(source);
  const dest = path.join(dir, label);
  await mkdir(dest);
  for (const name of await readdir(folder)) {
    if (/\.(dll|deps\.json|runtimeconfig\.json)$/i.test(name)) await copyFile(path.join(folder, name), path.join(dest, name));
  }
  return path.join(dest, path.basename(file));
}

/** 对每个版本使用相同 headless 入口、镜像、帧数和输入。基准单列，不作为确定性哈希比较。 */
async function measure(file, harness, stateMode) {
  const cwd = path.dirname(file);
  const mappers = await dotnet([file, "--mappers"], cwd);
  const selftest = await dotnet([file, "--selftest"], cwd);
  assert.match(selftest, /PASS CPU \/ APU \/ PPU/);
  const demo = await dotnet([file, "--demo"], cwd);
  const captures = path.join(cwd, "Data", "Captures");
  const png = (await readdir(captures)).filter(name => name.endsWith(".png"));
  assert.equal(png.length, 1);
  const screenshot = createHash("sha256").update(await readFile(path.join(captures, png[0]))).digest("hex");
  const replay = JSON.parse(await dotnet([harness, file, stateMode, path.join(dir, "reference.state")], cwd));
  const audit = replay.audit;
  delete replay.audit;
  return {checks:{mappers,selftest,demo,screenshot,replay}, audit};
}

try {
  const tools = path.join(dir, "tools");
  await mkdir(tools);
  const major = Number((await dotnet(["--version"], tools)).split(".")[0]);
  assert.ok(major >= 8);
  await mkdir(path.join(tools, "offline"));
  await copyFile(new URL("ReplayOracle.cs.txt", import.meta.url), path.join(tools, "Replay.cs"));
  await writeFile(path.join(tools, "Replay.csproj"), '<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><OutputType>Exe</OutputType><UseWindowsForms>true</UseWindowsForms><TargetFramework>net' +
    major + '.0-windows</TargetFramework><ImplicitUsings>enable</ImplicitUsings><Nullable>enable</Nullable><RestoreSources>$(MSBuildProjectDirectory)/offline</RestoreSources></PropertyGroup></Project>');
  await dotnet(["build", "-c", "Release", "Replay.csproj"], tools);
  const harness = path.join(tools, "bin", "Release", `net${major}.0-windows`, "Replay.dll");
  const old = await stage(reference, "original"), next = await stage(candidate, "rewritten");
  const expected = await measure(old, harness, "export");
  const actual = await measure(next, harness, "import");
  // 两边的采集位置在隔离目录；该绝对路径是设备输出，不属于模拟状态。
  expected.checks.demo = expected.checks.demo.replaceAll(path.dirname(old), "<运行目录>");
  actual.checks.demo = actual.checks.demo.replaceAll(path.dirname(next), "<运行目录>");
  assert.deepEqual(actual.checks, expected.checks);
  console.log("整机本地差分通过", JSON.stringify(actual.checks, null, 2));
  // 除逐字节输出，还要观察真实回执；当前线程已返回夹具宿主，所有调用均须有返回记录。
  const match = /^调用 (\d+) 返回 (\d+) 数据 (\d+) 局部控制 (\d+) dry-run (\d+) 十一项 \[([\d,]+)\]$/.exec(actual.audit);
  assert.ok(match, "待测模拟器未产生可审计的回执");
  const [entered, returned, data, local, dry] = match.slice(1,6).map(Number);
  assert.equal(entered, returned);
  assert.ok(entered > 0 && data > 0 && local > 0);
  assert.equal(entered + returned + data + local, dry);
  assert.deepEqual(match[6].split(",").map(Number), Array(11).fill(dry));
  console.log("整机执行审计", actual.audit);
  for (const [label, executable] of [["原实现",old], ["肥龙语",next]]) {
    const bench = await dotnet([executable, "--bench", "120"], path.dirname(executable));
    assert.match(bench, /frames=120/);
    console.log(label, bench);
  }
} finally {
  assert.equal(path.dirname(dir), temp);
  assert.ok(path.basename(dir).startsWith("neslab-rewrite-check-"));
  await rm(dir, {recursive:true, force:true, maxRetries:3});
}
