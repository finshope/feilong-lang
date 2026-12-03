// 独立肥龙语桌面构建入口：读案卷，编译纯整数 ALU，织入部门交接凭据，供 SDK 生成 Windows 程序。
import { spawnSync } from "node:child_process";
import { readFile, writeFile, mkdir, readdir, unlink, realpath } from "node:fs/promises";
import { join, relative, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { compileModule, profileSchema } from "./Compiler/managed.mjs";
import { createTypedReader } from "./Compiler/typed-ir.mjs";
import { compileNativeAudit } from "./Compiler/runtime.mjs";
import { compileAlu } from "./Core/build-alu.mjs";
const root = fileURLToPath(new URL("./", import.meta.url));
const sources = join(root, "Sources"),
  raw = join(root, "obj/feilong/raw"),
  woven = join(root, "obj/feilong/woven");
/** 两个 obj 子目录是本构建独占的中间区，只清理残留的生成 .cs，避免删去案卷后旧代码仍被编入。 */
async function cleanGenerated(dir) {
  for (const file of await readdir(dir, { withFileTypes: true })) {
    const child = join(dir, file.name);
    if (file.isDirectory()) await cleanGenerated(child);
    else if (file.isFile() && file.name.endsWith(".cs")) await unlink(child);
  }
}
/** 只接受当前肥龙语源目录，遍历顺序确定。 */
async function* modules(dir) {
  for (const item of (await readdir(dir, { withFileTypes: true })).sort((a, b) =>
    a.name.localeCompare(b.name, "en"),
  )) {
    const file = join(dir, item.name);
    if (item.isDirectory()) yield* modules(file);
    else if (item.name.endsWith(".feilong")) yield file;
  }
}
/** 调用本地 .NET SDK，任何失败原样结束编译。 */
function dotnet(args) {
  const result = spawnSync("dotnet", args, {
    cwd: root,
    stdio: "inherit",
    windowsHide: true,
    env: {
      ...process.env,
      DOTNET_NOLOGO: "1",
      DOTNET_CLI_TELEMETRY_OPTOUT: "1",
      DOTNET_CLI_WORKLOAD_UPDATE_NOTIFY_DISABLE: "true",
    },
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw Error("dotnet 后端返回 " + result.status);
}
const domains = new Set();
for (const dir of [raw, woven]) {
  await mkdir(dir, { recursive: true });
  const expected = join(await realpath(root), relative(root, dir));
  if ((await realpath(dir)).toLowerCase() !== expected.toLowerCase())
    throw Error("拒绝清理重定向的中间目录 " + dir);
  await cleanGenerated(dir);
}
const reader = await createTypedReader(profileSchema());
let calls = 0,
  assignments = 0,
  verifiedTransfers = 0;
for await (const input of modules(sources)) {
  const path = relative(sources, input).replace(/\.feilong$/, ".cs");
  const stem = path.slice(0, -3).replaceAll("\\", "/");
  const group = stem.startsWith("Core/") ? "硬件" : stem.startsWith("Desktop/") ? "桌面" : "验收";
  const fileDomain = group + "_" + stem.replaceAll("/", "_").replaceAll(".", "_");
  const result = compileModule(await readFile(input, "utf8"), reader, fileDomain);
  if (result.domain !== fileDomain || domains.has(result.domain))
    throw Error("物理案卷与部门归属不符 " + result.domain);
  domains.add(result.domain);
  calls += result.calls;
  assignments += result.assignments;
  verifiedTransfers += result.audit.dataTransfers;
  const output = join(raw, path);
  await mkdir(dirname(output), { recursive: true });
  await writeFile(output, "// 来源部门：" + result.domain + "\n" + result.code + "\n");
}
await writeFile(join(raw, "Core", "CpuAlu.cs"), (await compileAlu()).cs);
// 审计函数是所织入调用的终点。它和业务使用相同的前端，单独下发给 SDK，避免自审递归。
const auditRuntime = await compileNativeAudit(reader);
const runtimeDir = join(root, "obj/feilong/runtime");
await mkdir(runtimeDir, { recursive: true });
await writeFile(join(runtimeDir, "NativeAudit.cs"), auditRuntime.code + "\n");
console.log(
  `${domains.size} 个业务案卷及 1 个平台审计案卷，${calls + auditRuntime.calls} 个显式调用点，${assignments + auditRuntime.assignments} 个赋值点，${verifiedTransfers + auditRuntime.audit.dataTransfers} 笔编译数据移交；标准肥龙语 ALU 已编译。`,
);
const project = join(root, "Tools/Weaver/Weaver.csproj");
dotnet(["build", project, "-c", "Release", "--nologo", "-v:q"]);
dotnet([join(root, "Tools/Weaver/bin/Release/net10.0/Weaver.dll"), raw, woven]);
