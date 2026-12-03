// 托管文章中的计算说明和取值表。句法扫描只在它们的正文内保留句号。
import { articleCallbackOpeningAt, findArticleCallback } from "./article-callback.mjs";

export const calculationOpening = "按下面的说明计算。";
export const calculationClosing = "本次计算结束";
export const alternativesOpening = "依次核对下列情形。";
export const alternativesClosing = "所列情形到此为止";
export const textOpening = "分段拼成一行文字。";
export const reportOpening = "分段拼成报告。";
export const outputReportOpening = "分段拼成的报告。";
export const textClosing = "各段到此接齐";
export const listOpening = "，下面逐项列出。";
export const namedListOpening = "下列各项。";
export const listClosing = "以上各项列齐";
export const deviceSamplingPrologues = ["按下列顺序从第一个存在的设备取样", "从第一个存在的设备取样"];
export const conjunctionOpening = "逐项核对，全部相符才算通过。";
export const conjunctionClosing = "以上各项查完为止";
export const shortCircuitOpening = "按顺序核对，前项成立才核对下一项。";
export const decisionOpening = "在下面两种结果中取值。";
export const returnDecisionOpening = "返回前先判断。";
export const decisionClosing = "两种结果均已写明";
export const patternOpening = "下面说明这一分支接受哪些值。";
export const patternClosing = "取值条件已写明";
export const selectorOpening = "先按下文计算分支所依据的值。";
export const selectorClosing = "按所得值选择分支";
export const initialDecisionOpening = "分下面两种情况确定。";
export const branchValueOpening = "就照下面的办法取值。";
export const valueCasesOpening = "，逐项判断。";
export const conditionsOpening = "满足下列所有条件。";
export const conditionsClosing = "所列条件均成立时";
export const bindingValueOpening = "，照以下办法求出。";
export const bindingValueClosing = "本项数值写到这里";

const sections = new Map([
  [calculationOpening, calculationClosing],
  [alternativesOpening, alternativesClosing],
  [textOpening, textClosing],
  [reportOpening, textClosing],
  [outputReportOpening, textClosing],
  [listOpening, listClosing],
  [namedListOpening, listClosing],
  [conjunctionOpening, conjunctionClosing],
  [shortCircuitOpening, conjunctionClosing],
  [decisionOpening, decisionClosing],
  [returnDecisionOpening, decisionClosing],
  [patternOpening, patternClosing],
  [selectorOpening, selectorClosing],
  [initialDecisionOpening, decisionClosing],
  [branchValueOpening, calculationClosing],
  [valueCasesOpening, alternativesClosing],
  [conditionsOpening, conditionsClosing],
  [bindingValueOpening, bindingValueClosing],
]);

export function articleExpressionOpeningAt(source, start) {
  for (const opening of sections.keys()) {
    if (source.startsWith(opening, start)) return opening;
  }
}

/** 找到一段计算或取值说明的正文，保留其中的引文、回调和嵌套说明。 */
export function findArticleExpressionBlock(source, start) {
  const opening = articleExpressionOpeningAt(source, start);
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
    if (letter === '"' || letter === "「" || letter === "“") {
      quote = letter === '"' ? letter : letter === "“" ? "”" : "」";
      continue;
    }
    if (articleCallbackOpeningAt(source, cursor)) {
      const callback = findArticleCallback(source, cursor);
      if (!callback) return;
      cursor = callback.end - 1;
      continue;
    }
    const inner = articleExpressionOpeningAt(source, cursor);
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
