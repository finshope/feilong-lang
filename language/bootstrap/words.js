// 肥龙语共享词表。每行第一个词是规范词元，其余拼法进入同一条产生式。
(() => {
  "use strict";
  const lexicon = `
门禁 关卡 审批点 准入点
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
探针 采样探头 探测器 探头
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
快照 拍摄快照 留存切片 现场留影
哈希 计算摘要 求取指纹 散列
夹具 验证夹具 试验工装 测试夹具
回滚 撤销变更 回退现场 恢复基线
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
  for (const group of lexicon) {
    variants.set(group[0], group);
    for (const word of group) {
      if (meanings.has(word)) throw Error("同义词有两个定义：" + word);
      meanings.set(word,group[0]);
    }
  }
  const identifier = /^[A-Za-z_\u4e00-\u9fff][A-Za-z0-9_\u4e00-\u9fff]*$/u;
  function problem(message,line,column) {
    return Object.assign(new Error(message),{name:"VocabularyError",code:"VocabularyError",line,column});
  }
  const standard = word => meanings.get(word) ?? word;
  const base = {canonical:standard, headers:new Map(), custom:new Map()};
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
    if (!/(?:^|[\r\n])[ \t]*同义(?:[ \t]|$)/mu.test(source)) return base;
    const headers = new Map(), custom = new Map();
    let body = false, line = 0, lastDirective = 0;
    for (const physical of source.matchAll(/([^\n\r]*)(?:\r\n|\r|\n|$)/g)) {
      line++;
      const text = physical[1].split("#",1)[0];
      const start = text.search(/[^ \t]/);
      if (start < 0) continue;
      if (!/^同义(?:[ \t]|$)/u.test(text.slice(start))) { body = true; continue; }
      if (body) throw problem("同义声明应写在第一条业务语句之前。",line,start+1);
      const decl = /^同义[ \t]+([^ \t=]+)[ \t]*=[ \t]*([^ \t=]+|==|!=|<=|>=)[ \t]*$/u.exec(text.slice(start));
      if (!decl || !identifier.test(decl[1])) throw problem("用法：同义 检验 = 核验",line,start+1);
      const [,alias,target] = decl, meaning = custom.get(target) ?? standard(target);
      if (!Object.hasOwn(vocabulary,meaning)) throw problem("待替换的词尚未登记：" + target,line,text.lastIndexOf(target)+1);
      if (alias === "同义" || Object.hasOwn(vocabulary,alias) ||
          ((custom.has(alias) || meanings.has(alias)) && (custom.get(alias) ?? standard(alias)) !== meaning)) {
        throw problem("同一拼法不能改签另一项语义：" + alias,line,text.indexOf(alias,start+2)+1);
      }
      if (!meanings.has(alias)) custom.set(alias,meaning);
      headers.set(line,physical.index+start);
      lastDirective=line;
    }
    if (custom.size) checkCapacity(vocabulary,custom,lastDirective);
    return {headers,custom,canonical: word => custom.get(word) ?? standard(word)};
  }

  /** 用确定性种子逐词抽取另一种写法。源码注释、声明、用户标识与物理换行原样输出。 */
  function rewrite(source, seed, vocabulary) {
    const limit = FeilongProse.limits.source;
    if (source.length > limit) throw problem("源码超出 65,536 码元。",1,1);
    const prose = FeilongProse.read(source,vocabulary);
    if (prose?.selfReport && !prose.selfReport.business) return source;
    const terms = profile(prose?.text ?? source,vocabulary), options = new Map(variants);
    const headers = prose
      ? new Set([...terms.headers.keys()].map(line => prose.point(line,1).line))
      : terms.headers;
    const ranges = prose?.protectedRanges ?? [];
    let rangeIndex = 0;
    for (const [alias,word] of terms.custom) options.set(word,[...(options.get(word) ?? [word]),alias]);
    let state = seed >>> 0;
    function draw() {
      let x = state = (state + 0x6d2b79f5) >>> 0;
      x = Math.imul(x ^ (x >>> 15), x | 1);
      x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
      return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
    }
    let line=0, spare=limit-Math.max(source.length,prose?.text.length ?? 0), output="";
    const wordChar = /[A-Za-z0-9_\u4e00-\u9fff]/u;
    const tokenPattern = /#[^\r\n]*|dry-run(?![A-Za-z0-9_\u4e00-\u9fff])|[A-Za-z_\u4e00-\u9fff][A-Za-z0-9_\u4e00-\u9fff]*|\d+|==|!=|<=|>=|&&|\|\||[ \t]+|./gu;
    for (const physical of source.matchAll(/([^\r\n]*)(\r\n|\r|\n|$)/g)) {
      line++;
      const [raw,text,eol]=physical;
      const end = physical.index + text.length;
      const firstRange = rangeIndex;
      while (rangeIndex < ranges.length && ranges[rangeIndex][0] < end) rangeIndex++;
      if (headers.has(line)) { output+=raw; continue; }
      let result="", lastChanged=false;
      let cursor = physical.index;
      // 同一行可能有多处旁白和名称。逐段切词，旁白中的 # 不会吞掉后面的业务句。
      for (let i = firstRange; i <= rangeIndex; i++) {
        const [start, after] = i < rangeIndex ? ranges[i] : [end,end];
        const segment = firstRange === rangeIndex ? text : source.slice(cursor,start);
        for (const token of segment.matchAll(tokenPattern)) {
          const original=token[0], group=options.get(terms.canonical(original));
          let word=original;
          if (group && group.length>1) {
            const alternatives=group.filter(choice => choice!==original);
            const candidate=alternatives[Math.floor(draw()*alternatives.length)];
            if (candidate.length-original.length+2<=spare) word=candidate;
          }
          const changed=word!==original;
          const pad=(changed || lastChanged) && wordChar.test(result.slice(-1)) && wordChar.test(word[0]);
          if (pad) { result+=" "; spare--; }
          result+=word; spare-=word.length-original.length; lastChanged=changed;
        }
        if (after > start) {
          result += source.slice(start,after);
          lastChanged = false;
        }
        cursor = after;
      }
      output+=result+eol;
    }
    return output;
  }
  globalThis.FeilongWords={groups:lexicon,canonical:standard,profile,rewrite,maxTrieNodes};
})();
