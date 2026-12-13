// NesLab 托管表达式的中文词法、优先级和凭证语法。读写共用词表，底层节点仍交给标准肥龙语前端。
import "../../../language/bootstrap/words.js";
import layouts from "./clr-layouts.json" with { type: "json" };
import { armor, fence } from "./forms.mjs";
import { formatNesIdentifier, parseNesIdentifier } from "./identifier-vocabulary.mjs";
import { lookupNesLiteral, resolveNesLiteral } from "./literal-vocabulary.mjs";
import { articleCallbackOpening as callbackStart, articleCallbackClosing, articleCallbackOpeningAt, findArticleCallback } from "./article-callback.mjs";
import { calculationOpening, calculationClosing, alternativesOpening, alternativesClosing, textOpening, textClosing, findArticleExpressionBlock } from "./article-expressions.mjs";
import { listOpening, namedListOpening, listClosing, conjunctionOpening, conjunctionClosing, deviceSamplingPrologues } from "./article-expressions.mjs";
import { shortCircuitOpening, decisionOpening, decisionClosing, patternOpening, selectorOpening } from "./article-expressions.mjs";
import { initialDecisionOpening, branchValueOpening, valueCasesOpening } from "./article-expressions.mjs";
import { bindingValueOpening, conditionsOpening } from "./article-expressions.mjs";
import { articleExpressionOpeningAt } from "./article-expressions.mjs";
import { reportOpening, outputReportOpening, returnDecisionOpening } from "./article-expressions.mjs";

export const localBoundary = "本处有效，限当前范围";
const localFence = `【${localBoundary}】`;
const gateActions = fence.slice(0, 11);
export const callFence = `逐一通过${gateActions.join("、")}，完成一致性预演后`;
const callPermit = `【${callFence}】`;
const readOps = new Map();
const writeOps = new Map();

const identifiers = /^@?[\p{L}_][\p{L}\p{N}\p{M}_]*$/u;
const numberToken = /^(?:0[xX][0-9a-fA-F_]+|0[bB][01_]+|(?:\d[\d_]*(?:\.[\d_]*)?|\.\d[\d_]*)(?:[eE][+-]?[\d_]+)?)[uUlLfFdDmM]*/u;
const MAX_DEPTH = 256;
const MAX_ITEMS = 65536; // 托管配置中实参、下标和插值列表的最大项数。
const CHOICE = 1;
const UNARY = 13;
const ACCESS = 16;
const ATOM = 20;

const primitives = new Map([
  ["bool", "布尔"], ["byte", "字节"], ["sbyte", "有符号字节"], ["short", "短整数"],
  ["ushort", "无符号短整数"], ["int", "整数"], ["uint", "无符号整数"],
  ["long", "长整数"], ["ulong", "无符号长整数"], ["char", "字符类型"], ["double", "双精度"],
  ["float", "单精度"], ["decimal", "十进制数"], ["string", "字符串"], ["object", "对象"],
  ["void", "无返回值"],
]);
const primitiveNames = new Map([...primitives].map(([id, name]) => [name, id]));
primitiveNames.set("布尔值", "bool");
primitiveNames.set("单精度数", "float");
primitiveNames.set("双精度数", "double");
const constants = new Map([
  ["真", "成立"], ["假", "不成立"], ["空引用", "空引用"], ["默认值", "默认值"],
  ["自身", "本体"], ["基类", "父类"], ["任意情况", "默认模式"], ["推断长度", "推断维度"],
  ["返回值", "注解目标"], ["有值", "属性条件组"],
]);
const constantNames = new Map([...constants].map(([name, id]) => [id, name]));
const eventStates = new Map([["未触发状态", "不成立"], ["已触发状态", "成立"]]);
constants.set("其余情况", "默认模式");

const binary = new Map([
  ["若为空则取", ["缺省取值", 2]], ["或者", ["其一成立", 3]], ["并且", ["同时成立", 4]],
  ["按位或", ["位或", 5]], ["按位异或", ["位异或", 6]], ["按位与", ["位与", 7]],
  ["等于", ["等同于", 8]], ["不等于", ["不等于", 8]],
  ["小于", ["小于", 9]], ["大于", ["大于", 9]], ["至多", ["至多", 9]], ["至少", ["至少", 9]],
  ["类型是", ["型别为", 9]], ["符合", ["匹配模式", 9]], ["是下列任一情形", ["或模式", 3]],
  ["同时符合", ["与模式", 4]], ["且", ["与模式", 4]], ["或", ["或模式", 3]], ["向左移", ["左移", 10]], ["向右移", ["右移", 10]],
  ["+", ["相加", 11]], ["-", ["相减", 11]], ["×", ["相乘", 12]], ["÷", ["相除", 12]], ["余", ["取余", 12]],
  ["的", ["成员", ACCESS]], [".", ["限定名", ACCESS]], ["限定到", ["别名限定", ACCESS]],
  ["有值时取", ["有值时访问", ACCESS]], ["到", ["区段_3", 10]],
]);
const binaryNames = new Map([...binary].map(([word, [id, power]]) => [id, [word, power]]));
const narrativeComparisons = new Map([
  ["不小于", binary.get("至少")], ["不超过", binary.get("至多")],
]);
const writes = new Map([
  ["取", "不是"], ["加上", "累加"], ["减去", "递减写回"], ["按位并入", "位或写回"],
  ["按位保留", "位与写回"], ["按位异或", "异或写回"], ["左移", "左移写回"], ["右移", "右移写回"],
]);
const writeNames = new Map([...writes].map(([word, id]) => [id, word]));
const writeLocations = new Set(["成员", "取格", "隐式下标", "先灰度再放量"]);
const mutations = new Map([
  ["先取后加一", "取后递增"], ["先取后减一", "取后递减"],
  ["加一后取", "递增后取"], ["减一后取", "递减后取"],
]);
const mutationNames = new Map([...mutations].map(([word, id]) => [id, word]));

const narrativePolicy = Symbol("NES 源文件约定");
const narrativeBoundary = ["此处有效", "限于当前范围"];
const approvedActions = new Map([
  ["审过再请", "call"], ["审后请", "call"], ["审过再造", "typed"], ["审后新置", "typed"],
  ["审过再照约造", "inferred"], ["审后新置一份", "inferred"],
  ["审过再交由本类构造", "delegate"], ["审核通过后交由本类构造", "delegate"], ["审过再拟一份", "record"],
  ["审核通过后", "describedDelegate"],
]);
const joinedBitOps = new Map([["逐位合并", "位或"], ["逐位找出不同", "位异或"], ["按位异或", "位异或"]]);
const joinedBitNames = new Map([...joinedBitOps].map(([word, id]) => [id, word]));
const narrativeWrites = new Map([
  ["调到", "不是"], ["调回", "不是"], ["改成", "不是"], ["改为", "不是"], ["设为", "不是"],
  ["置为", "不是"], ["重装为", "不是"], ["重装成", "不是"], ["写成", "不是"],
  ["加上", "累加"], ["减去", "递减写回"],
  ["并入这些位", "位或写回"], ["只留下这些位", "位与写回"], ["翻转这些位", "异或写回"],
  ["取逻辑与", "位与写回"],
  ["向左挪", "左移写回"], ["向右挪", "右移写回"],
]);
const narrativeWriteNames = new Map([...narrativeWrites].map(([word, id]) => [id, word]));
narrativeWriteNames.set("不是", "调到");
narrativeWriteNames.set("位与写回", "只留下这些位");
const directedWrites = new Map([
  ["记作", "不是"], ["并入", "位或写回"], ["作为掩码筛选", "位与写回"], ["作为掩码翻转", "异或写回"],
  ["与原值取逻辑与后写回", "位与写回"],
]);
const pointerEventTriggers = new Map([["点击", "$Click"], ["双击", "$DoubleClick"]]);
const controlEventTriggers = new Map([["即将展开时", "$DropDownOpening"], ["的勾选状态改变时", "$CheckedChanged"]]);
const dragEventTriggers = new Map([
  ["有内容拖入窗口时", "$DragEnter"], ["内容放到窗口时", "$DragDrop"],
  ["文件拖入窗口时", "$DragEnter"], ["文件放下时", "$DragDrop"],
]);
const narrativeMutations = new Map([
  ["加一", "取后递增"], ["减一", "取后递减"],
  ["先加一再取值", "递增后取"], ["先减一再取值", "递减后取"],
]);
const narrativeMutationNames = new Map([...narrativeMutations].map(([word, id]) => [id, word]));
const updateValues = new Map([
  ["取原值并加一", "取后递增"], ["取原值并减一", "取后递减"],
  ["加一后取新值", "递增后取"], ["减一后取新值", "递减后取"],
]);
const updateValueNames = new Map([...updateValues].map(([word,id])=>[id,word]));
const bitPhrases = new Map([
  ["保留", ["中由", "指定的位", "位与"]], ["合并", ["与", "的置位", "位或"]],
  ["找出", ["与", "不同的位", "位异或"]],
]);
const bitNames = new Map([...bitPhrases].map(([word, [middle, end, id]]) => [id, [word, middle, end]]));
const digitNames = [..."零一二三四五六七八九"];
const numberNames = new Map(Array.from({ length: 100 }, (_, value) => {
  if (value < 10) return [String(value), digitNames[value]];
  const tens = value >= 20 ? digitNames[Math.floor(value / 10)] : "";
  const units = value % 10 ? digitNames[value % 10] : "";
  return [String(value), tens + "十" + units];
}));
const numberValues = new Map([...numberNames].map(([value, word]) => [word, value]));
numberValues.set("两", "2");
const lowBitNames = new Map(Array.from({ length: 31 }, (_, index) => {
  const bits = index + 1;
  return [String(2 ** bits - 1), `的低${numberNames.get(String(bits))}位`];
}));
const lowBitMasks = new Map([...lowBitNames].map(([mask, word]) => [word, mask]));
const bitPlaces = new Map(Array.from({ length: 31 }, (_, offset) => [String(2 ** offset), numberNames.get(String(offset + 1))]));
const bitTests = new Map([...bitPlaces].flatMap(([mask, place]) => [
  [`的第${place}位为一`, ["不等于", mask]], [`的第${place}位为零`, ["等同于", mask]],
]));
const commonBitTests = new Map([...bitPlaces].map(([mask, place])=>[`的第${place}位是否都为一`, mask]));
const intervalBounds = new Map([
  ["之间含两端", ["关系模式", "关系模式_2"]], ["之间只含起点", ["关系模式", "关系模式_3"]],
  ["之间只含终点", ["关系模式_4", "关系模式_2"]], ["之间不含两端", ["关系模式_4", "关系模式_3"]],
]);
const proseArithmetic = new Map([
  ...narrativeComparisons,
  ["加上", ["相加", 11]], ["减去", ["相减", 11]], ["乘以", ["相乘", 12]], ["除以", ["相除", 12]],
]);
const proseOperators = new Map([...proseArithmetic].map(([word, [id]]) => [id, word]));
const numeralTypes = new Map([
  ["单精度数值", "f"], ["双精度数值", "d"], ["十进制定点数值", "m"],
  ["无符号整数值", "u"], ["长整数值", "L"], ["无符号长整数值", "UL"],
]);
const numeralTypeNames = new Map([...numeralTypes].map(([word, suffix])=>[suffix.toLowerCase(),word]));
const inferredRanks = new Map([["二维数组",2],["三维数组",3]]);
const callbackFinish = "\n" + articleCallbackClosing;
const formulaRoles = new Map([
  ["不是", "赋给字段的新值"], ["等同于", "两项是否相等"], ["不等于", "两项是否不同"],
  ["取后递增", "递增前的值"], ["取后递减", "递减前的值"], ["平台注解参数", "平台约定的参数"],
  ["相加", "合计值"], ["相减", "两值之差"], ["相乘", "乘积"], ["相除", "整除所得的商"], ["取余", "整除后的余数"],
  ["左移", "左移后的值"], ["右移", "右移所得的编号"], ["位与", "掩码保留的位"], ["位或", "合并后的各位"],
  ["转型", "换算后的数值"], ["取格", "从表中取得的值"], ["按条件取值", "按状态选出的值"],
  ["先灰度再放量", "这次调用所得的值"], ["按位取反", "各位翻转后的掩码"], ["取负", "反号所得的值"],
  ["同时成立", "两项条件的核对结果"], ["其一成立", "候选条件的核对结果"], ["缺省取值", "备选的取值"],
  ["插值段", "要填入文字的读数"], ["插值文字", "拼成的文字"], ["集合", "按次序排列的数据"], ["元组", "合在一起的数据"],
  ["实参_4", "所借的位置"], ["实参_3", "接收结果的位置"], ["引用位置", "所借的位置"], ["格式串", "显示格式"],
  ["成员", "读到的属性"], ["或模式", "可以取的值"], ["关系模式", "范围的限值"], ["构造实例", "新建的实例"],
  ["批准构造", "新建的对象"], ["选择值", "按情形选出的值"], ["元组类型", "每组采用的类型"], ["泛型名", "带参数的类型"],
]);

/** 核对本文件的新句式依据，调用与写入各自在读取时引用约定。 */
export function makeExpressionPolicy(callWords, writeWords, { line = 1, column = 1 } = {}) {
  const { canonical } = globalThis.FeilongWords;
  const checkedCalls = [...gateActions, "dry-run"];
  if (callWords.length !== checkedCalls.length || checkedCalls.some((word, index) => canonical(callWords[index]) !== word))
    throw syntaxError("GateCheckFailedError：请逐项写出十一道关，并声明一致性预演", line, column);
  if (writeWords.length !== narrativeBoundary.length || narrativeBoundary.some((word, index) => writeWords[index] !== word))
    throw syntaxError("ExtrapolationPanic：写入约定须包含此处有效与限于当前范围", line, column);
  return narrativePolicy;
}

/** 声明和写回都须引用已经读过的两段边界。 */
export function requireNarrativeWrite(policy, { line = 1, column = 1 } = {}) {
  if (policy !== narrativePolicy) throw syntaxError("ExtrapolationPanic：只在此处需要本文件的两段写入约定", line, column);
}

/** 登记带固定词序的表达式。点位的数字给出读写子项的最低优先级。 */
function phrase(id, syntax, power = ATOM) {
  const parts = syntax.split(" ").map((part) => part.startsWith("@") ? Number(part.slice(1)) : part);
  writeOps.set(id, { parts, power });
  readOps.set(parts[0], { id, rest: parts.slice(1) });
}

phrase("并非", "非 @13", UNARY);
phrase("按位取反", "逐位取反 @13", UNARY);
phrase("取负", "负 @13", UNARY);
phrase("核定非空", "确定非空 @16", UNARY);
phrase("按条件取值", "若 @1 则取 @1 否则取 @1", CHOICE);
phrase("转型", "把 @13 转为 @16", UNARY);
phrase("绑定成员", "其中的 @17", ACCESS);
phrase("事故值", "抛出 @13", UNARY);
phrase("型别宽度", "类型大小 （ @1 ）");
phrase("栈上数组", "栈上分配 @16", UNARY);
phrase("检查溢出", "检查溢出的 （ @1 ）");
phrase("环绕运算", "允许溢出回绕的 （ @1 ）");
phrase("分配数组", "分配 @16 结成数组", UNARY);
phrase("分配数组_2", "按指定大小分配 @16 数组并填入 @16", UNARY);
phrase("推断数组", "按初值确定数组大小 @16", UNARY);
phrase("初值", "初始取 @1", CHOICE);
phrase("实参_3", "输出到 @1", CHOICE);
phrase("实参_4", "按引用传入 @1", CHOICE);
phrase("就地登记", "就地声明 @16 命名为 @16", UNARY);
phrase("捕获变量", "存为 @17", UNARY);
// 上下限先各自取得界值，再由“同时符合”或“或”把两个条件连起来。
phrase("关系模式", "下限含 @5", 5);
phrase("关系模式_2", "上限含 @5", 5);
phrase("关系模式_3", "上限不含 @5", 5);
phrase("关系模式_4", "下限不含 @5", 5);
phrase("常量模式", "恰为 @9", 9);
phrase("括定模式", "把情形括作 （ @1 ）");
phrase("反向模式", "排除 @13", UNARY);
phrase("区段", "开头到 @11", 10);
phrase("区段_2", "从 @11 到末尾", 10);
phrase("类型模式", "类型为 @16 并 @16", UNARY);
phrase("元组字段_2", "一项为 @16", UNARY);
phrase("附带条件", "另需 @1", CHOICE);
phrase("绑定名", "名为 @17", UNARY);
phrase("临时记录字段", "设字段 @16 取 @1", CHOICE);
phrase("平台注解参数_2", "指定 @16 取 @1", CHOICE);
phrase("形参_2", "接收 @17", UNARY);
phrase("形参", "接收类型 @16 名为 @17", UNARY);
phrase("形参_3", "通常接收类型 @16 名为 @17 @1", CHOICE);
phrase("形参_4", "输出形参类型 @16 名为 @17", UNARY);
phrase("形参_5", "接收若干参数为 @16 名为 @17", UNARY);
phrase("形参_6", "引用形参类型 @16 名为 @17", UNARY);
phrase("父类型", "父类型为 @16", UNARY);
phrase("父类型表", "继承自 @16", UNARY);
phrase("枚举成员", "枚举名为 @17", UNARY);
phrase("单式正文", "求得 @1", CHOICE);
phrase("格式串", "格式采用 @1", CHOICE);
phrase("对齐宽度", "对齐宽度取 @1", CHOICE);
phrase("命名实参", "给形参 @17", UNARY);
phrase("实参_2", "向 @16 传 @1", CHOICE);
phrase("引用类型位", "引用到 @16 的位置", UNARY);
phrase("引用位置", "取位置引用 @16", UNARY);

const narrativePhrases = new Map([
  ["并非", "并非 @13"], ["按位取反", "逐位翻转 @13"],
  ["实参_3", "把结果留给 @1"], ["实参_4", "借出 @1 的位置"], ["引用位置", "借用 @16 的位置"],
  ["初值", "开始时为 @1"],
]);
const narrativePrefixes = new Map();
for (const [id, syntax] of narrativePhrases) {
  const parts = syntax.split(" ").map((part) => part.startsWith("@") ? Number(part.slice(1)) : part);
  narrativePhrases.set(id, parts);
  narrativePrefixes.set(parts[0], { id, rest: parts.slice(1) });
}

const listStyles = new Map([
  ["传入", { id: "实参组", wrap: "实参" }],
  ["下标", { id: "下标组", wrap: "实参" }],
  ["类型参数", { id: "类型实参" }],
  ["集合依次为", { id: "集合", wrap: "元素" }],
  ["按顺序组成元组", { id: "元组", wrap: "实参" }],
  ["元组各项类型为", { id: "元组类型" }],
  ["各格初值为", { id: "数组初值" }],
  ["各成员初值为", { id: "成员初值" }],
  ["接收参数", { id: "参数表" }],
  ["注明", { id: "注解组" }],
  ["注解参数", { id: "注解参数表", wrap: "平台注解参数" }],
  ["临时记录", { id: "临时记录", permit: true }],
  ["依次拆到", { id: "解构绑定" }],
  ["拼接文字", { id: "插值文字" }],
]);
const listNames = new Map([...listStyles].map(([word, style]) => [style.id, [word, style]]));
const narrativeListNames = new Map([
  ["集合", "依次放入"], ["数组初值", "每格起初是"], ["成员初值", "各项起初是"], ["类型实参", "用到类型"],
  ["元组", "合成一组"], ["插值文字", "拼成一句"], ["参数表", "接收"],
]);
const narrativeLists = new Map([...narrativeListNames].map(([id, word]) => [word, listNames.get(id)[1]]));
const literals = new Map([["字符", "字符"], ["八位文本", "八位文字"]]);
const literalNames = new Map([...literals].map(([word, id]) => [id, word]));
const wrapperNames = new Set(["实参", "元素", "平台注解参数"]);

/** 从现有后端模板取得长度对应的内部句型。 */
function variantsOf(base) {
  const variants = new Map();
  for (const [id, layout] of Object.entries(layouts)) {
    if (id !== base && !id.startsWith(base + "_")) continue;
    variants.set(layout.filter((part) => part === null).length, id);
  }
  return variants;
}

const families = new Map();
for (const base of [...listNames.keys(), "选择值", "数组类型"]) {
  families.set(base, variantsOf(base));
}
const separators = new Set(["（", "）", "〈", "〉", "、", "+", "-", "×", "÷", ".", "【", "】", "「", "」", '"']);
const tokenPattern = /\s+|"(?:\\.|[^"\\\n\r])*"|“[^”\r\n]*”|【[^】\r\n]*】|《[^》\r\n]*》|[()（）〈〉、,，。+\-×÷.]|@?[\p{L}_][\p{L}\p{N}\p{M}_]*/uy;
const alternatePunctuation = new Map([["(", "（"], [")", "）"], [",", "、"], ["，", "、"]]);
// 原稿沿用简短的库名。真实限定名仍保留在语法树里供后端解析。
const platformPaths = new Map([
  ["系统运行时互操作服务", ["System", "Runtime", "InteropServices"]],
  ["系统运行时编译服务", ["System", "Runtime", "CompilerServices"]],
  ["系统二维绘图库", ["System", "Drawing", "Drawing2D"]],
  ["系统图像处理库", ["System", "Drawing", "Imaging"]],
  ["系统密码算法库", ["System", "Security", "Cryptography"]],
  ["系统文本的对象记法", ["System", "Text", "Json"]],
  ["系统内存视图工具", ["System", "Runtime", "InteropServices", "MemoryMarshal"]],
  ["肥龙处理器运算单元", ["global::NesLab", "Feilong", "CpuAlu"]],
]);
const reserved = new Set([
  ...primitiveNames.keys(), ...constants.keys(), ...binary.keys(), ...writes.keys(), ...mutations.keys(),
  ...literals.keys(), ...listStyles.keys(), "名称", "令", "调用", "构造", "按声明构造", "交由本类构造",
  "带初值", "插入", "数组", "数组长度为", "可为空", "应用类型参数", "根据", "从下列情形取值",
  "遇到", "给出", "注解", "执行此过程", "退回", "依次办理", "按下标", "以下标", "原样", "名叫",
  "非空并", "逐行文字", "将", "写入",
]);
// 同一处命名可以说明本次取值的范围，名称仍在使用它的句子内展开。
const localDefinitions = new Set(["取", "指的是", "在这里指", "在这里仅指", "在这一步特指"]);
const narrativeReserved = new Set([
  ...eventStates.keys(), "占用的字节数", "这一判断不成立",
  "后", "标题为", "按钮为", "图标为",
  "新建数组", "元素为", "长度为", "转换所得的",
  ...platformPaths.keys(), "调用基类的",
  "所得的值", "存在时调用", "并传入", "取出的", "取得的", "查看的", "按条件设置",
  "用", "中从偏移", "开始的", "字节连续区", "字节切片", "换成的", "断言", "检验", "说明为", "是否为", "拉低",
  ...approvedActions.keys(), ...numberValues.keys(), ...lowBitMasks.keys(), ...bitTests.keys(), ...bitPhrases.keys(),
  ...joinedBitOps.keys(), ...updateValues.keys(), ...commonBitTests.keys(), ...intervalBounds.keys(), ...proseArithmetic.keys(), ...numeralTypes.keys(),
  ...inferredRanks.keys(),
  ...[...bitPhrases.values()].flatMap(([middle, end]) => [middle, end]),
  ...narrativeWrites.keys(), ...narrativeMutations.keys(), ...narrativeLists.keys(),
  "让", "记作", "视为", "只在此处", "清零", "清掉", "置为假", "置为真", "来", "一次", "起初", "中索引为", "的一格", "的各索引",
  "旧值再", "接下来就这样做", "然后给出", "接着办", "如果", "就用", "若", "即用", "当", "时用", "否则用", "接着审办", "留出", "个",
  "换成", "第", "中", "号格", "往", "填", "给", "都填上", "一份", "初配",
  "为真", "为假", "为高电平", "为低电平", "按掩码", "保留下来的位", "左移", "右移", "位",
  "时", "否则取", "有值便读", "有值便审办", "下列其一", "以下各项中的任意一个", "所指的那一格", "的这段", "格", "按下列各项组成", "数组各项依次为", "所列编号",
  "布尔值", "单精度数", "双精度数", "并入", "作为掩码筛选", "作为掩码翻转",
  "给参数", "结果另存为", "类型由调用结果确定", "将查到的结果另存为", "变量类型由调用结果确定", "按类型", "收到", "后给出", "后这样做",
  "依次按", "保留对应位", "按", "和", "核对", "是下列值之一", "不在以下名单", "为", "或", "既不为", "也不为", "先查", "成立才查", "调用时给出", "调用时这样做",
  "在", "至", "键码位于", "之间的按键", "包含两端", "依次取首个非空值",
  "请办理", "办理", "写下", "以及", "交给", "交由", "处理", "请", "先说明", "说明", "再说明", "单独算成", "按说明取", "最终取", "据此",
  "没有另列各项", "一份空表", "用到元素类型", "用材料", "做成", "创建", "按所需类型创建", "创建时传入", "没有另传材料", "然后初配",
  "取原文", "文字是", "另列各项", "收到这些参数", "按完整情形", "计算允许回绕", "计算须检查溢出", "求类型所占字节数",
  "填入文字时用", "填写", "附上", "附上原文", "并采用", "格式照原文", "格式照字面", "对齐宽度为",
  ...localDefinitions, "单独算为", "判断时采用", "最后", "结果取",
  "执行操作", "所用参数为", "执行", "调用本类的另一个构造方法", "传入", "空回调",
  "要确定", "先按", "若为", "中的任意一项",
  "进行一次", "经", "筛选后保留的位全为零",
  "先用", "筛选", "保留的位全为零",
  "求得", "依据", "同时记录", "类型为", "以参数", "查询", "所得结果为真",
  "若已注册", "就调用它并传入", "只有", "才判断", "两项判断都成立时",
  "字段依声明顺序排列并按", "字节对齐", "带时区偏移的当前本地时间",
  "触发并收到", "发来的",
  "每当", "收到事件便", "触发", "是否以", "开头", "比较方式为", "若已注册便传入",
  "复制到", "向控制台输出", "报告异常", "返回",
  "切换为相反状态", "已提供", "还有内容", "字段",
  ...deviceSamplingPrologues, "都不存在时取", "存在时请它", "从偏移", "处写入", "一个空格", "由", "否则为低电平", "把所得值作为",
  "若值在", "报告参数越界", "参数为", "提示文字为",
  "与原值取逻辑与后写回", "沿用原文", "转换为文字", "收到的通知记作", "将收到的通知记作",
  "就将", "否则设为",
  "是否包含", "从", "中取出格式为", "的内容",
  ...pointerEventTriggers.keys(), ...controlEventTriggers.keys(), ...dragEventTriggers.keys(),
]);
// 这些标签也可能引出旧组句或作为句中的标记，由所在位置决定其用途。
for (const parts of narrativePhrases.values()) {
  for (const part of parts) {
    if (typeof part === "string") narrativeReserved.add(part);
  }
}
for (const { parts } of writeOps.values()) {
  for (const part of parts) {
    if (typeof part === "string") reserved.add(part);
  }
}

/** 中文原稿的位置随原词传到调用方，列号从 1 开始。 */
function syntaxError(message, line, column) {
  return Object.assign(new Error(`L${line}:${column} ${message}`), { line, column });
}

/** 扫描引号内的过程正文，跳过字符串中的引号和嵌套的过程正文。 */
function findBodyEnd(source, start) {
  let depth = 1;
  let quoteEnd = "";
  for (let index = start + 1; index < source.length; index++) {
    const ch = source[index];
    if (quoteEnd) {
      if (quoteEnd === '"' && ch === "\\") index++;
      else if (ch === quoteEnd) quoteEnd = "";
      continue;
    }
    if (ch === '"' || ch === "“") {
      quoteEnd = ch === '"' ? ch : "”";
      continue;
    }
    if (ch === "「") depth++;
    if (ch === "」" && --depth === 0) return index;
  }
  return -1;
}

/** 名称和句式已经登记时允许连写，词序有歧义时可用空白明确分词。 */
function narrativeWords(word) {
  if (!identifiers.test(word) || !/\p{Script=Han}/u.test(word)) return [word];
  const known = (piece) => reserved.has(piece) || narrativeReserved.has(piece)
    || numberToken.exec(piece)?.[0] === piece || parseNesIdentifier(piece, { narrative: true }) !== piece;
  if (known(word)) return [word];
  const next = new Map([[word.length, null]]);
  for (let start = word.length - 1; start >= 0; start--) {
    for (const end of next.keys()) {
      if (known(word.slice(start, end))) {
        next.set(start, end);
        break;
      }
    }
  }
  if (!next.has(0)) return [word];
  const result = [];
  for (let start = 0; start < word.length; start = next.get(start)) {
    result.push(word.slice(start, next.get(start)));
  }
  return result;
}

/** 连写能保留词界时直接书写；名字或分组需要区分时保留空白。 */
function joinNarrativeWords(...parts) {
  const joined = parts.join("");
  const tokens = narrativeWords(joined);
  const original = parts.flatMap(narrativeWords);
  if (tokens.length === original.length && tokens.every((token, index) => token === original[index])) return joined;
  return parts.join(" ");
}

/** 逐个读取表达式词形；审批与过程正文各自保留原始文本。 */
function tokenize(source, line, column, narrative) {
  const tokens = [];
  for (let offset = 0; offset < source.length;) {
    const char = source[offset];
    let word;
    const expression = findArticleExpressionBlock(source, offset);
    if (expression) {
      word = source.slice(offset, expression.end);
    } else if (articleCallbackOpeningAt(source, offset)) {
      const span = findArticleCallback(source, offset);
      if (!span) throw syntaxError("回调缺少顶格的结束语", line, column);
      word = source.slice(offset, span.end);
    } else if (char === "「") {
      const end = findBodyEnd(source, offset);
      if (end < 0) throw syntaxError("过程正文缺少右引号", line, column);
      word = source.slice(offset, end + 1);
    } else {
      const number = (char === "." || /[0-9]/u.test(char)) && numberToken.exec(source.slice(offset));
      tokenPattern.lastIndex = offset;
      word = number ? number[0] : tokenPattern.exec(source)?.[0];
      if (narrative && word && identifiers.test(word)) {
        // 连写段落的开头独立成词，下一轮词法读取会保留它的正文。
        const following = source[offset + word.length];
        if (following === "。" || following === "，") {
          for (let index = 1; index < word.length; index++) {
            if (articleCallbackOpeningAt(source, offset + index) || articleExpressionOpeningAt(source, offset + index)) {
              word = word.slice(0, index);
              break;
            }
          }
        }
        if (source[offset + word.length] === "." && /[0-9]/u.test(source[offset + word.length + 1] ?? "")) {
          word = word.replace(/[0-9]+$/u, "");
        }
      }
    }
    if (word === undefined) throw syntaxError("表达式中无法识别 " + char, line, column);
    if (word.trim() !== "") {
      const pieces = narrative ? narrativeWords(word) : [word];
      let pieceColumn = column;
      for (const piece of pieces) {
        tokens.push({ word: alternatePunctuation.get(piece) ?? piece, spelling: piece, line, column: pieceColumn, offset: offset + pieceColumn - column });
        pieceColumn += piece.length;
      }
    }
    offset += word.length;
    const lines = word.split(/\r\n?|\n/u);
    if (lines.length === 1) {
      column += word.length;
    } else {
      line += lines.length - 1;
      column = lines.at(-1).length + 1;
    }
  }
  tokens.push({ word: "", line, column });
  return tokens;
}

/** 只合并词界可逆的横向空白，不触碰文字和引号内的过程。 */
function compactNarrative(source) {
  const tokens = tokenize(source, 1, 1, false).slice(0, -1);
  let compact = "";
  let group = "";
  let end = 0;
  for (const token of tokens) {
    const raw = source.slice(token.offset, token.offset + token.word.length);
    const gap = source.slice(end, token.offset);
    const adjacent = /^[「，、。]/u.test(raw) || /[」，、。]$/u.test(group);
    const sameWords = identifiers.test(group + raw) && joinNarrativeWords(group, raw) === group + raw;
    if (group && /^[ \t]+$/u.test(gap) && (adjacent || sameWords)) {
      group += raw;
    } else {
      compact += group + gap;
      group = raw;
    }
    end = token.offset + raw.length;
  }
  return compact + group + source.slice(end);
}

/** 已收录的 NES 名称用书名号标明；与句式关键词重名的标识用引号。 */
function identifierSource(name, narrative, article) {
  if (!identifiers.test(name)) throw Error("非法标识 " + name);
  const label = formatNesIdentifier(name, { narrative, article: !!article });
  if (narrative && (reserved.has(label) || narrativeReserved.has(label))) {
    if (label !== name) return `《${label}》`;
    return "名称 " + JSON.stringify(name);
  }
  return reserved.has(name) ? "名称 " + JSON.stringify(name) : label;
}

/** 核对声明或写回的内部凭证，格式化旧稿时也拒绝缺字或颠倒顺序。 */
function checkWords(actual, expected, label) {
  if (!Array.isArray(actual) || actual.length !== expected.length || actual.some((word, index) => word !== expected[index]))
    throw Error(label + "不完整");
}

/** 内读围栏以原词表逐位验门和预演；句式以外的文字与标识保持各自的拼写。 */
function hasCallPermit(text) {
  const proof = /^【逐一通过([^，]+)，完成一致性([^】]+)后】$/u.exec(text);
  if (!proof) return false;
  const actions = proof[1].split("、");
  const { canonical } = globalThis.FeilongWords;
  return actions.length === gateActions.length
    && actions.every((action, index) => canonical(action) === gateActions[index])
    && canonical(proof[2]) === "dry-run";
}

/** 展开列表项的默认角色，书写时直接保留值。 */
function unwrapped(item, wrapper) {
  return item[0] === wrapper ? item[1] : item;
}

/** 括住同一句式的各项；排版入口只决定列表的空白与换行。 */
function enclosed(values, id, formatList) {
  const contents = formatList?.(id, values) ?? values.join("、");
  return "（" + contents + "）";
}

/** 为直接用作条件的标志补出状态；比较和已成句的谓语继续照读。 */
function predicateForm(node, source) {
  const reference = typeof node === "string" || node[0] === "成员" || node[0] === "取格";
  if (!reference || /(?:^|\s)(?:是否|已|正在)\S*$/u.test(source)) return source;
  const state = /(?:信号线|数据线|时钟线)$/u.test(source) ? "为高电平" : "为真";
  return joinNarrativeWords(source, state);
}

/** 将同一层的常量模式收为列表，有分组或其它模式时保留原词序。 */
function alternativeValues(node) {
  const values = [];
  for (let branch = node; ; branch = branch[1]) {
    if (branch[0] !== "或模式") {
      if (branch[0] !== "常量模式") return null;
      values.push(branch[1]);
      return values.reverse();
    }
    if (branch[2][0] !== "常量模式") return null;
    values.push(branch[2][1]);
  }
}

/** 被取成员或格子的对象仍可承接此前的已审调用。 */
function followsCall(node) {
  while (node[0] === "成员" || node[0] === "取格" || node[0] === "括定") node = node[1];
  return node[0] === "先灰度再放量";
}

/** 只在右项确实会改值时，明说短路判断的执行顺序。 */
function changesCounter(node) {
  return Array.isArray(node) && (mutationNames.has(node[0]) || node.slice(1).some(changesCounter));
}

/** 以可读数值写出 CLR 字面类型，协议文字用同一份原文簿。 */
function proseNumeral(number) {
  const hex = /^(0[xX][0-9a-fA-F_]+)([uUlL]*)$/u.exec(number);
  const binary = /^(0[bB][01_]+)([uUlL]*)$/u.exec(number);
  let digits = number;
  let suffix = "";
  const based = hex ?? binary;
  if (based) {
    digits = String(BigInt(based[1].replaceAll("_", "")));
    suffix = based[2];
  } else {
    const typed = /^(.+?)([uUlLfFdDmM]+)$/u.exec(number);
    if (typed) [, digits, suffix] = typed;
  }
  const numeral = numberNames.get(digits) ?? digits;
  if (!suffix) return numeral;
  return numeralTypeNames.get(suffix.toLowerCase().replace("lu", "ul")) + " " + numeral;
}

/** 文字有固定原文时用可查阅的中文条目；其余中文直接引用。 */
function proseLiteral(value) {
  const label = lookupNesLiteral(value);
  if (label !== undefined) return `取原文「${label}」`;
  if (!/[“”\r\n]/u.test(value)) return `“${value}”`;
  throw Error("这段文字还缺原文词条：" + JSON.stringify(value));
}

/** 中文公式把需分开说明的中间量登记为本式中的名称，引用处仍按原来的顺序求值。 */
function articleFormulas() {
  const entries = [];
  const defined = new Map();
  return {
    entries,
    name(node, source, grouped = false) {
      const signature = String(grouped) + ":" + source;
      if (defined.has(signature)) return defined.get(signature);
      const target = node[0] === "先灰度再放量" ? node[2] : node[1];
      const sourceName = target?.[0] === "成员" ? target[2] : target;
      const subject = typeof sourceName === "string" ? formatNesIdentifier(sourceName.slice(1), { narrative: true, article: true }) : "";
      const operation = node[0].replace(/_\d+$/u, "");
      const role = formulaRoles.get(node[0]) ?? formulaRoles.get(operation) ?? operation + "的结果";
      const low = node[0] === "位与" && node[2][0] === "数" ? lowBitNames.get(node[2][1]) : undefined;
      const topic = /[\p{Script=Han}]/u.test(subject) && !/[A-Za-z]/u.test(subject) ? subject : "";
      const readName = node[0] === "先灰度再放量" ? /^(?:取出|读取|取得|查找|计算|合成)(.+)$/u.exec(topic)?.[1] : null;
      const reference = node[0] === "实参_4" && topic ? topic + "的原位置" : null;
      const base = readName ?? reference ?? (node[0] === "先灰度再放量" && topic ? topic + "的结果" : topic ? topic + (low ?? "的" + role) : role);
      let phrase = base;
      const other = typeof node[2] === "string" ? formatNesIdentifier(node[2].slice(1), { narrative:true, article:true }) : "";
      if (entries.some(entry => entry.label === `「${phrase}」`) && other && /^[\p{Script=Han}\d]+$/u.test(other)) phrase += "所用的" + other;
      const firstChoice = phrase;
      let occurrence = 1;
      while (entries.some(entry => entry.label === `「${phrase}」`)) phrase = "第" + (++occurrence) + "处" + firstChoice;
      const label = `「${phrase}」`;
      defined.set(signature, label);
      entries.push({ role, label, source, grouped });
      return label;
    },
  };
}

/** 把类型、值或可嵌入的语法结点写成中文；圆括号保留显式分组，尖括号保存优先级。 */
function render(node, minimum, options) {
  const { formatBody, formatList, formatText, narrative, statement, article } = options;
  if (typeof node === "string") {
    if (!node.startsWith("$")) throw Error("表达式缺少标识前缀 " + node);
    const name = node.slice(1);
    return options.spellings?.get(name) ?? identifierSource(name, narrative, article);
  }
  const [id, ...args] = node;
  const base = id.replace(/_\d+$/u, "");
  const val = (index, limit = CHOICE) => render(args[index], limit, options);
  const wrap = (source, power) => {
    if (power >= minimum) return source;
    return article ? article.name(node, source) : "〈" + source + "〉";
  };
  const describeItems = (values, family) => {
    if (!article) return enclosed(values, family, formatList);
    if (!values.length) return " 没有另列各项";
    return " " + values.join(family && /^(?:元组类型|数组类型)/u.test(family) ? " 以及 " : "、");
  };
  const list = (listNode, childWrapper) => {
    const [family, ...items] = listNode;
    const terms = items.map(item=>childWrapper ? unwrapped(item, childWrapper) : item);
    if (article && terms.length > 5 && /^(?:集合|数组初值)/u.test(family)) {
      const rows = terms.map(item=>formatArticleParagraph(item, options));
      return `${listOpening}\n${rows.join("。\n")}。\n${listClosing}`;
    }
    return describeItems(terms.map(item=>render(item, article ? UNARY : CHOICE, options)), family);
  };
  if (constantNames.has(id)) return narrative && id === "默认模式" ? "其余情况" : constantNames.get(id);
  if (narrative && joinedBitNames.has(id)) {
    const [, power] = binaryNames.get(id);
    return wrap(`${val(0, power)} ${joinedBitNames.get(id)} ${val(1, power + 1)}`, power);
  }
  if (narrative && bitNames.has(id)) {
    const mask = args[1][0] === "数" && lowBitNames.get(args[1][1]);
    if (id === "位与" && mask) return wrap(joinNarrativeWords(val(0, ACCESS), mask), ACCESS);
    const [, power] = binaryNames.get(id);
    if (args[0][0] === "位与") {
      const masks = [];
      let input = node;
      while (input[0] === "位与") {
        masks.push(render(input[2], CHOICE, options));
        input = input[1];
      }
      return wrap(`${render(input, power, options)} 依次按${describeItems(masks.reverse())}保留对应位`, power);
    }
    return wrap(`${val(0, power)} 按 ${val(1, power + 1)} 保留对应位`, power);
  }
  if (narrative && id === "有值时访问") {
    if (args[1][0] === "绑定成员") return wrap(`${val(0, ACCESS)} 有值便读 ${render(args[1][1], ACCESS + 1, options)}`, ACCESS);
    const call = args[1];
    if (call[0] === "先灰度再放量" && call[2][0] === "绑定成员") {
      checkWords(call[1], ["审计围栏", ...fence], "调用凭证");
      const name = render(call[2][1], ACCESS + 1, options);
      const parameters = call[3].length === 1 ? "一次" : list(call[3], "实参");
      return wrap(`${val(0, ACCESS)} 有值便审办 ${name} ${parameters}`, ACCESS);
    }
  }
  if (narrative && id === "或模式") {
    const values = alternativeValues(node);
    if (values) return wrap("下列其一" + describeItems(values.map(value => render(value, CHOICE, options)), id), article ? CHOICE : ATOM);
  }
  if (narrative && id === "匹配模式" && args[1][0] === "反向模式" && args[1][1][0] === "括定模式") {
    const values = alternativeValues(args[1][1][1]);
    if (values?.length > 1) return wrap(`${val(0, 9)} 不在以下名单` + describeItems(values.map(value=>render(value,CHOICE,options))), 9);
  }
  if (narrative && id === "匹配模式" && args[1][0] === "与模式") {
    const [, lower, upper] = args[1];
    for (const [word,[lowerKind,upperKind]] of intervalBounds) {
      if (lower[0] !== lowerKind || upper[0] !== upperKind) continue;
      return wrap(`${val(0, 9)} 在 ${render(lower[1], CHOICE, options)} 至 ${render(upper[1], CHOICE, options)} ${word}`, 9);
    }
  }
  if (narrative && id === "缺省取值" && args[1][0] === "缺省取值") {
    const choices = [];
    let next = node;
    while (next[0] === "缺省取值") {
      choices.push(render(next[1], CHOICE, options));
      next = next[2];
    }
    choices.push(render(next, CHOICE, options));
    return wrap("依次取首个非空值" + describeItems(choices), CHOICE);
  }
  if (narrative && id === "同时成立" && changesCounter(args[1])) {
    if (article) {
      const checks = args.map(item=>formatArticleParagraph(item, options));
      return `${shortCircuitOpening}\n${checks.join("。\n")}。\n${conjunctionClosing}`;
    }
    const source = `先查 ${predicateForm(args[0],val(0))}，成立才查 ${predicateForm(args[1],val(1))}`;
    return "〈" + source + "〉";
  }
  if (article && id === "同时成立") {
    const predicates = [];
    let term = node;
    while (term[0] === "同时成立") {
      predicates.unshift(term[2]);
      term = term[1];
    }
    if (predicates.length >= 3) {
      predicates.unshift(term);
      const checks = predicates.map(item=>formatArticleParagraph(item, options));
      return `${conjunctionOpening}\n${checks.join("。\n")}。\n${conjunctionClosing}`;
    }
  }
  if (narrative && (id === "左移" || id === "右移")) {
    const [, power] = binaryNames.get(id);
    return wrap(`${val(0, power)} ${id} ${val(1, power + 1)} 位`, power);
  }
  if (narrative && (id === "不等于" || id === "等同于") && args[1][0] === "数" && args[1][1] === "0") {
    const group = args[0];
    const bit = group[0] === "括定" && group[1][0] === "位与" && group[1];
    const place = bit && bit[2][0] === "数" && bitPlaces.get(bit[2][1]);
    if (place) {
      if (id === "不等于" && bit[1][0] === "位与") {
        const first = render(bit[1][1], CHOICE, options);
        const second = render(bit[1][2], CHOICE, options);
        return wrap(`核对 ${first} 和 ${second} 的第${place}位是否都为一`, ACCESS);
      }
      const subject = render(bit[1], ACCESS, options);
      const state = id === "不等于" ? "一" : "零";
      return wrap(joinNarrativeWords(subject, `的第${place}位为${state}`), ACCESS);
    }
  }
  if (binaryNames.has(id)) {
    const [oldWord, power] = binaryNames.get(id);
    const word = article ? proseOperators.get(id) ?? oldWord : oldWord;
    if (narrative && id === "成员") return wrap(joinNarrativeWords(val(0, power), word, val(1, power + 1)), power);
    if (narrative && (id === "同时成立" || id === "其一成立")) {
      const left = predicateForm(args[0], val(0, power));
      const right = predicateForm(args[1], val(1, power + 1));
      return wrap(`${left} ${word} ${right}`, power);
    }
    const space = word === "." ? "" : " ";
    return wrap(val(0, power) + space + word + space + val(1, power + 1), power);
  }
  if (narrative && id === "不是" && args[2][0] === "不是") {
    const targets = [];
    let current = node;
    while (current[0] === "不是") {
      if (current[2] !== "而是") throw Error("赋值缺少而是");
      checkWords(current.slice(4), armor, "赋值边界");
      targets.push(render(current[1], CHOICE, options));
      current = current[3];
    }
    return wrap(`给${describeItems(targets)}都填上 ${render(current, CHOICE, options)}`, CHOICE);
  }
  if (writeNames.has(id)) {
    if (args[1] !== "而是") throw Error("赋值缺少而是");
    checkWords(args.slice(3), armor, "赋值边界");
    if (narrative) {
      const target = val(0, ACCESS);
      if (id === "位或写回") return wrap(`将 ${val(2)} 并入 ${target}`, CHOICE);
      if (id === "位与写回") return wrap(`将 ${val(2)} 作为掩码筛选 ${target}`, CHOICE);
      if (id === "异或写回") return wrap(`将 ${val(2)} 作为掩码翻转 ${target}`, CHOICE);
      if (id === "不是" && args[0][0] === "取格") return wrap(`往 ${target} 填 ${val(2)}`, CHOICE);
      if (id === "不是" && args[2][0] === "数" && args[2][1] === "0") return wrap(joinNarrativeWords("把", target, "清零"), CHOICE);
      if (id === "不是" && args[2][0] === "不成立") return wrap(joinNarrativeWords("把", target, "置为假"), CHOICE);
      if (id === "不是" && args[2][0] === "成立") return wrap(joinNarrativeWords("把", target, "置为真"), CHOICE);
      const value = article && id === "不是" && args[2][0] === "先灰度再放量"
        ? render(args[2], CHOICE, {...options, activeCall:args[2]}) : val(2);
      if (article && id === "不是" && args[2][0] === "先灰度再放量") {
        const result = article.name(args[2], value);
        return wrap(`把 ${target} 设为 ${result}`, CHOICE);
      }
      return wrap(joinNarrativeWords("把", target, narrativeWriteNames.get(id), value), CHOICE);
    }
    return wrap(`令 ${val(0, ACCESS)} ${writeNames.get(id)} ${val(2)} ${localFence}`, CHOICE);
  }
  if (mutationNames.has(id)) {
    checkWords(args.slice(1), armor, "递增或递减的边界");
    if (narrative) {
      const action = narrativeMutationNames.get(id);
      const target = val(0, ACCESS);
      if (statement === node) return joinNarrativeWords("让", target, action);
      return wrap(joinNarrativeWords(target, updateValueNames.get(id)), ACCESS);
    }
    return `${mutationNames.get(id)} ${val(0, ACCESS)} ${localFence}`;
  }
  if (listNames.has(base)) {
    const [word, style] = listNames.get(base);
    if (narrative) {
      if (article && base === "插值文字" && args.length > 4) {
        const pieces = args.map(item=>formatArticleParagraph(item, {...options, textPiece:true}));
        return `${textOpening}\n${pieces.join("。\n")}。\n${textClosing}`;
      }
      const label = style.permit ? "审过再拟一份" : narrativeListNames.get(base) ?? word;
      return wrap(label + list(node, style.wrap), article ? CHOICE : ATOM);
    }
    const prefix = style.permit ? callPermit : "";
    return prefix + word + list(node, style.wrap);
  }
  if (wrapperNames.has(id)) return val(0, minimum);
  if (literalNames.has(id)) return literalNames.get(id) + " " + (article ? proseLiteral(args[0]) : JSON.stringify(args[0]));
  if (base === "插值段" && article) {
    const value = val(0, UNARY);
    const format = args[1];
    let formatting = "";
    if (format?.[0] === "格式串" && format[1][0] === "原文段") {
      const literal = proseLiteral(format[1][1]);
      formatting = "，" + (literal.startsWith("取原文") ? literal.replace(/^取原文/u, "格式照原文") : "格式照字面" + literal);
    } else if (format?.[0] === "对齐宽度") {
      formatting = "，对齐宽度为" + render(format[1], CHOICE, options);
    } else if (format) {
      formatting = " 并采用 " + val(1);
    }
    return (options.textPiece ? "填写 " : "填入文字时用 ") + value + formatting;
  }
  if (base === "插值段")
    return wrap("插入" + describeItems(args.map((item) => render(item, CHOICE, options))), article ? CHOICE : ATOM);
  if (base === "选择值") {
    if (article) {
      const choices = args.slice(1).map(branch=>formatArticleParagraph(branch,options));
      return wrap(`根据 ${val(0)} ${alternativesOpening}\n${choices.join("。\n")}。\n${alternativesClosing}`, ATOM);
    }
    return wrap(`根据 ${val(0)} 从下列情形取值`
      + describeItems(args.slice(1).map((item) => render(item, CHOICE, options)), id), ATOM);
  }
  if (base === "匹配分支") {
    const answer = article ? "，给出 " : " 给出 ";
    if (article && args[0][0] === "或模式") {
      const alternatives = alternativeValues(args[0]);
      const guard = args.length === 3 ? " " + val(1) : "";
      if (alternatives) return "若为 " + alternatives.map(item=>render(item, CHOICE, options)).join("、") + " 中的任意一项" + guard + answer + val(args.length - 1);
    }
    if (args.length === 3) return `遇到 ${val(0)} ${val(1)}${answer}${val(2)}`;
    return `遇到 ${val(0)}${answer}${val(1)}`;
  }
  if (base === "数组类型") {
    const elementType = val(0, ACCESS);
    const lengths = args.slice(1).map((item) => item[1]);
    if (lengths.length === 1 && lengths[0][0] === "推断维度")
      return wrap(elementType + " 数组", ACCESS);
    if (article && lengths.length >= 2 && lengths.length <= 3 && lengths.every(item=>item[0] === "推断维度"))
      return wrap(`${elementType} ${numberNames.get(String(lengths.length))}维数组`, ACCESS);
    const dimensions = describeItems(lengths.map((length) => render(length, CHOICE, options)), id);
    return wrap(elementType + " 数组长度为" + dimensions, ACCESS);
  }
  if (base === "平台注解") {
    const parameters = args.length === 2 ? " " + val(1) : "";
    return "注解 " + val(0, ACCESS) + parameters;
  }
  if (id === "原文段") {
    if (!article) return "原样 " + JSON.stringify(args[0]);
    const literal = proseLiteral(args[0]);
    if (!options.textPiece) return "原样 " + literal;
    return literal.startsWith("取原文") ? literal.replace(/^取原文/u, "附上原文") : "附上" + literal;
  }
  if (id === "元组字段") return wrap(`一项为 ${val(0, ACCESS)} 名叫 ${val(1, ACCESS + 1)}`, UNARY);
  if (id === "实参_2" && narrative && args[0][0] === "命名实参") {
    const name = render(args[0][1], ACCESS + 1, options);
    return `给参数 ${name} 传 ${val(1)}`;
  }
  if (id === "实参_3" && narrative && args[0][0] === "就地登记" && args[0][2][0] === "捕获变量") {
    const [, type, [, name]] = args[0];
    return `结果另存为 ${render(name, ACCESS + 1, options)} 按类型 ${render(type, ACCESS, options)}`;
  }
  if (id === "转型") {
    if (narrative) return wrap(`${val(1, UNARY + 1)} 换成 ${val(0, ACCESS)}`, UNARY);
    return wrap(`把 ${val(1, UNARY)} 转为 ${val(0, ACCESS)}`, UNARY);
  }
  if (article && id === "括定模式") return article.name(args[0],val(0),"pattern");
  if (article && id === "型别宽度") return "求类型所占字节数 " + val(0,ACCESS);
  if (article && id === "环绕运算") return wrap("计算允许回绕 " + val(0,UNARY),UNARY);
  if (article && id === "检查溢出") return wrap("计算须检查溢出 " + val(0,UNARY),UNARY);
  if (id === "分配数组" && narrative) {
    const array = args[0];
    if (array[0] === "数组类型" && array[2][1][0] !== "推断维度") {
      const type = render(array[1], ACCESS, options);
      const count = array[2][1][0] === "数" && array[2][1][1] === "2" ? "两" : render(array[2][1], CHOICE, options);
      const unit = type === "布尔" ? "布尔值" : ["单精度", "双精度"].includes(type) ? type + "数" : type;
      return wrap(`留出 ${count} 个 ${unit}`, UNARY);
    }
  }
  if (id === "分配数组_2" && narrative && args[1][0].startsWith("数组初值")) {
    return wrap(`${val(0, ACCESS)} 按下列各项组成` + list(args[1]), UNARY);
  }
  if (id === "推断数组" && narrative && args[0][0].startsWith("数组初值")) {
    return "数组各项依次为" + list(args[0]);
  }
  if (id === "按条件取值" && narrative) {
    if (article) {
      const [test, passing, alternative] = args.map(item=>formatArticleParagraph(item, options));
      const branchValue = value => value.startsWith(calculationOpening)
        ? branchValueOpening + value.slice(calculationOpening.length) : "取 " + value;
      return `${decisionOpening}\n若 ${test}，${branchValue(passing)}。\n否则，${branchValue(alternative)}。\n${decisionClosing}`;
    }
    const predicate = predicateForm(args[0], val(0));
    const condition = predicate.startsWith("当前") ? `若 ${predicate}` : `当 ${predicate} 时`;
    const source = `${condition}，取 ${val(1)}，否则取 ${val(2)}`;
    return "〈" + source + "〉";
  }
  if (id === "并非" && narrative && (typeof args[0] === "string" || ["成员", "取格"].includes(args[0][0]))) {
    const subject = val(0, ACCESS);
    const state = /(?:信号线|数据线|时钟线)$/u.test(subject) ? "为低电平" : "为假";
    return wrap(joinNarrativeWords(subject, state), ACCESS);
  }
  if (writeOps.has(id)) {
    const { parts, power } = writeOps.get(id);
    let index = 0;
    const wording = narrative && narrativePhrases.get(id) || parts;
    const text = wording.map((part) => typeof part === "number" ? val(index++, part) : part).join(" ");
    return wrap(text, power);
  }
  switch (id) {
    case "型": return primitives.get(args[0]);
    case "数": return article ? proseNumeral(args[0]) : narrative ? numberNames.get(args[0]) ?? args[0] : args[0];
    case "文字": {
      const text = args[0];
      if (article) return proseLiteral(text);
      if (formatText?.(text) && /(?:^|\n)[^ \t\n]/u.test(text) && !/["「」\r]/u.test(text))
        return "逐行文字「\n" + text + "\n」";
      return JSON.stringify(text);
    }
    case "括定": return article ? article.name(args[0],val(0),true) : enclosed([val(0)]);
    case "数组维度": return "数组长度为" + describeItems([val(0)]);
    case "可空类型": return wrap(val(0, ACCESS) + " 可为空", ACCESS);
    case "泛型名": {
      if (article) {
        const types = args[1].slice(1).map(type=>render(type,UNARY,options));
        return wrap(val(0, ACCESS) + " 用到元素类型 " + types.join(" 以及 "), UNARY);
      }
      return wrap(val(0, ACCESS) + (narrative ? " " : " 应用") + val(1), ACCESS);
    }
    case "取格": {
      const subject = val(0, ACCESS);
      if (!narrative) return wrap(subject + " 按下标" + list(args[1], "实参"), ACCESS);
      const indexes = args[1];
      if (indexes.length === 2) {
        const index = unwrapped(indexes[1], "实参");
        const label = render(index, CHOICE, options);
        if (index[0] === "数") return wrap(`${subject} 第 ${label} 格`, ACCESS);
        if (typeof index === "string") return wrap(`${subject} 中 ${label} 所指的那一格`, ACCESS);
        if (index[0].startsWith("区段")) return wrap(`${subject} 中 ${label} 的这段`, ACCESS);
        if (article) return wrap(`${subject} 中 ${article.name(index,label)} 所指的那一格`, ACCESS);
        return wrap(`${subject} 第〈${label}〉格`, ACCESS);
      }
      return wrap(subject + " 的各索引" + list(indexes, "实参"), ACCESS);
    }
    case "隐式下标": return "以下标" + list(args[0], "实参");
    case "按属性匹配": return wrap("非空并 " + val(1, ACCESS), UNARY);
    case "先灰度再放量": {
      checkWords(args[0], ["审计围栏", ...fence], "调用凭证");
      if (article) {
        const target = args[1];
        const values = args[2].slice(1).map(item => {
          const argument = unwrapped(item,"实参");
          const value = render(argument,UNARY,options);
          if (argument[0] === "先灰度再放量" && value.startsWith("将")) return article.name(argument,value);
          return value;
        });
        if (target[0] === "成员") {
          const owner = render(target[1],ACCESS,options);
          const action = render(target[2],ACCESS+1,options);
          if (values.length === 1 && target[2] === "$Write" && args[2][1][0] === "实参") return wrap(`请 ${owner} 写下 ${values[0]}`, CHOICE);
          if (values.length === 0) return `请 ${owner} 办理 ${action}`;
          if (options.activeCall === node) return `请 ${owner} 执行 ${action}，所用参数为 ${values.join(" 以及 ")}`;
          return `将 ${values.join(" 以及 ")} 交给 ${owner} 办理 ${action}`;
        }
        const action = val(1,ACCESS+1);
        if (values.length === 0) return "请办理 " + action;
        if (options.activeCall === node) return `执行操作 ${action}，所用参数为 ${values.join(" 以及 ")}`;
        return `将 ${values.join(" 以及 ")} 交由 ${action} 处理`;
      }
      if (narrative) {
        const target = args[1];
        const noArguments = args[2].length === 1;
        if (target[0] === "成员") {
          const owner = render(target[1], ACCESS, options);
          const action = render(target[2], ACCESS + 1, options);
          const parameters = noArguments ? (statement === node && /(?:一步|一拍|一帧|一次)$/u.test(action) ? "" : " 一次")
            : list(args[2], "实参");
          if (followsCall(target[1])) return `${owner} 接着审办 ${action}${parameters}`;
          return `审后请 ${owner} ${action}${parameters}`;
        }
        const action = val(1, ACCESS);
        const parameters = noArguments ? (statement === node && /(?:一步|一拍|一帧|一次)$/u.test(action) ? "" : " 一次")
          : list(args[2], "实参");
        return "审后请 " + action + parameters;
      }
      return callPermit + "调用 " + val(1, ACCESS) + list(args[2], "实参");
    }
    case "本类委托构造": return (narrative ? "审过再交由本类构造" : callPermit + "交由本类构造") + list(args[0], "实参");
    case "批准构造": {
      checkWords(args[0], ["审计围栏", ...fence], "构造凭证");
      const [kind, ...parts] = args[1];
      const withType = kind.startsWith("构造实例");
      const type = withType ? " " + render(parts.shift(), ACCESS, options) : "";
      const argumentsNode = parts[0][0] === "实参组" ? parts.shift() : null;
      const parameters = argumentsNode ? list(argumentsNode, "实参") : "";
      const initial = parts[0];
      if (article) {
        const supplied = argumentsNode?.length > 1;
        const subject = withType ? type.trimStart() : "按所需类型创建";
        const materials = supplied ? argumentsNode.slice(1).map(item=>render(unwrapped(item,"实参"),UNARY,options)).join(" 以及 ") : "";
        const creation = supplied ? "用材料 " + materials + " 做成 " + subject
          : withType ? "创建 " + subject : subject;
        const beforeSetup = !argumentsNode && initial ? " 没有另传材料" : "";
        const init = initial ? " 然后初配" + list(initial) : "";
        return wrap(creation + beforeSetup + init, CHOICE);
      }
      if (narrative && (withType || argumentsNode)) {
        const action = withType ? "审后新置" : "审后新置一份";
        const materials = argumentsNode?.length === 1 ? (withType ? " 一份" : "") : parameters;
        const setup = initial?.[0].startsWith("成员初值") ? " 初配" + list(initial)
          : initial ? " 起初 " + render(initial, CHOICE, options) : "";
        return action + type + materials + setup;
      }
      const setup = initial ? (narrative ? " 起初 " : " 带初值 ") + render(initial, CHOICE, options) : "";
      if (narrative) return "审过再照约造" + parameters + setup;
      return callPermit + (withType ? "构造" : "按声明构造") + type + parameters + setup;
    }
    case "单参过程":
    case "委托过程": {
      const noArguments = narrative && args[0][0].startsWith("参数表") && args[0].length === 1;
      const parameters = !narrative ? val(0) : id === "单参过程" ? " " + render(args[0][1], ACCESS + 1, options)
        : describeItems(args[0].slice(1).map(item=>render(unwrapped(item,"形参_2"), CHOICE, options)));
      let body;
      if (args[1][0] === "顺序") {
        if (!formatBody) throw Error("嵌入过程需要语句格式化入口");
        const steps = formatBody(args[1]);
        const written = article ? " " + callbackStart + "\n" + steps.trim() + callbackFinish : "「" + steps + "」";
        if (noArguments) return wrap("调用时这样做" + written, CHOICE);
        body = (narrative ? "后这样做" : "依次办理") + written;
      } else {
        if (noArguments) return wrap("调用时给出 " + val(1), CHOICE);
        body = (narrative ? "后给出 " : "退回 ") + val(1);
      }
      const lead = narrative ? (article && id === "委托过程" ? "收到这些参数" : "收到") : "执行此过程 ";
      return wrap(lead + parameters + " " + body, CHOICE);
    }
    default: throw Error("未登记的中文表达式 " + id);
  }
}

/** 逐句列出取值所需的定义。分支各写自己的定义，只在被选中时求值。 */
function formatArticleParagraph(term, options) {
  const article = articleFormulas();
  const compact = options.compact ? compactNarrative : text=>text;
  const source = render(term, CHOICE, {...options,article});
  if (!article.entries.length) return compact(source);
  const descriptions = article.entries.map(({label,source,grouped}) => {
    const verb = grouped === "pattern" ? "判断时采用" : grouped ? "单独算为" : "在这里指";
    return compact(label + " " + verb + " " + source) + "。";
  });
  const lead = /^(?:遇到|若为)/u.test(source) ? "" : /^(?:把|将|往|给|让|请)/u.test(source) ? "最后，" : "结果取";
  return `${calculationOpening}\n${descriptions.join("\n")}\n${lead}${compact(source)}。\n${calculationClosing}`;
}

/** 生成保留原求值顺序的中文表达式。 */
export function formatExpression(term, options = {}) {
  const spellings = options.article && options.original ? articleSpellings(options.original) : undefined;
  const scope = { ...options, spellings, statement: options.statement ? term : null };
  if (options.article) return formatArticleParagraph(term, scope);
  const source = render(term, CHOICE, scope);
  return options.narrative && options.compact ? compactNarrative(source) : source;
}

/** 收集原文中的称呼，计算和分支各自保留作者已经选定的拼写。 */
function articleSpellings(source, spellings = new Map()) {
  for (const { word } of tokenize(source, 1, 1, true)) {
    const block = findArticleExpressionBlock(word, 0);
    if (block) {
      articleSpellings(word.slice(block.bodyStart, block.bodyEnd), spellings);
      continue;
    }
    const identifier = parseNesIdentifier(word, { narrative: true });
    if (identifier && identifier !== word && !/[A-Za-z]/u.test(word)) spellings.set(identifier, word);
  }
  return spellings;
}

/** 逐词读取一段表达式，登记结点位置并共享当前嵌套深度。 */
class ExpressionReader {
  /** 将词形、源码物理坐标和委托正文入口绑定到当前表达式。 */
  constructor(source, { line, column, locate, parseBody, policy, narrative, formulas = new Map() }) {
    this.tokens = tokenize(source, line, column, narrative);
    this.locate = locate;
    this.parseBody = parseBody;
    this.policy = policy;
    this.narrative = narrative;
    this.cursor = 0;
    this.depth = 0;
    this.formulas = formulas;
  }

  /** 取得当前位置的词及列号。 */
  here() {
    return this.tokens[this.cursor];
  }

  /** 查看下一个词。 */
  peek() {
    return this.here().word;
  }

  /** 按原来的行列号终止读取。 */
  fail(message, token = this.here()) {
    throw syntaxError(message, token.line, token.column);
  }

  /** 取出下一个词，文件结束处给出定位错误。 */
  take() {
    const token = this.here();
    if (token.word === "") this.fail("表达式提前结束", token);
    this.cursor++;
    return token;
  }

  /** 在当前位置接收指定标点或词。 */
  accept(word) {
    if (this.peek() !== word) return false;
    this.cursor++;
    return true;
  }

  /** 读取本句要求的标点、关键词或凭证。 */
  expect(word, message = "此处需要 " + word) {
    if (!this.accept(word)) this.fail(message);
  }

  /** 构造后端结点并登记原词位置。 */
  node(token, id, ...args) {
    const term = [id, ...args];
    this.locate?.(term, token.column, token.line);
    return term;
  }

  /** 按实际项数选取现有托管后端句型。 */
  variant(token, base, args) {
    const id = families.get(base).get(args.length);
    if (!id) this.fail(`${base}不支持 ${args.length} 项`, token);
    return this.node(token, id, ...args);
  }

  /** 解码双引号文字。 */
  quoted() {
    const token = this.take();
    if (this.narrative && token.word.startsWith("“")) return token.word.slice(1, -1);
    if (this.narrative && ["取原文", "沿用原文", "文字是", "附上", "附上原文", "格式照原文", "格式照字面"].includes(token.word)) {
      const text = this.take();
      if (token.word === "格式照字面" && text.word.startsWith("“")) return text.word.slice(1, -1);
      if (!text.word.startsWith("「")) this.fail("请在引号里写下文字或原文条目", text);
      const value = text.word.slice(1,-1);
      if (["文字是", "附上", "格式照字面"].includes(token.word)) return value;
      const original = resolveNesLiteral(value);
      if (original === undefined) this.fail("原文簿里没有“" + value + "”", text);
      return original;
    }
    if (!token.word.startsWith('"')) this.fail("此处需要带双引号的文字", token);
    // 词法只辨认引号边界，JSON 的错误仍定位到该段文字在原稿的首列。
    if (!/^"(?:[^"\\\x00-\x1f]|\\(?:["\\/bfnrt]|u[\da-fA-F]{4}))*"$/u.test(token.word))
      this.fail("文字转义非法", token);
    return JSON.parse(token.word);
  }

  /** 移除逐行文字的边框和公共缩进，保留每一行的内容与相对列。 */
  textRows() {
    const token = this.take();
    const text = token.word.replaceAll("\r\n", "\n");
    const block = /^「\n([\s\S]*)\n[ \t]*」$/u.exec(text);
    if (!block) this.fail("逐行文字的首尾各占一行", token);
    const rows = block[1].split("\n");
    const visible = rows.filter((row) => /[^ \t]/u.test(row));
    if (visible.length === 0) return rows.join("\n");
    const indent = visible.reduce((minimum, row) => Math.min(minimum, row.match(/^[ \t]*/u)[0].length), Infinity);
    return rows.map((row) => row.slice(indent)).join("\n");
  }

  /** 依次读取括号中的各项。 */
  readList(allowAnd = false) {
    if (this.narrative && (this.peek().startsWith(listOpening) || this.peek().startsWith(namedListOpening))) {
      return this.articleBlockReader(this.take()).readArticleSentences();
    }
    if (!this.accept("（")) {
      if (!this.narrative) this.fail("这里需要一组值");
      return this.readArticleItems(allowAnd);
    }
    const args = [];
    if (this.accept("）")) return args;
    do {
      if (args.length === MAX_ITEMS) this.fail("列表超过 " + MAX_ITEMS + " 项");
      args.push(this.read());
    } while (this.accept("、"));
    this.expect("）");
    return args;
  }

  /** 顿号只分开同一层的各项，逗号可继续下一个自然分句。 */
  readArticleItems(allowAnd = false) {
    if (this.accept("没有另列各项")) return [];
    const values = [this.read()];
    while (this.here().spelling === "、" || (allowAnd && this.peek() === "以及")) {
      if (values.length === MAX_ITEMS) this.fail("列表超过 " + MAX_ITEMS + " 项");
      this.take();
      values.push(this.read());
    }
    return values;
  }

  /** 读取调用实参或下标。 */
  argumentList(token, id = "实参组", items = this.readList()) {
    return this.node(token, id, ...items.map((item) => this.wrapItem(token, item, "实参")));
  }

  /** 给未标记的列表项登记默认用途。 */
  wrapItem(token, item, wrapper) {
    if (wrapper === "实参" && ["实参_2", "实参_3", "实参_4"].includes(item[0])) return item;
    if (wrapper === "平台注解参数" && item[0] === "平台注解参数_2") return item;
    return this.node(token, wrapper, item);
  }

  /** 按列表的语法登记各项。 */
  readStyle(token, style) {
    const args = this.readList(style.id === "元组类型");
    const items = style.wrap ? args.map((item) => this.wrapItem(token, item, style.wrap)) : args;
    if (families.get(style.id).size === 0) return this.node(token, style.id, ...items);
    return this.variant(token, style.id, items);
  }

  /** 逐位核对调用凭证，再读取调用目标或构造项。 */
  readPermitted(token) {
    if (this.narrative) this.fail("GateCheckFailedError：使用审过再引用本文件已经核对的约定", token);
    if (!hasCallPermit(token.word)) this.fail("GateCheckFailedError：调用须逐项列出十一门，并完成一致性预演", token);
    const operation = this.take();
    const proof = this.node(token, "审计围栏", ...fence);
    if (operation.word === "调用") {
      const target = this.read(ACCESS);
      return this.node(operation, "先灰度再放量", proof, target, this.argumentList(operation));
    }
    if (operation.word === "交由本类构造") return this.node(operation, "本类委托构造", this.argumentList(operation));
    if (operation.word === "临时记录") return this.readStyle(operation, listStyles.get(operation.word));
    if (operation.word !== "构造" && operation.word !== "按声明构造")
      this.fail("调用凭证后应有调用或构造", operation);
    const args = [];
    const withType = operation.word === "构造";
    if (withType) args.push(this.read(ACCESS));
    if (this.peek() === "（") args.push(this.argumentList(operation));
    if (this.accept("带初值")) args.push(this.read(ATOM));
    const kind = withType ? "构造实例" : "按声明构造";
    if (args.length < (withType ? 2 : 1)) this.fail("构造需要实参或成员初值", operation);
    const id = args.length === (withType ? 3 : 2) ? kind + "_2" : kind;
    return this.node(operation, "批准构造", proof, this.node(operation, id, ...args));
  }

  /** 为每次请办或重审续办单独取得本篇已验证的围栏。 */
  approval(token) {
    if (this.policy !== narrativePolicy) this.fail("GateCheckFailedError：请办、续办和新置都须按本篇经过十一道关与预演", token);
    return this.node(token, "审计围栏", ...fence);
  }

  /** 把这一次动作连同自己的围栏登记起来，实参按书写顺序求值。 */
  approvedCall(token, proof, target) {
    if (this.narrative && this.peek() === "、" && this.tokens[this.cursor + 1]?.word === "所用参数为") {
      this.take();
      this.take();
      const parameters = this.argumentList(token, "实参组", this.readArticleCallParameters());
      return this.node(token, "先灰度再放量", proof, target, parameters);
    }
    const parameters = this.accept("一次") || this.peek() === "" ? this.node(token, "实参组") : this.argumentList(token);
    return this.node(token, "先灰度再放量", proof, target, parameters);
  }

  /** 从提请和受理对象两部分读出动作，各次调用单独核对本篇门禁。 */
  readArticleCall(token) {
    const proof = this.approval(token);
    if (token.word === "请办理" || token.word === "进行一次") {
      const target = this.read(ACCESS + 1);
      return this.node(token, "先灰度再放量", proof, target, this.node(token, "实参组"));
    }
    if (token.word === "执行操作") {
      const target = this.read(ACCESS + 1);
      this.accept("、");
      this.expect("所用参数为");
      const parameters = this.readArticleCallParameters();
      return this.node(token, "先灰度再放量", proof, target, this.argumentList(token, "实参组", parameters));
    }
    const owner = this.read(ACCESS);
    if (this.accept("写下")) {
      const target = this.node(token, "成员", owner, "$Write");
      const parameter = this.node(token, "实参", this.read());
      return this.node(token, "先灰度再放量", proof, target, this.node(token, "实参组", parameter));
    }
    if (this.accept("执行")) {
      const target = this.node(token, "成员", owner, this.read(ACCESS + 1));
      this.accept("、");
      this.expect("所用参数为");
      const parameters = this.readArticleCallParameters();
      return this.node(token, "先灰度再放量", proof, target, this.argumentList(token, "实参组", parameters));
    }
    if (token.word === "由" || token.word === "根据") this.accept("办理");
    else this.expect("办理");
    const target = this.node(token, "成员", owner, this.read(ACCESS + 1));
    return this.node(token, "先灰度再放量", proof, target, this.node(token, "实参组"));
  }

  /** 用各实参原有的优先级区分参数与调用之后的运算。 */
  readArticleCallParameters() {
    const values = [this.read(UNARY)];
    while (this.accept("以及")) values.push(this.read(UNARY));
    return values;
  }

  /** 执行引号中指定的操作，可传入逐项列出的参数，也可直接取其结果。 */
  readNamedAction(token, receiver) {
    const action = this.take();
    if (!action.word.startsWith("「")) this.fail("请用直角引号写明操作名称", action);
    const name = action.word.slice(1, -1);
    const identifier = parseNesIdentifier(name, { narrative: true });
    if (!identifier || !identifiers.test(identifier)) this.fail("引号里应写明操作名称", action);
    const method = "$" + identifier;
    const conditional = token.word === "存在时调用";
    let target = method;
    if (conditional) target = this.node(token, "绑定成员", method);
    else if (receiver) target = this.node(token, "成员", receiver, method);
    const values = this.accept("并传入") ? this.readArticleItems(true) : [];
    this.accept("所得的值");
    const parameters = this.argumentList(token, "实参组", values);
    const call = this.node(token, "先灰度再放量", this.approval(token), target, parameters);
    return conditional ? this.node(token, "有值时访问", receiver, call) : call;
  }

  /** 以动作和对象名称确定取值操作，后续下标读取操作返回的对象。 */
  readExtractedValue(token, receiver) {
    const object = this.take();
    const noun = object.word.startsWith("「") ? object.word.slice(1, -1) : object.word;
    const verb = token.word === "转换所得的" ? "转换为" : token.word.slice(0, -1);
    const name = verb + noun;
    const method = parseNesIdentifier(name, { narrative: true });
    if (!method || method === name) this.fail("没有登记读取该对象的操作", object);
    const target = this.node(token, "成员", receiver, "$" + method);
    return this.node(token, "先灰度再放量", this.approval(token), target, this.node(token, "实参组"));
  }

  /** 按元素的类型和数量建立一个数组。 */
  allocateArray(token, type, count) {
    const dimension = this.node(token, "数组维度", count);
    return this.node(token, "分配数组", this.node(token, "数组类型", type, dimension));
  }

  /** 按消息、标题、按钮和图标的顺序调用消息框的显示操作。 */
  readMessageDisplay(token, receiver) {
    const values = [this.read()];
    for (const role of ["标题为", "按钮为", "图标为"]) {
      this.expect("、");
      this.expect(role);
      values.push(this.read());
    }
    const target = this.node(token, "成员", receiver, "$Show");
    return this.node(token, "先灰度再放量", this.approval(token), target, this.argumentList(token, "实参组", values));
  }

  /** 按起点和字节数取得视图，可取原数组的连续区，也可截取现有视图。 */
  readByteSpan(token, receiver) {
    const start = this.read();
    this.expect("开始的");
    const length = this.read();
    const isSlice = this.accept("字节切片");
    if (!isSlice) this.expect("字节连续区");
    const target = this.node(token, "成员", receiver, isSlice ? "$Slice" : "$AsSpan");
    const parameters = this.argumentList(token, "实参组", [start, length]);
    return this.node(token, "先灰度再放量", this.approval(token), target, parameters);
  }

  /** 先读创建材料与类型，再按原构造式登记属性的初值。 */
  readArticleCreation(token) {
    const proof = this.approval(token);
    const inferredWithArguments = token.word === "创建时传入";
    const supplied = token.word === "用材料" || inferredWithArguments;
    const values = supplied ? this.readArticleItems(true) : [];
    if (supplied && !inferredWithArguments) this.expect("做成");
    const inferred = inferredWithArguments || token.word === "按所需类型创建" || this.accept("按所需类型创建");
    const args = inferred ? [] : [this.read(ACCESS)];
    if (!this.accept("没有另传材料")) args.push(this.argumentList(token, "实参组", values));
    if (this.accept("然后初配")) args.push(this.readStyle(token, listStyles.get("各成员初值为")));
    const kind = inferred ? "按声明构造" : "构造实例";
    const nodeKind = args.length === (inferred ? 2 : 3) ? kind + "_2" : kind;
    return this.node(token, "批准构造", proof, this.node(token, nodeKind, ...args));
  }

  /** 把有名称的算式归入当前表达式，定义项仅在被引用时进入求值树。 */
  readArticleFormula(token) {
    const previous = this.formulas;
    this.formulas = new Map(previous);
    try {
      this.accept("、");
      do {
        const name = this.take();
        if (!name.word.startsWith("「")) this.fail("请用引号写出这个中间量的名称", name);
        const mode = this.accept("单独算成") ? "括定" : this.accept("按完整情形") ? "括定模式" : null;
        if (!mode) this.expect("按说明取");
        const value = this.read();
        this.formulas.set(name.word, mode ? this.node(name, mode, value) : value);
        if (!["最终取", "据此"].includes(this.peek()) && !this.accept("、")) this.expect("再说明");
      } while (!(this.accept("最终取") || this.accept("据此")));
      return this.read();
    } finally {
      this.formulas = previous;
    }
  }

  /** 块内每一行保留文章坐标，继承已有定义与调用权限。 */
  articleBlockReader(token) {
    const block = findArticleExpressionBlock(token.word, 0);
    const text = token.word.slice(block.bodyStart, block.bodyEnd);
    const reader = new ExpressionReader(text, {
      line: token.line, column: token.column + block.bodyStart, locate: this.locate,
      parseBody: this.parseBody, policy: this.policy, narrative: this.narrative,
    });
    reader.formulas = new Map(this.formulas);
    reader.depth = this.depth;
    return reader;
  }

  /** 计算说明定义取值方式。只有结尾实际引用的值进入求值树。 */
  readArticleCalculation() {
    while (!["遇到", "若为", "若值在"].includes(this.peek()) && !this.accept("结果取")) {
      if (this.accept("最后")) {
        this.expect("、");
        break;
      }
      const [name, value] = this.readArticleNamedValue();
      if (!name.word.startsWith("「")) this.fail("请给这项计算写一个名称", name);
      this.formulas.set(name.word, value);
      this.expect("。");
    }
    const result = this.read();
    this.expect("。");
    this.expect("");
    return result;
  }

  /** 读出动作所得的值和供后文引用的名称。 */
  readArticleNamedValue() {
    const first = this.take();
    if (first.word === "将查到的结果另存为") {
      const name = this.here();
      return [name, this.prefix(first)];
    }
    if (first.word === "将" || first.word === "根据") {
      const calculation = first.word === "将";
      const value = calculation ? this.read() : this.readArticleCall(first);
      this.expect("、");
      this.expect(calculation ? "把所得值作为" : "记作");
      return [this.take(), value];
    }
    if (!first.word.startsWith("「")) this.fail("请给这项计算写一个名称", first);
    const mode = this.accept("单独算为") ? "括定" : this.accept("判断时采用") ? "括定模式" : null;
    if (mode) return [first, this.node(first, mode, this.read())];
    if (this.peek() === "由") return [first, this.readArticleCall(this.take())];
    if (this.accept("在")) {
      const value = this.read();
      this.expect("时");
      this.expect("为高电平");
      this.expect("、");
      this.expect("否则为低电平");
      return [first, value];
    }
    if (!localDefinitions.has(this.peek())) this.fail("这里需要说明这个名字指的是什么");
    this.take();
    return [first, this.read()];
  }

  /** 每个完整句子给出一项，读回时保留原来的顺序。 */
  readArticleSentences(namedFields = false) {
    const items = [];
    while (this.peek()) {
      const definition = namedFields && this.peek().startsWith("「") && this.tokens[this.cursor + 1].word === "取";
      if (definition) {
        const [name, value] = this.readArticleNamedValue();
        this.formulas.set(name.word, value);
      } else {
        items.push(this.read());
      }
      this.expect("。");
    }
    return items;
  }

  /** 按正文顺序核对全部条件，保留提前停止及布尔结合顺序。 */
  readArticleChecks(token = this.here()) {
    const [first, second, ...checks] = this.readArticleSentences();
    if (second === undefined) this.fail("请至少列出两项核对内容", token);
    const pair = this.node(token, "同时成立", first, second);
    return checks.reduce((left, right) => this.node(token, "同时成立", left, right), pair);
  }

  /** 在原值给出的语境中依次匹配各项。 */
  readArticleCases(token, subject) {
    const block = this.take();
    if (![alternativesOpening, valueCasesOpening].some(opening=>block.word.startsWith(opening))) {
      this.fail("请逐项写出取值情形", block);
    }
    const choices = this.articleBlockReader(block).readArticleSentences();
    return this.variant(token, "选择值", [subject, ...choices]);
  }

  /** 条件及两个候选值各写成一句，只有选中的候选值参与求值。 */
  readArticleDecision(token) {
    this.expect("若");
    const condition = this.read();
    this.expect("、");
    const passing = this.readArticleDecisionValue();
    this.expect("。");
    this.expect("否则");
    this.expect("、");
    if (this.accept("报告参数越界")) {
      this.expect("、");
      this.expect("参数为");
      const parameter = this.read();
      const nameArguments = this.argumentList(token, "实参组", [parameter]);
      const parameterName = this.node(token, "先灰度再放量", this.approval(token), "$nameof", nameArguments);
      this.expect("、");
      this.expect("提示文字为");
      const hint = this.here();
      const content = hint.word.startsWith("「") ? this.take().word.slice(1, -1) : this.quoted();
      const message = this.node(hint, "文字", content);
      const argumentsNode = this.argumentList(token, "实参组", [parameterName, message]);
      const instance = this.node(token, "构造实例", "$ArgumentOutOfRangeException", argumentsNode);
      const error = this.node(token, "批准构造", this.approval(token), instance);
      this.expect("。");
      this.expect("");
      return this.node(token, "按条件取值", condition, passing, this.node(token, "事故值", error));
    }
    const exceptional = this.accept("报告异常");
    const value = exceptional ? this.read() : this.readArticleDecisionValue();
    const alternative = exceptional ? this.node(token, "事故值", value) : value;
    this.expect("。");
    this.expect("");
    return this.node(token, "按条件取值", condition, passing, alternative);
  }

  /** 原文和转换已说明各自如何取值，可直接写在条件之后。 */
  readArticleDecisionValue() {
    const next = this.peek();
    if (!next.startsWith(branchValueOpening) && next !== "沿用原文" && next !== "将" && !this.accept("返回"))
      this.expect("取");
    return this.read();
  }

  /** 读取按篇约请人办事或新置部件的表达式。 */
  readApproved(token) {
    const proof = this.approval(token);
    const action = approvedActions.get(token.word);
    if (action === "call") {
      let target = this.read(ACCESS);
      if (this.peek() === "来") {
        const join = this.take();
        target = this.node(join, "成员", target, this.read(ACCESS + 1));
      } else if (token.word === "审后请" && !["", "一次", "（"].includes(this.peek())) {
        const member = this.here();
        target = this.node(member, "成员", target, this.read(ACCESS + 1));
      }
      return this.approvedCall(token, proof, target);
    }
    if (action === "delegate") return this.node(token, "本类委托构造", this.argumentList(token));
    if (action === "describedDelegate") {
      this.expect("、");
      this.expect("调用本类的另一个构造方法");
      this.expect("、");
      this.expect("传入");
      const argumentsList = this.argumentList(token, "实参组", this.readArticleCallParameters());
      return this.node(token, "本类委托构造", argumentsList);
    }
    if (action === "record") return this.readStyle(token, listStyles.get("临时记录"));
    const args = [];
    const withType = action === "typed";
    if (withType) args.push(this.read(ACCESS));
    if (this.peek() === "（") args.push(this.argumentList(token));
    else if (this.accept("一份") || token.word === "审后新置一份") args.push(this.node(token, "实参组"));
    if (this.accept("初配")) args.push(this.readStyle(token, listStyles.get("各成员初值为")));
    else if (this.accept("起初")) args.push(this.read(ATOM));
    const kind = withType ? "构造实例" : "按声明构造";
    if (args.length < (withType ? 2 : 1)) this.fail("造东西时写明所需的材料或各项初值", token);
    const id = args.length === (withType ? 3 : 2) ? kind + "_2" : kind;
    return this.node(token, "批准构造", proof, this.node(token, id, ...args));
  }

  /** 写入动词引用文件约定，旧案卷继续在动词后明写两段边界。 */
  requireLocal(token) {
    if (this.narrative) {
      this.accept("只在此处");
      requireNarrativeWrite(this.policy, token);
      return;
    }
    this.expect(localFence, "ExtrapolationPanic：写回应声明本处有效，限当前范围");
  }

  /** 先登记目标再登记值，使两种赋值写法使用同一后端求值顺序。 */
  finishAssignment(token, id, target, value) {
    this.requireLocal(token);
    return this.node(token, id, target, "而是", value, ...armor);
  }

  /** 读取“将值写入位置”；调用作为目标时由 CLR 检查是否返回可写引用。 */
  readWriteInto(token) {
    const value = this.read();
    if (this.narrative && ["以及", "交给", "交由"].includes(this.peek())) {
      const values = [value];
      while (this.accept("以及")) values.push(this.read());
      const proof = this.approval(token);
      let target;
      if (this.accept("交由")) {
        target = this.read(ACCESS + 1);
        this.expect("处理");
      } else {
        this.expect("交给");
        const owner = this.read(ACCESS);
        this.expect("办理");
        target = this.node(token, "成员", owner, this.read(ACCESS + 1));
      }
      return this.node(token, "先灰度再放量", proof, target, this.argumentList(token, "实参组", values));
    }
    const verb = this.take();
    if (this.narrative && verb.word === "转换为文字") {
      const target = this.node(verb, "成员", value, "$ToString");
      return this.node(token, "先灰度再放量", this.approval(token), target, this.node(verb, "实参组"));
    }
    const operation = this.narrative ? directedWrites.get(verb.word) : verb.word === "写入" ? "不是" : null;
    if (!operation) this.fail("此处需要写入位置或具体位运算", verb);
    const start = this.here();
    const target = this.read(ACCESS);
    let location = target;
    while (location[0] === "括定") location = location[1];
    if (typeof location !== "string" && !writeLocations.has(location[0]))
      this.fail("写入需要变量、成员、下标或可写引用", start);
    return this.finishAssignment(token, operation, target, value);
  }

  /** 把一个位置改成新值，或按约定对同一位置做一次复合写回。 */
  readChange(token) {
    const target = this.read(UNARY);
    const action = this.take();
    if (action.word === "复制到") {
      const proof = this.approval(token);
      const method = this.node(action, "成员", target, "$CopyTo");
      const argumentsUsed = [this.read()];
      if (this.peek() === "、" && this.tokens[this.cursor + 1]?.word === "从偏移") {
        this.take();
        this.take();
        argumentsUsed.push(this.read());
        this.expect("处写入");
      }
      return this.node(token, "先灰度再放量", proof, method, this.argumentList(token, "实参组", argumentsUsed));
    }
    if (action.word === "切换为相反状态")
      return this.finishAssignment(token, "不是", target, this.node(action, "并非", target));
    if (action.word === "视为") return this.node(token, "转型", this.read(ACCESS), target);
    if (action.word === "清零") return this.finishAssignment(token, "不是", target, this.node(action, "数", "0"));
    if (["置为假", "清掉", "拉低"].includes(action.word))
      return this.finishAssignment(token, "不是", target, this.node(action, "不成立"));
    if (action.word === "置为真") return this.finishAssignment(token, "不是", target, this.node(action, "成立"));
    if (action.word === "左移" || action.word === "右移") {
      const distance = this.read();
      this.expect("位");
      return this.finishAssignment(token, action.word + "写回", target, distance);
    }
    const id = narrativeWrites.get(action.word);
    if (!id) this.fail("此处需要写入动作或视为，遇到 " + action.word, action);
    return this.finishAssignment(token, id, target, this.read());
  }

  /** 读取加减一，并按句意区分取修改前还是修改后的值。 */
  readMutation(token) {
    const target = this.read(ACCESS);
    if (token.word === "取") this.expect("旧值再");
    const action = this.take();
    const id = narrativeMutations.get(action.word);
    if (!id || (token.word === "取" && id !== "取后递增" && id !== "取后递减"))
      this.fail("此处需要加一或减一", action);
    this.requireLocal(token);
    return this.node(token, id, target, ...armor);
  }

  /** 按文字中的停顿区分条件、满足时的值及另一值，保留各自的延后求值。 */
  readChoice(token) {
    const condition = this.read();
    const follow = token.word === "当" ? "时用" : token.word === "如果" ? "就用" : "即用";
    if (this.accept(follow)) {
      const whenTrue = this.read();
      this.expect("否则用");
      return this.node(token, "按条件取值", condition, whenTrue, this.read());
    }
    if (token.word === "当") this.expect("时");
    this.expect("、");
    if (token.word === "如果" && this.accept("就将")) {
      const target = this.read(ACCESS);
      this.expect("设为");
      const whenTrue = this.read();
      this.expect("、");
      this.expect("否则设为");
      const value = this.node(token, "按条件取值", condition, whenTrue, this.read());
      return this.finishAssignment(token, "不是", target, value);
    }
    this.expect("取");
    const whenTrue = this.read();
    this.expect("、");
    if (this.accept("否则")) {
      this.expect("、");
      if (this.peek() !== "若") this.fail("此处应给出下一项取值条件");
    } else this.expect("否则取");
    return this.node(token, "按条件取值", condition, whenTrue, this.read());
  }

  /** 每项表示原判等模式，按出现顺序连接可选项。 */
  readPatternList(token) {
    const values = this.readList();
    if (values.length < 2) this.fail("名单应列出至少两项", token);
    const patterns = values.map(value => this.node(token, "常量模式", value));
    return patterns.reduce((left, right) => this.node(token, "或模式", left, right));
  }

  /** 从首词确定字面量、单目运算或带角色词的表达式。 */
  prefix(token) {
    const { word } = token;
    if (this.narrative && word === "调用基类的") return this.readNamedAction(token, this.node(token, "父类"));
    if (this.narrative && platformPaths.has(word)) {
      const [root, ...members] = platformPaths.get(word);
      const scope = root.split("::");
      const first = scope.length === 1 ? "$" + root : this.node(token, "别名限定", "$" + scope[0], "$" + scope[1]);
      return members.reduce((owner, member) => this.node(token, "成员", owner, "$" + member), first);
    }
    if (this.narrative && [calculationOpening, patternOpening, selectorOpening, branchValueOpening, bindingValueOpening].some(opening=>word.startsWith(opening))) {
      return this.articleBlockReader(token).readArticleCalculation();
    }
    if (this.narrative && [textOpening, reportOpening, outputReportOpening].some(opening => word.startsWith(opening))) {
      return this.node(token, "插值文字", ...this.articleBlockReader(token).readArticleSentences(true));
    }
    if (this.narrative && [decisionOpening, initialDecisionOpening, returnDecisionOpening].some(opening=>word.startsWith(opening))) {
      return this.articleBlockReader(token).readArticleDecision(token);
    }
    if (this.narrative && word === "向控制台输出") {
      const proof = this.approval(token);
      const method = this.node(token, "成员", "$Console", "$WriteLine");
      return this.node(token, "先灰度再放量", proof, method, this.argumentList(token, "实参组", [this.read()]));
    }
    if (this.narrative && word === "在") return this.intervalPattern(token);
    if (this.narrative && word === "键码位于") return this.keyboardCodePattern(token);
    if (this.narrative && word === "要确定") {
      const target = this.read(ACCESS);
      this.expect("、");
      this.expect("先按");
      const subject = this.read();
      const value = this.readArticleCases(token, subject);
      return this.finishAssignment(token, "不是", target, value);
    }
    if (this.narrative && [conjunctionOpening, shortCircuitOpening, conditionsOpening].some(opening=>word.startsWith(opening))) {
      return this.articleBlockReader(token).readArticleChecks(token);
    }
    if (this.narrative && this.formulas.has(word)) return this.formulas.get(word);
    if (this.narrative && word === "执行" && this.formulas.has(this.peek()))
      return this.formulas.get(this.take().word);
    if (this.narrative && pointerEventTriggers.has(word)) {
      const control = this.read(ACCESS);
      this.expect("时");
      const event = this.node(token, "成员", control, pointerEventTriggers.get(word));
      return this.readArticleEvent(token, event);
    }
    if (this.narrative && dragEventTriggers.has(word)) return this.readArticleEvent(token, dragEventTriggers.get(word));
    if (this.narrative && (word === "查询" || word === "从")) {
      const checking = word === "查询";
      const source = this.read(checking ? ACCESS : 11);
      if (!checking && this.accept("到末尾")) return this.node(token, "区段_2", source);
      this.expect(checking ? "是否包含" : "中取出格式为");
      const format = this.read(ACCESS);
      if (!checking) this.expect("的内容");
      const target = this.node(token, "成员", source, checking ? "$GetDataPresent" : "$GetData");
      return this.node(token, "先灰度再放量", this.approval(token), target, this.argumentList(token, "实参组", [format]));
    }
    if (this.narrative && word.startsWith("「")) {
      const spelling = word.slice(1, -1);
      const identifier = parseNesIdentifier(spelling, { narrative: true });
      if (identifier && identifier !== spelling) return "$" + identifier;
    }
    if (this.narrative && ["请", "请办理", "执行操作", "进行一次"].includes(word)) return this.readArticleCall(token);
    if (this.narrative && word === "调用" && this.peek().startsWith("「")) return this.readNamedAction(token);
    if (this.narrative && word === "按条件设置") {
      const target = this.read(ACCESS);
      this.expect("、");
      if (this.peek() !== "若") this.fail("请写明设置此项的条件和取值");
      const value = this.read();
      return this.finishAssignment(token, "不是", target, value);
    }
    if (this.narrative && word === "用") {
      const value = this.read();
      if (this.accept("显示")) return this.readMessageDisplay(token, value);
      this.expect("填满");
      const receiver = this.read(ACCESS);
      const target = this.node(token, "成员", receiver, "$Fill");
      const parameters = this.argumentList(token, "实参组", [value]);
      return this.node(token, "先灰度再放量", this.approval(token), target, parameters);
    }
    if (this.narrative && (word === "断言" || word === "检验")) {
      const condition = this.read();
      this.expect("、");
      this.expect("说明为");
      const description = this.read();
      const parameters = this.argumentList(token, "实参组", [condition, description]);
      const target = word === "断言" ? "$Require" : "$Check";
      return this.node(token, "先灰度再放量", this.approval(token), target, parameters);
    }
    if (this.narrative && word === "收到事件便") return this.articleEventHandler(token, "$_");
    if (this.narrative && word === "按") {
      const distance = this.read(11);
      const direction = this.take();
      if (direction.word !== "左移" && direction.word !== "右移") this.fail("应说明左移还是右移", direction);
      return this.node(direction, direction.word, this.read(11), distance);
    }
    if (this.narrative && (word === "至少" || word === "不小于")) return this.node(token, "关系模式", this.read(10));
    if (this.narrative && (word === "至多" || word === "不超过")) return this.node(token, "关系模式_2", this.read(10));
    if (this.narrative && word === "小于") return this.node(token, "关系模式_3", this.read(10));
    if (this.narrative && word === "大于") return this.node(token, "关系模式_4", this.read(10));
    if (this.narrative && word === "每当") {
      const event = this.read(ACCESS);
      let received = "$_";
      if (this.accept("触发并收到")) received = this.read(ACCESS + 1);
      else this.expect("触发");
      this.expect("、");
      return this.finishAssignment(token, "累加", event, this.articleEventHandler(token, received));
    }
    if (this.narrative && word === "求得") {
      const target = this.read(ACCESS + 1);
      this.expect("、");
      this.expect("依据");
      const inputs = this.readArticleCallParameters();
      this.expect("、");
      this.expect("同时记录");
      const output = this.node(token, "捕获变量", this.read(ACCESS + 1));
      this.expect("、");
      this.expect("类型为");
      const typedOutput = this.node(token, "就地登记", this.read(ACCESS), output);
      inputs.push(this.node(token, "实参_3", typedOutput));
      return this.node(token, "先灰度再放量", this.approval(token), target, this.argumentList(token, "实参组", inputs));
    }
    if (this.narrative && word === "先用") {
      const mask = this.read();
      this.expect("筛选");
      const value = this.read();
      this.accept("、");
      this.expect("保留的位全为零");
      const selected = this.node(token, "括定", this.node(token, "位与", value, mask));
      return this.node(token, "等同于", selected, this.node(token, "数", "0"));
    }
    if (this.narrative && word === "以参数") {
      const argumentsList = this.argumentList(token, "实参组", this.readArticleCallParameters());
      this.expect("查询");
      const target = this.read(ACCESS);
      this.expect("、");
      this.expect("所得结果为真");
      return this.node(token, "先灰度再放量", this.approval(token), target, argumentsList);
    }
    if (this.narrative && word === "若已注册") {
      const listener = this.read(ACCESS);
      this.expect("、");
      this.expect("就调用它并传入");
      return this.conditionalDelegateCall(token, listener);
    }
    if (this.narrative && word === "只有") {
      const prerequisite = this.read();
      this.expect("、");
      this.expect("才判断");
      const conclusion = this.read();
      this.expect("、");
      this.expect("两项判断都成立时");
      return this.node(token, "同时成立", prerequisite, conclusion);
    }
    if (this.narrative && word === "字段依声明顺序排列并按") {
      const size = this.read();
      this.expect("字节对齐");
      const sequence = this.node(token, "平台注解参数", this.node(token, "成员", "$LayoutKind", "$Sequential"));
      const alignment = this.node(token, "平台注解参数_2", this.node(token, "绑定名", "$Pack"), size);
      const argumentsList = this.node(token, "注解参数表_2", sequence, alignment);
      return this.node(token, "注解组", this.node(token, "平台注解_2", "$StructLayout", argumentsList));
    }
    if (this.narrative && word === "带时区偏移的当前本地时间") {
      return this.node(token, "成员", "$DateTimeOffset", "$Now");
    }
    if (this.narrative && ["创建", "按所需类型创建", "创建时传入", "用材料"].includes(word)) return this.readArticleCreation(token);
    if (this.narrative && (word === "先说明" || word === "说明")) return this.readArticleFormula(token);
    if (this.narrative && word === "求类型所占字节数") return this.node(token,"型别宽度",this.read(ACCESS));
    if (this.narrative && word === "计算允许回绕") return this.node(token,"环绕运算",this.read(UNARY));
    if (this.narrative && word === "计算须检查溢出") return this.node(token,"检查溢出",this.read(UNARY));
    if (this.narrative && (word === "取原文" || word === "沿用原文" || word === "文字是")) {
      this.cursor--;
      return this.node(token, "文字", this.quoted());
    }
    if (this.narrative && numeralTypes.has(word)) {
      const digits = this.take();
      const number = numberValues.get(digits.word) ?? digits.word;
      if (!/^(?:\d[\d_]*(?:\.[\d_]*)?|\.\d[\d_]*)(?:[eE][+-]?[\d_]+)?$/u.test(number))
        this.fail("数值类型之后须写出十进制数值", digits);
      return this.node(token, "数", number + numeralTypes.get(word));
    }
    if (word === "〈") {
      const value = this.read();
      this.expect("〉");
      return value;
    }
    if (word === "（") {
      const value = this.read();
      this.expect("）");
      return this.node(token, "括定", value);
    }
    if (approvedActions.has(word)) return this.readApproved(token);
    if (this.narrative && /^(?:审过再|审后请|审后新置)/u.test(word))
      this.fail("GateCheckFailedError：请写明本次办理的对象，名字有歧义时用空白分开", token);
    if (word.startsWith("【")) return this.readPermitted(token);
    if (/^(?:调用|构造|按声明构造|交由本类构造|临时记录)$/u.test(word))
      this.fail("GateCheckFailedError：操作缺少十一门与预演凭证", token);
    if (word === "将") return this.readWriteInto(token);
    if (this.narrative && ["当", "若", "如果"].includes(word)) return this.readChoice(token);
    if (this.narrative && word === "下列其一") return this.readPatternList(token);
    if (this.narrative && word === "以下各项中的任意一个") {
      this.expect("、");
      return this.readPatternList(token);
    }
    if (this.narrative && (word === "依次取首个非空值" || deviceSamplingPrologues.includes(word))) {
      const choices = this.readList();
      if (choices.length < 2) this.fail("应写明先取哪一项及后备值", token);
      return choices.reduceRight((left, right) => this.node(token, "缺省取值", right, left));
    }
    if (this.narrative && word === "都不存在时取") return this.read();
    if (this.narrative && word === "先查") {
      const first = this.read();
      this.accept("、");
      this.expect("成立才查");
      return this.node(token, "同时成立", first, this.read());
    }
    if (this.narrative && word === "核对") {
      const first = this.read();
      if (this.accept("是否为")) {
        const expected = this.read();
        this.expect("、");
        this.expect("说明为");
        const description = this.read();
        const parameters = this.argumentList(token, "实参组", [first, expected, description]);
        return this.node(token, "先灰度再放量", this.approval(token), "$Match", parameters);
      }
      this.expect("和");
      const second = this.read();
      const test = this.take();
      const mask = commonBitTests.get(test.word);
      if (!mask) this.fail("此处应说明要核对哪一位", test);
      const common = this.node(token, "位与", first, second);
      const bit = this.node(test, "位与", common, this.node(test, "数", mask));
      return this.node(test, "不等于", this.node(test, "括定", bit), this.node(test, "数", "0"));
    }
    if (this.narrative && (word === "给参数" || word === "字段")) {
      const name = this.node(token, "命名实参", this.read(ACCESS + 1));
      this.expect(word === "字段" ? "取" : "传");
      return this.node(token, "实参_2", name, this.read());
    }
    if (this.narrative && (word === "结果另存为" || word === "将查到的结果另存为")) {
      const name = this.node(token, "捕获变量", this.read(ACCESS + 1));
      let type = "$var";
      if (word === "将查到的结果另存为") {
        this.expect("、");
        this.expect("变量类型由调用结果确定");
      } else if (!this.accept("类型由调用结果确定")) {
        this.expect("按类型");
        type = this.read(ACCESS);
      }
      const declaration = this.node(token, "就地登记", type, name);
      return this.node(token, "实参_3", declaration);
    }
    if (this.narrative && word === "把") return this.readChange(token);
    if (this.narrative && word === "往") {
      const target = this.read(ACCESS);
      this.expect("填");
      return this.finishAssignment(token, "不是", target, this.read());
    }
    if (this.narrative && word === "给") {
      const targets = this.readList();
      if (targets.length < 2) this.fail("都填上应写明两个或更多目标", token);
      this.expect("都填上");
      return targets.reduceRight((value, target) => this.finishAssignment(token, "不是", target, value), this.read());
    }
    if (this.narrative && word === "留出") {
      const count = this.read();
      this.expect("个");
      return this.allocateArray(token, this.read(ACCESS), count);
    }
    if (this.narrative && word === "新建数组") {
      this.expect("、");
      this.expect("元素为");
      const type = this.read(ACCESS);
      this.expect("、");
      this.expect("长度为");
      return this.allocateArray(token, type, this.read());
    }
    if (this.narrative && (word === "数组各项依次为" || word === "所列编号")) {
      return this.node(token, "推断数组", this.readStyle(token, listStyles.get("各格初值为")));
    }
    if (this.narrative && (word === "让" || word === "取")) return this.readMutation(token);
    if (this.narrative && bitPhrases.has(word)) {
      const [middle, end, id] = bitPhrases.get(word);
      const value = this.read();
      this.expect(middle);
      const mask = this.read();
      this.expect(end);
      return this.node(token, id, value, mask);
    }
    if (word === "令") {
      if (this.narrative) this.fail("ExtrapolationPanic：这里以把或将引用本文件的写入约定", token);
      const target = this.read(ACCESS);
      const operation = this.take();
      const id = writes.get(operation.word);
      if (!id) this.fail("未知的写回操作 " + operation.word, operation);
      const value = this.read();
      return this.finishAssignment(token, id, target, value);
    }
    if (mutations.has(word)) {
      if (this.narrative) this.fail("ExtrapolationPanic：这里以让或取旧值的句式引用本文件的写入约定", token);
      const target = this.read(ACCESS);
      this.requireLocal(token);
      return this.node(token, mutations.get(word), target, ...armor);
    }
    if (this.narrative && numberValues.has(word)) return this.node(token, "数", numberValues.get(word));
    if (primitiveNames.has(word)) return this.node(token, "型", primitiveNames.get(word));
    if (this.narrative && word === "空回调") return this.node(token, "空引用");
    if (this.narrative && eventStates.has(word)) return this.node(token, eventStates.get(word));
    if (constants.has(word)) return this.node(token, constants.get(word));
    if (this.narrative && word === "一个空格") return this.node(token, "字符", " ");
    if (literals.has(word)) {
      const at = this.here();
      const value = this.quoted();
      if (word === "字符" && value.length !== 1) this.fail("字符须占一组 UTF-16 码元", at);
      return this.node(token, literals.get(word), value);
    }
    if (word.startsWith('"') || (this.narrative && word.startsWith("“"))) {
      this.cursor--;
      return this.node(token, "文字", this.quoted());
    }
    if (word === "逐行文字") return this.node(token, "文字", this.textRows());
    if (word === "非空并") {
      const properties = this.node(token, "属性条件组");
      return this.node(token, "按属性匹配", properties, this.read(ACCESS));
    }
    if (numberToken.exec(word)?.[0] === word) return this.node(token, "数", word);
    if (word === "名称") {
      const name = this.quoted();
      if (!identifiers.test(name)) this.fail("非法标识 " + name, token);
      return "$" + name;
    }
    if (this.narrative && word === "一份空表") return this.variant(token, "集合", []);
    if (this.narrative && narrativeLists.has(word) && (word !== "接收" || this.peek() === "（"))
      return this.readStyle(token, narrativeLists.get(word));
    if (listStyles.has(word)) return this.readStyle(token, listStyles.get(word));
    if (word === "以下标") return this.node(token, "隐式下标", this.argumentList(token, "下标组"));
    if (word === "数组长度为") {
      const args = this.readList();
      if (args.length !== 1) this.fail("数组长度只能有一项", token);
      return this.node(token, "数组维度", args[0]);
    }
    if (word === "原样") return this.node(token, "原文段", this.quoted());
    if (this.narrative && word === "附上" && this.peek().startsWith("“")) {
      return this.node(token, "原文段", this.quoted());
    }
    if (this.narrative && (word === "附上" || word === "附上原文")) {
      this.cursor--;
      return this.node(token, "原文段", this.quoted());
    }
    if (this.narrative && (word === "填入文字时用" || word === "填写")) {
      const value = this.read();
      const marks = ["格式照原文", "格式照字面", "对齐宽度为"];
      if (this.peek() === "、" && marks.includes(this.tokens[this.cursor + 1]?.word)) this.take();
      if (this.accept("对齐宽度为")) {
        return this.node(token, "插值段", value, this.node(token, "对齐宽度", this.read()));
      }
      if (this.peek() === "格式照原文" || this.peek() === "格式照字面") {
        const format = this.node(token, "原文段", this.quoted());
        return this.node(token, "插值段", value, this.node(token, "格式串", format));
      }
      return this.accept("并采用") ? this.node(token,"插值段",value,this.read()) : this.node(token,"插值段_2",value);
    }
    if (word === "插入") {
      const args = this.readList();
      if (args.length < 1 || args.length > 2) this.fail("插入点应有取值及至多一项格式", token);
      return this.node(token, args.length === 1 ? "插值段_2" : "插值段", ...args);
    }
    if (word === "根据") {
      const subject = this.read();
      if (this.narrative && this.peek().startsWith(alternativesOpening)) return this.readArticleCases(token, subject);
      this.expect("从下列情形取值");
      return this.variant(token, "选择值", [subject, ...this.readList()]);
    }
    if (this.narrative && word === "若为") {
      const pattern = this.readPatternList(token);
      this.expect("中的任意一项");
      const guard = this.peek() === "另需" ? this.read() : null;
      this.expect("、");
      this.expect("给出");
      const value = this.read();
      return guard ? this.node(token, "匹配分支_2", pattern, guard, value) : this.node(token, "匹配分支", pattern, value);
    }
    if (word === "遇到" || (this.narrative && word === "若值在")) {
      const pattern = word === "若值在" ? this.intervalPattern(token) : this.read();
      const guard = this.peek() === "另需" ? this.read() : null;
      if (this.narrative) this.accept("、");
      this.expect("给出");
      const value = this.read();
      if (guard) return this.node(token, "匹配分支_2", pattern, guard, value);
      return this.node(token, "匹配分支", pattern, value);
    }
    if (word === "一项为") {
      const type = this.read(ACCESS);
      if (this.accept("名叫")) return this.node(token, "元组字段", type, this.read(ACCESS + 1));
      return this.node(token, "元组字段_2", type);
    }
    if (word === "注解") {
      const name = this.read(ACCESS);
      if (this.peek() === "注解参数") return this.node(token, "平台注解_2", name, this.read());
      return this.node(token, "平台注解", name);
    }
    if (word === "执行此过程" || word === "接下来就这样做" || (this.narrative && ["收到", "收到这些参数", "调用时给出", "调用时这样做"].includes(word))) {
      let params;
      if (word === "收到" || word === "收到这些参数") {
        if (word === "收到这些参数" || this.peek() === "（") {
          const items = this.readList().map(item => typeof item === "string" ? this.node(token, "形参_2", item) : item);
          const style = listStyles.get("接收参数");
          params = families.get(style.id).size > 0 ? this.variant(token, style.id, items) : this.node(token, style.id, ...items);
        } else {
          const subject = this.read(ACCESS);
          if (this.accept("发来的")) {
            const notice = this.read(ACCESS + 1);
            this.expect("时");
            this.expect("、");
            return this.finishAssignment(token, "累加", subject, this.articleEventHandler(token, notice));
          }
          params = this.node(token, "形参_2", subject);
        }
      } else if (word.startsWith("调用时")) {
        params = this.variant(token, "参数表", []);
      } else params = this.read();
      const id = params[0] === "形参_2" ? "单参过程" : "委托过程";
      const narrative = word === "接下来就这样做";
      const gives = word.startsWith("收到") ? "后给出" : narrative ? "然后给出" : "退回";
      const proceeds = word.startsWith("收到") ? "后这样做" : narrative ? "接着办" : "依次办理";
      if (word.startsWith("收到") && this.accept("后")) {
        this.expect("、");
        return this.node(token, id, params, this.read());
      }
      if (word === "调用时给出" || this.accept(gives)) return this.node(token, id, params, this.read());
      if (word !== "调用时这样做") this.expect(proceeds);
      return this.node(token, id, params, this.readCallbackCode(token));
    }
    const expression = (this.narrative && narrativePrefixes.get(word)) || readOps.get(word);
    if (expression) {
      const args = [];
      for (const part of expression.rest) {
        if (typeof part === "number") args.push(this.read(part));
        else this.expect(part);
      }
      if (expression.id === "转型") args.reverse();
      return this.node(token, expression.id, ...args);
    }
    const name = parseNesIdentifier(word, { narrative: this.narrative });
    if (name === undefined) this.fail("未登记的 NES 专名 " + word, token);
    if (reserved.has(word) || (this.narrative && narrativeReserved.has(word)) || separators.has(word) || !identifiers.test(name))
      this.fail("此处需要表达式，遇到 " + word, token);
    return "$" + name;
  }

  /** 保留事件的来源参数位置，并按需要为通知参数取名。 */
  articleEventHandler(token, received, invokeNamedAction = false) {
    const sender = this.node(token, "形参_2", "$_");
    const event = this.node(token, "形参_2", received);
    const parameters = this.variant(token, "参数表", [sender, event]);
    let action = findArticleCallback(this.peek(), 0) ? this.readCallbackCode(token) : this.read();
    if (invokeNamedAction && typeof action === "string")
      action = this.node(token, "先灰度再放量", this.approval(token), action, this.node(token, "实参组"));
    return this.node(token, "委托过程", parameters, action);
  }

  /** 按界面动作连接事件，拖放通知可以在动作执行前命名。 */
  readArticleEvent(token, event) {
    this.expect("、");
    let received = "$_";
    if (this.accept("收到的通知记作") || this.accept("将收到的通知记作")) {
      received = this.read(ACCESS + 1);
      if (!this.accept("、")) this.expect("。");
    }
    return this.finishAssignment(token, "累加", event, this.articleEventHandler(token, received, true));
  }

  /** 读取需要多句处理的回调，保留回调起点和作用范围。 */
  readCallbackCode(token) {
    const body = this.take();
    const article = findArticleCallback(body.word, 0);
    if (!article && !body.word.startsWith("「")) this.fail("请写下接收参数后的正文", body);
    if (!this.parseBody) this.fail("嵌入过程需要语句读取入口", token);
    const text = article ? body.word.slice(article.bodyStart, article.bodyEnd) : body.word.slice(1, -1);
    return this.parseBody(text, {
      line: body.line,
      column: body.column + (article?.bodyStart ?? 1),
      article: !!article,
      locate: this.locate,
    });
  }

  /** 只在委托存在时调用，保留实际传入参数及本次校验。 */
  conditionalDelegateCall(token, listener) {
    const target = this.node(token, "绑定成员", "$Invoke");
    const argumentsList = this.argumentList(token, "实参组", [this.read()]);
    const call = this.node(token, "先灰度再放量", this.approval(token), target, argumentsList);
    return this.node(token, "有值时访问", listener, call);
  }

  /** 在最低优先级允许的范围内接续运算符。 */
  read(minimum = CHOICE) {
    this.depth++;
    if (this.depth > MAX_DEPTH) this.fail("表达式嵌套超过 " + MAX_DEPTH + " 层");
    let lhs = this.prefix(this.take());
    while (minimum <= ACCESS) {
      const token = this.here();
      if (this.narrative && controlEventTriggers.has(token.word)) {
        this.take();
        const event = this.node(token, "成员", lhs, controlEventTriggers.get(token.word));
        lhs = this.readArticleEvent(token, event);
        continue;
      }
      if (this.narrative && (this.accept("为真") || this.accept("为高电平"))) continue;
      if (this.narrative && (this.accept("为假") || this.accept("为低电平") || this.accept("这一判断不成立"))) {
        lhs = this.node(token, "并非", lhs);
        continue;
      }
      if (this.narrative && this.accept("占用的字节数")) {
        lhs = this.node(token, "型别宽度", lhs);
        continue;
      }
      const update = this.narrative && updateValues.get(token.word);
      if (update) {
        this.take();
        this.requireLocal(token);
        lhs = this.node(token, update, lhs, ...armor);
        continue;
      }
      if (this.narrative && this.accept("若已注册便传入")) {
        lhs = this.conditionalDelegateCall(token, lhs);
        continue;
      }
      if (this.narrative && minimum <= 9 && this.accept("经")) {
        const mask = this.read();
        this.expect("筛选后保留的位全为零");
        const selected = this.node(token, "括定", this.node(token, "位与", lhs, mask));
        lhs = this.node(token, "等同于", selected, this.node(token, "数", "0"));
        continue;
      }
      if (this.narrative && this.accept("是否以")) {
        const prefix = this.read();
        this.expect("开头");
        this.accept("、");
        this.expect("比较方式为");
        const comparison = this.read(ACCESS);
        const target = this.node(token, "成员", lhs, "$StartsWith");
        const parameters = this.argumentList(token, "实参组", [prefix, comparison]);
        lhs = this.node(token, "先灰度再放量", this.approval(token), target, parameters);
        continue;
      }
      if (this.narrative && (this.accept("有值便读") || this.accept("有值便审办") || this.accept("存在时请它"))) {
        const binding = this.node(token, "绑定成员", this.read(ACCESS + 1));
        const access = token.word === "有值便读" ? binding : this.approvedCall(token, this.approval(token), binding);
        lhs = this.node(token, "有值时访问", lhs, access);
        continue;
      }
      if (this.narrative && (token.word === "调用" || token.word === "存在时调用") && this.tokens[this.cursor + 1].word.startsWith("「")) {
        this.take();
        lhs = this.readNamedAction(token, lhs);
        continue;
      }
      if (this.narrative && ["取出的", "取得的", "查看的", "转换所得的"].includes(token.word)) {
        this.take();
        lhs = this.readExtractedValue(token, lhs);
        continue;
      }
      if (this.narrative && this.accept("中从偏移")) {
        lhs = this.readByteSpan(token, lhs);
        continue;
      }
      if (this.narrative && minimum <= UNARY && this.accept("按下列各项组成")) {
        lhs = this.node(token, "分配数组_2", lhs, this.readStyle(token, listStyles.get("各格初值为")));
        continue;
      }
      if (this.narrative && minimum <= 10 && (this.accept("左移") || this.accept("右移"))) {
        const distance = this.read(11);
        this.expect("位");
        lhs = this.node(token, token.word, lhs, distance);
        continue;
      }
      if (this.narrative && minimum <= 7 && (this.accept("按") || this.accept("按掩码") || this.accept("依次按"))) {
        const masks = token.word === "依次按" ? this.readList() : [this.read(8)];
        this.expect(token.word === "按掩码" ? "保留下来的位" : "保留对应位");
        for (const mask of masks) lhs = this.node(token, "位与", lhs, mask);
        continue;
      }
      if (this.narrative && minimum <= 9 && this.accept("不在以下名单")) {
        const alternatives = this.readPatternList(token);
        const pattern = this.node(token, "反向模式", this.node(token, "括定模式", alternatives));
        lhs = this.node(token, "匹配模式", lhs, pattern);
        continue;
      }
      if (this.narrative && minimum <= 9 && this.accept("是下列值之一")) {
        lhs = this.node(token, "匹配模式", lhs, this.readPatternList(token));
        continue;
      }
      if (this.narrative && minimum <= 9 && (this.accept("为") || this.accept("既不为"))) {
        const first = this.node(token, "常量模式", this.read(10));
        const negative = token.word === "既不为";
        this.expect(negative ? "也不为" : "或");
        const second = this.node(token, "常量模式", this.read(10));
        const either = this.node(token, "或模式", first, second);
        const pattern = negative ? this.node(token, "反向模式", this.node(token, "括定模式", either)) : either;
        lhs = this.node(token, "匹配模式", lhs, pattern);
        continue;
      }
      if (this.narrative && minimum <= 9 && this.accept("在")) {
        lhs = this.node(token, "匹配模式", lhs, this.intervalPattern(token));
        continue;
      }
      if (this.narrative && this.accept("已提供")) {
        const empty = this.node(token, "常量模式", this.node(token, "空引用"));
        lhs = this.node(token, "匹配模式", lhs, this.node(token, "反向模式", empty));
        continue;
      }
      if (this.narrative && this.accept("还有内容")) {
        lhs = this.node(token, "并非", this.node(token, "成员", lhs, "$IsEmpty"));
        continue;
      }
      if (this.narrative && this.accept("接着审办")) {
        const proof = this.approval(token);
        const target = this.node(token, "成员", lhs, this.read(ACCESS + 1));
        lhs = this.approvedCall(token, proof, target);
        continue;
      }
      if (this.narrative && minimum <= UNARY && (this.accept("换成") || this.accept("换成的"))) {
        lhs = this.node(token, "转型", this.read(ACCESS), lhs);
        continue;
      }
      if (this.narrative && (this.accept("第") || this.accept("中"))) {
        const index = this.read();
        if (!(this.accept("号格") || this.accept("格") || this.accept("所指的那一格"))) this.expect("的这段");
        lhs = this.node(token, "取格", lhs, this.argumentList(token, "下标组", [index]));
        continue;
      }
      const bitTest = this.narrative && bitTests.get(token.word);
      if (bitTest) {
        this.take();
        const [comparison, mask] = bitTest;
        const bit = this.node(token, "位与", lhs, this.node(token, "数", mask));
        lhs = this.node(token, comparison, this.node(token, "括定", bit), this.node(token, "数", "0"));
        continue;
      }
      if (this.narrative && lowBitMasks.has(token.word)) {
        this.take();
        lhs = this.node(token, "位与", lhs, this.node(token, "数", lowBitMasks.get(token.word)));
        continue;
      }
      if (this.narrative && this.accept("中索引为")) {
        const index = this.read();
        this.expect("的一格");
        lhs = this.node(token, "取格", lhs, this.argumentList(token, "下标组", [index]));
        continue;
      }
      if (this.narrative && this.accept("的各索引")) {
        lhs = this.node(token, "取格", lhs, this.argumentList(token, "下标组"));
        continue;
      }
      if (this.accept("按下标")) {
        lhs = this.node(token, "取格", lhs, this.argumentList(token, "下标组"));
        continue;
      }
      if (this.accept("可为空")) {
        lhs = this.node(token, "可空类型", lhs);
        continue;
      }
      if (this.narrative && this.accept("用到元素类型")) {
        const types = [this.read(UNARY)];
        while (this.accept("以及")) types.push(this.read(UNARY));
        const argumentsNode = families.get("类型实参").size === 0 ? this.node(token,"类型实参",...types) : this.variant(token,"类型实参",types);
        lhs = this.node(token, "泛型名", lhs, argumentsNode);
        continue;
      }
      if ((this.narrative && this.accept("用到类型")) || this.accept("应用类型参数")) {
        const types = this.readStyle(token, listStyles.get("类型参数"));
        lhs = this.node(token, "泛型名", lhs, types);
        continue;
      }
      if (this.accept("数组")) {
        const inferred = this.node(token, "推断维度");
        const dimension = this.node(token, "数组维度", inferred);
        lhs = this.node(token, "数组类型", lhs, dimension);
        continue;
      }
      const rank = this.narrative && inferredRanks.get(token.word);
      if (rank) {
        this.take();
        const dimensions = Array.from({length:rank},()=>this.node(token,"数组维度",this.node(token,"推断维度")));
        lhs = this.variant(token,"数组类型",[lhs,...dimensions]);
        continue;
      }
      if (this.accept("数组长度为")) {
        const dimensions = this.readList(true).map((item) => this.node(token, "数组维度", item));
        lhs = this.variant(token, "数组类型", [lhs, ...dimensions]);
        continue;
      }
      const joinedBit = this.narrative && joinedBitOps.get(token.word);
      const operator = joinedBit ? [joinedBit, binaryNames.get(joinedBit)[1]] : (this.narrative && proseArithmetic.get(token.word)) || binary.get(token.word);
      if (!operator || operator[1] < minimum) break;
      this.take();
      lhs = this.node(token, operator[0], lhs, this.read(operator[1] + 1));
    }
    this.depth--;
    return lhs;
  }

  /** 完整读取一个表达式，原行内的每个词都必须有明确用途。 */
  parse() {
    const expression = this.read();
    if (this.peek() !== "") this.fail("表达式末尾有多余内容 " + this.peek());
    return expression;
  }

  /** 读出区间两端和包含规则，比较和按值分支共用同一种匹配。 */
  intervalPattern(token) {
    const low = this.read();
    this.expect("至");
    const high = this.read();
    const end = this.take();
    const bounds = intervalBounds.get(end.word);
    if (!bounds) this.fail("在范围末尾说明是否包含两端", end);
    return this.boundedInterval(token, low, high, bounds);
  }

  /** 将键帽上的名称作为键码枚举成员，用它们界定包含两端的范围。 */
  keyboardCodePattern(token) {
    const low = this.node(token, "成员", "$Keys", this.read(ACCESS + 1));
    this.expect("与");
    const high = this.node(token, "成员", "$Keys", this.read(ACCESS + 1));
    this.expect("之间的按键");
    this.expect("、");
    this.expect("包含两端");
    return this.boundedInterval(token, low, high, intervalBounds.get("之间含两端"));
  }

  /** 最终的匹配同时满足上下界，保留各端自己的包含规则。 */
  boundedInterval(token, low, high, [lowerKind, upperKind]) {
    const lower = this.node(token, lowerKind, low);
    const upper = this.node(token, upperKind, high);
    return this.node(token, "与模式", lower, upper);
  }
}

/** 将中文表达式读为托管编译树，同时保留原文位置。 */
export function parseExpression(source, { line = 1, column = 1, locate, parseBody, policy, narrative = policy !== undefined, formulas } = {}) {
  return new ExpressionReader(source, { line, column, locate, parseBody, policy, narrative, formulas }).parse();
}

/** 读取上一段说明，只有后一句实际引用的表达式会进入托管树。 */
export function parseArticleDefinition(source, options, kind) {
  const reader = new ExpressionReader(source, { ...options, narrative: true, formulas: new Map(options.formulas) });
  if (kind === "各段") return reader.node(reader.here(), "插值文字", ...reader.readArticleSentences(true));
  if (kind === "核对项目") return reader.readArticleChecks();
  return reader.readArticleCalculation();
}
