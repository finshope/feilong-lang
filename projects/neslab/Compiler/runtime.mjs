// 将模拟器随程序运行的跨域审计源稿交给正式的肥龙语托管编译器。
import { readFile } from "node:fs/promises";
import { compileModule } from "./managed.mjs";

/** 生成织入点实际调用的审计实现。构建和独立门禁夹具使用同一份源稿。 */
export async function compileNativeAudit(reader) {
  const source = await readFile(new URL("./NativeAudit.feilong", import.meta.url), "utf8");
  const result = compileModule(source, reader, "平台审计");
  if (result.domain !== "平台审计") throw Error("运行时须由平台审计部门签发");
  return result;
}
