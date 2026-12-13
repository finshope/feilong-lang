# NesLab · 肥龙语桌面模拟器

你说你按了向左键，我看了一下，确实按了。

这句话听上去像我在敷衍你。先别急，Windows 收到按键、手柄寄存器记住按键、卡带读到按键、飞船真的往左飞，是四件事。在[手柄原稿](Sources/Desktop/Input.feilong)里我只能给你讲到第二件。至于第四件，你可以在《星野航线》里自己试一试。

最后再补充一点，如果飞船已经贴着左边界，我刚才的建议可能会让你连续验证前三件事。

NesLab 实现 NTSC 2A03 CPU、2C02 PPU、APU、卡带映射、存档与倒带，并提供 WinForms 调试器。第一次启动直接运行仓库原创演示《星野航线》。演示程序和图块由[制卡源码](Sources/Core/DemoRom.feilong)在内存中生成。要玩自己的游戏，可从界面打开有权使用的 iNES 卡带文件。

## 从源码启动

在 Windows 上安装 Node.js 22 或更新版本、.NET 10 SDK 及相应的 Windows Desktop 引用包。NuGet 配置已清空包源；源码编译直接使用本机 SDK 提供的 Roslyn。以下命令从仓库根目录运行。

```powershell
node tools/sync.mjs --compiler-only
node tools/flc.mjs --check projects/neslab/Sources/Core/ApuChannels.feilong
dotnet build projects/neslab/NesLab.Fei.csproj -c Release
& ./projects/neslab/bin/Release/net10.0-windows/NesLab.exe
```

一号玩家用方向键移动，键盘的X键和Z键对应手柄的A键和B键，右Shift键对应选择键，Enter键对应开始键。空格键暂停，F12键打开调试器。配置、存档、日志和截图写在 EXE 旁的 `Data/`。关闭主窗会收进托盘，从托盘菜单退出。窗口、任务栏与托盘共用由[像素图案](Tools/draw-icon.mjs)在构建时绘制的图标。

## 沿着一拍读源码

| 入口 | 这一层实际负责的事 |
| --- | --- |
| [标准肥龙语 ALU](Core) | 五份原稿按指令计算加减、比较、标志位和读改写，从客体分支生成运行时可直接调用的方法。 |
| [硬件](Sources/Core) | CPU、总线、DMA、PPU、声道、卡带与内置演示。 |
| [桌面](Sources/Desktop) | WinForms、声音输出、键盘与手柄输入、调试窗口。 |
| [硬件自检](Sources/Diagnostics) | 合成测试卡、设备状态检查、命令行观测与基准。 |
| [托管前端](Compiler/typed-ir.feilong) | 中文句段进入六部门前端。词形、语法、语义、优化和后端依次交接，生成供 CLR 使用的后缀中间表示。 |
| [运行时门禁](Compiler/NativeAudit.feilong) | 在真实交接点核对收发双方，给调用、返回、数据读写和控制分支出具回执。 |
| [后端织入器](Tools/Weaver) | 使用 SDK 的 Roslyn 绑定跨域调用、返回、读写与控制流，织入运行时门禁。 |

## 读一段真机代码

脉冲声道和噪声声道共用包络发生器。每过四分之一帧，它先查看重启请求。接到请求就把衰减音量调回十五，用控制字的低四位重装分频计数器，然后结束本次更新。[查看包络源码](Sources/Core/ApuChannels.feilong#L24)

```feilong
你说重启后是十五，对，十五是衰减音量，分频计数器还得重装控制字的低四位，这两件事每四分之一帧才在这里检查一次
更新包络对外开放。
如果有重启请求，就先把重启请求置为假，接着把衰减音量调到十五，然后把分频计数器调到控制字的低四位，最后返回调用处。
如果分频计数器大于零，就先让分频计数器减一，最后返回调用处。
把分频计数器调到控制字的低四位。
如果衰减音量大于零，就让衰减音量减一。
否则，如果包络循环标志为真，就把衰减音量调到十五。
```

处理器向地址 16406 写入手柄选通信号，十六进制常写作 `0x4016`。旧选通位或新选通位为一时，总线把两只手柄的按键状态锁进移位寄存器，供后续逐位读取。[查看总线源码](Sources/Core/Machine.feilong#L150)

```feilong
若地址等于16406，按以下步骤处理。
用布尔来记录新选通信号，初始值为数值的第一位为一。
若手柄选通位为真或者新选通信号为真，就先把一号手柄移位寄存器调到一号手柄按键位，最后把二号手柄移位寄存器调到二号手柄按键位。
把手柄选通位调到新选通信号。
上面的做法有个前提，就是刚才那个条件确实成立。
```

「程序计数器」「扫描线点位」等硬件名称可以直接写进句子，编译时按词表绑定到 CLR 标识。`取原文「卡带文件的签名」` 一类短语引用原文簿中的协议字节、界面文字或文件名，编译后按原样交付。托管原稿在篇首登记写入范围、十一项门禁和一致性预演，调用处沿用本篇登记的交接次序。[查看名称词表](Compiler/identifier-vocabulary.mjs) · [查看原文簿](Compiler/literal-vocabulary.mjs)

平时直接编辑 `Sources/` 里的 38 份业务案卷、`Core/` 里的 5 份整数程序，以及上表中的运行时门禁和托管前端，共 45 份可执行肥龙语源稿。标准肥龙语用来操作整数，托管肥龙语还能声明类型、订阅事件和调用 WinForms。正式构建从两种原稿生成 `obj/feilong/` 下的 C#，再交给本机 .NET SDK。

在[画面显示原稿](Sources/Desktop/PixelView.feilong)中，「更准确地说，我刚才解释的是怎么读取这个属性」结束读取段，下一句才开始写入。「最后再补充一点，这些步骤只说明怎样写入这个属性」结束写入段。把两句对调，编译器会在第一处范围不符的位置退回。其他原稿中的预演、写入授权和条件核对也都要跟正文对应。

在项目内，源文件的位置给出稳定的部门编号。作者可以给文章另起题名，编译器仍会核对篇首署名与该文件的部门归属。单独试写新部件时，也可以给它自取篇题，用上面的 `--check` 命令核对正文。把声道原稿里的「把衰减音量调到十五」改成「把衰减音量调到十二」，编出的包络发生器就会改用十二作为重启时的音量。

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
