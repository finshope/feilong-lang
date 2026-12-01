// 在新建的隔离目录中从肥龙语源码自举、构建桌面程序并运行硬件自测。
import assert from "node:assert/strict";
import { mkdtemp, mkdir, cp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
const exec = promisify(execFile),
  base = path.resolve(tmpdir());
const isolated = await mkdtemp(path.join(base, "neslab-fei-independent-"));
const source = fileURLToPath(new URL("../", import.meta.url));
const repo = path.resolve(source, "../..");
const port = path.join(isolated, "projects/neslab");
/** 全部命令在隔离构建树内运行，用无包源的本地 .NET SDK。 */
async function command(binary, args) {
  return (
    await exec(binary, args, {
      cwd: port,
      windowsHide: true,
      maxBuffer: 8 * 1024 * 1024,
      env: { ...process.env, DOTNET_NOLOGO: "1", DOTNET_CLI_HOME: isolated },
    })
  ).stdout;
}
try {
  await mkdir(port, { recursive: true });
  for (const name of ["language", "tools/sync.mjs", "tools/flc.mjs"]) {
    const target = path.join(isolated, name);
    await mkdir(path.dirname(target), {recursive:true});
    await cp(path.join(repo, name), target, {recursive:true});
  }
  for (const name of [
    "Tools/draw-icon.mjs",
    "Compiler",
    "Core",
    "Sources",
    "build.mjs",
    "NesLab.Fei.csproj",
    "NuGet.Config",
    "Tools/Weaver",
  ]) {
    await cp(path.join(source, name), path.join(port, name), {
      recursive: true,
      filter: (file) => !["bin", "obj"].includes(path.basename(file)),
    });
  }
  await command(process.execPath, [path.join(isolated, "tools/sync.mjs"), "--compiler-only"]);
  console.log(
    (
      await command(process.execPath, [path.join(isolated, "tools/flc.mjs"), "--clr", "NesLab.Fei.csproj"])
    ).trim(),
  );
  const dll = path.join(port, "bin/Release/net10.0-windows/NesLab.dll");
  const checks = await command("dotnet", [dll, "--selftest"]);
  assert.match(checks, /PASS CPU \/ APU \/ PPU/);
  const mappers = await command("dotnet", [dll, "--mappers"]);
  console.log(checks.trim(), "\n", mappers.trim(), "\n独立构建通过");
} finally {
  assert.equal(path.dirname(isolated), base);
  assert.ok(path.basename(isolated).startsWith("neslab-fei-independent-"));
  await rm(isolated, { recursive: true, force: true, maxRetries: 4, retryDelay: 125 });
}
