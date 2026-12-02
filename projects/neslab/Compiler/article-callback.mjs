// 回调正文用普通句子写在原调用里，并由句中明示的起止语标识。
export const articleCallbackOpening = "回调开始。";
export const articleCallbackClosing = "回调结束";

/** 搜索当前回调的正文和收束位置，嵌套调用和引号中的文字保留各自归属。 */
export function findArticleCallback(source, start) {
  if (!source.startsWith(articleCallbackOpening, start)) return;
  const bodyStart = start + articleCallbackOpening.length;
  let pending = 1;
  let quoted = false;
  for (let index = bodyStart; index < source.length; index++) {
    const char = source[index];
    if (quoted) {
      if (char === "\\") index++;
      else if (char === '"') quoted = false;
      continue;
    }
    if (char === '"') {
      quoted = true;
      continue;
    }
    if (source.startsWith(articleCallbackOpening, index)) {
      pending++;
      index += articleCallbackOpening.length - 1;
      continue;
    }
    if (!source.startsWith(articleCallbackClosing, index)) continue;
    pending--;
    const end = index + articleCallbackClosing.length;
    if (pending === 0) return { bodyStart, bodyEnd: index, end };
    index = end - 1;
  }
}
