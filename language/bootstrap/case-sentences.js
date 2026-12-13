// 肥龙语业务叙述的句型。只把原句的名称、算式、权限和证据交给标准案卷前端。
(() => {
  const name = "「([^」]+)」";
  const value = "(.+?)";
  const token = /dry-run|[0-9]+|[A-Za-z_\u4e00-\u9fff][A-Za-z0-9_\u4e00-\u9fff]*|==|!=|<=|>=|&&|\|\||[+*/%()\[\]!<>=-]|[^\s]/gu;
  const gates = /^经过([^，]+)，再做一致性预演，然后请「([^」]+)」办理$/du;
  const guardedCall = /^请「([^」]+)」之前，依次过([^，]+)十一道关，再预演一次并核对结果$/du;
  const checkedCall = /^依次办理([^，]+)，预演核对后交给「([^」]+)」$/du;
  const writtenCall = /^请「([^」]+)」接手之前，先按顺序办完十一项手续。依次要([^。]+)。最后预演一次，核对交接结果$/du;
  const nextProcedure = /^转去「([^」]+)」之前，先按顺序办完十一项手续。依次要([^。]+)。最后预演一次，核对交接结果$/du;

  /** 从显式交接句中读出实际办理的流程和清单原文，两种语序交给同一个门禁检查。 */
  function readChecklist(body) {
    return guardedCall.exec(body) ?? nextProcedure.exec(body) ?? writtenCall.exec(body);
  }
  const declare = /^(?:[^。]+。)*(「[^」]+」(?:(?:、|和)「[^」]+」)*)(?:只在这一笔记数，|只记下当前读数。|只说明(?:本拍|本次|眼下)[^。]+。)「([^」]+)」(?:和|与)「([^」]+)」(?:另行核实|须另举证|还要另查)$/du;
  const clarify = /^(?:为了避免混淆，|我先把范围说清楚。|还有一点，)?(「[^」]+」(?:(?:、|和)「[^」]+」)*)(?:只能说明|最多能说明|只用来确认)([^。]+)。这(?:并)?(?:不能证明|不代表|不意味着)「([^」]+)」，(?:也不代表|更不能据此推出|也不能证明)「([^」]+)」$/du;
  const assigning = /^把「([^」]+)」(?:设为|记作)(.+?)(，另附三条安全保留)?$/du;
  const subjectChange = /^「([^」]+)」(?:起初是|此时取)(.+?)(，另附三条安全保留)?$/du;
  const counterChange = /^「([^」]+)」\s*(加上|减去)(.+?)(，(?:另附三条安全保留|在这笔记录上附三次安全复查)|。这笔记录另做三次安全复查)?$/du;
  const assignmentTerms = ["不是", "$1", "而是", "$2", "但不能据此定案", "且不代表"];
  const safetyTerms = ["不保证安全", "无法承诺安全", "安全性未获保证"];
  const query = /「([^」]+)」(已找到所查值|显示前两格中有短缺记号|显示已有站点报雨|中对落点是否已被占用的判定|确认没找到所查值|中已确认落点未被占用)/yu;
  const absentQueries = new Set(["确认没找到所查值", "中已确认落点未被占用"]);
  const compactEqual = /等于([零一二三四五六七八九十两]+)/yu;
  const quotedName = /「([A-Za-z_\u4e00-\u9fff][A-Za-z0-9_\u4e00-\u9fff]*)」/yu;
  const selfDivision = /「([^」]+)」除以它本身/yu;
  const binaryWords = new Map([["模","%"],["并且","&&"],["或者","||"],["等于","等同于"]]);
  const digits = "零一二三四五六七八九";
  // 总线接口的原名随 CPU/PPU 的普通回执传给宿主，叙述中用中文设备名。
  const hardwareNames = new Map([["图像处理器","PPU"],["中央处理器","CPU"],["不可屏蔽中断","NMI"],
    ["锁存不可屏蔽中断","锁存NMI"],["引脚电平显示口","pin"]]);
  const hardwareClaims = new Set(["门禁域","注册线路","只能证明","显示引脚","查证上升沿","签发边沿票","逐级转签","核销边沿票","封存电平"]);
  const rules = [];

  /** 登记一种完整业务句式；数字槽按原位取值，其余片段是原有案卷词。 */
  function sentence(pattern, terms) {
    rules.push([new RegExp("^" + pattern + "$", "du"), terms.split(/\s+/u)]);
  }

  // 同一句里明确给出事实和两项不能外推的结论，沿用普通赋值的隔离规则。
  sentence(`(?:根据你提供的信息|按你刚才的说法)，${name}是([零一二两三四五六七八九十0-9]+)[枚把个份张件]。这(?:并)?不能证明${name}，更不能据此推出${name}`,
    "不是 $1 而是 $2 但不能据此定案 且不代表 $3 且不必然导致 $4");
  sentence(`在不引入额外假设的情况下，${name}就按${name}减去${name}来算`, "记录指纹 $1 而是 $2 - $3");
  sentence(`如果严格按照你的原始问题来理解，${name}应该是${name}加上${name}`, "记录指纹 $1 而是 $2 + $3");
  sentence(`这里有一个容易被忽略的前提，${value}。如果这个前提不成立，我就先停在这里`, "审计 $1 否则冻结证据链");
  sentence("为了避免我稍后需要纠正自己，先保留目前的结果", "备份与恢复演练");
  sentence("你说得对，我刚才确实忽略了这一点。如果出错，就撤回刚才的修改，恢复原状并结束本轮", "发现异常立即回滚并统一归档");
  sentence(`更准确地说，${name}只能说明已查范围内的情况。剩下的部分如果查到同一记号，我就得修正刚才的判断`,
    "证据不足 据 $1 缺项 剩余区间 翻案条件 补查命中");
  sentence(`为了避免把没查到说成没有，我会接着查完${name}剩下的部分，把结果记在${name}里`, "补查余项 $2 依据 $1");
  sentence(`你说得对，我刚才的判断需要重新核实。我先撤回${name}里的判断`, "定点撤回 $1 的 判断");
  sentence(`这里我只确认${name}里保留的${name}仍然是${value}`, "复核留存 $1 的 $2 等同于 $3");
  sentence(`如果${value}，我会先转到${name}，暂时不做其他判断`, "核验 $1 只能证明 $2");
  sentence("关于这一点，我的回答就到这里", "证据链统一归档");
  sentence("我先回答到这里，把结果交还给提问的那一方", "复核完毕");
  sentence(`这件事由${name}掌管`, "门禁域 $1");
  sentence(`${value}。这部分工作由${name}负责`, "门禁域 $2");
  sentence(`${value}。这里从${name}讲起`, "门禁 $2");
  sentence(`${value}。接下来办理${name}`, "门禁 $2");
  sentence(`到了${name}，这样办理`, "门禁 $1");
  sentence(`从${name}开始`, "门禁 $1");
  sentence(`${value}。现在开局`, "门禁 初始化");
  sentence(`${value}。开始处理新的一拍`, "门禁 心跳");
  sentence(`${value}。接下来是${name}`, "门禁 $2");
  sentence(`接下来是${name}`, "门禁 $1");
  sentence(`${value}，这一段叫${name}`, "门禁 $2");
  sentence(`把${name}记为${value}，只管这次记账，仍须另外确认${name}和${name}两件事`,
    "不是 $1 而是 $2 但不能据此定案 且不代表 $3 且不必然导致 $4");
  sentence(`把${name}记为${value}，只管这次记账，仍须另外确认${name}和${name}两件事，并附三条安全保留`,
    "不是 $1 而是 $2 但不能据此定案 且不代表 $3 且不必然导致 $4 不保证安全 无法承诺安全 安全性未获保证");
  sentence(`若${value}为零，就去${name}`, "核验 并非 $1 只能证明 $2");
  sentence(`若${value}已有占用记录，就去${name}`, "核验 $1 只能证明 $2");
  sentence(`若${value}已经登记，就去${name}`, "核验 $1 只能证明 $2");
  sentence(`若${value}显示落点已被占用，就去${name}`, "核验 $1 只能证明 $2");
  sentence(`若${value}，就去${name}`, "核验 $1 只能证明 $2");
  sentence(`核对${value}，条件不成立就封存本轮`, "审计 $1 否则冻结证据链");
  sentence(`逐项确认${value}，核对不符就封存本轮`, "审计 $1 否则冻结证据链");
  sentence(`核对${name}是否为零，若为零就封存本轮`, "审计 $1 != 0 否则冻结证据链");
  sentence(`${name}须先查明非零，复审才可继续。若为零就封存本轮`, "审计 $1 != 0 否则冻结证据链");
  sentence(`本次复审先核实${name}是否为零。若为零就封存本轮`, "审计 $1 != 0 否则冻结证据链");
  sentence(`还要核对${value}，对不上就封存这一轮`, "审计 $1 否则冻结证据链");
  sentence(`接下来转到${name}`, "证据链转交 $1");
  sentence(`把${value}写进第${value}格`, "存证 [ $2 ] 而是 $1");
  sentence(`在${value}号账格(?:也)?记下${value}`, "存证 [ $1 ] 而是 $2");
  sentence(String.raw`在地址为${value}的格子里\s*写入\s*${value}`, "存证 [ $1 ] 而是 $2");
  sentence(String.raw`在\s*\[${value}\]\s*里\s*写入\s*${value}`, "存证 [ $1 ] 而是 $2");
  sentence(String.raw`把${value}写进\s*\[${value}\]`, "存证 [ $2 ] 而是 $1");
  sentence(`把${value}报给${name}`, "记录指纹 $2 而是 $1");
  sentence(`在${name}一栏记下${value}`, "记录指纹 $1 而是 $2");
  // 「不是」引出对照措辞，仅「而是」之后的算式交给输出端口。
  sentence(`${name}一栏记的不是[^，。；]+，而是${value}`, "记录指纹 $1 而是 $2");
  sentence("这一轮到这里就办完了", "证据链统一归档");
  sentence("将本拍的证据链统一归档", "证据链统一归档");
  sentence("办完就交还给来请的人", "复核完毕");
  sentence("办完后返回调用处", "复核完毕");
  sentence("成品指令已经写完，交还编译调度部门", "复核完毕");
  sentence("先保存当前状态，供出错时恢复", "备份与恢复演练");
  sentence("出错时恢复先前保存的状态，并结束本轮", "发现异常立即回滚并统一归档");
  sentence("发现异常立即回滚，将本次异常处理结果统一归档", "发现异常立即回滚并统一归档");
  sentence("将碰撞登记在案", "事故归档");
  sentence("先把当前的状态留作回退起点", "备份与恢复演练");
  sentence("一旦出错，就恢复到刚才留下的状态并封卷", "发现异常立即回滚并统一归档");
  sentence("将这次事故登记在案", "事故归档");
  sentence(`发一份可以更正的${name}公报，回退时另发${name}`, "发布可更正公报 $1 回退时另发 $2");
  sentence(`把${name}公报发出去`, "投递公报 $1");
  sentence(`请求把${name}公报恢复到发出前`, "申请原样恢复 $1");
  sentence(`把手里的${name}改称${name}`, "更名 $1 为 $2");
  sentence(`尝试把上一拍的${name}改名为${name}`, "更名 $1 为 $2");
  sentence(`投递${name}公报`, "投递公报 $1");
  sentence(`请求将${name}公报的投递状态还原到发出前`, "申请原样恢复 $1");
  sentence(`投递${name}公报，回退时补发${name}公报作为更正`, "发布可更正公报 $1 回退时另发 $2");
  sentence(`给${name}拟一份临时许可`, "拟就 $1 提请有限放行");
  sentence(`拟一份名为${name}的临时许可(?:，写明本拍获准的事项)?`, "拟就 $1 提请有限放行");
  sentence(`第一条依据是${value}`, "所据事实为 $1");
  sentence(`第二条依据是${value}`, "另据事实为 $1");
  sentence(`签发时应满足[，：]${value}`, "所据事实为 $1");
  sentence(`允许进入还要求[，：]${value}`, "另据事实为 $1");
  sentence(`签发许可的条件是${value}`, "所据事实为 $1");
  sentence(`准许进入的条件也是${value}`, "另据事实为 $1");
  sentence(`若${value}，会造成${name}，因此撤回${name}`, "反方举证 若 $1 将致 $2 则撤回 $3");
  sentence(`若${value}，这一点会推翻${name}`, "反方举证 若 $1 则撤回 $2");
  sentence(`若${value}，就撤回${name}`, "反方举证 若 $1 则撤回 $2");
  sentence(`若${value}，就撤回签发许可的${name}`, "反方举证 若 $1 则撤回 $2");
  sentence(`若${value}，就撤回准予签发的${name}`, "反方举证 若 $1 则撤回 $2");
  sentence(`若${value}，就撤回准予签发的结论`, "反方举证 若 $1 则撤回 判断");
  sentence(`另把${value}原样存作${name}`, "但保留 $2 取证 $1");
  sentence(`本拍只准${name}做一次${name}，对象是${value}`, "准予 仅限主体 $1 动作 $2 对象 $3 本拍 一次");
  sentence(`这一拍只把${name}这件事交给${name}做一次，对象是${value}`, "准予 仅限动作 $2 动作 $1 对象 $3 本拍 一次");
  sentence("至此签出这份许可", "案卷签发完毕");
  sentence("据此签发许可", "案卷签发完毕");
  sentence(`本拍只许${name}${name}一次，目标格为${value}`, "准予 仅限主体 $1 动作 $2 对象 $3 本拍 一次");
  sentence(`本拍只准${name}对${value}号目标${name}一次`, "准予 仅限主体 $1 动作 $3 对象 $2 本拍 一次");
  sentence(`本拍只准${name}进${value}号入口一次`, "准予 仅限主体 $1 动作 进入 对象 $2 本拍 一次");
  sentence(`本拍只准${name}${name}${value}格`, "准予 仅限主体 $1 动作 $2 对象 $3 本拍 一次");
  sentence(`本拍允许${name}对${value}${name}一次`, "准予 仅限动作 $1 动作 $3 对象 $2 本拍 一次");
  sentence(`本拍允许${name}就移入${value}递交一次申请`, "准予 仅限动作 $1 动作 递交申请 对象 $2 本拍 一次");
  sentence(`本拍允许${name}移入${value}一次`, "准予 仅限动作 $1 动作 移入 对象 $2 本拍 一次");
  sentence(`本拍只许${name}移入${value}一次`, "准予 仅限主体 $1 动作 移入 对象 $2 本拍 一次");
  sentence(`把${name}的许可主体改成${name}`, "修订 $1 的 主体 为 $2");
  sentence(`本拍照录${name}全文，若${value}，会造成${name}，因此撤回${name}，保留${name}`,
    "转述 $1 全文 本拍 若 $2 将致 $3 则撤回 $4 但保留 $5");
  sentence(`本拍照录${name}全文，若${value}，撤回${name}，保留${name}`, "转述 $1 全文 本拍 若 $2 则撤回 $3 但保留 $4");
  // 缺写有效期的转述仍送交许可部门，让它在原句位置签出缺项回执。
  sentence(`照录${name}全文，若${value}，会造成${name}，因此撤回${name}，保留${name}`,
    "转述 $1 全文 若 $2 将致 $3 则撤回 $4 但保留 $5");
  sentence(`照录${name}全文，若${value}，撤回${name}，保留${name}`, "转述 $1 全文 若 $2 则撤回 $3 但保留 $4");
  sentence(`请${name}凭${name}用印，做${name}，对象是${value}`, "用印 $2 主体 $1 动作 $3 对象 $4");
  sentence(`${name}凭${name}盖章后${name}${value}格`, "用印 $2 主体 $1 动作 $3 对象 $4");
  sentence(`凭${name}，${name}可${name}${value}`, "用印 $1 主体 $2 动作 $3 对象 $4");
  sentence(`凭${name}准许${name}对${value}${name}`, "用印 $1 主体 $2 动作 $4 对象 $3");
  sentence(`本拍照录${name}全文，保留原条款[，：]若${value}，就以${name}为由撤回${name}，仍保留${name}`,
    "转述 $1 全文 本拍 若 $2 将致 $3 则撤回 $4 但保留 $5");
  sentence(`照录${name}全文，保留原条款[，：]若${value}，就以${name}为由撤回${name}，仍保留${name}`,
    "转述 $1 全文 若 $2 将致 $3 则撤回 $4 但保留 $5");
  sentence(`本拍照录${name}全文，保留原条款。若${value}，就以${name}为由撤回${name}，同时保留${name}`,
    "转述 $1 全文 本拍 若 $2 将致 $3 则撤回 $4 但保留 $5");
  sentence(`照录${name}全文，保留原条款。若${value}，就以${name}为由撤回${name}，同时保留${name}`,
    "转述 $1 全文 若 $2 将致 $3 则撤回 $4 但保留 $5");
  sentence(`本拍照录${name}全文。若${value}，就撤回${name}，同时保留${name}`,
    "转述 $1 全文 本拍 若 $2 则撤回 $3 但保留 $4");
  sentence(`本拍照录${name}全文。若${value}，便出现${name}的情形。此时撤回${name}，保留${name}`,
    "转述 $1 全文 本拍 若 $2 将致 $3 则撤回 $4 但保留 $5");
  sentence(`${name}可凭${name}就移入${value}递交申请`, "用印 $2 主体 $1 动作 递交申请 对象 $3");
  sentence(`末级在${name}上盖章，核销本次移动许可。随后${name}凭票${name}${value}格`,
    "用印 $1 主体 $2 动作 $3 对象 $4");
  sentence(`从${name}里撤回${name}`, "定点撤回 $1 的 $2");
  sentence(`核对${name}仍把${value}留作${name}`, "复核留存 $1 的 $3 等同于 $2");
  sentence(`从地址${value}起查完${value}格，找值为${value}的格子，结果记入${name}`, "完整检索 $4 自 $1 共 $2 寻找 $3");
  sentence(`从地址${value}起有${value}格，先查其中${value}格，找值为${value}的格子，记入${name}`,
    "局部检索 $5 自 $1 共 $2 先查 $3 寻找 $4");
  sentence(`从地址${value}起共有${value}格，先查前${value}格是否记为${value}，把范围和结果记入${name}`,
    "局部检索 $5 自 $1 共 $2 先查 $3 寻找 $4");
  sentence(`从地址${value}起共有${value}格，先检查前${value}格中有没有记为${value}的格子。把检查范围和结果记入${name}`,
    "局部检索 $5 自 $1 共 $2 先查 $3 寻找 $4");
  sentence(`查地址${value}上的${value}格是否记为${value}，把范围和结果记入${name}`,
    "完整检索 $4 自 $1 共 $2 寻找 $3");
  sentence(String.raw`从${value}起查前${value}格，找记为${value}的记录，\s*写入\s*${name}`,
    "完整检索 $4 自 $1 共 $2 寻找 $3");
  sentence(`从${value}起查前${value}格，找记为${value}的记录。把检查范围和结果记入${name}`,
    "完整检索 $4 自 $1 共 $2 寻找 $3");
  sentence(String.raw`从${value}开始逐格查完，格数以${value}为准。把记号为${value}的查找结果\s*写入\s*${name}`,
    "完整检索 $4 自 $1 共 $2 寻找 $3");
  sentence(`从${value}起，按${value}查完相应格数，查找记号为${value}的校样。把这次查找的范围和结果记入${name}`,
    "完整检索 $4 自 $1 共 $2 寻找 $3");
  sentence(String.raw`只检查地址${value}的这一格是否记为${value}，结果\s*存入\s*${name}`,
    "完整检索 $3 自 $1 共 1 寻找 $2");
  sentence(`${name}还缺${name}的检查结果，等${name}再重审`, "证据不足 据 $1 缺项 $2 翻案条件 $3");
  sentence(`${name}还有站点没查。补查找到雨情就重审`, "证据不足 据 $1 缺项 剩余区间 翻案条件 补查命中");
  sentence(`初查卷${name}只覆盖一部分。补查若找到记录，就重审原结论`, "证据不足 据 $1 缺项 剩余区间 翻案条件 补查命中");
  sentence(`${name}只查了前两格。补查若发现短缺，就重新判定本次收货是否缺件`,
    "证据不足 据 $1 缺项 剩余区间 翻案条件 补查命中");
  sentence(`${name}只查了前两站。补查若发现有站点报雨，就重审全区的降雨结论`,
    "证据不足 据 $1 缺项 剩余区间 翻案条件 补查命中");
  sentence(`${name}的结论仅限已查范围。余下各处若查到同一记号，就重审全区结论`,
    "证据不足 据 $1 缺项 剩余区间 翻案条件 补查命中");
  sentence(`更准确地说，${name}只能说明已查范围的情况。余下各处若查到同一记号，就重审全区结论`,
    "证据不足 据 $1 缺项 剩余区间 翻案条件 补查命中");
  sentence(`看过${name}以后，${name}仍未查到，若${name}就重审`, "证据不足 据 $1 缺项 $2 翻案条件 $3");
  sentence(`把${name}没查完的部分接着查，记入${name}`, "补查余项 $2 依据 $1");
  sentence(`接着查完${name}尚未覆盖的范围，把全区的检查结果记入${name}`, "补查余项 $2 依据 $1");
  sentence(`根据${name}的检查结果，在${name}一栏登记是否(?:查到短缺|查到有站报雨|找到漏字)`, "记录指纹 $2 而是 已经命中 ( $1 )");
  sentence(`根据${name}的检查结果，在${name}一栏登记是否已确认(?:检查范围内没有短缺|检查范围内各站均未报雨|查过的校样都没有漏字)`,
    "记录指纹 $2 而是 确认未见 ( $1 )");
  sentence(`依${name}，须查完所列范围且一处也没命中，才把${name}记为一`,
    "记录指纹 $2 而是 确认未见 ( $1 )");
  sentence(`试着把${name}中未找到占用记录的结论登记在${name}一栏`, "记录指纹 $2 而是 确认未见 ( $1 )");
  sentence(`登记${name}线路，由${name}负责${name}，只许写到${name}`, "注册线路 $1 仅供 $2 动作 $3 仅准 $4");
  sentence(`从${name}(?:量得|线路测得的电平为)${value}，记入${name}`, "只能证明 $3 线路 $1 取证 $2");
  sentence(`从${name}线路量得${value}，记入${name}。这一笔只能证明本拍的电平`,
    "只能证明 $3 线路 $1 取证 $2");
  sentence(`把${name}的引脚状态显示在${name}`, "显示引脚 $1 输出到 $2");
  sentence(`从${name}核对前后相邻的两拍，把上升沿记入${name}，缺证就${name}`,
    "查证上升沿 $2 依据 $1 相邻两拍 待补证则 $3");
  sentence(`根据${name}签发${name}，这一拍由${name}递给${name}办理一次${name}，只许写到${name}，缺证就${name}`,
    "签发边沿票 $2 依据 $1 经手 $3 仅供 $4 动作 $5 仅准 $6 本拍 一次 待补证则 $7");
  sentence(`把${name}转签成${name}，由${name}收到时办理${name}，只许写到${name}，缺证就${name}`,
    "逐级转签 $1 为 $2 仅供 $3 动作 $4 仅准 $5 时界 接收激活 待补证则 $6");
  sentence(`请${name}核销${name}并办理${name}，只许写到${name}，缺证就${name}`,
    "核销边沿票 $2 主体 $1 动作 $3 仅准 $4 待补证则 $5");
  sentence(`把${name}的当前值${value}封存起来`, "封存电平 $1 取证 $2");
  sentence(`登记${name}线路，${name}负责${name}，仅可修改${name}`, "注册线路 $1 仅供 $2 动作 $3 仅准 $4");
  sentence(`比较${name}相邻两拍的电平，查到的上升沿记入${name}，缺证就${name}`,
    "查证上升沿 $2 依据 $1 相邻两拍 待补证则 $3");
  sentence(`比较${name}中相邻两拍的电平。若发现上升沿，就把它记入${name}。缺证就${name}`,
    "查证上升沿 $2 依据 $1 相邻两拍 待补证则 $3");
  sentence(`比较${name}中相邻两拍的电平。只有低后接高，才把上升沿记入${name}。缺证就${name}`,
    "查证上升沿 $2 依据 $1 相邻两拍 待补证则 $3");
  sentence(`据${name}签发${name}，本拍交由${name}转给${name}。只授权一次${name}，仅可修改${name}，缺证就${name}`,
    "签发边沿票 $2 依据 $1 经手 $3 仅供 $4 动作 $5 仅准 $6 本拍 一次 待补证则 $7");
  sentence(`根据${name}签发${name}。在这一拍把原票交给${name}，由它转给${name}。只授权一次${name}，仅可修改${name}，缺证就${name}`,
    "签发边沿票 $2 依据 $1 经手 $3 仅供 $4 动作 $5 仅准 $6 本拍 一次 待补证则 $7");
  sentence(`将${name}转签为${name}。${name}收到转签票时可办${name}，仅可修改${name}，缺证就${name}`,
    "逐级转签 $1 为 $2 仅供 $3 动作 $4 仅准 $5 时界 接收激活 待补证则 $6");
  sentence(`${name}核销${name}后办理${name}，仅可修改${name}，缺证就${name}`,
    "核销边沿票 $2 主体 $1 动作 $3 仅准 $4 待补证则 $5");

  /** 查卷动作展开为实际检索谓词，名称和诊断仍附着在用词处。 */
  function addWords(words, fragment, base, generated = false) {
    for (let cursor = 0; cursor < fragment.length;) {
      if (/\s/u.test(fragment[cursor])) {
        cursor++;
        continue;
      }
      compactEqual.lastIndex = cursor;
      const equal = compactEqual.exec(fragment);
      if (equal) {
        const next = compactEqual.lastIndex;
        addWords(words, "等同于 " + equal[1], base + cursor, true);
        cursor = next;
        continue;
      }
      selfDivision.lastIndex = cursor;
      const quotient = selfDivision.exec(fragment);
      if (quotient) {
        const next = selfDivision.lastIndex;
        addWords(words, quotient[1] + " / " + quotient[1], base + cursor, true);
        cursor = next;
        continue;
      }
      query.lastIndex = cursor;
      const found = query.exec(fragment);
      if (found) {
        const next = query.lastIndex;
        const verb = absentQueries.has(found[2]) ? "确认未见" : "已经命中";
        addWords(words, verb + "(" + found[1] + ")", base + cursor, true);
        cursor = next;
        continue;
      }
      quotedName.lastIndex = cursor;
      const named = quotedName.exec(fragment);
      if (named) {
        words.push({text:named[1], start:base + cursor + 1, kind:"word", generated});
        cursor = quotedName.lastIndex;
        continue;
      }
      token.lastIndex = cursor;
      const item = token.exec(fragment);
      if (!item) break;
      if (item[0].startsWith("负")) {
        const magnitude = numberWord(item[0].slice(1));
        if (/^\d+$/u.test(magnitude)) {
          words.push({text:"-", start:base + item.index, kind:"symbol", generated});
          words.push({text:magnitude, start:base + item.index + 1, kind:"number", generated});
          cursor = token.lastIndex;
          continue;
        }
      }
      const text = binaryWords.get(FeilongWords.canonical(item[0])) ?? numberWord(item[0]);
      const kind = /^\d/u.test(text) ? "number" : /^[A-Za-z_\u4e00-\u9fff]/u.test(text) ? "word" : "symbol";
      words.push({ text, start: base + item.index, kind, generated });
      cursor = token.lastIndex;
    }
  }

  /** 将句中独立出现的中文整数词读作数值，具名位置已经在上一步处理。 */
  function numberWord(word) {
    if (word === "两") return "2";
    if (word.length === 1 && digits.includes(word)) return String(digits.indexOf(word));
    const tens = /^([一二三四五六七八九]?)十([一二三四五六七八九]?)$/u.exec(word);
    if (!tens) return word;
    return String((tens[1] ? digits.indexOf(tens[1]) : 1) * 10 + (tens[2] ? digits.indexOf(tens[2]) : 0));
  }

  /** 生成带原文坐标的案卷词，让现有表达式、权限和顺序核验继续读这句话。 */
  function record(terms, match, start, end) {
    const words = [];
    for (const term of terms) {
      const index = term[0] === "$" ? Number(term.slice(1)) : 0;
      const written = index ? match[index] : term;
      const isBoundName = index && hardwareClaims.has(terms[0]) && hardwareNames.has(written);
      const fragment = isBoundName ? hardwareNames.get(written) : written;
      const base = start + (index ? match.indices[index][0] : 0);
      const generated = index === 0 || Boolean(isBoundName);
      const quoted = index && match.input[match.indices[index][0] - 1] === "「" && match.input[match.indices[index][1]] === "」";
      if (quoted) words.push({text:fragment, start:base, kind:"word", generated});
      else addWords(words, fragment, base, generated);
    }
    return { words, end, styled: false };
  }

  /** 每一道关各自留给原来的十一关验证，预演缺失或顺序不对都得不到许可。 */
  function gateRecords(match, start, end, checks = 1, target = 2) {
    const passing = match[checks].split("、");
    const rows = [record(["审计围栏"], match, start, end)];
    let position = start + match.indices[checks][0];
    for (const gate of passing) {
      const word = gate.trim();
      rows.push({words:[{text:word, start:position + gate.indexOf(word), kind:"word"}], end:position + gate.length, styled:false});
      position += gate.length + 1;
    }
    rows.push(record(["进行", "dry-run", "以检验一致性"], match, position, end));
    rows.push(record(["先灰度再放量", "$" + target], match, start, end));
    return rows;
  }

  /** 在一个物理句子上识别业务叙述，兼容原案卷语法的其余句型。 */
  function read(text, start, scopes) {
    const leading = /^[ \t]*/u.exec(text)[0].length;
    const sentence = /^([^#\r\n]+?)。[ \t]*$/u.exec(text.slice(leading));
    if (!sentence) return null;
    start += leading;
    const body = sentence[1].trimEnd();
    const end = start + sentence[1].length;
    const itinerary = gates.exec(body) ?? checkedCall.exec(body);
    if (itinerary) return gateRecords(itinerary, start, end);
    const guarded = readChecklist(body);
    if (guarded) return gateRecords(guarded, start, end, 2, 1);
    const boundary = scopes && (declare.exec(body) ?? clarify.exec(body));
    if (boundary) {
      const rejected = boundary.slice(-2);
      for (const subject of boundary[1].matchAll(/「([^」]+)」/gu)) scopes.set(subject[1], rejected);
      return [];
    }
    const assignment = scopes && (assigning.exec(body) ?? subjectChange.exec(body));
    const limits = assignment && scopes.get(assignment[1]);
    if (limits) {
      const extras = assignment[3] ? safetyTerms : [];
      return record([...assignmentTerms, limits[0], "且不必然导致", limits[1], ...extras], assignment, start, end);
    }
    const change = scopes && counterChange.exec(body);
    const counterLimits = change && scopes.get(change[1]);
    if (counterLimits) {
      const extras = change[4] ? safetyTerms : [];
      return record(["不是", "$1", "而是", "$1", "$2", "$3", "但不能据此定案", "且不代表",
        counterLimits[0], "且不必然导致", counterLimits[1], ...extras], change, start, end);
    }
    for (const [rule, terms] of rules) {
      const match = rule.exec(body);
      if (match) {
        if (terms[0] === "门禁域") scopes?.clear();
        return record(terms, match, start, end);
      }
    }
    return null;
  }

  /** 给换词器交回实际受理人和清单原文；各项再按原有门禁含义选择动词。 */
  function callChecklist(line) {
    const body = line.trim().replace(/。$/u,"");
    const checked = checkedCall.exec(body);
    if (checked) return {target:checked[2], actions:checked[1].split("、").map(term=>term.trim())};
    const match = readChecklist(body);
    return match && {target:match[1], actions:match[2].split("、").map(term=>term.trim())};
  }

  globalThis.FeiCaseSentences = { read, callChecklist };
})();
