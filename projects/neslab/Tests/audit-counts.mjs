// 单独编译托管审计宿主，用成功及中途失败的真实审查验证计数与试窗恢复。
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {mkdtemp, mkdir, rm, writeFile} from "node:fs/promises";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {compileNativeAudit} from "../Compiler/runtime.mjs";
import {profileSchema} from "../Compiler/managed.mjs";
import {createTypedReader} from "../Compiler/typed-ir.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const obj = path.join(root, "obj");
await mkdir(obj, {recursive:true});
const dir = await mkdtemp(path.join(obj, "audit-counts-"));
try {
    const reader = await createTypedReader(profileSchema());
    const runtime = await compileNativeAudit(reader);
    await writeFile(path.join(dir, "NativeAudit.cs"), runtime.code);
    await writeFile(path.join(dir, "Test.csproj"), `<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup>
        <OutputType>Exe</OutputType><TargetFramework>net10.0</TargetFramework><Nullable>enable</Nullable>
        </PropertyGroup></Project>`);
    await writeFile(path.join(dir, "Program.cs"), `
using System;
using System.Reflection;
using NesLab.FeilongRuntime;
namespace NesLab.FeilongRuntime {
    static class FeilongDomains {
        internal const int Count = 2;
        internal static readonly int[] Sites = [0, 1, 2];
        internal static readonly int[] Owners = [0, 2, 1];
    }
}
class Fixture {
    public static void Main() {
        var review = typeof(NativeAudit).GetMethod("Review", BindingFlags.NonPublic | BindingFlags.Static)!;
        var state = typeof(NativeAudit).GetNestedType("State", BindingFlags.NonPublic)!;
        var s = Activator.CreateInstance(state, true);
        const BindingFlags member = BindingFlags.NonPublic | BindingFlags.Instance;
        review.Invoke(null, [s,1,1,2,0L,1,4]);
        int[][] cases = [[3,1,2,0,1], [0,1,2,0,1], [1,1,2,0,2], [1,1,3,0,1], [1,1,2,1,1], [1,1,2,0,1]];
        for (int i = 0; i < cases.Length; i++) {
            var a = cases[i];
            if (i == 5) state.GetField("Serial",member)!.SetValue(s,long.MaxValue);
            try {
                review.Invoke(null, [s,a[0],a[1],a[2],(long)a[3],a[4],4]);
            } catch (TargetInvocationException e) when (i < 5 ? e.InnerException is InvalidOperationException : e.InnerException is OverflowException) {
                Console.WriteLine($"[NativeAudit.Review] 阶段 {i} 退件 {e.InnerException!.Message}");
                Console.WriteLine(string.Join(",", (long[])state.GetMethod("Counts",member)!.Invoke(s,null)!));
                continue;
            }
            throw new Exception("错误阶段 " + i + " 意外通过");
        }
        if ((long)state.GetField("Completed",member)!.GetValue(s)! != 1 || (long)state.GetField("Trial",member)!.GetValue(s)! != 0)
            throw new Exception("失败案卷产生完整回执或残留试窗");
    }
}`);
    const output = execFileSync("dotnet", ["run","--project","Test.csproj","-c","Release"], {
        cwd:dir, windowsHide:true, encoding:"utf8"
    });
    const rows = output.trim().split(/\r?\n/).filter(s => /^\d+,/.test(s));
    assert.equal(rows.length, 6);
    const counts = Array(11).fill(1);
    for (const [stage, row] of rows.entries()) {
        for (let i = 0; i < stage; i++) counts[i]++;
        assert.deepEqual(row.split(",").map(Number),counts);
    }
    console.log("十一项计数通过正常回执和六个提前终止位置验证。");
} finally {
    assert.equal(path.dirname(dir),obj);
    assert.ok(path.basename(dir).startsWith("audit-counts-"));
    await rm(dir,{recursive:true,force:true});
}
