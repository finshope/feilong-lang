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
| [托管前端](Compiler/typed-ir.feilong) | 用标准肥龙语解析 `.clr.feilong` 并生成后缀中间表示。平台后端按 CLR 签名降低成临时 C#。 |
| [后端织入器](Tools/Weaver) | 使用 SDK 的 Roslyn 绑定跨域调用、返回、读写与控制流，织入运行时门禁。 |

日常开发直接编辑 `Sources/` 中的 38 份托管案卷，整数运算编辑 `Core/` 中的 5 份标准肥龙语程序。括式托管配置为桌面程序提供对象、框架类型、委托和设备接口。两种配置通过托管前端和 ALU 构建共同工作，生成的中间文件保存在 `obj/`。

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
