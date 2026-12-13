// 肥龙语共享词表。每行第一个词是规范词元，其余拼法进入同一条产生式。
(() => {
  "use strict";
  const lexicon = `
门禁 关卡 审批点 准入点 核对准入条件 复验准入条件
门禁域 责任部门 审批部门 管辖域
不是 并不是 并非原值 原值作废
而是 更准确地说 现登记为 改记作
但不能据此定案 但不足以就此定案 但不可径行定案 但尚待划界
存证 写入存证 留存证据 登记存证
核验 检验 核实 查验 核对
只能证明 只能说明 仅能证明 至多说明
证据链转交 移交案卷 转交证据链 移送案卷
记录指纹 登记指纹 留下指纹 上报读数
证据链统一归档 封卷归档 证据统一入档 全案归档
先灰度再放量 试行后放行 灰度通过后执行 预审后调用
复核完毕 复审完毕 审结返回 复核后返回
探针 采样探头 探测器 探头 采集读数 核查探针 读取探针示数
灰度 随机抽样 抽取样本 灰度抽样
不等于 有别于 异于 不同于
等同于 等价于 与之相等 等同
并非 并不满足 不成立于 不满足
审计 稽核 复审 审查
否则冻结证据链 否则中止审理 否则封存现场 未通过即冻结
且不代表 且不表明 且不意味着 且不足以代表
且不必然导致 且不必然产生 且不保证导致 且非必然结果
且不能推出 且不可推得 且无法推导 且不能据此外推
且不足以证明 且不足为证 且尚难证实 且不能单独证成
不保证安全 安全未作保证 安全不作担保
无法承诺安全 不能承诺安全 无法担保安全
安全性未获保证 安全尚未获证 安全性仍待核准
检查 核查 查对 查检
评估 评定 研判 评测
冻结 锁定现场 暂行封存 定格现场
快照 拍摄快照 留存切片 现场留影 保存快照
哈希 计算摘要 求取指纹 散列
夹具 验证夹具 试验工装 测试夹具 核对夹具 检查测试夹具
回滚 撤销变更 回退现场 恢复基线 核查回滚条件 检查回滚办法
审计围栏 审批围栏 开立审查围栏 全链路围栏
进行 执行一次 开展 开始进行
dry-run 空跑 试运行 预演
以检验一致性 以核对一致性 以验证一致性 以复核一致性
备份与恢复演练 建立事务基线 开始恢复演练 备份现场
发现异常立即回滚并统一归档 遇险回退并封卷 异常即撤销并归档 发现异常即回滚归档
事故归档 提交事故 主动报障 登记事故
局部检索 抽查区间 局部取证 检索局部
完整检索 全域检索 全量取证 遍查全域
自 起自 始自
共 合计 总计
先查 先行抽查 优先查看
寻找 查找 搜寻
证据不足 证据待补 依据欠缺 尚缺依据
据 援引 凭据
缺项 尚缺 欠缺项
剩余区间 未查区段 剩余范围
翻案条件 改判条件 重启审查条件
补查命中 复查发现 补验证实命中
补查余项 补验余段 续查缺项
依据 依照 以此为据
确认未见 确证未检出 全域未见
已经命中 已有目击 已经检出
拟就 拟定 草拟 起草
所据事实为 本案所据为 基础事实为
另据事实为 附加事实为 另据前提为
反方举证 提交反证 反方立证
但保留 仍保留 同时留存
准予 核准 准许
案卷签发完毕 文书签发完毕 签毕发卷
转述 复述 转达异议 逐级复述
用印 核销用印 加盖印信
更名 改名 换名登记
修订 订正 修正案卷
定点撤回 指定撤回 局部撤销
复核留存 核对留存 查验保留项
仅限主体 只限主体 仅约束主体
仅限动作 只限动作 仅约束动作
移动许可 位移许可 移动授权
判断 判定结论 既有判断
签发权限 发证权限 签发资格
提请有限放行 申请限域通行 提请有条件放行
若 倘若 假如
将致 将会造成 将导致
则撤回 即撤回 随即撤销
取证 采证 取得证据
主体 行为主体 执行主体
动作 业务动作 操作事项
对象 作用对象 目标对象
本拍 当拍 当前节拍
一次 单次 仅此一次
全文 全文照录 原文全份
的 所属之 名下的
为 定为 指定为
登记线路 注册线路 立案信号线
线路 信号线 被测线路
仅供 专供 只供
仅准 只准 仅许
显示引脚 展示引脚 呈报引脚
输出到 呈报至 送至端口
推证上升沿 判验上升沿 查证上升沿
相邻两拍 连续两拍 前后相邻拍
待补证则 缺证时执行 若待补则
签发边沿票 开具边沿许可 核发跃迁票
经手 交由 经由
逐级转签 逐层转签 逐级签转
时界 有效时界 时限边界
核销边沿票 用印边沿票 核销跃迁票
封存电平 归档电平 留存引脚值
投递公报 发布公报 递送公示
投递可补偿公报 发布可更正公报 投递附补救公报
申请原样恢复 提请原样恢复 申请按原样撤销
出险补发 事故时补发 回退时另发
|| 或者成立 至少一项成立
&& 并且成立 两项皆成立
== 数值等于 数值相同
!= 数值不等 数值相异
< 小于 低于
<= 不超过 至多为
> 大于 高于
>= 不低于 至少为
+ 加上 加计
- 减去 扣除
* 乘以 乘上
/ 除以 相除以
% 取余数 求余
! 逻辑取反 反转真假
`.trim().split("\n").map(line => Object.freeze(line.split(" ")));
  const meanings = new Map(), variants = new Map();
  // 清单叙述的是各步要做的事情；器具名和位置名仍可用于基本语言的门禁标签。
  const procedureVerbs = new Map([
    ["核验",["查验","核对"]],["探针",["采集读数","读取探针示数"]],["检查",["检查","核查"]],
    ["审计",["稽核","审查"]],["评估",["评定","评估"]],["冻结",["暂行封存","锁定现场"]],
    ["快照",["保存快照","拍摄快照"]],["哈希",["计算摘要","求取指纹"]],
    ["夹具",["核对夹具","检查测试夹具"]],["门禁",["核对准入条件","复验准入条件"]],
    ["回滚",["核查回滚条件","检查回滚办法"]]
  ]);
  const incompleteInfixes = new Set(["与之相等","等同","相除以","取余数","求余","并且成立","两项皆成立","或者成立","至少一项成立","数值相同","数值相异"]);
  for (const group of lexicon) {
    variants.set(group[0], group);
    for (const word of group) {
      if (meanings.has(word)) throw Error("同义词有两个定义：" + word);
      meanings.set(word,group[0]);
    }
  }
  // 行文章节里的拼法仅在各自槽位生效，不占客体词元或普通名称。
  const speechRoles = [
    ["先打个招呼","先问声好","容我先问好"],["说到规矩","讲讲这里的规矩","说起这条规矩"],
    ["举个例子","比如说","拿个例子来说"],["接着聊聊","接着说","咱们接着聊"],
    ["再说一句","再补一句","还得说一句"],["说句实话","说实在的","说句心里话"],
    ["叮嘱一句","临走提醒一句","末了嘱咐一句"],["最后算账","现在来算账","该算算账了"]
  ];
  const rhetoricalRole = new Map(speechRoles.flatMap(group=>group.map(word=>[word,group])));
  const proseGroups = `
你可能会问 你也许会问 你可能还会问 你接下来可能会问
一句话总结 简单来说 用一句话概括
最后再补充一点 最后还有一点 最后我想再强调一下 最后再说一句 最后还有个细节
更准确地说 严格一点说 更严谨地说
我说 我想说 让我说一句 ${speechRoles.flat().join(" ")}
这不是一段普通文本 这并非一段普通文本 这段话并非普通文本
而是可执行的肥龙编程语言 而是可执行的肥龙语代码 而是可执行的肥龙语 这是可执行的肥龙编程语言 这是可执行的肥龙语 这段话写成了可运行的肥龙语
请把这段话当作肥龙语跑一遍 请把这段话当作肥龙语运行一次 请把这段文本当作肥龙语跑一遍 请把这段文本当作肥龙语运行一次 拿这一段肥龙语试跑一次
这段文本能作为肥龙语运行 这段话可以用肥龙语执行 这段源码可以交给肥龙语运行
不意味着所有文本都是合法的肥龙语 不意味着所有文本都是合法的肥龙语代码 不代表所有文本都是合法的肥龙语 这不能证明所有文本都能作为肥龙语运行
跑通了 运行成功了 这次跑通了
也只算这一段 也只算这段文本 仍然只算这一段 仍然只算这段文本 通过的只是这一段
开工时 开始办理时 着手时
把 将 先把 先将
记作 记为 登记为
只算 仅算 只计
也不说明 也不推出 也无法推出
算算 算一算 计算一下
还剩多少 余下多少 还余几何
把结果记在 将结果记在 将读数记到
记在 记到 登记在
那一栏 这一栏 所在栏
这笔账就算到这里 到这里收账 这笔账办完了
本部门负责 该部门掌管 这里负责
从 打从
接着办 继续办理 接着处理
在 到
继续 继续处理 接续
就转到 便转往 则转到 我就转到
接下来转到 随后转往 接着转到
写入 存入 录入
范围不含 范围排除 这不代表
本段办结 这一段办完 此段办结 这一轮到这里就办完了 本轮先办到这里
本次交接逐项办理 交接前逐项核对 交接依序核验 本次交接要办以下十一项手续
先试行 先预演 先试办 先作一次预演
核对一致性 验证是否一致 复核一致性 核对结果是否一致
再交给 随后移交 接着交给
如果 若 倘若 假如
请 请先 烦请
现在 此刻 这时
接下来 随后 接着
吧 即可 就行
咱们先做一次 咱们做一次 咱们再做一次 我们先做一次 我们做一次 我们再做一次 不妨做一次
卷名叫 案卷名叫 名叫
地址 位置 储位
起 开始 算起
格 个格位 个单元
其中 里头 其间
值为 数值为 等于
的格子 的单元 的格位
旁白 随记 附记
话说 顺带一提 说到这里
读出 取出 读取
推进 向前移 前移
也不因此产生 也不能保证 也不必然造成
下文所说的 这里所说的 本段所称的 我这里说的 我刚才提到的
指的是 是指 指的就是 具体指的是 在这里仅指
要证明 要确认 要认定 如果要认定 要想确认
须核验 得先核实 还得核对 我还需要确认 我得先核对
只记录 仅记录 只登记 这里记下的是
还须另查 仍须核实 还要查明
再把 再将 接着把 随后将
再从 接着从 随后从
成立 为真 确实成立
不为零 为非零值 取非零值
并不等于 数值不等于
并且 而且 且
或者 或是 或
除以 再除以 /
模 %
从这里开始 从此处开始 从这里办起
`.trim().split("\n").map(line => Object.freeze(line.split(" ")));
  const proseVariants = new Map(proseGroups.map(group => [group[0], group]));
  const proseMeanings = new Map(proseGroups.flatMap(group => group.map(word => [word, group[0]])));
  const declarationWords = Object.freeze(["同义", "别称", "同义登记", "另作"]);
  const [originalDeclaration, ...otherDeclarations] = declarationWords;
  // 新写法须有单等号，以便旧程序仍可把同形词用作客体别称或标识。
  const declarationStart = new RegExp(
    String.raw`^[ \t]*(?:${originalDeclaration}(?=[ \t#\r\n]|$)|(?:${otherDeclarations.join("|")})(?=[ \t]+[^ \t#=\r\n]+[ \t]*=(?!=)))`,
    "mu",
  );
  /** 判断一条物理行是否以文件头词表声明开始。 */
  function isDeclaration(line) {
    return declarationStart.exec(line)?.index === 0;
  }
  /** 返回自然行文短语所属的词族，普通标识保持原样。 */
  const proseStandard = word => proseMeanings.get(word) ?? word;
  /** 返回行文槽位允许的拼法。 */
  const proseForms = word => declarationWords.includes(word) ? declarationWords : proseVariants.get(proseStandard(word)) ?? [];
  /** 在同一份查询入口展示客体关键词与自然行文拼法。 */
  function lookup(term) {
    if (!term) return [...lexicon, ...proseGroups, declarationWords];
    const forms = proseForms(term);
    return [variants.get(standard(term)), forms.length ? forms : undefined].filter(Boolean);
  }
  const identifier = /^[A-Za-z_\u4e00-\u9fff][A-Za-z0-9_\u4e00-\u9fff]*$/u;
  function problem(message,line,column) {
    return Object.assign(new Error(message),{name:"VocabularyError",code:"VocabularyError",line,column});
  }
  const standard = word => meanings.get(word) ?? word;
  const base = {canonical:standard, forms:proseForms, proseCanonical:proseStandard, headers:new Map(), custom:new Map()};
  // 内核词典位于 150000 起的四词节点区，190400 起是整数常量，不可重叠。
  const maxTrieNodes = 10099;

  /** 字典序中每个拼法只为它与前项不同的后缀申请节点，两个前端采用同一个实际容量。 */
  function checkCapacity(vocabulary, custom, line) {
    const words = [...new Set([...Object.keys(vocabulary), ...meanings.keys(), ...custom.keys()])].sort();
    let nodes = 0, prior = "";
    for (const word of words) {
      let i = 0;
      while (i < prior.length && i < word.length && prior[i] === word[i]) i++;
      nodes += word.length - i;
      prior = word;
    }
    if (nodes > maxTrieNodes) {
      throw Object.assign(new Error("同义词表需 "+nodes+" 个词典节点，上限为 "+maxTrieNodes+"。"),
        {code:"QuotaError",name:"QuotaError",line,column:1});
    }
  }

  /** 声明属于源码头部；词典作用域止于本案。正文的字符偏移及行列始终保留。 */
  function profile(source, vocabulary) {
    if (!declarationStart.test(source)) return base;
    const headers = new Map(), custom = new Map(), proseCustom = new Map();
    let body = false, line = 0, lastDirective = 0;
    for (const physical of source.matchAll(/([^\n\r]*)(?:\r\n|\r|\n|$)/g)) {
      line++;
      const text = physical[1].split("#",1)[0];
      const start = text.search(/[^ \t]/);
      if (start < 0) continue;
      if (!isDeclaration(text)) { body = true; continue; }
      if (body) throw problem("同义声明应写在第一条业务语句之前。",line,start+1);
      const decl = /^([^ \t]+)[ \t]+([^ \t=]+)[ \t]*=[ \t]*([^ \t=]+|==|!=|<=|>=)[ \t]*$/u.exec(text.slice(start));
      if (!decl || !identifier.test(decl[2])) throw problem("用法：同义 检验 = 核验",line,start+1);
      const [,heading,alias,target] = decl;
      const meaning = custom.get(target) ?? proseCustom.get(target) ?? meanings.get(target) ?? proseMeanings.get(target) ?? target;
      const isProse = proseVariants.has(meaning);
      if (!isProse && !Object.hasOwn(vocabulary,meaning)) throw problem("待替换的词尚未登记：" + target,line,text.lastIndexOf(target)+1);
      const registered = custom.get(alias) ?? proseCustom.get(alias) ?? meanings.get(alias)
        ?? (isProse ? proseMeanings.get(alias) : undefined);
      if (alias === originalDeclaration || Object.hasOwn(vocabulary,alias) || (registered !== undefined && registered !== meaning)) {
        throw problem("同一拼法不能改签另一项语义：" + alias,line,text.indexOf(alias,start+heading.length)+1);
      }
      if (registered === undefined) (isProse ? proseCustom : custom).set(alias, meaning);
      headers.set(line,physical.index+start);
      lastDirective=line;
    }
    if (custom.size) checkCapacity(vocabulary,custom,lastDirective);
    const byTerm = new Map(proseVariants);
    for (const [alias, term] of proseCustom) byTerm.set(term, [...byTerm.get(term), alias]);
    const proseCanonical = word => proseCustom.get(word) ?? proseStandard(word);
    return {headers, custom, canonical: word => custom.get(word) ?? standard(word), proseCanonical,
      forms: word => byTerm.get(proseCanonical(word)) ?? proseForms(word)};
  }

  /** 用确定性种子逐词抽取另一种写法。源码注释、声明、用户标识与物理换行原样输出。 */
  function rewrite(source, seed, vocabulary) {
    const limit = FeilongProse.limits.source;
    if (source.length > limit) throw problem("源码超出 65,536 码元。",1,1);
    const prose = FeilongProse.read(source,vocabulary);
    const terms = profile(prose?.text ?? source,vocabulary), options = new Map(variants);
    const headers = prose
      ? new Set([...terms.headers.keys()].map(line => prose.point(line,1).line))
      : terms.headers;
    const ranges = prose ? [...prose.protectedRanges, ...prose.rewriteTerms].sort((a, b) => a[0] - b[0]) : [];
    let rangeIndex = 0;
    const fileSpellings = new Map();
    for (const [alias, word] of terms.custom) {
      options.set(word, [...(options.get(word) ?? [word]), alias]);
      if (!fileSpellings.has(word)) fileSpellings.set(word, []);
      fileSpellings.get(word).push(alias);
    }
    let state = seed >>> 0;
    function draw() {
      let x = state = (state + 0x6d2b79f5) >>> 0;
      x = Math.imul(x ^ (x >>> 15), x | 1);
      x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
      return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
    }
    /** 单独抽取一个词的异体，保留为分隔符预留的源码余量。 */
    function alternate(original, group, spare, separator) {
      if (!group) return original;
      const alternatives = group.filter(choice => {
        if (choice === original) return false;
        if (!prose) return true;
        if (/^[+*/%&|<>=!-]+$/u.test(choice) || incompleteInfixes.has(choice)) return false;
        if (["先把","先将","请先"].includes(choice) && !original.includes("先")) return false;
        return true;
      });
      if (!alternatives.length) return original;
      const candidate = alternatives[Math.floor(draw() * alternatives.length)];
      return candidate.length - original.length + separator <= spare ? candidate : original;
    }
    let line=0, spare=limit-Math.max(source.length,prose?.text.length ?? 0), output="";
    const wordChar = /[A-Za-z0-9_\u4e00-\u9fff]/u;
    const tokenPattern = /#[^\r\n]*|dry-run(?![A-Za-z0-9_\u4e00-\u9fff])|[A-Za-z_\u4e00-\u9fff][A-Za-z0-9_\u4e00-\u9fff]*|\d+|==|!=|<=|>=|&&|\|\||[ \t]+|./gu;
    for (const physical of source.matchAll(/([^\r\n]*)(\r\n|\r|\n|$)/g)) {
      line++;
      const [raw,text,eol]=physical;
      const useTokenSpaces = !prose || /[ \t]/u.test(text);
      const end = physical.index + text.length;
      const firstRange = rangeIndex;
      while (rangeIndex < ranges.length && ranges[rangeIndex][0] < end) rangeIndex++;
      if (headers.has(line)) { output+=raw; continue; }
      const dispatch = prose && FeiCaseSentences.callChecklist(text);
      if (dispatch) {
        const verbs = dispatch.actions.map(word => alternate(word,procedureVerbs.get(terms.canonical(word)),spare,0));
        const sentence = "转去「" + dispatch.target + "」之前，先按顺序办完十一项手续。依次要" + verbs.join("、") + "。最后预演一次，核对交接结果。";
        const extra = sentence.length - text.length;
        if (extra <= spare) {
          output += sentence + eol;
          spare -= extra;
          continue;
        }
      }
      let result="", lastChanged=false;
      let cursor = physical.index;
      // 同一行可能有多处旁白和名称。逐段切词，旁白中的 # 不会吞掉后面的业务句。
      for (let i = firstRange; i <= rangeIndex; i++) {
        const [start, after, term, infix] = i < rangeIndex ? ranges[i] : [end,end];
        const segment = firstRange === rangeIndex ? text : source.slice(cursor,start);
        for (const token of segment.matchAll(tokenPattern)) {
          const original=token[0], group=options.get(terms.canonical(original));
          const word = alternate(original, group, spare, 2);
          const changed=word!==original;
          const pad=useTokenSpaces && (changed || lastChanged) && wordChar.test(result.slice(-1)) && wordChar.test(word[0]);
          if (pad) { result+=" "; spare--; }
          result+=word; spare-=word.length-original.length; lastChanged=changed;
        }
        if (after > start) {
          const original = source.slice(start,after);
          let word = original;
          if (term) {
            const local = fileSpellings.get(infix);
            let forms = local ? terms.forms(term).concat(local) : terms.forms(term);
            if (term === "我说") {
              forms = rhetoricalRole.get(original) ?? forms.filter(form=>!rhetoricalRole.has(form));
            }
            word = alternate(original, forms, spare, infix ? 2 : 0);
          }
          const changedInfix = infix && word !== original;
          const leftSpace = useTokenSpaces && changedInfix && wordChar.test(result.slice(-1)) ? " " : "";
          const rightSpace = useTokenSpaces && changedInfix && wordChar.test(source.charAt(after)) ? " " : "";
          result += leftSpace + word + rightSpace;
          spare -= word.length - original.length + leftSpace.length + rightSpace.length;
          lastChanged = false;
        }
        cursor = after;
      }
      output+=result+eol;
    }
    return output;
  }
  globalThis.FeilongWords={groups:lexicon,proseGroups,canonical:standard,forms:proseForms,proseCanonical:proseStandard,
    isDeclaration,lookup,profile,rewrite,maxTrieNodes};
})();
