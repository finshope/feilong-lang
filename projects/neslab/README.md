# NesLab · 肥龙语桌面模拟器

《星野航线》的飞船要向左移动一次，先由 Windows 接收按键，再由手柄寄存器出具读数，最后由卡带程序自己决定怎么飞。准予接收一枚方向键，只能证明方向键已抵达。飞船是否平安，请观察下一帧。

NesLab 实现 NTSC 2A03 CPU、2C02 PPU、APU、卡带映射、存档与倒带，并提供 WinForms 调试器。第一次启动直接运行仓库原创演示《星野航线》。演示程序和图块由[制卡源码](Sources/Core/DemoRom.clr.feilong)在内存中生成。要玩自己的游戏，可从界面打开有权使用的 iNES 卡带文件。

## 从源码启动

在 Windows 上安装 Node.js 22 或更新版本、.NET 10 SDK 及相应的 Windows Desktop 引用包。NuGet 配置已清空包源；源码编译直接使用本机 SDK 提供的 Roslyn。以下命令从仓库根目录运行。

```powershell
node tools/sync.mjs --compiler-only
dotnet build projects/neslab/NesLab.Fei.csproj -c Release
& ./projects/neslab/bin/Release/net10.0-windows/NesLab.exe
```

左右方向键控制方向，X / Z 对应手柄按钮，Enter 对应 Start，空格暂停，F12 打开调试器。配置、存档、日志和截图写在 EXE 旁的 `Data/`。关闭主窗会收进托盘，从托盘菜单退出。窗口、任务栏与托盘共用由[像素图案](Tools/draw-icon.mjs)在构建时绘制的图标。

## 沿着一拍读源码

| 入口 | 这一层实际负责的事 |
| --- | --- |
| [标准肥龙语 ALU](Core) | 五份案卷计算加减、比较、标志位、位操作和读改写，再由工程编译成运行时可直接调用的方法。 |
| [硬件](Sources/Core) | CPU、总线、DMA、PPU、声道、卡带与内置演示。 |
| [桌面](Sources/Desktop) | WinForms、声音输出、键盘与手柄输入、调试窗口。 |
| [硬件自检](Sources/Diagnostics) | 合成测试卡、设备状态检查、命令行观测与基准。 |
| [托管前端](Compiler/typed-ir.feilong) | 中文句段进入六部门前端。词形、语法、语义、优化和后端依次交接，生成供 CLR 使用的后缀中间表示。 |
| [运行时门禁](Compiler/NativeAudit.clr.feilong) | 在真实交接点核对收发双方，给调用、返回、数据读写和控制分支出具回执。 |
| [后端织入器](Tools/Weaver) | 使用 SDK 的 Roslyn 绑定跨域调用、返回、读写与控制流，织入运行时门禁。 |

## 读一段真机代码

游戏向地址 `0x4016` 写入手柄选通信号时，模拟器要记下两只手柄当时的按键。下面两句就在总线写入方法里，下一次读手柄时会用到它们写下的位。[查看总线源码](Sources/Core/Machine.clr.feilong#L140)

```feilong
将 《一号手柄按键位》 写入 《一号手柄移位寄存器》 【本处有效，限当前范围】。
将 《二号手柄按键位》 写入 《二号手柄移位寄存器》 【本处有效，限当前范围】。
```

`将 值 写入 位置` 和 `令 位置 取 值` 是同一条赋值。条件可以用「如果」「若」或「假如」起句。《程序计数器》《扫描线点位》等[硬件专名](Compiler/identifier-vocabulary.mjs)只在书名号内绑定既有标识，字符串里的同名文字会原样显示。跨部门调用要在调用处列出十一门及一致性预演。「核验」可写成「核实」，「审计」可写成「稽核」，每个词仍对应原来的那项审查。

平时直接编辑 `Sources/` 里的 38 份业务案卷、`Core/` 里的 5 份整数程序，以及上表中的运行时门禁和托管前端，共 45 份可执行肥龙语源稿。标准肥龙语用来操作整数，托管肥龙语还能声明类型、订阅事件和调用 WinForms。正式构建从两种原稿生成 `obj/feilong/` 下的 C#，再交给本机 .NET SDK。

## 当场核验

以下命令从本项目目录运行，前三条使用上一节的开发构建。第四条在全新的临时目录从文本源码自举，构建桌面程序，再运行硬件自测与 Mapper 清单。完成后清理该次临时目录。

```powershell
dotnet ./bin/Release/net10.0-windows/NesLab.dll --selftest
dotnet ./bin/Release/net10.0-windows/NesLab.dll --mappers
dotnet run --project Tests/DesktopRate -c Release -- ./bin/Release/net10.0-windows/NesLab.dll 60
node Tests/standalone.mjs
```

`node Tests/test-alu.mjs` 用标准 VM 执行算术与逻辑的边界样本。`node Tests/typed-ir.mjs` 核对托管句型和全套源卷。另有针对参考实现的差分入口，`node Tests/compare.mjs <候选DLL> <参考DLL>`，参考程序集由运行者提供。

快进测的是机器能推进多快；桌面测的是正常 1× 播放实际呈现多少帧。若要登记「本机达到 60 FPS」，请把本机、预热、采样时长、实际帧号和帧间隔一并填进案卷。上一次测试通行，恕不代替这一次签字。
