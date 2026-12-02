// 托管文章中的计算说明和取值表。句法扫描只在它们的正文内保留句号。
import { articleCallbackOpening, findArticleCallback } from "./article-callback.mjs";

export const calculationOpening = "按下面的说明计算。";
export const calculationClosing = "本次计算结束";
export const alternativesOpening = "依次核对下列情形。";
export const alternativesClosing = "所列情形到此为止";
export const textOpening = "分段拼成一行文字。";
export const textClosing = "各段到此接齐";
export const listOpening = "，下面逐项列出。";
export const listClosing = "以上各项列齐";
export const conjunctionOpening = "逐项核对，全部相符才算通过。";
export const conjunctionClosing = "以上各项查完为止";

const sections = new Map([
  [calculationOpening, calculationClosing],
  [alternativesOpening, alternativesClosing],
  [textOpening, textClosing],
  [listOpening, listClosing],
  [conjunctionOpening, conjunctionClosing],
]);

function openingAt(source, start) {
  for (const opening of sections.keys()) {
    if (source.startsWith(opening, start)) return opening;
  }
}

/** 找到一段计算或取值说明的正文，保留其中的引文、回调和嵌套说明。 */
export function findArticleExpressionBlock(source, start) {
  const opening = openingAt(source, start);
  if (!opening) return;
  const bodyStart = start + opening.length;
  const closers = [sections.get(opening)];
  let quote = "";
  for (let cursor = bodyStart; cursor < source.length; cursor++) {
    const letter = source[cursor];
    if (quote) {
      if (quote === '"' && letter === "\\") cursor++;
      else if (letter === quote) quote = "";
      continue;
    }
    if (letter === '"' || letter === "「") {
      quote = letter === '"' ? letter : "」";
      continue;
    }
    if (source.startsWith(articleCallbackOpening, cursor)) {
      const callback = findArticleCallback(source, cursor);
      if (!callback) return;
      cursor = callback.end - 1;
      continue;
    }
    const inner = openingAt(source, cursor);
    if (inner) {
      closers.push(sections.get(inner));
      cursor += inner.length - 1;
      continue;
    }
    const closing = closers.at(-1);
    if (!source.startsWith(closing, cursor)) continue;
    closers.pop();
    const end = cursor + closing.length;
    if (!closers.length) return { opening, bodyStart, bodyEnd: cursor, end };
    cursor = end - 1;
  }
}
