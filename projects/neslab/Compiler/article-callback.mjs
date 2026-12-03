// 回调正文用普通句子写在原调用里，并由句中明示的起止语标识。
export const articleCallbackOpening = "回调开始。";
export const proceduralCallbackOpening = "按下文处理。";
export const articleCallbackClosing = "回调结束";

/** 回调可以直接由描述处理方式的句尾领起。 */
export function articleCallbackOpeningAt(source, start) {
  if (source.startsWith(articleCallbackOpening, start)) return articleCallbackOpening;
  if (source.startsWith(proceduralCallbackOpening, start)) return proceduralCallbackOpening;
}

/** 搜索当前回调的正文和收束位置，嵌套调用和引号中的文字保留各自归属。 */
export function findArticleCallback(source, start) {
  const opening = articleCallbackOpeningAt(source, start);
  if (!opening) return;
  const bodyStart = start + opening.length;
  let pending = 1;
  let quoteEnd = "";
  for (let index = bodyStart; index < source.length; index++) {
    const char = source[index];
    if (quoteEnd) {
      if (quoteEnd === '"' && char === "\\") index++;
      else if (char === quoteEnd) quoteEnd = "";
      continue;
    }
    if (char === '"' || char === "“" || char === "「") {
      quoteEnd = char === '"' ? char : char === "“" ? "”" : "」";
      continue;
    }
    const nestedOpening = articleCallbackOpeningAt(source, index);
    if (nestedOpening) {
      pending++;
      index += nestedOpening.length - 1;
      continue;
    }
    if (!source.startsWith(articleCallbackClosing, index)) continue;
    pending--;
    const end = index + articleCallbackClosing.length;
    if (pending === 0) return { bodyStart, bodyEnd: index, end };
    index = end - 1;
  }
}
