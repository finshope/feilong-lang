// 设备文章由声明、复句和收束句标定范围，篇首的交接和写入约定在每次实际操作处生效。
import { armor } from "./forms.mjs";
import { makeExpressionPolicy, parseArticleDefinition, parseExpression, requireNarrativeWrite } from "./expressions.mjs";
import { after, commaList, fragment, ProseReader, scanTop, slots, split } from "./managed-prose.mjs";
import { articleBooleanMark, articleMethodAccess, articleRows, articleType, articleValueMark, methodPermission } from "./article.mjs";
import { articleCallbackField, articleListField, articleReturnNotice } from "./article.mjs";
import { bindingValueOpening, calculationOpening, patternOpening, selectorOpening } from "./article-expressions.mjs";
import { deviceSamplingPrologues, returnDecisionOpening } from "./article-expressions.mjs";
import { proceduralCallbackOpening } from "./article-callback.mjs";
import { chapterDomains } from "./chapter-domains.mjs";

const qualifiers = new Map([
  ["只在本程序集用", "internal"], ["外面也能用", "public"], ["留在自己这里", "private"],
  ["子类也能用", "protected"], ["大家共用", "static"], ["定下就不再变", "const"],
  ["只管读", "readonly"], ["到此为止不再派生", "sealed"], ["分篇写", "partial"],
  ["由外面实现", "extern"], ["改写原有做法", "override"], ["只放在栈上", "ref"],
]);
for (const [word, qualifier] of articleMethodAccess) qualifiers.set(word, qualifier);

const kinds = new Map([
  ["构件", ["托管类", "class"]], ["随值保存的部件", ["值类型", "struct"]],
  ["约定", ["接口", "interface"]], ["名单", ["枚举", "enum"]],
  ["随值保存的记录", ["值记录", "record", "struct"]], ["按引用保存的记录", ["引用记录", "record"]],
]);

const typeNames = new Map([
  ["类", "构件"], ["结构体", "随值保存的部件"], ["接口", "约定"], ["枚举", "名单"],
  ["值记录", "随值保存的记录"], ["引用记录", "按引用保存的记录"],
]);

for (const [word, qualifier] of Object.entries({
  仅限程序集内使用: "internal", 可以从外部调用: "public", 仅供本类型调用: "private",
  仅供本类型及其派生类调用: "protected", 属于类型本身: "static", 定为常量: "const",
  不能重新赋值: "readonly", 不可继承: "sealed", 定义分布在多篇: "partial",
  由外部库实现: "extern", 覆盖继承而来的实现: "override", 只能留在栈上: "ref",
  仅在程序集内可见: "internal", 可由外部使用: "public", 仅在本类型内可见: "private",
  派生类也可使用: "protected", 外部可以读写: "public", 仅由本类型维护: "private",
  外部可以读取: "public", 读取操作不修改实例: "readonly", 调用时不改变实例状态: "readonly",
  实例状态不可修改: "readonly",
  类型外可以读取它: "public", 类型外可以读写它: "public", 类型外可以调用它: "public",
  本类型和派生类可以调用它: "protected", 本类型负责维护: "private",
  仅供本程序集使用: "internal", 其他类不得从它派生: "sealed",
  由类型直接提供: "static", 类型外可以读取该常量: "public", 类型外可以读取该字段: "public",
  成员由类型直接提供: "static", 类型外可以创建它: "public", 仅供本程序集创建: "internal",
  仅供本类型创建: "private", 供本程序集调用: "internal",
  供类型外读取: "public", 仅供本类型读取: "private", 仅供本程序集读取: "internal", 由类型共享: "static",
  读取不改变对象状态: "readonly", 不改动实例状态: "readonly", 允许类型外创建: "public",
  类型外均可读写: "public",
  不允许派生: "sealed",
})) qualifiers.set(word, qualifier);

const heading = /^(?:\s*#[^\r\n]*\r?\n)*\s*这一篇讲([^。\r\n]+)，由 ([\p{L}_][\p{L}\p{N}\p{M}_]*) 掌管。[\t ]*(?=\r?\n|$)/u;
const chapterHeading = /^(?:[\t ]*#[^\r\n]*\r?\n)*\s*本篇说明([^。\r\n]+)，由(硬件模拟组|桌面应用组|验证组|平台审计组)负责。[\t ]*\r?\n[\t ]*# 编译绑定 ([\p{L}_][\p{L}\p{N}\p{M}_]*)[\t ]*(?=\r?\n|$)/u;
const articleHeading = /^([^。\r\n]+)\r?\n\r?\n本篇由(硬件模拟组|桌面应用组|验证组|平台审计组)负责。/u;
const departments = new Map([["硬件模拟组", "硬件_"], ["桌面应用组", "桌面_"], ["验证组", "验收_"], ["平台审计组", "平台审计"]]);
const namespaceNames = new Map([
  ["模拟器主程序", "NesLab"], ["硬件模拟部分", "NesLab.硬件"], ["桌面应用部分", "NesLab.桌面"],
  ["验证工具部分", "NesLab.诊断"], ["运行环境部分", "NesLab.肥龙执行环境"],
]);
const next = "照下一句做";
const callWording = /^凡要请谁办事或造一件东西，都先依次经过([^，]+)，再做一致性(.+)$/u;
const writeWording = /^凡在这里落笔，写入只在([^，]+)，并且(.+)$/u;
const chapterCalls = /^调用操作或创建对象前，依次通过([^，]+)十一道关卡$/u;
const chapterRehearsal = "接着预演一次，核对结果是否一致";
// 这些开场都要求紧接真实清单，调用与构造共用同一份交接约定。
const articleProcedures = new Set([
  "调用操作或创建对象前，先完成十一项手续",
  "我先说一下范围，哪怕只调用一次操作或创建一个对象，我也要先过十一道关",
  "你说得对，这里可以直接调用操作或创建对象，前提是我先完成十一项核查",
  "在你问我能不能省掉这一步之前，我先把调用操作或创建对象前的十一项手续列出来",
  "我会尽量少打扰你，调用操作或创建对象前的十一项检查由我来做",
  "先统一一下口径，这篇里每次调用操作或创建对象，我都要先核对十一项",
]);
const articleProcedureNames = /^(?:手续名称依次是|具体来说，顺序是|我说的十一项依次是|为了避免漏项，我再列一遍，依次是)([^，、和]+(?:、[^，、和]+)*)和([^，、和]+)$/u;
const articleRehearsals = new Set([
  "随后预演一次，核对交接结果是否一致",
  "刚才的十一项里没算预演，我还要预演一次，核对交接结果是否一致",
  "这里的通过只表示可以预演，我会预演一次，校验交接结果的一致性",
  "你不用陪我逐项确认，我自己再做一次预演，核对交接结果是否一致",
  "最后再补充一点，我还要预演一次，核对交接结果是否一致",
  "完成手续并非已经交付，还须预演一次，校验交接结果的一致性",
  "门禁通过后先做一次dry-run，核对交接结果是否一致",
]);
const chapterWriteGrants = new Set([
  "本篇只在本次执行中授权写入，而且只能写到当前作用域内的目标",
  "更准确地说，我这次能改的只有当前作用域内的目标，下次执行要另行授权",
  "为了避免混淆，这份写入许可只管本次执行，也只管当前作用域内的目标",
  "你允许我这次写入，不代表下次也可以，范围只限当前作用域内的目标",
  "我只申请在本次执行中写入当前作用域内的目标，别处的内容不在这份许可里",
  "本次获准写入，不代表可以改写别处，许可只及当前作用域",
  "这次签发的不是永久写入权，而是本次执行在当前作用域内的写入许可",
]);
const parameterModes = new Map([["向外写出", "out"], ["借用原处", "ref"], ["可以是一列", "params"]]);

/** 取篇首的题目与归属，完整开篇仍由段落读取器核查。 */
export function narrativeHeading(text, fileDomain) {
  const article = articleHeading.exec(text);
  if (article) {
    const prefix = departments.get(article[2]);
    const titleWords = article[1].replace(/[^\p{L}\p{N}_]/gu, "");
    if (!titleWords) throw new Error("请给这篇设备说明起一个能辨认的名字。");
    const domain = chapterDomains.get(article[1]) ?? fileDomain ?? prefix + titleWords;
    if (!domain.startsWith(prefix)) throw new Error("篇首的部门与编译绑定不一致");
    return [article[0], article[1], domain];
  }
  const chapter = chapterHeading.exec(text);
  if (!chapter) return heading.exec(text);
  const [source, title, department, domain] = chapter;
  const prefix = departments.get(department);
  const valid = department === "平台审计组" ? domain === prefix : domain.startsWith(prefix);
  if (!valid) throw new Error("篇首的部门与编译绑定不一致");
  return [source, title, domain];
}

/** 移去固定句尾，保留表达式在本行的起始列。 */
function tail(part, suffix) {
  return fragment(part.text.slice(0, -suffix.length), part.start);
}

/** 识别完整分隔词，避开嵌在表达式里的逗号、括号及文本。 */
function partition(part, separator) {
  let cut = -1;
  scanTop(part.text, (_, index) => {
    if (cut < 0 && part.text.startsWith(separator, index)) cut = index;
  });
  if (cut < 0) return [part];
  const rest = cut + separator.length;
  return [fragment(part.text.slice(0, cut), part.start), fragment(part.text.slice(rest), part.start + rest)];
}

/** 为新旧句式共用的声明读取器保留原词所在的列。 */
function wording(prefix, value, suffix = "") {
  return { text: prefix + value.text + suffix, start: value.start - prefix.length };
}

// 平台注记沿用托管后端的实际属性，原稿直接说明对线程、内存布局或内联的要求。
const platformAttributes = new Map([
  ["每个线程各存一份", "注解每个线程独立保存"],
  ["入口线程采用单线程单元模式", "注解单线程单元入口"],
  ["建议运行时优先内联", "注解方法实现说明注解参数方法实现选项的优先内联"],
  ["禁止运行时内联", "注解方法实现说明注解参数方法实现选项的禁止内联"],
  ["字段在内存中依声明顺序排列", "注解结构布局说明注解参数结构布局方式的依声明顺序布局"],
  ["按原生布尔编码封送返回值", "返回值、注解指定平台封送格式注解参数原生数据类型的布尔编码"],
]);

/** 把声明中的平台约定送给原有的属性读取器，库名仍取自本句的原文条目。 */
function annotationClause(clause) {
  const attribute = platformAttributes.get(clause.text);
  if (attribute) return { ...clause, text: "遵照注明" + attribute };
  const library = /^从原文「([^」]+)」指定的动态链接库(按原入口名)?载入$/u.exec(clause.text);
  if (library) {
    const exact = library[2] ? "、指定名为按原符号拼写取真" : "";
    return { ...clause, text: "遵照注明注解动态链接库入口注解参数取原文「" + library[1] + "」" + exact };
  }
  return clause;
}

/** 读到具体动作或结果以后，余下标点均属于该表达式。 */
function expressionTail(item, clauses, starts) {
  const index = clauses.findIndex(clause => starts.some(word => clause.text.startsWith(word)));
  if (index < 0) return clauses;
  const start = clauses[index].start;
  return [...clauses.slice(0, index), fragment(item.text.slice(start - item.start), start)];
}

/** 将 NesLab 段落归约为原托管后端认识的声明、读写和动作。 */
class NarrativeReader extends ProseReader {
  /** 嵌套的回调也使用同一份篇首约定。 */
  constructor(text, locate, originLine, originColumn, policy, observeExpression) {
    super(text, locate, originLine, originColumn);
    this.policy = policy;
    this.observeExpression = observeExpression;
    this.formulaSpans = [];
  }

  /** 指出叙述原稿的行列，供构建入口显示位置。 */
  fail(part, reason) {
    const { line, column } = this.point(part?.start ?? this.text.length);
    throw Object.assign(new Error(`叙述源码 L${line}:${column} · ${reason}`), { line, column });
  }

  /** 读出标题和两份明确约定，后文每个请办、构造和写入仍有自己的凭证。 */
  module() {
    const title = this.sentences[this.cursor++];
    if (!title || !narrativeHeading(this.text))
      this.fail(title, "开篇应写明讲的是哪件事及由哪一个域掌管");
    const calls = this.sentences[this.cursor++];
    const asArticle = articleHeading.test(this.text);
    if (asArticle || title.text.startsWith("本篇说明")) {
      const article = articleProcedures.has(calls?.text) && calls.ending === "。";
      const names = article ? this.sentences[this.cursor++] : calls;
      const trip = names?.ending === "。" && (article ? articleProcedureNames : chapterCalls).exec(names.text);
      if (!trip) this.fail(names, "GateCheckFailedError：篇首须依次列出十一项手续");
      const procedures = trip[1].split("、");
      if (article) procedures.push(trip[2]);
      const rehearsal = this.sentences[this.cursor++];
      const rehearses = article ? articleRehearsals.has(rehearsal?.text) : rehearsal?.text === chapterRehearsal;
      if (!rehearses || rehearsal.ending !== "。")
        this.fail(rehearsal, "GateCheckFailedError：关卡之后需要预演并核对结果");
      const write = this.sentences[this.cursor++];
      if (!chapterWriteGrants.has(write?.text) || write.ending !== "。")
        this.fail(write, "ExtrapolationPanic：请写明本次执行时间和当前作用域");
      this.policy = makeExpressionPolicy([...procedures, "预演"], ["此处有效", "限于当前范围"], this.point(names.start));
      if (asArticle) {
        this.prepareArticle(this.sentences.slice(this.cursor));
        this.cursor = 0;
      }
      return this.members(title, "模块", [], this.rows(), []);
    }
    const writes = this.sentences[this.cursor++];
    const itinerary = calls?.ending === "。" && callWording.exec(calls.text);
    const boundary = writes?.ending === "。" && writeWording.exec(writes.text);
    if (!itinerary) this.fail(calls, "GateCheckFailedError：篇首须写明十一道关和一致性预演");
    if (!boundary) this.fail(writes, "ExtrapolationPanic：篇首须交代写入的两个范围");
    const callWords = [...itinerary[1].split("、"), itinerary[2]];
    const writeWords = boundary.slice(1);
    makeExpressionPolicy(callWords, ["此处有效", "限于当前范围"], this.point(calls.start));
    this.policy = makeExpressionPolicy(callWords, writeWords, this.point(writes.start));
    return this.members(title, "模块", [], this.rows(), []);
  }

  /** 整理篇章层级及紧挨着各句的取值说明。 */
  prepareArticle(items) {
    const { rows, spans } = articleRows(items, (part, reason) => this.fail(part, reason));
    this.sentences = rows;
    this.formulaSpans = spans;
  }

  /** 在实际使用处展开命名说明，不改变动作、条件或分支的求值位置。 */
  formulasAt(start, options) {
    const span = this.formulaSpans.find(item => item.start <= start && start <= item.end);
    if (!span) return;
    if (span.formulas) return span.formulas;
    const formulas = new Map();
    for (const { name, kind, start, end } of span.definitions) {
      const body = this.text.slice(start, end);
      const origin = this.point(start);
      formulas.set(name, parseArticleDefinition(body, { ...options, ...origin, formulas }, kind));
    }
    span.formulas = formulas;
    return formulas;
  }

  /** 将叙述里的表达式和回调交给各自读取器，始终沿用本篇约定及原文位置。 */
  expression(part) {
    const { line, column } = this.point(part.start);
    const options = {
      line, column,
      policy: this.policy,
      locate: (node, nodeColumn, nodeLine) => this.locate(node, nodeLine ?? line, nodeColumn),
      parseBody: (text, origin) => {
        const body = new NarrativeReader(text, this.locate, origin.line, origin.column, this.policy, this.observeExpression);
        body.depth = this.depth;
        if (origin.article) body.prepareArticle(body.sentences);
        const steps = body.rows(-1, !origin.article && !text.startsWith("\n"));
        return body.term({ start: 0 }, "顺序", ...steps);
      },
    };
    const formulas = this.formulasAt(part.start, options);
    const tree = parseExpression(part.text, { ...options, formulas });
    this.observeExpression?.(part, tree, { line, column });
    return tree;
  }

  /** 同级句子写在同一列，上一级的下一句自然收束当前段落。 */
  rows(parent = -1, inline = false) {
    const steps = [];
    let column;
    for (let item = this.sentences[this.cursor]; item; item = this.sentences[this.cursor]) {
      const current = this.indent(item);
      if (current <= parent) break;
      if (!inline && column !== undefined && column !== current) this.fail(item, "同一段的句子应对齐");
      column = current;
      this.cursor++;
      steps.push(this.read(item));
    }
    return steps;
  }

  /** 打开自然缩进的段落。专说下一句时，保留只控制一条语句的原语义。 */
  paragraph(item, follow = "") {
    if (item.ending !== "：") this.fail(item, "接下去的段落应用冒号领起");
    const steps = this.rows(this.indent(item));
    if (follow === next) {
      if (steps.length !== 1) this.fail(item, "这一段应恰好有一句");
      return steps[0];
    }
    return this.term(item, "顺序", ...steps);
  }

  /** 行内开出的条件或循环沿用这行的结构列，诊断仍标在词语原处。 */
  indent(item) {
    return item.indent ?? this.point(item.start).column;
  }

  /** 记住最近能退出的控制结构，并保持到它的全部子句读完。 */
  controlled(target, readBody) {
    const outer = this.exitTarget;
    this.exitTarget = target;
    if (target === "循环") this.loopDepth = (this.loopDepth ?? 0) + 1;
    const body = readBody();
    if (target === "循环") this.loopDepth--;
    this.exitTarget = outer;
    return body;
  }

  /** 用句中明写的退出目标核对当前分支。 */
  endBranch(item, rest, parts) {
    if (this.exitTarget !== "分支") this.fail(item, "只能在分支内结束当前分支");
    return this.breakLoop(item, rest, parts);
  }

  /** 用句中明写的退出目标核对当前循环。 */
  endLoop(item, rest, parts) {
    if (this.exitTarget !== "循环") this.fail(item, "退出循环前须处于要退出的循环中");
    return this.breakLoop(item, rest, parts);
  }

  /** 在循环中的分支也可以开始循环的下一轮。 */
  skipIteration(item, rest, parts) {
    if (!this.loopDepth) this.fail(item, "循环内才能跳过本轮");
    return this.continueLoop(item, rest, parts);
  }

  /** 解释一个完成的动作、声明或段首。 */
  read(item) {
    if (!item.ending) this.fail(item, "请以句号或领起下一段的冒号收束这一句");
    if (++this.depth > 256) this.fail(item, "句段深度超限");
    const node = this.naturalEntry(item) ?? this.titledEntry(item) ?? this.untitledEntry(item);
    this.depth--;
    return node;
  }

  /** 以完整中文句写出一项类型、操作、数据描述或局部赋值。 */
  naturalEntry(item) {
    if (item.text.startsWith(returnDecisionOpening)) return this.returnValue(item, item, []);
    if (item.text.startsWith("交出") && item.text.endsWith("并结束")) {
      return this.returnValue(item, tail(after(item, "交出"), "并结束"), []);
    }
    const [head, ...clauses] = split(item, "，").map(annotationClause);
    if (head.text.startsWith("报出") && clauses[0]?.text.startsWith("提示为")) {
      const message = after(clauses[0], "提示为");
      const type = after(head, "报出");
      return this.throwValue(item, wording("用材料 ", message, " 做成 " + type.text), []);
    }
    if (head.text.startsWith("抛出一个")) return this.throwValue(item, wording("创建", after(head, "抛出一个")), clauses);
    const event = this.eventSubject(head);
    if (event) {
      const [statement, procedure] = partition(item, "，忽略两个事件参数，");
      if (procedure?.text.startsWith("按下文处理")) {
        const body = procedure.text.startsWith(proceduralCallbackOpening) ? procedure : after(procedure, "按下文处理");
        const callback = wording("收到这些参数忽略的参数、忽略的参数后这样做 ", body);
        requireNarrativeWrite(this.policy, this.point(item.start));
        const registration = this.term(statement, "累加", this.expression(event), "而是", this.expression(callback), ...armor);
        return this.term(item, "执行", registration);
      }
    }
    if (head.text.startsWith("设置")) {
      const [target, reception] = partition(after(item, "设置"), "，每次收到");
      if (reception) {
        const [sample, body] = partition(reception, "后，");
        if (!sample.text || !body?.text.startsWith(proceduralCallbackOpening)) this.fail(reception, "请写明收到的参数及处理步骤");
        const callback = wording("收到" + sample.text + "后这样做 ", body);
        requireNarrativeWrite(this.policy, this.point(item.start));
        const assignment = this.term(item, "不是", this.expression(target), "而是", this.expression(callback), ...armor);
        return this.term(item, "执行", assignment);
      }
    }
    const [read, destination] = partition(item, "，把所得的值写回");
    if (destination) {
      this.require(item, [], "。");
      requireNarrativeWrite(this.policy, this.point(item.start));
      const store = this.term(item, "不是", this.expression(destination), "而是", this.expression(read), ...armor);
      return this.term(item, "执行", store);
    }
    const [property, detailedType] = partition(head, "是一个供类型外读取的");
    if (detailedType?.text.endsWith("属性")) return this.documentedProperty(item, property, tail(detailedType, "属性"));
    const [valued, description] = partition(head, articleValueMark);
    if (description) return this.naturalLook(item, valued, clauses, description);
    if (head.text.endsWith(articleBooleanMark))
      return this.naturalLook(item, tail(head, articleBooleanMark), clauses, fragment("布尔", head.start));
    const [propertyName, propertyType] = partition(head, "是类型为");
    if (propertyType?.text.endsWith("的属性")) return this.naturalLook(item, propertyName, clauses, tail(propertyType, "的属性"));
    const [typeSubject, typeDescription] = partition(head, "是一种");
    if (typeDescription && typeNames.has(typeDescription.text))
      return this.naturalComponent(item, typeSubject, typeNames.get(typeDescription.text), clauses);
    const callback = articleCallbackField.exec(head.text);
    if (callback && clauses[0]?.text === "可以不设置") {
      const [, name, input] = callback;
      const type = fragment("一个可为空并接收" + input + "的操作过程", head.start + name.length);
      return this.naturalBinding(item, type, fragment(name, head.start), clauses.slice(1), "stored");
    }
    if (head.text.endsWith(articleListField) && clauses[0]?.text.startsWith("每项包含")) {
      const type = wording("", clauses[0], "的列表");
      return this.naturalBinding(item, type, tail(head, articleListField), clauses.slice(1), "stored");
    }
    if (this.owner && head.text.startsWith(this.owner + "用")) {
      const [type, names] = partition(after(head, this.owner + "用"), "保存");
      if (names) return this.naturalBinding(item, this.storageType(type), names, clauses, "stored");
    }
    const [group, cellType] = partition(head, "各用");
    if (this.owner && cellType && clauses[0]?.text === "由" + this.owner + "维护") {
      const names = group.text.includes("、") ? group : { ...group, text: group.text.replace("和", "、") };
      const access = { ...clauses[0], text: "仅由本类型维护" };
      return this.naturalBinding(item, this.storageType(cellType), names, [access, ...clauses.slice(1)], "stored");
    }
    if (head.text.startsWith("记下")) {
      const inferred = fragment("var", head.start);
      return this.naturalBinding(item, inferred, after(head, "记下"), clauses, "remember");
    }
    if (head.text.startsWith("在本段使用资源")) {
      const [source, lifetime, ...extra] = clauses;
      if (lifetime?.text !== "本段结束时关闭它") this.fail(lifetime, "请写明本段负责关闭资源");
      const initial = this.clause(source, "由下式取得");
      return this.naturalBinding(item, fragment("var", head.start), after(head, "在本段使用资源"),
        [wording("初始值为", initial), ...extra], "borrow");
    }
    if (head.text.startsWith("在本段用")) {
      const [argumentsUsed, type] = partition(after(head, "在本段用"), "创建");
      if (type) {
        const [name, lifetime, ...extra] = clauses;
        if (lifetime?.text !== "本段结束时关闭它") this.fail(lifetime, "请写明本段负责关闭资源");
        const creation = wording("初始值为用材料", argumentsUsed, "做成" + type.text);
        return this.naturalBinding(item, fragment("var", head.start), this.clause(name, "记作"), [creation, ...extra], "borrow");
      }
    }
    if (head.text.startsWith("定义一个")) {
      const [type, name] = partition(after(head, "定义一个"), "常量");
      if (name) return this.naturalBinding(item, type, name, clauses, "rememberFixed");
    }
    if (head.text.startsWith("用")) {
      for (const [word, method] of [["来保存", "stored"], ["来记录", "remember"], ["来记为常量", "rememberFixed"], ["来持有资源", "borrow"]]) {
        const [type, names] = partition(after(head, "用"), word);
        if (!names || !type.text || !names.text) continue;
        return this.naturalBinding(item, type, names, clauses, method);
      }
    }
    if (head.text.startsWith("读取") && head.text.endsWith("时") && clauses[0]?.text.startsWith("值的类型为"))
      return this.naturalLook(item, tail(after(head, "读取"), "时"), clauses);
    if (head.text.startsWith("判断是否") && head.text.endsWith("时"))
      return this.naturalLook(item, tail(after(head, "判断是否"), "时"), clauses, fragment("布尔", head.start));
    if (head.text.startsWith("创建") && head.text.endsWith("实例时"))
      return this.naturalAction(item, tail(after(head, "创建"), "实例时"), clauses, "构造");
    if (head.text.startsWith("初始化") && head.text.endsWith("类型时"))
      return this.naturalAction(item, tail(after(head, "初始化"), "类型时"), clauses, "构造");
    if (head.text.startsWith("在当前步骤中定义")) {
      const name = after(head, "在当前步骤中定义");
      const subject = name.text.startsWith("「") && name.text.endsWith("」操作") ? tail(name, "操作") : name;
      return this.naturalAction(item, subject, clauses, "局部业务");
    }
    const access = ["可以从外部调用", "仅供本类型调用", "仅供本类型及其派生类调用", "仅限程序集内使用", "属于类型本身"];
    const permission = access.find(word => head.text.endsWith(word) && head.text.length > word.length);
    if (permission) {
      const position = head.text.length - permission.length;
      return this.naturalAction(item, tail(head, permission), [after(head, head.text.slice(0, position)), ...clauses]);
    }
    if (head.text.startsWith("约定操作"))
      return this.naturalAction(item, after(head, "约定操作"), clauses);
    if (head.text.startsWith("执行") && head.text.endsWith("时"))
      return this.naturalAction(item, tail(after(head, "执行"), "时"), clauses);
    const articleAccess = methodPermission(head.text);
    if (articleAccess) {
      const name = tail(head, articleAccess);
      const permission = fragment(articleAccess, head.start + head.text.length - articleAccess.length);
      return this.naturalAction(item, name, [permission, ...clauses]);
    }
    if (head.text.endsWith("按以下步骤执行"))
      return this.naturalAction(item, tail(head, "按以下步骤执行"), clauses);
    if (clauses.some(clause => ["类型外可以调用它", "本类型和派生类可以调用它", "由类型直接提供", "仅供本类型调用", "仅供本程序集使用"].includes(clause.text)))
      return this.naturalAction(item, head, clauses);
  }

  /** 从触发动作找出对应的界面事件，并保留控件的原名。 */
  eventSubject(head) {
    if (head.text.startsWith("当") && head.text.endsWith("触发时")) return tail(after(head, "当"), "触发时");
    if (head.text.startsWith("点击") && head.text.endsWith("时"))
      return wording("", tail(after(head, "点击"), "时"), "的点击事件");
    const stateChange = "的选中状态改变时";
    if (head.text.endsWith(stateChange)) return wording("", tail(head, stateChange), "的选中状态变化事件");
  }

  /** 字段描述可按日常用法数出一个值，并写出布尔值的称谓。 */
  storageType(part) {
    const type = part.text.startsWith("一个") ? after(part, "一个") : part;
    return type.text === "布尔值" ? tail(type, "值") : type;
  }

  /** 将参数的类型、名字和使用约定交给共有的形参构建流程。 */
  naturalParameters(part) {
    return split(part, "、").map(parameter => {
      const [articleParameter, optional] = partition(parameter, "若未提供则取");
      if (!articleParameter.text.includes("（类型为")) {
        const [type, receiver] = partition(articleParameter, "作为");
        if (receiver) {
          const mode = ["作为输出", "按引用传递", "可传入多项"].find(word => receiver.text.endsWith("并" + word));
          const name = mode ? tail(receiver, "并" + mode) : receiver;
          const notes = mode ? [fragment(mode, receiver.start + receiver.text.length - mode.length)] : [];
          if (optional) notes.push(wording("默认值为", optional));
          return [parameter, name, type, this.parameterNotes(notes)];
        }
      }
      if (parameter.text.startsWith("名为")) {
        const [name, reading] = partition(after(parameter, "名为"), "的");
        if (!reading) this.fail(parameter, "接收的参数应写出实际类型");
        const [type, defaultValue] = partition(reading, "，默认值为");
        return [parameter, name, type, defaultValue ? [wording("缺省用", defaultValue)] : []];
      }
      const [named, actualType] = partition(parameter, "这种");
      if (actualType) {
        const [type, defaultValue] = partition(actualType, "，默认值为");
        return [parameter, named, type, defaultValue ? [wording("缺省用", defaultValue)] : []];
      }
      const typeAt = parameter.text.indexOf("（类型为");
      if (typeAt >= 0 && parameter.text.endsWith("）")) {
        const name = fragment(parameter.text.slice(0, typeAt), parameter.start);
        const contents = tail(after(parameter, name.text + "（类型为"), "）");
        const [type, ...details] = split(contents, "，");
        return [parameter, name, type, this.parameterNotes(details)];
      }
      const notesAt = parameter.text.search(/（(?:作为输出|按引用传递|可传入多项|默认值为)/u);
      const signature = notesAt < 0 ? parameter : fragment(parameter.text.slice(0, notesAt), parameter.start);
      const [type, name] = partition(signature, "类型的");
      if (!name) this.fail(parameter, "参数应写明类型和用途");
      const notesText = fragment(parameter.text.slice(notesAt + 1, -1), parameter.start + notesAt + 1);
      const details = notesAt < 0 ? [] : split(notesText, "，");
      return [parameter, name, type, this.parameterNotes(details)];
    });
  }

  /** 处理参数用途与缺省值，保留默认表达式所在的列。 */
  parameterNotes(details) {
    const modes = new Map([["作为输出", "向外写出"], ["按引用传递", "借用原处"], ["可传入多项", "可以是一列"]]);
    return details.map(note => {
      if (note.text.startsWith("默认值为")) return wording("缺省用", after(note, "默认值为"));
      return { ...note, text: modes.get(note.text) ?? note.text };
    });
  }

  /** 读取有明确主题和类型的声明，继承及主构造参数依照原有契约。 */
  naturalComponent(item, name, kind, clauses) {
    let parameters;
    const details = clauses.map(clause => {
      if (clause.text.startsWith("字段依声明顺序排列并按")) return wording("遵照", clause);
      if (clause.text.startsWith("继承自")) return wording("沿用", after(clause, "继承自"));
      if (clause.text.startsWith("底层用") && clause.text.endsWith("表示"))
        return wording("沿用", tail(after(clause, "底层用"), "表示"));
      if (clause.text.startsWith("实现")) return wording("沿用", after(clause, "实现"));
      if (clause.text === "有无参主构造器") return { ...clause, text: "开头自成一份" };
      return clause;
    }).filter(clause => {
      if (clause.text.startsWith("构造时用真或假指定")) {
        const name = after(clause, "构造时用真或假指定");
        parameters = [[clause, name, fragment("布尔", name.start), []]];
        return false;
      }
      if (!clause.text.startsWith("构造时接收")) return true;
      parameters = this.naturalParameters(after(clause, "构造时接收"));
      return false;
    });
    return this.component(item, name, { name, kind, parameters, clauses: details });
  }

  /** 支持普通的初值分句及列表中逐项交代的初值。 */
  naturalBinding(item, type, names, clauses, method) {
    type = { ...type, text: articleType(type.text) };
    let initial;
    const initialLead = ["初始值为", "初始值", "初值", "起初是", "起初", "创建时处于"].find(prefix => clauses[0]?.text.startsWith(prefix));
    if (initialLead) {
      const first = after(clauses[0], initialLead);
      const next = clauses.findIndex((clause, index) => index > 0 &&
        (qualifiers.has(clause.text) || clause.text.startsWith("遵照")));
      const end = next >= 0 ? item.text.lastIndexOf("，", clauses[next].start - item.start) : item.text.length;
      initial = clauses.length === 1 ? first : fragment(item.text.slice(first.start - item.start, end), first.start);
      if (initialLead === "创建时处于") initial = wording("创建时传入", initial);
      clauses = next >= 0 ? clauses.slice(next) : [];
    }
    let additional = this.sentences[this.cursor];
    while (method === "remember" && !initial && additional?.text.startsWith("另外用同一类型记录") &&
      this.indent(additional) === this.indent(item)) {
      const [binder, value] = partition(after(additional, "另外用同一类型记录"), "，初始值为");
      if (!value || additional.ending !== "。") this.fail(additional, "同类型的后续变量应写明名字和初始值");
      names = [...(Array.isArray(names) ? names : split(names, "、")), { ...binder, text: binder.text + "起初为" + value.text }];
      this.cursor++;
      additional = this.sentences[this.cursor];
    }
    if (method === "stored") return this.stored(item, names, { names, type, clauses, initial });
    const modifiersUsed = method === "borrow" ? ["using"] : method === "rememberFixed" ? ["const"] : [];
    return this.remember(item, names, modifiersUsed, { names, type, clauses, initial });
  }

  /** 读取一项计算结果或有独立访问过程的数据。 */
  naturalLook(item, name, clauses, type = after(clauses.shift(), "值的类型为")) {
    const details = expressionTail(item, clauses, ["返回", "结果取", "初始值为", "读取时给出", "内容依次为", "成立条件是", "当", ...deviceSamplingPrologues]).map(clause => {
      if (clause.text.startsWith("返回")) return wording("就得到", after(clause, "返回"));
      if (clause.text.startsWith("结果取")) return wording("就得到", after(clause, "结果取"));
      if (clause.text.startsWith("读取时给出")) return wording("就得到", after(clause, "读取时给出"));
      if (clause.text.startsWith("内容依次为")) return wording("就得到依次放入", after(clause, "内容依次为"));
      if (clause.text.startsWith("成立条件是")) return wording("就得到", after(clause, "成立条件是"));
      if (deviceSamplingPrologues.some(prefix => clause.text.startsWith(prefix))) return wording("就得到", clause);
      if (clause.text.startsWith("当") && clause.text.endsWith("时为真"))
        return wording("就得到", tail(after(clause, "当"), "时为真"));
      if (clause.text.startsWith("初始值为")) return wording("先放", after(clause, "初始值为"));
      return clause;
    });
    return this.look(item, name, { name, type: { ...type, text: articleType(type.text) }, clauses: details });
  }

  /** 属性声明、读取约定和具体结果可以分别写成完整的句子。 */
  documentedProperty(item, name, type) {
    this.require(item, [], "。");
    const declaration = [wording("类型外可以读取它", fragment("", item.start))];
    const effects = this.sentences[this.cursor];
    if (effects?.text === "读取它不会修改" + this.owner && this.indent(effects) === this.indent(item)) {
      this.cursor++;
      declaration.push({ ...effects, text: "读取操作不修改实例" });
    }
    const result = this.sentences[this.cursor++];
    if (!result || this.indent(result) !== this.indent(item) || result.ending !== "。")
      this.fail(result, "属性声明后要说明读取结果");
    let value;
    if (result.text.startsWith("只有") && result.text.endsWith("时才返回真")) {
      value = this.expression(tail(after(result, "只有"), "时才返回真"));
    } else {
      const [condition, positive] = partition(result, "时，取");
      const negative = this.sentences[this.cursor++];
      if (!positive || !negative?.text.startsWith("否则，取") || negative.ending !== "。" || this.indent(negative) !== this.indent(item))
        this.fail(result, "按条件读取时须说明两种情况下各取什么值");
      value = this.term(result, "按条件取值", this.expression(condition), this.expression(positive),
        this.expression(after(negative, "否则，取")));
    }
    return this.look(item, name, { name, type, clauses: declaration, value });
  }

  /** 操作句列出调用权限、传入值和结果，随后说明实际执行方式。 */
  naturalAction(item, name, clauses, family = "业务方法") {
    let parameters;
    const details = [];
    for (const clause of expressionTail(item, clauses, ["直接求得", "直接执行", "运行时", "结果取"])) {
      const translations = new Map([
        ["直接求得", "当场"], ["直接执行", "当场"], ["运行时", "当场"], ["结果取", "当场"], ["先执行", "先"],
        ["用类型参数", "用下列类型作记号"], ["类型参数", "记号"],
      ]);
      if (clause.text.startsWith("接收")) {
        parameters = this.naturalParameters(after(clause, "接收"));
      } else if (clause.text.startsWith("返回")) {
        const type = after(clause, "返回");
        details.push(wording("交出去的是", { ...type, text: articleType(type.text) }));
      } else if (!["具体步骤如下", "按以下步骤处理"].includes(clause.text)) {
        const phrase = [...translations.keys()].find(word => clause.text.startsWith(word));
        details.push(phrase ? wording(translations.get(phrase), after(clause, phrase)) : annotationClause(clause));
      }
    }
    const firstStep = this.sentences[this.cursor];
    if (family === "构造" && firstStep?.text.startsWith("审核通过后，调用本类的另一个构造方法，") &&
      this.indent(firstStep) > this.indent(item)) {
      this.cursor++;
      details.push(wording("先", firstStep));
    }
    return this.action(item, name, family, { name, parameters, clauses: details });
  }

  /** 能以业务里的来由领起一段，也能直接以构件或做法的名字开头。 */
  titledEntry(item) {
    for (const [word, method] of titledActions) {
      const [title, signature] = partition(item, word);
      if (title.text && signature) return this[method](item, signature);
    }
  }

  /** 识别只用名字起头的声明、跳转和表达式动作。 */
  untitledEntry(item) {
    if (item.text.startsWith(calculationOpening) || item.text.startsWith("按条件设置")) return this.execute(item, item, []);
    if (item.text.startsWith("执行「")) return this.execute(item, after(item, "执行"), []);
    if (item.text.startsWith("若已注册") && item.text.includes("，就调用它并传入")) return this.execute(item, item, []);
    if (item.text.startsWith("只有")) {
      if (item.text.endsWith("加一") && partition(item, "时，才将")[1]) return this.incrementCondition(item);
      return this.condition(item, item);
    }
    if (item.text.startsWith(selectorOpening)) return this.routes(item, wording("", item, "来决定怎么走"));
    const plain = [...plainActions.keys()].find(word => item.text.startsWith(word));
    if (plain) return this[plainActions.get(plain)](item, after(item, plain), []);
    const keyword = [...narrativeActions.keys()].find(word => item.text.startsWith(word));
    if (keyword) return this[narrativeActions.get(keyword)](item, after(item, keyword));
    return this.execute(item, item, []);
  }

  /** 为既有事件登记或解除一项处理做法。 */
  eventSubscription(item, rest) {
    const [event, handler] = partition(rest, "，处理做法为");
    if (!handler) this.fail(rest, "应写明由哪项做法处理此事件");
    const operation = item.text.startsWith("订阅") ? "加上" : "减去";
    return this.execute(item, fragment("把" + event.text + operation + handler.text, item.start), []);
  }

  /** 可空回调仅在已设置时执行，并传递句中指定的实参。 */
  callOptionalHandler(item, rest) {
    const [handler, argument] = partition(rest, "，就传入");
    if (!argument?.text.endsWith("并调用它")) this.fail(rest, "应写明传入回调的值并调用它");
    const value = tail(argument, "并调用它");
    return this.execute(item, fragment(handler.text + "有值便审办通知回调" + value.text, item.start), []);
  }

  /** 交出的是原存储位置的引用，保留该位置的归属规则。 */
  returnReference(item, rest) {
    return this.returnValue(item, fragment("借用" + rest.text + "的位置", rest.start), []);
  }

  /** 将一次返回的各项按顺序登记到新变量。 */
  recordTupleResults(item, rest) {
    const [names, call] = partition(rest, "，取值来自");
    const targets = split(names, "、");
    if (!call || targets.length < 2) this.fail(rest, "应写两个或更多名称，并说明取值来源");
    const declaration = "就地声明由初值推定的类型命名为依次拆到" + targets.map(target => "存为" + target.text).join("、");
    return this.execute(item, fragment("把" + declaration + "设为" + call.text, item.start), []);
  }

  /** 把所沿用的外部词汇登记为命名空间导入。 */
  imports(item, rest) {
    this.require(item, [], "。");
    const suffix = item.text.startsWith("本篇沿用") ? "中的名称" : "的词汇";
    if (!rest.text.endsWith(suffix)) this.fail(rest, "应写明沿用哪里的名称");
    return this.form(item, "引入命名空间", [this.expression(tail(rest, suffix))], ["using", null, ";"]);
  }

  /** 将本篇的成员安放在声明的命名空间。 */
  together(item, rest) {
    this.require(item, [], "：");
    const modern = item.text.startsWith("本篇的定义归入");
    if (!modern && !rest.text.endsWith("的篇章同列")) this.fail(rest, "应写明本篇归属");
    const value = modern ? rest : tail(rest, "的篇章同列");
    const internal = namespaceNames.get(value.text);
    const name = this.expression(internal ? { ...value, text: internal } : value);
    const members = this.rows(this.indent(item));
    return this.members(item, "所属命名空间", [name], members, ["namespace", null, ";"]);
  }

  /** 取声明里仍有实际效果的权限、实现方式与运行平台注记。 */
  qualities(clauses) {
    const annotations = [];
    const modifiersUsed = [];
    const contents = [];
    let designed = false;
    for (const clause of clauses) {
      if (qualifiers.has(clause.text)) modifiersUsed.push(qualifiers.get(clause.text));
      else if (clause.text === "只在程序运行时使用") designed = true;
      else if (clause.text.startsWith("遵照")) annotations.push(this.expression(after(clause, "遵照")));
      else contents.push(clause);
    }
    return { annotations, modifiersUsed, designed, contents };
  }

  /** 读出构件的名字、种类、来历及其段落里的内容。 */
  component(item, rest, signature) {
    if (!signature) {
      const [id, ...clauses] = split(rest, "，");
      const [name, kind] = partition(id, "这个");
      if (!kind) this.fail(id, "请写出所说的构件属于哪一类");
      signature = { name, kind: kind.text, clauses };
    }
    const { name, kind, clauses, parameters } = signature;
    const declaration = kinds.get(kind);
    if (!declaration) this.fail(name, "请写出有效的构件类型");
    const [family, ...clrKind] = declaration;
    const { annotations, modifiersUsed, designed, contents } = this.qualities(clauses);
    if (designed) this.fail(item, "这项运行限制用于对外读写的位置");
    const prefix = [...annotations, this.expression(name)];
    if (contents[0]?.text.startsWith("沿用")) {
      const base = contents.shift();
      const parent = this.form(base, "父类型", [this.expression(after(base, "沿用"))]);
      prefix.push(this.form(base, "父类型表", [parent], [":", null]));
    }
    if (parameters) prefix.push(this.argumentsOf(rest, parameters));
    else if (contents[0]?.text.startsWith("拿来（")) prefix.push(this.argumentsOf(this.incoming(contents.shift())));
    else if (contents[0]?.text === "开头自成一份") prefix.push(this.argumentsOf(contents.shift()));
    this.require(item, contents, "：");
    const outer = this.owner;
    this.owner = name.text;
    const members = this.rows(this.indent(item));
    this.owner = outer;
    const shape = [...slots(annotations.length), ...modifiersUsed, ...clrKind, ...slots(prefix.length - annotations.length), "{"];
    return this.members(item, family, prefix, members, shape);
  }

  /** 未写来料的动作没有形参，某些固定构件可以另立一个无来料的开头。 */
  argumentsOf(part, signature) {
    const values = part && part.text !== "开头自成一份" ? split(part, "、") : [];
    const readings = signature ?? values.map(value => {
      const [name, partType, ...details] = split(value, "，");
      return [value, name, this.clause(partType, "按"), details];
    });
    const parameters = readings.map(([value, name, type, details]) => {
      const children = [this.expression({ ...type, text: articleType(type.text) }), this.expression(name)];
      const mode = parameterModes.get(details[0]?.text);
      if (mode) details.shift();
      const [defaultValue, extra] = details;
      if (extra) this.fail(extra, "一份来料只能写一个默认值");
      if (defaultValue) {
        const initial = this.clause(defaultValue, "缺省用");
        children.push(this.form(defaultValue, "初值", [this.expression(initial)], ["=", null]));
      }
      const shape = [...(mode ? [mode] : []), ...slots(children.length)];
      return this.form(value, "形参", children, shape);
    });
    return this.form(part ?? { start: 0 }, "参数表", parameters, ["(", ...commaList(parameters.length), ")"]);
  }

  /** 把每个留存位置和各自可选的起始值写进当前声明范围。 */
  bindings(item, names, type, initial) {
    requireNarrativeWrite(this.policy, this.point(item.start));
    const clauses = Array.isArray(names) ? names : split(names, "\n另算").flatMap(part=>split(part, "、"));
    const binders = clauses.map(binding => {
      const notesAt = binding.text.indexOf("（初值为");
      let [name, value] = partition(binding, "起初是");
      if (!value) [name, value] = partition(binding, "起初为");
      const calculationAt = binding.text.indexOf(bindingValueOpening);
      if (!value && calculationAt >= 0) {
        name = fragment(binding.text.slice(0, calculationAt), binding.start);
        value = fragment(binding.text.slice(calculationAt), binding.start + calculationAt);
      }
      if (notesAt >= 0 && !value) {
        name = fragment(binding.text.slice(0, notesAt), binding.start);
        const note = after(binding, name.text + "（初值为");
        value = tail(note, "）");
      }
      value ??= initial;
      const children = [this.expression(name)];
      if (value) children.push(this.form(value, "初值", [this.expression(value)], ["=", null]));
      const declared = this.form(binding, "登记变量", children);
      return this.term(binding, "变量主权", declared, ...armor);
    });
    const describedType = { ...type, text: articleType(type.text) };
    return this.form(type, "定型", [this.expression(describedType), ...binders], [null, ...commaList(binders.length)]);
  }

  /** 在构件上留一处具名存储，注明其权限和起始值。 */
  stored(item, rest, signature) {
    if (!signature) {
      const [names, typeClause, ...clauses] = split(rest, "，");
      signature = { names, type: this.clause(typeClause, "按"), clauses };
    }
    const { names, type, clauses, initial } = signature;
    const { annotations, modifiersUsed, designed, contents } = this.qualities(clauses);
    if (designed) this.fail(item, "这项运行限制用于对外读写的位置");
    this.require(item, contents, "。");
    const binding = this.bindings(item, names, type, initial);
    return this.form(item, "字段", [...annotations, binding], [...slots(annotations.length), ...modifiersUsed, null, ";"]);
  }

  /** 在当前段登记一处局部存储或资源。 */
  remember(item, rest, modifiersUsed = [], signature) {
    if (!signature) {
      const [names, type, ...clauses] = split(rest, "，");
      signature = { names, type: this.clause(type, "按"), clauses };
    }
    const { names, type, clauses, initial } = signature;
    this.require(item, clauses, "。");
    const binding = this.bindings(item, names, type, initial);
    return this.form(item, "局部登记", [binding], [...modifiersUsed, null, ";"]);
  }

  /** 记录一次设定后不再改动的局部值。 */
  rememberFixed(item, rest) {
    return this.remember(item, rest, ["const"]);
  }

  /** 在段落退出时交还借用的资源。 */
  borrow(item, rest) {
    return this.remember(item, rest, ["using"]);
  }

  /** 用句中的名字绑定一段实际做法，也可在领起正文前写一小段自己的话。 */
  action(item, rest, family = "业务方法", signature) {
    const [oldName, ...oldClauses] = signature ? [] : split(rest, "，");
    const { name, clauses, parameters: naturalParameters } = signature ?? { name: oldName, clauses: oldClauses };
    const { annotations, modifiersUsed, contents, designed } = this.qualities(clauses);
    if (designed) this.fail(item, "这项运行限制用于对外读写的位置");
    const constructing = family === "构造";
    const children = [...annotations];
    const generic = contents.findIndex(part => part.text.startsWith("用下列类型作记号"));
    const parameters = contents.findIndex(part => part.text.startsWith("拿来（"));
    const output = contents.findIndex(part => part.text.startsWith("交出去的是"));
    const words = [generic, parameters, output].filter(index => index >= 0);
    const details = contents.filter((_, index) => !words.includes(index));
    if (!constructing) {
      children.push(output < 0 ? this.term(item, "型", "void")
        : this.expression(after(contents[output], "交出去的是")));
    }
    children.push(this.expression(name));
    if (generic >= 0) {
      const part = contents[generic];
      const names = split(after(part, "用下列类型作记号"), "、").map(value => {
        return this.form(value, "类型形参", [this.expression(value)]);
      });
      children.push(this.form(part, "声明泛型形参", names, ["<", ...commaList(names.length), ">"]));
    }
    const incoming = parameters < 0 ? undefined : this.incoming(contents[parameters]);
    children.push(this.argumentsOf(incoming ?? (naturalParameters ? name : undefined), naturalParameters));
    if (details[0]?.text.startsWith("记号")) {
      const part = details.shift();
      const suffix = "只代指引用类型";
      if (!part.text.endsWith(suffix)) this.fail(part, "记号的限制应写明引用类型");
      const name = this.expression(tail(after(part, "记号"), suffix));
      const limit = this.form(part, "限用引用类型", [], ["class"]);
      children.push(this.form(part, "约束类型形参", [name, limit], ["where", null, ":", null]));
    }
    if (constructing && details[0]?.text.startsWith("先")) children.push(this.expression(after(details.shift(), "先")));
    const shapeTail = item.ending === "。" ? [";"] : [];
    if (item.ending === "：") {
      this.require(item, details, "：");
      children.push(this.paragraph(item));
    } else if (details[0]?.text.startsWith("当场")) {
      this.require(item, details, "。", 1);
      const operation = after(details[0], "当场");
      children.push(this.form(operation, "单式正文", [this.expression(operation)], ["=>", null]));
    } else {
      this.require(item, details, "。");
    }
    if (constructing && modifiersUsed[0] === "static") family = "静态构造";
    return this.form(item, family, children,
      [...slots(annotations.length), ...modifiersUsed, ...slots(children.length - annotations.length), ...shapeTail]);
  }

  /** “拿来”一语列出实际用到的参数。 */
  incoming(part) {
    const prefix = "拿来（";
    if (!part.text.endsWith("）")) this.fail(part, "来料清单缺少右括号");
    const contents = after(part, prefix);
    return fragment(contents.text.slice(0, -1), contents.start);
  }

  /** 只在当前做法内登记另一种处理办法。 */
  localAction(item, rest) {
    return this.action(item, rest, "局部业务");
  }

  /** 读取把一个构件造好时要执行的步骤。 */
  construction(item, rest) {
    return this.action(item, rest, "构造");
  }

  /** 一处可供读取的值，可列出读、改的做法及默认内容。 */
  look(item, rest, signature) {
    if (!signature) {
      const [name, typeClause, ...clauses] = split(rest, "，");
      signature = { name, type: this.clause(typeClause, "按"), clauses };
    }
    const { name, type, clauses, value } = signature;
    const { annotations, modifiersUsed, designed, contents } = this.qualities(clauses);
    if (annotations.length) this.fail(item, "注记应写在读法这一段");
    const children = [this.expression(type), this.expression(name)];
    let shapeTail = [];
    if (item.ending === "。") {
      this.require(item, contents, "。", value ? 0 : 1);
      const result = value ?? this.expression(this.clause(contents[0], "就得到"));
      children.push(this.form(item, "单式正文", [result], ["=>", null]));
      shapeTail = [";"];
    } else {
      const accessors = this.readAccessors(item);
      children.push(this.form(item, "访问器", accessors, ["{", ...slots(accessors.length), "}"]));
      if (contents.length) {
        this.require(item, contents, "：", 1);
        const value = this.expression(this.clause(contents[0], "先放"));
        children.push(this.form(item, "初值", [value], ["=", null]));
        shapeTail = [";"];
      }
    }
    const declared = this.form(item, "属性", children, [...modifiersUsed, ...slots(children.length), ...shapeTail]);
    return designed ? this.term(item, "设计器仅运行", declared) : declared;
  }

  /** 依次读取一处值如何取出和改写。 */
  readAccessors(parent) {
    const accessors = [];
    const column = this.indent(parent);
    for (let item = this.sentences[this.cursor]; item && this.indent(item) > column; item = this.sentences[this.cursor]) {
      this.cursor++;
      if (["取来就读", "读取保存的值"].includes(item.text) && item.ending === "。") {
        accessors.push(this.form(item, "读取属性", [], ["get", ";"]));
      } else if (["也照样写入", "只有自己能改", "写入时更新保存的值", "仅本类型可以写入"].includes(item.text) && item.ending === "。") {
        const access = ["只有自己能改", "仅本类型可以写入"].includes(item.text) ? ["private"] : [];
        accessors.push(this.form(item, "写入属性", [], [...access, "set", ";"]));
      } else if (["读的时候", "写的时候", "读取时按以下步骤处理", "写入时按以下步骤处理"].includes(item.text)) {
        const getter = ["读的时候", "读取时按以下步骤处理"].includes(item.text);
        accessors.push(this.form(item, getter ? "读取属性" : "写入属性", [this.paragraph(item)], [getter ? "get" : "set", null]));
      } else {
        this.accessorRule(item, accessors);
      }
    }
    return accessors;
  }

  /** 读取带平台注记的直接取值方式。 */
  accessorRule(item, accessors) {
    const [result, annotation, ...extra] = split(item, "，");
    this.require(item, extra, "。");
    const expression = this.expression(this.clause(result, "一读就得到"));
    const agreement = this.expression(this.clause(annotationClause(annotation), "遵照"));
    const body = this.form(result, "单式正文", [expression], ["=>", null]);
    accessors.push(this.form(item, "读取属性", [agreement, body], [null, "get", null, ";"]));
  }

  /** 行内只做一个动作，冒号后按接下来的段落执行。 */
  consequence(item, part) {
    if (part.text === "") return this.paragraph(item);
    if ([next, "只执行下一步", "继续判断", "才运行这段循环", articleReturnNotice].includes(part.text)) return this.paragraph(item, next);
    return this.read({ ...part, indent: this.indent(item), ending: item.ending });
  }

  /** 对照一个条件选择执行路径，并接上同列的否则段。 */
  condition(item, rest) {
    const [when, legacyThen] = partition(rest, "，就");
    const [test, steps] = legacyThen ? [when, legacyThen] : partition(rest, "，按以下步骤处理");
    const singular = ["，只做下一步", "，才运行这段循环"].find(word => test.text.endsWith(word));
    const singleStep = !steps && singular;
    const then = singleStep ? { ...test, text: next } : steps;
    if (!then) this.fail(item, "条件后应说接下来就做什么");
    const condition = singleStep ? tail(test, singular) : test;
    if (condition.text.startsWith("未取得") && condition.text.endsWith("的读数"))
      return this.missingReading(item, tail(after(condition, "未取得"), "的读数"), then);
    return this.conditionBranches(item, this.expression(condition), then);
  }

  /** 失败分支先处置缺失的读数，成功路径再为确实取得的读数取名。 */
  missingReading(item, source, then) {
    const value = this.expression(source);
    const absent = this.consequence(item, then);
    const notice = this.sentences[this.cursor++];
    if (!notice || this.indent(notice) !== this.indent(item) || notice.ending !== "。" ||
        !notice.text.startsWith("取得读数时，按"))
      this.fail(notice ?? item, "请为成功取得的读数取一个名字");
    const [type, name] = partition(after(notice, "取得读数时，按"), "记作");
    if (!name) this.fail(notice, "应当交代读数的类型和名称");
    const named = this.term(name, "捕获变量", this.expression(name));
    const typed = this.term(type, "类型模式", this.expression(type), named);
    const missing = this.term(item, "反向模式", typed);
    return this.term(item, "核验", this.term(source, "匹配模式", value, missing), absent);
  }

  /** 先核对更新前提，再加一。只有更新后的计数达标才进入正文。 */
  incrementCondition(item) {
    const [guard, target] = partition(after(item, "只有"), "时，才将");
    const next = this.sentences[this.cursor++];
    if (!next || this.indent(next) !== this.indent(item) || !next.text.startsWith("加一后恰好达到")) {
      this.fail(next ?? item, "加一之后应说清达到哪个值才继续");
    }
    const [threshold, body] = partition(after(next, "加一后恰好达到"), "时，就");
    if (!body) this.fail(next, "达到指定值时应交代接下来的动作");
    const prerequisite = this.expression(guard);
    requireNarrativeWrite(this.policy, this.point(target.start));
    const increment = this.term(target, "递增后取", this.expression(tail(target, "加一")), ...armor);
    const comparison = this.term(threshold, "等同于", increment, this.expression(threshold));
    const condition = this.term(item, "同时成立", prerequisite, comparison);
    return this.conditionBranches(next, condition, body);
  }

  /** 读取条件成立时的动作，以及同一层级的可选分支。 */
  conditionBranches(item, condition, then) {
    const children = [condition, this.consequence(item, then)];
    const other = this.sentences[this.cursor];
    if (other?.text.startsWith("否则") && this.indent(other) === this.indent(item)) {
      this.cursor++;
      const lead = other.text.startsWith("否则就") ? "否则就" : other.text.startsWith("否则，") ? "否则，" : "否则";
      children.push(this.term(other, "异议", this.consequence(other, after(other, lead))));
    }
    return this.term(item, "核验", ...children);
  }

  /** 每轮开始前先确认是否继续。 */
  repeatWhile(item, rest) {
    const [legacyCondition, legacyThen] = partition(rest, "，就接着");
    const [when, then] = legacyThen ? [legacyCondition, legacyThen] : partition(rest, "，重复以下步骤");
    if (!then) this.fail(item, "请写明每轮什么条件下接着做");
    const condition = this.expression(when);
    const body = this.controlled("循环", () => this.consequence(item, then));
    return this.term(item, "复验循环", condition, body);
  }

  /** 记录计数起点、继续条件和每轮收尾动作。 */
  repeatFrom(item, rest) {
    const [names, type, when, step, road, ...extra] = split(rest, "，");
    this.require(item, extra, "：");
    const bindings = this.bindings(item, names, this.clause(type, "按"));
    const condition = this.expression(this.clause(when, "只要"));
    const update = this.expression(this.clause(step, "每轮末尾"));
    if (!["接着这样做", next].includes(road?.text)) this.fail(road, "要说清接着怎么做");
    const body = this.controlled("循环", () => this.paragraph(item, road.text));
    return this.form(item, "计数循环", [bindings, condition, update, body], ["for", "(", null, ";", null, ";", null, ")", null]);
  }

  /** 依次说明索引初值、每轮继续条件和推进方法。 */
  countedSteps(item, rest) {
    const parts = split(rest, "，");
    const [declaration, initial, when, step] = parts;
    if (!parts[4]) this.fail(rest, "应写明每轮执行的步骤");
    const road = fragment(rest.text.slice(parts[4].start - rest.start), parts[4].start);
    const [type, name] = partition(declaration, "记录");
    if (!name) this.fail(declaration, "循环应为计数位置给出名称");
    if (!initial?.text.endsWith("开始")) this.fail(initial, "循环应写出从哪个值开始");
    const bindings = this.bindings(item, name, type, tail(this.clause(initial, "从"), "开始"));
    const condition = this.expression(this.clause(when, "只要"));
    const update = this.expression(this.clause(step, "每轮结束时"));
    const body = this.controlled("循环", () => this.countedBody(item, road));
    return this.form(item, "计数循环", [bindings, condition, update, body], ["for", "(", null, ";", null, ";", null, ")", null]);
  }

  /** 从紧随计数规则的动作或缩进正文读取循环体。 */
  countedBody(item, road) {
    if (road.text.startsWith("每轮就")) return this.consequence(item, after(road, "每轮就"));
    if (["每轮只做下一步", "每轮运行下面的子循环"].includes(road.text)) return this.paragraph(item, next);
    if (road.text === "重复以下步骤") return this.paragraph(item);
    this.fail(road, "应写明每轮执行的步骤");
  }

  /** 逐项处理给出的集合，并为当前项登记名字。 */
  repeatEach(item, rest, tuple = false, parts) {
    if (!parts) {
      const [source, name, typeClause, road, ...extra] = split(rest, "，");
      this.require(item, extra, "：");
      if (!["接着这样做", next].includes(road?.text)) this.fail(road, "要说清这一项接着怎么做");
      parts = { source, names: this.clause(name, tuple ? "依次分给" : "这一项叫"), type: this.clause(typeClause, "按"), road: road.text };
    }
    const { names, road, action } = parts;
    const value = this.expression(parts.source);
    const type = this.expression(parts.type.text === "字符" ? { ...parts.type, text: "字符类型" } : parts.type);
    const body = this.controlled("循环", () => action ? this.consequence(item, action) : this.paragraph(item, road));
    if (!tuple) {
      return this.form(item, "逐项检查", [type, this.expression(names), value, body],
        ["foreach", "(", null, null, "in", null, ")", null]);
    }
    const captures = split(names, "、").map(name => this.form(name, "捕获变量", [this.expression(name)]));
    const unpack = this.form(names, "解构绑定", captures, ["(", ...commaList(captures.length), ")"]);
    const binding = this.form(names, "就地登记", [type, unpack]);
    return this.form(item, "逐项解构", [binding, value, body], ["foreach", "(", null, "in", null, ")", null]);
  }

  /** 逐个读取一个集合，并把当前值或它的分量交给正文。 */
  visitItems(item, rest) {
    const [source, binding, road, ...extra] = split(rest, "，");
    const unpacking = binding?.text.startsWith("将各分量依次赋给");
    const inferred = !unpacking && binding?.text.startsWith("把每项记作");
    let type = fragment("var", binding?.start ?? item.start);
    let names;
    if (unpacking) names = after(binding, "将各分量依次赋给");
    else if (inferred) names = after(binding, "把每项记作");
    else [type, names] = partition(this.clause(binding, "把每项按"), "类型记作");
    if (!names) this.fail(binding, "应写出当前项在步骤中使用的名字");
    if (road?.text.startsWith("对每项都")) {
      const wholeRoad = fragment(rest.text.slice(road.start - rest.start), road.start);
      return this.repeatEach(item, rest, unpacking, { source, names, type, action: after(wholeRoad, "对每项都") });
    }
    this.require(item, extra, "：");
    if (!["每项只执行下一步", "每项执行以下步骤"].includes(road?.text)) this.fail(road, "应写明怎样处理每一项");
    return this.repeatEach(item, rest, unpacking, { source, names, type, road: road.text === "每项只执行下一步" ? next : "" });
  }

  /** 将当前项的各个分量分给一组具名位置。 */
  repeatTuple(item, rest) {
    return this.repeatEach(item, rest, true);
  }

  /** 完成一轮后再检查同列的继续条件。 */
  repeatAfter(item, rest) {
    const inline = item.text.startsWith("先执行一次") || item.text.startsWith("先做一轮");
    if (!inline && rest.text && rest.text !== next) this.fail(rest, "先说这一轮怎样做");
    const body = this.controlled("循环", () => inline
      ? this.consequence(item, rest.text.startsWith("，") ? after(rest, "，") : rest)
      : this.paragraph(item, rest.text));
    const condition = this.sentences[this.cursor++];
    if (!condition || condition.ending !== "。" || this.indent(condition) !== this.indent(item))
      this.fail(condition, "这一轮做完后应写明什么时候重来");
    const closed = condition.text.startsWith("只要") && condition.text.endsWith("，就再执行一轮");
    const value = this.expression(closed ? tail(after(condition, "只要"), "，就再执行一轮") : this.clause(condition, "还要重来就看"));
    return this.form(item, "先执行后核验", [body, value], ["do", null, "while", "(", null, ")", ";"]);
  }

  /** 按一个值决定走哪条路，一条路可以把几个来由合在一起。 */
  routes(item, rest) {
    this.require(item, [], "：");
    if (!rest.text.endsWith("来决定怎么走")) this.fail(rest, "请写出决定走法的值");
    const subject = this.expression(tail(rest, "来决定怎么走"));
    const branches = [];
    const column = this.indent(item);
    for (let branch = this.sentences[this.cursor]; branch && this.indent(branch) > column; branch = this.sentences[this.cursor]) {
      this.cursor++;
      const labels = this.routeLabels(branch);
      const body = this.controlled("分支", () => this.paragraph(branch)).slice(1);
      branches.push(this.form(branch, "分支正文", [...labels, ...body]));
    }
    return this.form(item, "分支核验", [subject, ...branches], ["switch", "(", null, ")", "{", ...slots(branches.length), "}"]);
  }

  /** 一条分支可以接受列出的任何一个值，也可以由组合条件选中。 */
  routeLabels(branch) {
    if (branch.text.startsWith(patternOpening)) return [this.routeLabel(wording("合乎", branch))];
    if (branch.text.startsWith("值恰为") && branch.text.endsWith("时"))
      return [this.routeLabel(wording("合乎", tail(after(branch, "值"), "时")))];
    if (branch.text.startsWith("值为") && branch.text.endsWith("时")) {
      const values = split(tail(after(branch, "值为"), "时"), "、");
      return values.map(value => this.routeLabel(wording("遇到", value)));
    }
    if (branch.text.startsWith("值符合") && branch.text.endsWith("时"))
      return [this.routeLabel(wording("合乎", tail(after(branch, "值符合"), "时")))];
    if (branch.text.startsWith("值在") && branch.text.endsWith("时"))
      return [this.routeLabel(wording("合乎", tail(after(branch, "值"), "时")))];
    if (branch.text.startsWith("值不超过") && branch.text.endsWith("时"))
      return [this.routeLabel(wording("合乎上限含", tail(after(branch, "值不超过"), "时")))];
    if (branch.text === "其他值按以下方式处理") return [this.routeLabel({ ...branch, text: "其他情形" })];
    return split(branch, "、").map(value => this.routeLabel(value));
  }

  /** 根据当前判定值选择下文列出的一个分支。 */
  chooseRoute(item, rest) {
    const suffix = "选择以下分支";
    if (!rest.text.endsWith(suffix)) return this.execute(item, item, []);
    return this.routes(item, wording("", tail(rest, suffix), "来决定怎么走"));
  }

  /** 将一路出现的值、匹配样式或兜底条件登记为路径入口。 */
  routeLabel(part) {
    const [value, guard] = partition(part, "，还要");
    if (value.text === "其他情形") {
      if (guard) this.fail(guard, "其他情形不接受附带条件");
      return this.form(part, "缺省分支", [], ["default", ":"]);
    }
    const pattern = value.text.startsWith("合乎");
    const subject = this.expression(this.clause(value, pattern ? "合乎" : "遇到"));
    const children = [subject];
    if (guard) children.push(this.form(guard, "附带条件", [this.expression(guard)], ["when", null]));
    return this.form(part, pattern ? "分支模式" : "分支值", children, ["case", ...slots(children.length), ":"]);
  }

  /** 按源文解释一段尝试及其异常处理或收尾动作。 */
  attempt(item, rest) {
    if (rest.text) this.fail(rest, "尝试的做法写在下一段");
    const steps = this.paragraph(item);
    const handler = this.sentences[this.cursor++];
    if (!handler || this.indent(handler) !== this.indent(item))
      this.fail(handler, "尝试之后要交代如何收尾");
    if (handler.text === "无论怎样都这样收尾") {
      const finish = this.form(handler, "统一善后", [this.paragraph(handler)], ["finally", null]);
      return this.form(item, "备份与恢复演练", [steps, finish], ["try", null, null]);
    }
    const [kind, name, ...extra] = split(handler, "，");
    this.require(handler, extra, "：");
    const implicitType = kind.text === "若抛出异常";
    const exceptionType = implicitType ? { ...kind, text: "异常类型" } : this.clause(kind, "若碰到");
    const type = this.expression(exceptionType);
    const captured = this.expression(this.clause(name, implicitType ? "记作" : "把它叫作"));
    const entry = this.form(handler, "捕获型别", [type, captured], ["(", null, null, ")"]);
    const recover = this.form(handler, "发现异常立即回滚并统一归档", [entry, this.paragraph(handler)], ["catch", null, null]);
    return this.form(item, "备份与恢复演练", [steps, recover], ["try", null, null]);
  }

  /** 引用需要独立局部作用域的一段。 */
  scoped(item, rest) {
    if (rest.text) this.fail(rest, "自己的步骤写在下一段");
    return this.paragraph(item);
  }
}

const narrativeActions = new Map([
  ["本篇沿用", "imports"], ["这里沿用", "imports"], ["本篇的定义归入", "together"], ["与", "together"], ["说到", "component"],
  ["留着", "stored"], ["先记下", "remember"], ["定下", "rememberFixed"], ["借用", "borrow"],
  ["做法叫", "action"], ["这里的做法叫", "localAction"], ["造好", "construction"],
  ["看", "look"],
  ["若设置了", "callOptionalHandler"], ["若", "condition"], ["如果", "condition"], ["只要", "repeatWhile"], ["循环用", "countedSteps"], ["从", "repeatFrom"],
  ["逐项处理", "visitItems"], ["逐项看", "repeatEach"], ["逐项拆开", "repeatTuple"], ["先走一轮", "repeatAfter"],
  ["先执行一次", "repeatAfter"], ["先执行一轮", "repeatAfter"],
  ["先做一轮", "repeatAfter"],
  ["根据", "chooseRoute"], ["按", "routes"], ["试着这样做", "attempt"], ["另起一段来做", "scoped"],
  ["订阅", "eventSubscription"], ["取消订阅", "eventSubscription"],
  ["将返回的各项依次记为", "recordTupleResults"],
]);

const titledActions = new Map([
  ["，这一做法叫", "action"], ["，这里的做法叫", "localAction"], ["，部件叫", "component"], ["，这样造好", "construction"],
]);

const plainActions = new Map([
  ["有", "enumMember"],
  ["交出引用，指向", "returnReference"],
  ["交出", "returnValue"], ["返回调用处", "returnVoid"], ["做到这里就回来", "returnVoid"], ["到这里就结束", "returnVoid"], ["报出", "throwValue"],
  ["把这件异常往上传", "throwAgain"], ["跳过本轮，继续下一轮", "skipIteration"], ["这一轮到此为止", "continueLoop"],
  ["结束当前分支", "endBranch"], ["退出循环", "endLoop"], ["到这里就转出去", "breakLoop"],
]);

/** 读取由正常构建入口传进来的完整篇章。 */
export function parseNarrative(text, locate, observeExpression) {
  return new NarrativeReader(text, locate, 1, 1, undefined, observeExpression).module();
}
