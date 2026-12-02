// NES 领域标识的显式中文写法。托管前端还原原名后，原有声明、引用和绑定使用同一名称。
const nesNames = new Map([
  // 2A03 寄存器和中断。
  ["PC", "程序计数器"],
  ["SP", "栈指针"],
  ["Jammed", "CPU已锁死"],
  ["IrqLine", "IRQ信号线"],
  ["NmiLine", "NMI信号线"],
  ["RequestNmi", "请求NMI"],
  ["TickAndSampleNmi", "推进一拍并采样NMI"],
  ["ReadVector", "读取向量"],
  ["ReadZpWord", "读取零页双字节"],

  // PPU 的时序、图形数据和渲染。
  ["Scanline", "扫描线序号"],
  ["Dot", "扫描线点位"],
  ["Pixels", "帧像素"],
  ["Rendering", "渲染已开启"],
  ["PaletteIndex", "调色板索引"],
  ["FetchBackground", "读取背景图块数据"],
  ["FetchSprite", "读取精灵图块数据"],
  ["RenderPixel", "绘制像素"],
  ["RenderBackdrop", "绘制底色"],

  // 主机手柄的实时输入与总线上的串行读取。
  ["Pad1", "一号手柄按键位"],
  ["Pad2", "二号手柄按键位"],
  ["strobe", "手柄选通位"],
  ["latch1", "一号手柄移位寄存器"],
  ["latch2", "二号手柄移位寄存器"],
  ["ReadPad", "读取手柄当前位"],
  ["PollController", "轮询手柄"],
  ["SampleKeyboard", "采集键盘按键"],
  ["ControllerActions", "解码手柄动作"],

  // APU 采样、DMC 数据总线与输出。
  ["SampleRate", "采样率"],
  ["SampleReady", "音频样本回调"],
  ["DmcRequest", "DMC读取请求"],
  ["DmcAddress", "DMC读取地址"],
  ["SupplyDmc", "向DMC送入样本字节"],
  ["CopyWaveform", "复制波形"],
  ["EmitPcm", "写出PCM样本"],

  // 模拟器桌面的存档和操作。
  ["SaveBattery", "保存电池存档"],
  ["SaveSlot", "写入存档槽"],
  ["LoadSlot", "读取存档槽"],
  ["HasSlot", "存档槽有记录"],
  ["SaveRewindWaves", "保存倒带波形"],
  ["RestoreRewindWaves", "恢复倒带波形"],
  ["RewindOne", "倒带一帧"],
  ["ShowInspector", "显示调试面板"],
]);

const clrNames = new Map(Array.from(nesNames, ([name, alias]) => [alias, name]));

/** 在托管原稿中显示已有 NES 标识的中文专名，其他标识照录。 */
export function formatNesIdentifier(identifier) {
  const alias = nesNames.get(identifier);
  return alias === undefined ? identifier : `《${alias}》`;
}

/** 从一个显式中文专名还原 CLR 标识。未知专名由接收该标识的句式报告原稿位置。 */
export function parseNesIdentifier(token) {
  if (!token.startsWith("《") || !token.endsWith("》")) return token;
  return clrNames.get(token.slice(1, -1));
}
