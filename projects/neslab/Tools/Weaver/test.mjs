// 从两份独立的托管后端输入验证物理域、字段、数组别名、循环路径及返回回执。
import assert from "node:assert/strict";
import {copyFile,mkdtemp,mkdir,writeFile,rm} from "node:fs/promises";
import {execFileSync} from "node:child_process";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {compileNativeAudit} from "../../Compiler/runtime.mjs";
import {profileSchema} from "../../Compiler/managed.mjs";
import {createTypedReader} from "../../Compiler/typed-ir.mjs";
const tool=fileURLToPath(new URL("./",import.meta.url));
const root=path.resolve(tool,"../..");
const obj=path.join(root,"obj");
await mkdir(obj,{recursive:true});
const dir=await mkdtemp(path.join(obj,"weaver-test-"));
const raw=path.join(dir,"raw"), woven=path.join(dir,"woven");
const run=(args)=>execFileSync("dotnet",args,{cwd:dir,encoding:"utf8",windowsHide:true,timeout:120000});
try{
    await mkdir(raw);
    await writeFile(path.join(raw,"Source.cs"),"public static class Source {public static readonly int N=2;public static int[] Supply(){return new int[]{9,5};}}");
    await writeFile(path.join(raw,"Use.cs"),`public static partial class Use {
        public static int Run(){var a=Source.Supply();int s=Source.N+a[0]+a[0];foreach(var q in a)s+=q;return s;}
        private static int Twice(int n) => n < 0 ? throw new System.ArgumentOutOfRangeException() : n * 2;
        public static System.Func<int,int> Handler() => Twice;
        public static int Local() => Twice(4);
    }`);
    await writeFile(path.join(raw,"Other.cs"),"public static partial class Use { public static int Far() => Twice(5); }");
    const isolatedTool=path.join(dir,"tool");
    await mkdir(isolatedTool);
    for(const file of ["Weaver.csproj","Program.cs"]) await copyFile(path.join(tool,file),path.join(isolatedTool,file));
    run(["build",path.join(isolatedTool,"Weaver.csproj"),"-c","Release","--nologo","-v:q"]);
    run([path.join(isolatedTool,"bin/Release/net10.0/Weaver.dll"),raw,woven]);
    await writeFile(path.join(dir,"Entry.cs"),`using System;
        using System.Reflection;
        class Entry {
            static void Main(string[] args) {
                Console.OutputEncoding=new System.Text.UTF8Encoding(false);
                if(args.Length==0) Console.WriteLine(Use.Run());
                else {
                    Console.WriteLine(Use.Local()+Use.Handler()(3)+Use.Far());
                    var method=typeof(Use).GetMethod("Twice",BindingFlags.NonPublic|BindingFlags.Static)!;
                    try { method.Invoke(null,new object[]{-1}); }
                    catch(TargetInvocationException ex) when(ex.InnerException is ArgumentOutOfRangeException) {
                        Console.WriteLine("私有冷入口异常已归还");
                    }
                }
                Console.WriteLine(NesLab.FeilongRuntime.NativeAudit.Report());
            }
        }`);
    const reader=await createTypedReader(profileSchema());
    const runtime=await compileNativeAudit(reader);
    await writeFile(path.join(dir,"NativeAudit.cs"),runtime.code);
    await writeFile(path.join(dir,"Test.csproj"),'<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><OutputType>Exe</OutputType><TargetFramework>net10.0</TargetFramework><Nullable>enable</Nullable><EnableDefaultCompileItems>false</EnableDefaultCompileItems></PropertyGroup><ItemGroup><Compile Include="Entry.cs"/><Compile Include="woven/*.cs"/><Compile Include="NativeAudit.cs"/></ItemGroup></Project>');
    run(["build","Test.csproj","-c","Release","--nologo","-v:q"]);
    const text=run([path.join(dir,"bin/Release/net10.0/Test.dll")]);
    assert.match(text,/^34\r?\n/);
    const report=/调用 (\d+) 返回 (\d+) 数据 (\d+) 局部控制 (\d+) dry-run (\d+) 十一项 \[([\d,]+)\]/.exec(text);
    assert.ok(report,text);
    const [calls,returns,data,branches,dry]=report.slice(1,6).map(Number);
    assert.deepEqual([calls,returns,data,branches],[2,2,5,2]);
    assert.equal(dry,calls+returns+data+branches);
    assert.deepEqual(report[6].split(",").map(Number),Array(11).fill(dry));
    console.log(text.trim());
    const cold=run([path.join(dir,"bin/Release/net10.0/Test.dll"),"cold"]);
    assert.match(cold,/^24\r?\n私有冷入口异常已归还/);
    const perStage=Array(11).fill(16).join(",");
    assert.ok(cold.includes("调用 6 返回 6 数据 0 局部控制 4 dry-run 16 十一项 ["+perStage+"]"),cold);
    console.log(cold.trim());
}finally{
    assert.equal(path.dirname(dir),obj);
    assert.ok(path.basename(dir).startsWith("weaver-test-"));
    await rm(dir,{recursive:true,force:true});
}
