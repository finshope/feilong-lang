// 将顶格中文文章里的声明、复句及范围收束还原为叙述中间树所需的句子层级。
import { fragment, scanTop, split } from "./managed-prose.mjs";
import { deviceSamplingPrologues, patternOpening, selectorOpening } from "./article-expressions.mjs";

const boundaries = new Map([
  // 纠正范围的收尾句也得和实际分支对应，不能越过循环或关闭别的条件。
  ["我刚才说的这几步，只在这个条件成立时执行", "条件"],
  ["上面的做法有个前提，就是刚才那个条件确实成立", "条件"],
  ["如果这个条件不成立，请略过我刚才说的这几步", "条件"],
  ["我补充的这一种处理，只适用于前面的条件不成立时", "否则"],
  ["最后说的这一种情况，也得等前面的条件不成立才轮得到", "否则"],
  ["我先说明一下，刚才说的是一轮，下一轮还得重新判断", "循环"],
  ["到这里我只处理完了当前这一项，其余各项还得分别处理", "循环"],
  ["先别急着说全部完成，我刚才说的是这一轮", "循环"],
  ["这一轮我就做这么多，是否继续还得看循环条件", "循环"],
  ["上面的步骤只管这一轮，下一轮仍然从头核对", "循环"],
  ["我能列出的情况到这里为止，各自只按对应的值处理", "分支组"],
  ["更准确地说，我刚才解释的是怎么读取这个属性", "读取"],
  ["最后再补充一点，这些步骤只说明怎样写入这个属性", "写入"],
  ["刚才那几步有可能出错，我把保护范围划到这里", "尝试"],
  ["我刚才补充的处理只在出现异常时执行", "异常"],
  ["最后这一点，无论前面是否出错都要做", "收尾"],
  ["以上是这个条件成立时的处理", "条件"], ["以上是条件不成立时的处理", "否则"],
  ["这就是每一轮要完成的工作", "循环"], ["以上就是各个值的处理办法", "分支组"],
  ["以上是需单独保护的工作", "尝试"], ["以上是发生异常后的处理", "异常"],
  ["以上是最后必须完成的工作", "收尾"], ["这段工作有自己的作用域", "独立段"],
  ["以上是读取这个属性的办法", "读取"], ["以上是写入这个属性的办法", "写入"],
  ["以上是这一成员的定义", "内层构件"],
  ["以上是这项局部操作的做法", "局部做法"],
]);

const types = /是一种(?:类|结构体|值记录|引用记录|枚举|接口)$/u;
const property = /是类型为[^。]+的属性$/u;
const documented = /是一个供类型外读取的[^。]+属性$/u;
export const articleValueMark = "的值是";
export const articleBooleanMark = "取真或假";
export const articleCallbackField = /^(.*回调)接收(.+)$/u;
export const articleListField = "是一个列表";
export const articleReturnNotice = "按下文生成并返回提示";
export const articleMethodAccess = new Map([
  ["对外开放", "public"], ["仅供本类型调用", "private"], ["仅供本程序集调用", "internal"],
  ["对本类型和派生类开放", "protected"], ["由类型统一提供", "static"],
]);
const caseInstruction = "，按下面的次序处理";
const otherwiseInstruction = "否则，按下面的步骤处理";
const scalarTypes = new Map([
  ["一个布尔值", "布尔"], ["一个整数", "整数"], ["一个无符号整数", "无符号整数"],
  ["一个长整数", "长整数"], ["一个无符号长整数", "无符号长整数"], ["一个字节", "字节"],
  ["一个有符号字节", "有符号字节"], ["一个短整数", "短整数"], ["一个无符号短整数", "无符号短整数"],
  ["一个无符号十六位地址", "无符号短整数"],
  ["一个单精度数", "单精度"], ["一个双精度数", "双精度"], ["一个字符串", "字符串"],
]);

/** 读出附在操作名称后的调用权限。 */
export function methodPermission(head) {
  return [...articleMethodAccess.keys()].find(word => head.endsWith(word) && head.length > word.length);
}

/** 将声明句中的常见类型描述读为原有的类型表达式。 */
export function articleType(description) {
  const scalar = scalarTypes.get(description);
  if (scalar) return scalar;
  const nullable = /^(?:可为空的(.+)|一个可为空并(.+))$/u.exec(description);
  if (nullable) {
    const type = articleType(nullable[1] ?? "一个" + nullable[2]);
    return "说明 「可空类型」 按说明取 " + type + " 最终取 「可空类型」 可为空";
  }
  const sequence = /^一段(只读的|可写的)(.+)序列$/u.exec(description);
  if (sequence) return (sequence[1] === "只读的" ? "只读连续区" : "连续区") + "用到元素类型" + sequence[2];
  const list = /^一个由(.+)组成的可变列表$/u.exec(description);
  if (list) return "可变列表用到元素类型" + articleType(list[1]);
  const dictionary = /^一个以(.+)为键、以(.+)为值的字典$/u.exec(description);
  if (dictionary) return "字典用到元素类型" + articleType(dictionary[1]) + "以及" + articleType(dictionary[2]);
  const ranked = /^(?:一个)?(.+)的(二维|三维)数组$/u.exec(description);
  if (ranked) return articleType(ranked[1]) + ranked[2] + "数组";
  const array = /^一个由(.+)组成的数组$/u.exec(description);
  if (array) return articleType(array[1].replace(/^(单精度|双精度)数$/u, "$1")) + "数组";
  const integerTuple = /^一个含(.+)和(.+)两个整数的元组$/u.exec(description);
  if (integerTuple) return "元组各项类型为一项为整数名叫" + integerTuple[1] + "以及一项为整数名叫" + integerTuple[2];
  const recordList = /^每项包含(.+)的列表$/u.exec(description);
  if (recordList) {
    const fields = split(fragment(recordList[1], 0), "、").flatMap(field => split(field, "和"));
    const typed = fields.map(field => /^(.+?)类型的(.+)$/u.exec(field.text));
    if (typed.every(Boolean)) {
      const members = typed.map(([, type, name]) => "一项为" + articleType(type) + "名叫" + name).join("以及");
      return "说明 「列表项的类型」 按说明取 元组各项类型为" + members + " 最终取 可变列表用到元素类型「列表项的类型」";
    }
  }
  const reference = /^(?:一个)?(.+)的引用$/u.exec(description);
  if (reference) return "引用到 " + articleType(reference[1]) + " 的位置";
  const converter = /^一个以(.+)为输入并返回(.+)的回调$/u.exec(description);
  if (converter) return "取值过程用到元素类型" + converter[1] + "以及" + converter[2];
  const pair = /^一个返回两项(.+)并分别记作([^和]+)和(.+)的回调$/u.exec(description);
  if (pair) {
    const [first, second] = pair.slice(2);
    const type = articleType(pair[1]);
    return "说明 「两项的类型」 按说明取 元组各项类型为一项为" + type + "名叫" + first
      + "以及一项为" + type + "名叫" + second + "最终取 取值过程用到元素类型「两项的类型」";
  }
  const functionType = /^一个(接收|返回)(.+)的操作过程$/u.exec(description);
  if (functionType) {
    const kind = functionType[1] === "接收" ? "操作过程" : "取值过程";
    const referred = functionType[2] === "布尔值" ? "布尔" : functionType[2].replace(/^(单精度|双精度)数$/u, "$1");
    return kind + "用到元素类型" + articleType(referred);
  }
  return description;
}

/** 用两种自然读法标识构件，关系描述里的名字仍由声明规则读取。 */
function typeHeading(text) {
  return text.replace("是嵌在上文类型里的", "是一种").replace("是一个类", "是一种类");
}

/** 判断完整前缀，供分类器区分正文的收束语和运算里的同类词。 */
function starts(body, firstWords) {
  return firstWords.some(word => body.startsWith(word));
}

/** 大范围由声明引导语定位，小范围由可朗读的复句或有意义的收束句确定。 */
function shape(text) {
  const clauses = split({ text, start: 0 }, "，");
  const signature = clauses[0].text;
  if (text.startsWith("本篇的定义归入")) return ["命名空间", true];
  if (types.test(typeHeading(signature)))
    return [signature.includes("是嵌在上文类型里的") ? "内层构件" : "构件", true];
  if (documented.test(signature)) return ["属性", false];
  if (split(clauses[0], articleValueMark).length > 1 || signature.endsWith(articleBooleanMark))
    return ["属性", !clauses.slice(1).some(part => starts(part.text, ["读取时给出", "内容依次为", "成立条件是", "当", ...deviceSamplingPrologues]))];
  if (property.test(signature)) return ["属性", !clauses.some(part => part.text.startsWith("返回"))];
  if (/^用.+来保存/u.test(text)) return ["字段", false];
  if (articleCallbackField.test(signature) && clauses[1]?.text === "可以不设置") return ["字段", false];
  if (signature.endsWith(articleListField) && clauses[1]?.text.startsWith("每项包含")) return ["字段", false];
  if (text === "读取时按以下步骤处理") return ["读取", true];
  if (text === "写入时按以下步骤处理") return ["写入", true];
  if (text.startsWith("一读就得到") || starts(text, ["读取保存的值", "写入时更新保存的值", "仅本类型可以写入"]))
    return ["访问规则", false];
  const action = /按以下步骤执行$|^(?:创建.+实例时|初始化.+类型时|执行.+时|约定操作|在当前步骤中定义)/u;
  if (methodPermission(signature) || /^(?:创建.+实例时|初始化.+类型时|在当前步骤中定义)/u.test(signature)) {
    const embedded = clauses.some(part => starts(part.text, ["运行时", "结果取", "直接求得", "直接执行", "由外部库实现"]));
    return [signature.startsWith("在当前步骤中定义") ? "局部做法" : "做法", !embedded];
  }
  if (action.test(signature) || /(?:可以从外部调用|仅供本类型调用|仅供本类型及其派生类调用|仅限程序集内使用|属于类型本身)$/u.test(signature)) {
    const hasBody = signature.endsWith("按以下步骤执行") || text.endsWith("按以下步骤处理");
    return [text.startsWith("在当前步骤中定义") ? "局部做法" : "做法", hasBody];
  }
  if (text.startsWith("否则")) {
    const conditional = text.startsWith("否则，若") && text.endsWith("，按以下步骤处理");
    return ["否则", conditional || text === "否则" || text === otherwiseInstruction || /，(?:继续判断|只执行下一步)$/u.test(text)];
  }
  if (text.startsWith("若碰到") && text.includes("把它叫作")) return ["异常", true];
  if (text.startsWith("若抛出异常，记作")) return ["异常", true];
  if (starts(text, ["若", "如果"])) {
    const opens = text.endsWith("，就" + articleReturnNotice) || /，(?:按以下步骤处理|只做下一步|才运行这段循环)$/u.test(text);
    return ["条件", opens];
  }
  if (text === "先执行一轮") return ["先行循环", true];
  if (starts(text, ["只要", "循环用", "逐项处理", "先执行一轮", "先执行一次"])) {
    if (text.endsWith("，就再执行一轮")) return ["轮后条件", false];
    return ["循环", text === "先执行一轮" || /(?:重复以下步骤|每轮只做下一步|每轮运行下面的子循环|每项执行以下步骤)$/u.test(text)];
  }
  if (text.startsWith(selectorOpening) || (text.startsWith("根据") && text.endsWith("选择以下分支"))) return ["分支组", true];
  const branch = text.endsWith(caseInstruction) ? text.slice(0, -caseInstruction.length) : text;
  if (branch.startsWith(patternOpening) || (starts(branch, ["值为", "值恰为", "值符合", "值在", "值不超过"]) && branch.endsWith("时")) || branch === "其他值按以下方式处理")
    return ["分支", true];
  if (text === "试着这样做") return ["尝试", true];
  if (text === "无论怎样都这样收尾") return ["收尾", true];
  if (text === "另起一段来做") return ["独立段", true];
  return ["平句", false];
}

/** 展开“先……，接着……，最后……”复句，标点以外的正文仍保留原文位置。 */
function compound(item) {
  const cuts = [];
  scanTop(item.text, (_, index) => {
    const candidates = cuts.length ? ["，接着", "，然后", "，最后"] : ["，接下来先", "，就先", "，就"];
    for (const word of candidates) {
      if (item.text.startsWith(word, index)) {
        cuts.push([index, word.length]);
        break;
      }
    }
  });
  if (!cuts.length) return;
  const original = fragment(item.text.slice(0, cuts[0][0]), item.start);
  const [kind, opened] = shape(original.text);
  const conditional = kind === "条件" || original.text.startsWith("否则，若");
  const naturalIf = conditional && item.text.startsWith("，就先", cuts[0][0]) && cuts.length > 1;
  const naturalCase = kind === "分支" && item.text.startsWith("，就", cuts[0][0]);
  const lead = naturalIf ? { ...original, text: original.text + "，按以下步骤处理" } : original;
  if (!naturalIf && !naturalCase && (!opened || !item.text.startsWith("，接下来先", cuts[0][0]))) return;
  const children = cuts.map(([at, width], index) => {
    const begin = at + width;
    const end = cuts[index + 1]?.[0];
    return { ...fragment(item.text.slice(begin, end), item.start + begin), ending: "。" };
  });
  return [lead, children];
}

/** 节题单独占一行，紧接节题的声明仍保留正文原来的列和字面。 */
function stripCaption(item) {
  const next = item.text.indexOf("\n");
  if (next < 0) return item;
  const kept = fragment(item.text.slice(next + 1), item.start + next + 1);
  if (!["构件", "内层构件", "做法", "命名空间"].includes(shape(kept.text)[0])) return item;
  return { ...kept, ending: item.ending };
}

/** 判断成员声明能否结束前一个方法或属性，构件与篇章声明沿用真实正文名称。 */
function levelBefore(kind, scopes) {
  if (kind === "命名空间") return 0;
  if (kind === "构件") return scopes[0]?.kind === "命名空间" ? 1 : 0;
  if (kind === "内层构件") return scopes.findLastIndex(scope => scope.kind === "构件" || scope.kind === "内层构件") + 1;
  if (["字段", "属性", "做法"].includes(kind)) return scopes.findLastIndex(scope => scope.kind === "构件" || scope.kind === "内层构件") + 1;
  if (["读取", "写入", "访问规则"].includes(kind)) return scopes.findLastIndex(scope => scope.kind === "属性") + 1;
  if (kind === "分支") return scopes.findLastIndex(scope => scope.kind === "分支组") + 1;
  if (kind === "轮后条件" && scopes.at(-1)?.kind === "先行循环") return scopes.length - 1;
  return scopes.length;
}

/** 同一个写入器依序写出多项内容，和逐句写出拥有相同的次序与审查。 */
function successiveWrites(item) {
  if (!item.text.startsWith("请")) return;
  let cut = -1;
  const phrase = "依次写下";
  scanTop(item.text, (_, index) => {
    if (cut < 0 && item.text.startsWith(phrase, index)) cut = index;
  });
  if (cut < 0) return;
  const writer = item.text.slice(0, cut).trimEnd();
  const start = cut + phrase.length;
  const values = split(fragment(item.text.slice(start), item.start + start), "、");
  return values.map(value => ({ ...value, text: writer + "写下" + value.text, ending: "。" }));
}

/** 存档中的同类字段逐个读取、立即写回；列出的先后次序就是字节流次序。 */
function successiveReads(item) {
  if (!item.text.startsWith("从")) return;
  const match = /^从([^，]+?)(逐个读出|读出)([^，]+)，(依次存入|存入)/u.exec(item.text);
  if (!match) return;
  const [, reader, , valueType] = match;
  const start = match[0].length;
  const targets = split(fragment(item.text.slice(start), item.start + start), "、");
  return targets.map(target => ({
    ...target, text: "请" + reader + "办理读取" + valueType + "，把所得的值写回" + target.text, ending: "。",
  }));
}

const explanationHeading = /^(?:为了避免混淆，我这里说的|更准确地说，|先把范围说清楚，)?(「[^」]+」)的(取法|做法|判定依据|各段|核对项目)如下$/u;
const evidenceHeading = /^(?:要证明|要确认|如果要说|我还不能直接说|要让我确认)(「[^」]+」)，(?:须核验|须复核|我得先核对|还得逐项核实|请先看)以下条件$/u;
const explanationEndings = new Map([
  ["各段", "最后按顺序接成一段文字"],
  ["核对项目", "各项都通过，这次核对才通过"],
]);

/** 两种举证句都登记同一种判定依据，交给下一句在使用处求值。 */
function readExplanationHeading(text) {
  const titled = explanationHeading.exec(text);
  if (titled) return {name:titled[1], kind:titled[2]};
  const evidence = evidenceHeading.exec(text);
  if (evidence) return {name:evidence[1], kind:"判定依据"};
}

/** 命名说明归给随后的完整句子，复句的各小句仍共用这份说明。 */
function explanations(items, fail) {
  const rows = [];
  const spans = [];
  let definitions = [];
  for (let index = 0; index < items.length; index++) {
    const item = items[index];
    const title = readExplanationHeading(item.text.split("\n").at(-1));
    if (!title) {
      if (definitions.length) {
        spans.push({ start: item.start, end: item.start + item.text.length, definitions });
        definitions = [];
      }
      rows.push(item);
      continue;
    }
    const {name, kind} = title;
    const first = index + 1;
    const ending = explanationEndings.get(kind);
    do {
      index++;
      if (index === items.length || readExplanationHeading(items[index].text))
        fail(item, "这项说明缺少最后一句");
    } while (ending ? items[index].text !== ending : !/^(?:结果取|最后，)/u.test(items[index].text));
    if (ending && index === first) fail(item, "请在说明中列出内容");
    const last = items[ending ? index - 1 : index];
    definitions.push({ name, kind, start: items[first].start, end: last.start + last.text.length + 1 });
  }
  if (definitions.length) fail(items.at(-1), "这项说明之后应有实际办理的句子");
  return { rows, spans };
}

/** 顶格源码的层级仅取决于句法，不读取行首空格、制表符或数字标签。 */
export function articleRows(items, fail) {
  const results = [];
  const scopes = [];
  const { rows, spans } = explanations(items, fail);
  for (const source of rows) {
    const item = stripCaption(source);
    const close = boundaries.get(item.text);
    if (close) {
      if (close === "分支组" && scopes.at(-1)?.kind === "分支") scopes.pop();
      if (close === "内层构件") {
        const owner = scopes.findLastIndex(scope => scope.kind === "内层构件");
        if (owner >= 0) scopes.length = owner + 1;
      }
      const current = scopes.at(-1)?.kind;
      if (current !== close && !(current === "先行循环" && close === "循环")) fail(item, "这句话结束的范围与上文不符");
      scopes.pop();
      continue;
    }
    const packed = compound(item);
    const head = packed?.[0] ?? item;
    const [kind, opens] = shape(head.text);
    let headText = head.text;
    if (["构件", "内层构件"].includes(kind)) headText = typeHeading(headText);
    if (kind === "分支" && headText.endsWith(caseInstruction)) headText = headText.slice(0, -caseInstruction.length);
    if (kind === "否则" && headText === otherwiseInstruction) headText = "否则";
    const level = levelBefore(kind, scopes);
    if (level < scopes.length) scopes.length = level;
    const writings = !opens && (successiveWrites(head) || successiveReads(head));
    if (writings) {
      results.push(...writings.map(write => ({ ...write, indent: level + 1 })));
      continue;
    }
    results.push({ ...head, text: headText, indent: level + 1, ending: opens ? "：" : "。" });
    if (opens && !packed) scopes.push({ kind });
    if (packed) {
      const children = packed[1].map(child => ({ ...child, indent: level + 2 }));
      results.push(...children);
    }
  }
  return { rows: results, spans };
}

