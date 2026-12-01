// 从原创的像素手柄图案制作 32 位 Windows 图标。透明遮罩与颜色表共用同一份图案。
import {mkdir, writeFile} from "node:fs/promises";

const rows = [
  "................", "................",
  "................", "....GGGGGGGG....",
  "..GGSSSSSSSSGG..", ".GSSSSSSSSSSSSG.",
  ".GSBBSSSSSSSSSG.", ".GSBBSSSSSSRSSG.",
  ".GBBBBSSSRSSSSG.", ".GSBBSSSSSSSSSG.",
  ".GSSSSGGGGSSSSG.", "..GGGG....GGGG..",
  "................", "................",
  "................", "................",
];
// 调色板存 RGB；DIB 扫描线使用 BGRA 及自下而上的顺序。
const rgb = {".":0, G:0x263647, S:0xcdcabb, B:0x344e58, R:0xdc593d};
const size = 32;
const pixels = size * size * 4;
const maskStride = 4;
const header = 22;
const dibHeader = 40;
const icon = Buffer.alloc(header + dibHeader + pixels + maskStride * size);
icon.writeUInt16LE(1, 2);
icon.writeUInt16LE(1, 4);
icon[6] = icon[7] = size;
icon.writeUInt16LE(1, 10);
icon.writeUInt16LE(32, 12);
icon.writeUInt32LE(icon.length - header, 14);
icon.writeUInt32LE(header, 18);
icon.writeUInt32LE(dibHeader, header);
icon.writeInt32LE(size, header + 4);
icon.writeInt32LE(size * 2, header + 8);
icon.writeUInt16LE(1, header + 12);
icon.writeUInt16LE(32, header + 14);
icon.writeUInt32LE(pixels, header + 20);
for (let y = 0; y < size; y++) {
  const scanline = size - 1 - y;
  for (let x = 0; x < size; x++) {
    const color = rows[y >> 1][x >> 1];
    const alpha = color === "." ? 0 : 0xff000000;
    const offset = header + dibHeader + (scanline * size + x) * 4;
    icon.writeUInt32LE(alpha + rgb[color], offset);
    if (color === ".") {
      const mask = header + dibHeader + pixels + scanline * maskStride + (x >> 3);
      icon[mask] |= 0x80 >> (x % 8);
    }
  }
}
const dir = new URL("../obj/feilong/", import.meta.url);
await mkdir(dir, {recursive:true});
await writeFile(new URL("NesLab.ico", dir), icon);
