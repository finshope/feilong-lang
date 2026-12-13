// Node 使用本地模块；离线 Worker 在安装解释器前装入许可与源码配额组件。
if (typeof module !== "undefined" && module.exports) {
  require("./edge-audit.js");
  require("./permits.js");
  require("./bootstrap/prose.js");
}

/** 安装肥龙语公共验证器和单指令虚拟机，编译前端由宿主选择。 */
globalThis.installFeilong = function installFeilong() {
  "use strict";

  // 浏览器执行配置。位宽按绝对值计，work 是每回调的指令和表达式节点总数。
  const limits = Object.freeze({
    ...FeilongProse.limits,
    steps: 16384, work: 65536, cells: 16384, calls: 64, scanCells: 512,
  });
  const magnitudeLimit = 1n << BigInt(limits.bits);
  const safePortLimit = BigInt(Number.MAX_SAFE_INTEGER);
  const {gateActions} = FeilongProse;
  const proofQueries = new Set(["确认未见", "已经命中"]);
  const permits = globalThis.FeilongPermits;
  // 装载验证器拥有签发原件，和可用于源码调试的公开指令对象分开保存。
  const approvedEdges = new WeakMap();
  const fallEdges = new WeakMap(); // 条件未取及顺序进入标签的独立登记。
  /** 降低为整数内核时，改用装载时签发的原件复核源指令的目标地址。 */
  function localTarget(program, pc) {
    return approvedEdges.get(program)[pc];
  }
  const disclaimer = "这并不意味着游戏结束，只是状态在物理上不可调和。关于本次登记所涉及的一切登记事项，登记仅用于说明此处存在一项可以登记的登记意向。归档只能表明归档流程抵达了适于归档的位置，不能据此推导出归档之外的任何普遍结论。更准确地说，现有措辞只在当次措辞的边界之内成立，所用凭证也仅作为凭证本身的形式化备份。关于这份说明是否足以说明更多说明，本次审查不作进一步说明。";
  /** 构造编译、运行和宿主均可展示的同构诊断。坐标从 1 起算。 */
  function diagnostic(code, detail, site) {
    const error = new Error(detail);
    error.name = code;
    error.code = code;
    error.line = site.line;
    error.column = site.column;
    return error;
  }

  /** 检查数值是否可由当前浏览器配置保留。 */
  function tooLarge(value) {
    return value >= magnitudeLimit || value <= -magnitudeLimit;
  }

  /** 将四字节字混入 FNV 风格的 32 位审计指纹，供本地一致性复核。 */
  function mix(seed, word) {
    return Math.imul(seed ^ word, 16777619) >>> 0;
  }

  /** 编译时折叠名称和源码，长名称只在装载时扫描。 */
  function hashText(text) {
    let hash = 2166136261;
    for (let i = 0; i < text.length; i++) hash = mix(hash, text.charCodeAt(i));
    return hash;
  }

  /** 将有限的有符号大整数按 32 位分段折入状态变更链。 */
  function hashInteger(value) {
    let hash = value < 0n ? 1 : 0;
    let rest = value < 0n ? -value : value;
    if (rest <= 0xffffffffn) return mix(hash, Number(rest));
    do {
      hash = mix(hash, Number(rest & 0xffffffffn));
      rest >>= 32n;
    } while (rest);
    return hash;
  }

  /** 对所有读写位点做名称分类，同一名字不能同时充当隔离论断和数值。 */
  function checkExpression(node, tags, proofs, inTransaction, allowLocalHit = false) {
    if (!node) return;
    if (node.key && tags.has(node.key)) throw diagnostic("ExtrapolationPanic", "边界或许可凭证禁止转换或读取为数值。", node.token);
    if (node.key && proofs.has(node.key)) throw diagnostic("SilenceIsNotClearanceError", "证据卷不能作为普通整数读取。", node.token);
    if (proofQueries.has(node.op)) {
      const kind = proofs.get(node.proof);
      if (!kind) throw diagnostic("EvidenceScopeError", "须先在案卷中登记被引用的检索卷。", node.token);
      if (kind === "partial" && !(allowLocalHit && node.op === "已经命中")) {
        throw diagnostic("SilenceIsNotClearanceError", "局部检索只准直接核验正面命中；全域结论须补齐剩余区间。", node.token);
      }
    }
    if (inTransaction && node.op === "random") throw diagnostic("GateCheckFailedError", "随机源无法撤销，须在事务前采样。", node.token);
    checkExpression(node.left, tags, proofs, inTransaction);
    checkExpression(node.right, tags, proofs, inTransaction);
    checkExpression(node.child, tags, proofs, inTransaction);
  }

  /** 按声明的词法边界核对所有可能的直接边，包括没有从入口执行到的源码。 */
  function checkDeclaredDomains(code) {
    for (let pc = 0; pc < code.length; pc++) {
      const row = code[pc];
      if ((row.op === "核验" || row.op === "证据链转交") && row.domain !== code[row.target].domain) {
        throw diagnostic("GateCheckFailedError", "直接跳转跨越门禁域，须经完整审计围栏调用。", row);
      }
      if (row.op === "证据链转交" || row.op === "复核完毕" || row.op === "证据链统一归档" || row.op === "事故归档") continue;
      const next = code[pc + 1];
      if (next && row.domain !== next.domain) {
        throw diagnostic("GateCheckFailedError", "顺序执行或调用返回地址跨越门禁域。", row);
      }
    }
  }

  /** 从入口沿真实后继遍历，阻止走捷径跳入已登记调用目标的入口或中段。 */
  function checkControlDomains(code, labels) {
    const owners = new Map();
    const pending = [[labels.get("初始化"), -1], [labels.get("心跳"), -1]];
    for (const row of code) {
      if (row.op === "先灰度再放量") pending.push([row.target, row.target]);
    }
    while (pending.length) {
      const [pc, owner] = pending.pop();
      if (pc >= code.length) continue;
      if (owners.has(pc)) {
        if (owners.get(pc) !== owner) throw diagnostic("GateCheckFailedError", "控制流跨越函数审计围栏。", code[pc]);
        continue;
      }
      owners.set(pc, owner);
      const op = code[pc].op;
      if (op === "复核完毕" || op === "证据链统一归档" || op === "事故归档") continue;
      if (op === "核验" || op === "证据链转交") pending.push([code[pc].target, owner]);
      if (op !== "证据链转交") pending.push([pc + 1, owner]);
    }
  }

  /** 两个前端共用运行时类型与许可验证器。自举前端提供已重定位的跳转目标。 */
  function assemble(source, rows, selfReport = null) {
    const origin = {line: 1, column: 1};
    const code = [];
    const labels = new Map();
    const tags = new Set();
    const proofs = new Map();
    const bulletins = new Set(["投递公报", "投递可补偿公报", "申请原样恢复"]);
    const inside = new Set(["不是", "存证", "记录指纹", "审计", "事故归档", "发现异常立即回滚并统一归档", ...bulletins]);
    const announced = new Set();
    let gate = -1;
    let transaction = false;
    let lastLabel;
    let domain = null;
    const domains = new Set();
    for (const row of rows) {
      // 在共享装载层验证围栏的物理连续性，FLBC 重新装载也须逐阶段通过。
      if (gate >= 0) {
        const stage = code.length - gate - 1;
        const action = stage <= gateActions.length && row.op === "围栏动作" && row.stage === stage;
        const release = stage === gateActions.length + 1 && row.op === "先灰度再放量";
        if (!action && !release) throw diagnostic("GateCheckFailedError", "审计围栏须连续完成十一道动作及 dry-run 后立即放量。", row);
      } else if (row.op === "围栏动作") {
        throw diagnostic("GateCheckFailedError", "围栏动作缺少起始审计围栏。", row);
      }
      if (row.op === "门禁域") {
        if (transaction || lastLabel) throw diagnostic("GateCheckFailedError", "事务或悬空标签不得跨越门禁域。", row);
        if (!domain && code.length) throw diagnostic("GateCheckFailedError", "声明门禁域的程序须在第一条语句前登记所属域。", row);
        if (domains.has(row.domain)) throw diagnostic("GateCheckFailedError", "门禁域不得重复开启。", row);
        domain = row.domain;
        domains.add(domain);
        continue;
      }
      row.domain = domain;
      if (row.key) row.keyId = hashText(row.key);
      row.inTransaction = transaction;
      if (row.op === "先灰度再放量") {
        if (gate < 0) throw diagnostic("GateCheckFailedError", "调用前必须逐项提交审计围栏。", row);
        row.gate = gate;
        gate = -1;
      } else if (row.op === "审计围栏") {
        gate = code.length;
      }
      if (transaction && !inside.has(row.op)) throw diagnostic("GateCheckFailedError", "事务仅接受登记的顺序指令和公开投递。", row);
      if (bulletins.has(row.op)) {
        if (!transaction) throw diagnostic("GateCheckFailedError", "公开投递须置于已登记的事务内。", row);
        if (row.op === "申请原样恢复" && !announced.has(row.action)) {
          throw diagnostic("HostReceiptError", "本事务中没有该公报的投递位置。", row);
        }
        announced.add(row.action);
      }
      if (!transaction && ["事故归档", "发现异常立即回滚并统一归档"].includes(row.op)) {
        throw diagnostic("GateCheckFailedError", "缺少备份与恢复演练的事务基线。", row);
      }
      if (row.op === "备份与恢复演练") { transaction = true; announced.clear(); }
      if (row.op === "发现异常立即回滚并统一归档") transaction = false;
      if (row.tags) for (const name of row.tags) tags.add(name);
      if (["局部检索", "完整检索", "补查余项"].includes(row.op)) {
        const kind = row.op === "局部检索" ? "partial" : "full";
        if (proofs.has(row.proof) && proofs.get(row.proof) !== kind) {
          throw diagnostic("SilenceIsNotClearanceError", "局部卷和全域卷必须分别命名。", row);
        }
        proofs.set(row.proof, kind);
      }
      if (row.op === "门禁") {
        if (labels.has(row.label)) throw diagnostic("GateCheckFailedError", "门禁重复登记「" + row.label + "」。", row);
        if (row.target !== undefined && row.target !== code.length) throw diagnostic("GateCheckFailedError", "门禁地址与指令表不符。", row);
        labels.set(row.label, row.target ?? code.length);
        lastLabel = row;
      } else {
        code.push(row);
        lastLabel = undefined;
      }
    }
    if (gate >= 0 || transaction) throw diagnostic("GateCheckFailedError", "围栏或事务尚未闭合。", code[code.length - 1]);
    if (lastLabel) throw diagnostic("GateCheckFailedError", "末尾门禁缺少可执行语句。", lastLabel);
    for (const entry of ["初始化", "心跳"]) {
      if (!labels.has(entry)) throw diagnostic("GateCheckFailedError", "未建立「" + entry + "」入口基线。", origin);
    }
    const opaqueNames = new Set(tags);
    const linePolicy = FeilongLineCases.link(code, opaqueNames, proofs, diagnostic);
    for (const row of code) {
      if (row.op !== "拟就" && row.op !== "更名") continue;
      const name = row.op === "拟就" ? row.deed : row.alias;
      if (tags.has(name) || proofs.has(name)) {
        throw diagnostic("ExtrapolationPanic", "许可名禁止兼任检索卷或隔离标签。", row);
      }
      opaqueNames.add(name);
    }
    for (const row of code) {
      if (row.key && opaqueNames.has(row.key)) throw diagnostic("ExtrapolationPanic", "边界或许可凭证不得兼任变量或输出口。", row);
      if (row.proof && tags.has(row.proof)) throw diagnostic("ExtrapolationPanic", "隔离标签不得兼任检索证据。", row);
      if (row.key && proofs.has(row.key)) throw diagnostic("SilenceIsNotClearanceError", "证据卷不得兼任普通变量或输出口。", row);
      if (row.op === "证据不足" && proofs.get(row.basis) !== "partial") {
        throw diagnostic("UnsubstantiatedUncertaintyError", "必须援引已登记的局部检索。", row);
      }
      if (row.op === "补查余项" && proofs.get(row.basis) !== "partial") {
        throw diagnostic("EvidenceScopeError", "补查须引用已登记的局部检索。", row);
      }
      checkExpression(row.expr, opaqueNames, proofs, row.inTransaction, row.op === "核验");
      for (const field of ["address", "total", "prefix"]) {
        checkExpression(row[field], opaqueNames, proofs, row.inTransaction);
      }
      if (!row.label) continue;
      if (!labels.has(row.label)) throw diagnostic("GateCheckFailedError", "目标门禁未登记「" + row.label + "」。", row);
      const target = labels.get(row.label);
      if (row.target !== undefined && row.target !== target) throw diagnostic("GateCheckFailedError", "跳转地址与门禁登记不符。", row);
      row.target ??= target;
      if (row.op === "先灰度再放量") {
        code[row.gate].target = row.target;
        code[row.gate].returnPc = row.gate + gateActions.length + 3;
      }
    }
    checkDeclaredDomains(code);
    checkControlDomains(code, labels);
    permits.link(code, labels, proofs);
    const program = { code, labels, fingerprint: hashText(source), linePolicy };
    if (selfReport) {
      // 自述只在初始化的收账指令签发。独立自述仍只有两个直接归档的入口。
      const heartbeat = code.length - 1;
      const pc = heartbeat - 1;
      const hasEntries = labels.size === 2 && labels.get("初始化") === 0 && labels.get("心跳") === heartbeat;
      const archive = code[pc];
      const hasArchives = [archive, code[heartbeat]].every(row => row?.op === "证据链统一归档" && row.cost === 1);
      const validLength = selfReport.business || code.length === 2;
      if (!hasEntries || !hasArchives || !validLength || archive.line !== selfReport.line || archive.column !== selfReport.column) {
        throw diagnostic("GateCheckFailedError", "自述须由本次初始化抵达原句归档。", selfReport);
      }
      program.selfReport = {...selfReport, pc};
    }
    const targets = new Int32Array(code.length).fill(-1);
    for (let pc = 0; pc < code.length; pc++) {
      const row = code[pc];
      if (row.op === "核验" || row.op === "证据链转交") targets[pc] = row.target;
    }
    approvedEdges.set(program, targets);
    const falls = new Int32Array(code.length).fill(-1);
    const portals = new Set(labels.values());
    for (let pc = 0; pc < code.length; pc++) {
      const op = code[pc].op;
      if (op === "核验" || portals.has(pc + 1)) falls[pc] = pc + 1;
    }
    fallEdges.set(program, falls);
    return program;
  }

  /** 肥龙语解释器。一个实例持有一套持久寄存器、稀疏存证区与输出锁存器。 */
  class VM {
    /** 接受编译产物及可重放的 [0,1) 随机源。 */
    constructor(program, random = Math.random, deliver) {
      this.program = program;
      this.casebook = new FeilongCases.Book();
      this.deliverySerial = 0;
      this.deliver = deliver; // 同步宿主接收端；缺省使用实例的有界公开收件箱。
      this.hostEvents = [];
      this.edgeBook = new FeilongEdges.PassBook(approvedEdges.get(program), program.code.length, program.fingerprint,
        (pc, reason) => this.fail("GateFlowError", reason, program.code[pc]));
      this.fallEdges = fallEdges.get(program);
      this.fallBook = new FeilongEdges.PassBook(this.fallEdges, program.code.length, program.fingerprint);
      this.flow = new FeilongEdges.DataBook(program.fingerprint, program.code.length,
        (pc,reason) => this.fail("GateFlowError",reason,program.code[pc]));
      this.random = random;
      this.vars = new FeilongEdges.Bank(this.flow, this.flow.registers);               // 标识 → 整数，跨回调持有。
      this.memory = new FeilongEdges.Bank(this.flow, this.flow.memory);             // 非负地址 → 非零整数。
      this.output = Object.create(null);    // 端口名 → 安全整数，报告最近一次写入。
      this.inputs = Object.create(null);    // 本回调入口的探针快照。
      this.stack = [];                     // 当前回调内的返回指令地址。
      this.callPath = [];                  // 同步返回栈的调用实例号，区分同一 PC 的递归或再次调用。
      this.callSerial = 0;                 // 本 VM 内单调递增的调用序号。
      this.pc = 0;                         // 下一条待执行指令的零基索引。
      this.steps = 0;                      // 本回调已计入的语句数。
      this.work = 0;                       // 语句与表达式节点累计费用。
      this.active = false;                 // 调度器是否仍有当前回调可推进。
      this.entry = null;                   // 当前宿主回调的公开入口。
      this.initializationReceipt = null;   // 本次实例由运行时签发的原文自述回执。
      this.fault = null;                   // 资源或客体故障的定位现场。
      this.audit = {passed: 0, checked: 0, gateChecks: 0, dryRuns: 0, calls: 0, layers: 0, readLayers: 0, redundantLayers: 0,
        hash: "", rollbacks: 0, disclaimer: "", stage: "", evidence: "", permit: null};
      this.permits = permits.create();     // 许可状态，同时提供当前拍号与显存代际。
      this.proofs = new Map();             // 静态卷名 → 带范围、查值及现场版本的最新观察。
      this.origins = new Map();            // 从检索派生的标量寄存器 → 原观察的拍号和显存版本。
      this.readProof = false;              // 当前语句的表达式是否读取了需保留时效的观察。
      this.digest = program.fingerprint;   // 可提交状态的变更链；事务回滚恢复原值。
      this.gate = null;                    // 当前围栏的调用凭证，放量时消费。
      this.transaction = null;             // 按首次写入记录撤销日志。
      this.redacted = false;               // 本次回调因免责归档结束。
    }

    /** 启动一次宿主回调，只接受本语言的两个公开入口。 */
    begin(entry, inputs = {}) {
      if (this.fault) throw this.fault;
      const site = { line: 1, column: 1 };
      if (this.active) throw diagnostic("HostContractError", "现有回调仍在核验中。", site);
      if (entry !== "初始化" && entry !== "心跳") throw diagnostic("HostContractError", "未登记的宿主入口。", site);
      this.entry = entry;
      if (entry === "初始化") this.initializationReceipt = null;
      this.pc = this.program.labels.get(entry);
      this.flow.begin(this.program.code[this.pc].domain);
      this.permits.frame++;
      this.inputs = { ...inputs };
      this.stack.length = 0;
      this.callPath.length = 0;
      this.steps = 0;
      this.work = 0;
      this.redacted = false;
      this.audit.disclaimer = "";
      this.active = true;
    }

    /** 停止当前实例并抛出一次可定位诊断，寄存器与已完成的写入留供复盘。 */
    fail(code, detail, site) {
      this.active = false;
      this.fault = diagnostic(code, detail, site);
      throw this.fault;
    }

    /** 同一事务每个键只记录一次旧值。undefined 表示原先从未写入。 */
    remember(space, key, oldValue) {
      if (!this.transaction) return;
      const journal = this.transaction[space];
      if (!journal.has(key)) journal.set(key, oldValue);
    }

    /** 对显式公开动作签发实际投递。事件只含程序声明的端口和公开编号。 */
    sendBulletin(port, compensates = null) {
      const tx = this.transaction;
      const id = ++this.deliverySerial;
      const key = "公报/" + port;
      this.flow.write(this.flow.outputs, key, id);
      const version = this.flow.outputs.get(key).version;
      const signedId = this.flow.read(this.flow.outputs, key, id, this.flow.site, this.flow.host);
      const event = Object.freeze({id:signedId, port, issuer:this.flow.active.domain || "主程序",
        receiver:"宿主", version, frame:this.permits.frame, phase:compensates === null ? "交付" : "补偿", compensates});
      tx.inFlight = event;
      if (this.deliver) this.deliver(event);
      else {
        this.hostEvents.push(event);
        if (this.hostEvents.length > 64) this.hostEvents.shift();
      }
      tx.inFlight = null;
      return event;
    }

    /** 归档公开的类别与回执。客体变量、临时值和原始异常留在事务边界内。 */
    archiveTransaction(saved, rolledBack, compensated = []) {
      const restored = [];
      if (rolledBack && saved.vars.size) restored.push({kind:"寄存器", count:saved.vars.size});
      if (rolledBack && saved.memory.size) restored.push({kind:"显存", count:saved.memory.size});
      const delivered = saved.actions.map(entry => entry.event);
      this.casebook.record({kind:"transaction", subject:rolledBack ? "事务回滚" : "事务提交",
        issuer:this.flow.active.domain || "主程序", receiver:"宿主", status:"已证实",
        evidence:delivered.map(event => event.id), scope:"本事务第" + this.permits.frame + "拍",
        action:rolledBack ? "撤销客体写集" : "提交客体写集", write:"客体寄存器、显存和端口锁存",
        overturn:"按投递编号比对宿主回执", blocker:saved.refused ? "HostDeliveryIrreversible" : "",
        path:rolledBack ? "撤销客体并核对宿主动作" : "提交",
        detail:{restored, delivered, compensated, refused:saved.refused ? [saved.refused] : [],
          discardedPorts:rolledBack ? saved.pendingPorts.size : 0, uncertain:saved.uncertain}});
    }

    /** 在核心异常边界撤销客体写入并清掉故障位置、调用链和本次内部费用。 */
    restoreGuest() {
      const saved = this.transaction;
      for (const [key, value] of saved.vars) {
        if (value === undefined) this.vars.delete(key);
        else this.vars.set(key, value);
      }
      for (const [key, value] of saved.origins) {
        if (value === undefined) this.origins.delete(key);
        else this.origins.set(key, value);
      }
      for (const [key, value] of saved.memory) {
        if (value === undefined) this.memory.delete(key);
        else this.memory.set(key, value);
      }
      for (const [table, undo] of [[this.flow.registers,saved.registerOwners], [this.flow.memory,saved.memoryOwners]]) {
        for (const [key, stamp] of undo) {
          if (stamp) table.set(key, stamp);
          else table.delete(key);
        }
      }
      this.digest = saved.digest;
      this.audit.layers = saved.layers;
      this.audit.readLayers = saved.readLayers;
      this.audit.redundantLayers = saved.redundantLayers;
      this.permits.version = saved.version;
      this.audit.checked = saved.checked + 1;
      this.audit.passed = saved.passed;
      this.audit.rollbacks++;
      this.audit.disclaimer = disclaimer;
    }

    /** 补偿送达与未签收的尝试已分别入账，最后统一封存客体现场。 */
    finishRollback(compensated) {
      this.archiveTransaction(this.transaction, true, compensated);
      this.transaction = null;
      this.active = false;
      this.redacted = true;
      this.pc = 0;
      this.steps = 0;
      this.work = 0;
      this.stack.length = 0;
      this.callPath.length = 0;
      this.fault = null;
    }

    /** 给一轮围栏逐步签发凭证，试栈上的压栈、目标转移、弹栈均不进入业务代码。 */
    gateStep(row) {
      const gate = this.gate;
      if (!gate || gate.nextStage !== row.stage || this.pc !== gate.start + 1 + row.stage) {
        this.fail("GateFlowError", "围栏步骤与本次调用凭证不符。", row);
      }
      const action = gateActions[row.stage] || "进行 dry-run 以检验一致性";
      const trial = gate.trial;
      let approved = true;
      const counted = row.stage < gateActions.length;
      if (counted) this.audit.checked++;
      switch (action) {
        case "核验": approved = Number.isInteger(gate.target); break;
        case "探针": approved = Object.hasOwn(this.program.code, gate.target); break;
        case "检查": approved = gate.returnPc < this.program.code.length; break;
        case "审计":
          if (this.stack.length >= limits.calls) this.fail("QuotaError", "复核调用栈已满。", row);
          break;
        case "评估": approved = this.program.code[gate.target].cost <= limits.work; break;
        case "冻结": gate.baseline = this.digest; break;
        case "快照": gate.depth = this.stack.length; break;
        case "哈希":
          gate.hash = mix(mix(gate.baseline, gate.target), gate.returnPc);
          this.audit.hash = gate.hash.toString(16).padStart(8, "0");
          break;
        case "夹具": gate.trial = this.stack.slice(); break;
        case "门禁": trial.push(gate.returnPc); gate.trialPc = gate.target; break;
        case "回滚": gate.trialPc = trial.pop(); break;
        default:
          approved = gate.trialPc === gate.returnPc && trial.length === gate.depth &&
            this.digest === gate.baseline && gate.hash === mix(mix(this.digest, gate.target), gate.returnPc);
          gate.approved = approved;
      }
      if (!approved) this.fail("GateFlowError", "调用凭证未通过「" + action + "」。", row);
      if (counted) {
        this.audit.passed++;
        this.audit.gateChecks++;
      } else {
        this.audit.dryRuns++;
      }
      gate.nextStage++;
      this.audit.stage = action;
    }

    /** 检查运算结果的绝对位宽，防止单次大数运算无限膨胀。 */
    integer(value, site) {
      if (tooLarge(value)) this.fail("QuotaError", "数值超过 256 位门禁。", site);
      return value;
    }

    /** 校验地址域，以非负整数访问稀疏存证区。 */
    address(node) {
      const address = this.evaluate(node);
      if (address < 0n) this.fail("AddressAuditError", "存证地址须为非负整数。", node.token);
      return address;
    }

    /** 将客体整数压入宿主可精确表示的输出/随机数范围。 */
    portNumber(value, token) {
      if (value < -safePortLimit || value > safePortLimit) {
        this.fail("PortAuditError", "端口整数超过安全精度。", token);
      }
      return Number(value);
    }

    /** 从左至右求值预编译树；二元逻辑运算也核验两侧证据。 */
    evaluate(node) {
      switch (node.op) {
        case "literal": return node.value;
        case "var": {
          const approved = this.flow.read(this.flow.registers, node.key, this.vars.get(node.key) ?? 0n, this.pc);
          const origin = this.origins.get(node.key);
          if (origin) {
            this.requireFresh(origin, node.token);
            this.readProof = true;
          }
          return approved;
        }
        case "load": return this.readCell(this.address(node.child));
        case "已经命中": case "确认未见": {
          const proof = this.proofAt(node.proof, node.token);
          this.readProof = true;
          return BigInt(node.op === "已经命中" ? proof.hit : !proof.hit);
        }
        case "not": return BigInt(this.evaluate(node.child) === 0n);
        case "neg": return -this.evaluate(node.child);
        case "input": {
          const value = Object.hasOwn(this.inputs,node.key) ? this.inputs[node.key] : 0;
          if (!Number.isSafeInteger(value)) this.fail("PortAuditError", "探针收到非安全整数。", node.token);
          return this.flow.read(this.flow.inputs, node.key, BigInt(value), this.pc);
        }
        case "random": {
          const maximum = this.portNumber(this.evaluate(node.child), node.token);
          if (maximum < 1) this.fail("PortAuditError", "灰度采样上界须为正整数。", node.token);
          const sample = this.random();
          if (!(sample >= 0 && sample < 1)) this.fail("PortAuditError", "随机源偏离 [0,1) 契约。", node.token);
          return this.flow.read(this.flow.inputs, "灰度", BigInt(Math.floor(sample * maximum)), this.pc);
        }
      }
      const a = this.evaluate(node.left);
      const b = this.evaluate(node.right);
      switch (node.op) {
        case "+": return this.integer(a + b, node.token);
        case "-": return this.integer(a - b, node.token);
        case "*": return this.integer(a * b, node.token);
        case "非零同读常一":
          // 两笔带来源的读取仍先发生。逐步调试宿主在断言后改值时，保留原式的运行时行为。
          if (a !== 0n && a === b) return 1n;
          if (b === 0n) this.fail("ArithmeticAuditError", "除数为零，算术验收失败。", node.token);
          return a / b;
        case "/": case "%":
          if (b === 0n) this.fail("ArithmeticAuditError", "除数为零，算术验收失败。", node.token);
          return node.op === "/" ? a / b : a % b;
        case "等同于": case "==": return BigInt(a === b);
        case "不等于": case "!=": return BigInt(a !== b);
        case "<": return BigInt(a < b);
        case "<=": return BigInt(a <= b);
        case ">": return BigInt(a > b);
        case ">=": return BigInt(a >= b);
        case "&&": return BigInt(a !== 0n && b !== 0n);
        case "||": return BigInt(a !== 0n || b !== 0n);
      }
    }

    /** 每个实际取数都经过写入所有权账本；普通寻址与检索共用此读入口。 */
    readCell(address) {
      return this.flow.read(this.flow.memory, address, this.memory.get(address) ?? 0n, this.pc);
    }

    /** 提交一个存证单元，写零即释放。失败发生在改动前。 */
    store(row) {
      const address = this.address(row.address);
      const value = this.evaluate(row.expr);
      if (this.readProof) this.fail("EvidenceScopeError", "普通存证区不能抹除观察的时效；请使用带来源的寄存器。", row);
      if (value !== 0n && this.memory.size >= limits.cells && !this.memory.has(address)) {
        this.fail("QuotaError", "非零存证单元已满。", row);
      }
      if (this.transaction) {
        this.remember("memory", address, this.memory.get(address));
        this.remember("memoryOwners", address, this.flow.memory.get(address));
      }
      this.permits.version++;
      this.digest = mix(mix(this.digest, hashInteger(address)), hashInteger(value));
      if (value === 0n) {
        const previous = this.flow.memory.get(address);
        if (previous) this.flow.read(this.flow.memory,address,previous.value,this.pc);
        this.memory.delete(address);
        return;
      }
      this.memory.commit(address, value);
    }

    /** 证据只对采样拍及其显存快照负责；跳过来源语句时也不能伪造空卷。 */
    proofAt(name, site) {
      const proof = this.proofs.get(name);
      if (!proof) this.fail("EvidenceScopeError", "此路径尚未执行所援引的检索。", site);
      this.flow.read(this.flow.documents, name, proof, this.pc);
      this.requireFresh(proof, site);
      return proof;
    }

    /** 卷和派生标量使用同一现场指纹；复制、计算、改名均不延长原始时效。 */
    requireFresh(origin, site) {
      if (origin.frame !== this.permits.frame || origin.version !== this.permits.version) {
        this.fail("RenamingIsNotReinspectionError", "检索现场已换拍或改写，须重新读取显存。", site);
      }
    }

    /** 对实际遍历区间先全额计费；每条指令最多读 512 格，遍历保留最先命中的事实。 */
    inspectCells(proof, until, row) {
      const count = until - proof.checked;
      if (count > BigInt(limits.scanCells)) this.fail("QuotaError", "一次检索最多读取 512 格。", row);
      const work = Number(count);
      if (this.work + work > limits.work) this.fail("HeartbeatFuseError", "显存检索超过本拍工作量。", row);
      this.work += work;
      const end = proof.base + until;
      for (let address = proof.base + proof.checked; address < end; address++) {
        const value = this.readCell(address);
        if (value === proof.needle) proof.hit = true;
      }
      proof.checked = until;
    }

    /** 建立检索快照，证明总域与已覆盖范围均由实际地址和本次查询值确定。 */
    scan(row) {
      const base = this.address(row.address);
      const total = this.evaluate(row.total);
      const checked = row.prefix ? this.evaluate(row.prefix) : total;
      const needle = this.evaluate(row.expr);
      if (total < 0n || checked < 0n || checked > total || (row.prefix && checked === total)) {
        this.fail("EvidenceScopeError", "范围须非负且属于声明域，局部检索须留下未查区间。", row);
      }
      if (total > 0n) this.integer(base + total - 1n, row);
      const proof = {base, total, needle, checked: 0n, hit: false, pending: false,
        frame: this.permits.frame, version: this.permits.version};
      this.inspectCells(proof, checked, row);
      this.proofs.set(row.proof, proof);
      this.flow.write(this.flow.documents, row.proof, proof);
      this.recordScan(row.proof, proof, row.op);
      this.audit.evidence = row.proof.slice(0, 32) + " · 已查 " + checked + "/" + total + (proof.hit ? " · 命中" : " · 未见");
    }

    /** 给确实读过、尚有缺口并且尚未命中的卷登记反证义务。 */
    recordUncertainty(row) {
      const proof = this.proofs.get(row.basis);
      if (proof) this.flow.read(this.flow.documents, row.basis, proof, this.pc);
      if (!proof || proof.checked === 0n || proof.hit || proof.checked >= proof.total) {
        this.fail("UnsubstantiatedUncertaintyError", "缺少已查未命中的事实或可补查的剩余区间。", row);
      }
      this.proofAt(row.basis, row);
      proof.pending = true;
      this.flow.write(this.flow.documents, row.basis, proof);
      this.recordScan(row.basis, proof, "登记缺项");
      this.audit.evidence = "证据不足 · 已查 " + proof.checked + "/" + proof.total +
        " · 缺址 [" + (proof.base + proof.checked) + ", " + (proof.base + proof.total) + ") · 补查命中可翻案";
    }

    /** 在同一现场补读余段，以有完整覆盖的独立新卷保存结果，不改变局部卷的类型。 */
    completeEvidence(row) {
      const partial = this.proofAt(row.basis, row);
      const full = {...partial, pending: false};
      this.inspectCells(full, full.total, row);
      this.proofs.set(row.proof, full);
      const obligation = partial.pending ? " · 未知结论已解除" : "";
      partial.pending = false;
      this.flow.write(this.flow.documents, row.basis, partial);
      this.flow.write(this.flow.documents, row.proof, full);
      this.recordScan(row.proof, full, "补查余项");
      this.audit.evidence = row.proof.slice(0, 32) + " · 已查 " + full.total + "/" + full.total +
        (full.hit ? " · 已发现" : " · 全域未见") + obligation;
    }

    /** 归档“范围内存在指定值”这个命题的真实扫描结果，不重复取数或消耗客体步数。 */
    recordScan(name, proof, path) {
      const missing = !proof.hit && proof.checked < proof.total;
      const actor = this.flow.active;
      proof.caseId = this.casebook.record({kind:"survey", subject:name, issuer:actor.domain || "默认域",
        receiver:actor.domain || "默认域", parent:proof.caseId, evidence:[proof.frame,proof.version],
        status:proof.hit ? "已证实" : (missing ? "待补证" : "已证伪"), scope:"本次显存检索范围",
        action:missing ? "补查未覆盖区间" : "判断命中", path, until:proof.frame,
        overturn:"显存改写、换拍或补查命中", blocker:missing ? "余段尚未检索" : "",
        detail:{frame:proof.frame,version:proof.version,activation:actor.serial,base:String(proof.base),
          total:String(proof.total),checked:String(proof.checked),needle:String(proof.needle)}});
    }

    /** 推进一条源语句，预算耗尽即锁住现场，永不自行调度下一条。 */
    step() {
      if (this.fault) throw this.fault;
      if (!this.active) return;
      const code = this.program.code;
      const row = code[this.pc];
      if (!row) this.fail("GateFlowError", "流程越出案卷，缺少归档。", code[code.length - 1]);
      if (this.steps >= limits.steps || this.work + row.cost > limits.work) {
        this.fail("HeartbeatFuseError", "本回调核验预算耗尽，已冻结现场。", row);
      }
      this.steps++;
      this.work += row.cost;
      if (!this.transaction) {
        this.execute(row);
        return;
      }
      this.stepTransaction(row);
    }

    /** 同一脱敏边界处理客体失败及宿主未确认的投递。逆序游标只递减，每项补偿最多投递一次。 */
    stepTransaction(row) {
      const tx = this.transaction;
      let remaining = -1;
      let compensated;
      do {
        try {
          if (remaining < 0) {
            this.execute(row);
            return;
          }
          const entry = tx.actions[--remaining];
          if (entry.compensation) compensated.push(this.sendBulletin(entry.compensation, entry.event.id));
        } catch {
          console.info("[肥龙语/事务交付与归档]", disclaimer);
          if (tx.inFlight) {
            tx.uncertain.push(tx.inFlight);
            tx.inFlight = null;
          }
          if (remaining < 0) {
            this.restoreGuest();
            remaining = tx.actions.length;
            compensated = [];
          }
        }
      } while (remaining > 0);
      this.finishRollback(compensated);
    }

    /** 执行预算已经登记的一条指令，跳转和调用都使用编译器解析过的目标。 */
    execute(row) {
      this.readProof = false;
      this.flow.site = this.pc;
      if (row.domain !== this.flow.active.domain) this.fail("GateFlowError", "当前指令没有本域激活凭证。", row);
      let sequence = true;
      let next = this.pc + 1;
      switch (row.op) {
        case "不是": {
          const value = this.evaluate(row.expr);
          if (this.transaction) {
            this.remember("vars", row.key, this.vars.get(row.key));
            this.remember("registerOwners", row.key, this.flow.registers.get(row.key));
          }
          if (this.readProof || this.origins.has(row.key)) {
            this.remember("origins", row.key, this.origins.get(row.key));
            if (this.readProof) this.origins.set(row.key, {frame: this.permits.frame, version: this.permits.version});
            else this.origins.delete(row.key);
          }
          this.vars.commit(row.key, value);
          this.digest = mix(mix(this.digest, row.keyId), hashInteger(value));
          this.audit.readLayers += row.readLayers;
          this.audit.layers += row.layers;
          this.audit.redundantLayers += row.readLayers - row.layers;
          break;
        }
        case "存证": this.store(row); break;
        case "局部检索": case "完整检索": this.scan(row); break;
        case "证据不足": this.recordUncertainty(row); break;
        case "补查余项": this.completeEvidence(row); break;
        case "记录指纹": {
          const value = this.evaluate(row.expr);
          const port = this.portNumber(value, row);
          if (this.transaction) this.transaction.pendingPorts.set(row.key, port);
          else this.publishPort(row.key, port);
          this.digest = mix(mix(this.digest, row.keyId), hashInteger(value));
          break;
        }
        case "投递公报": case "投递可补偿公报": {
          const event = this.sendBulletin(row.action);
          this.transaction.actions.push({event, compensation:row.fact});
          break;
        }
        case "申请原样恢复": {
          const delivery = this.transaction.actions.findLast(item => item.event.port === row.action);
          if (!delivery) this.fail("HostReceiptError", "没有该动作的已签收回执。", row);
          this.transaction.refused = delivery.event;
          this.fail("HostDeliveryIrreversible", "宿主已签收，原样恢复申请退回。", row);
          break;
        }
        case "审计围栏": this.gate = {start: this.pc, nextStage: 0, target: row.target, returnPc: row.returnPc}; break;
        case "围栏动作": this.gateStep(row); break;
        case "备份与恢复演练":
          this.transaction = {vars:new Map(), memory:new Map(), pendingPorts:new Map(), origins:new Map(), registerOwners:new Map(), memoryOwners:new Map(),
            actions:[], refused:null, inFlight:null, uncertain:[],
            digest: this.digest, layers: this.audit.layers, readLayers: this.audit.readLayers,
            redundantLayers: this.audit.redundantLayers, version: this.permits.version,
            checked: this.audit.checked, passed: this.audit.passed};
          break;
        case "发现异常立即回滚并统一归档":
          for (const [key, port] of this.transaction.pendingPorts) this.publishPort(key, port);
          this.archiveTransaction(this.transaction, false);
          this.transaction = null;
          this.audit.checked++;
          this.audit.passed++;
          break;
        case "事故归档": this.fail("EvidenceAuditError", "事故归档", row); break;
        case "核验":
          if (this.evaluate(row.expr) !== 0n) {
            sequence = false;
            next = this.edgeBook.take(this.pc, row.target, this.flow.active);
          }
          break;
        case "审计":
          this.audit.checked++;
          if (this.evaluate(row.expr) === 0n) this.fail("EvidenceAuditError", "断言审计失败，已冻结证据链。", row);
          this.audit.passed++;
          break;
        case "证据链转交": sequence = false; next = this.edgeBook.take(this.pc, row.target,this.flow.active); break;
        case "先灰度再放量":
          if (!this.gate?.approved || this.gate.start !== row.gate || this.gate.target !== row.target ||
              this.gate.returnPc !== next) this.fail("GateFlowError", "没有与本次调用和返回地址匹配的 dry-run 凭证。", row);
          this.gate = null;
          this.audit.calls++;
          sequence = false;
          this.flow.enter(this.program.code[row.target].domain,next);
          this.stack.push(next);
          this.callPath.push(++this.callSerial);
          next = row.target;
          break;
        case "复核完毕":
          if (!this.stack.length) this.fail("GateFlowError", "当前没有可复核返回的调用。", row);
          sequence = false;
          next = this.flow.leave(this.pc,this.stack.pop());
          this.callPath.pop();
          break;
        case "证据链统一归档":
          this.stack.length = 0;
          this.callPath.length = 0;
          this.active = false;
          this.recordInitializationReceipt(row);
          break;
        default:
          if (row.lineCase) FeilongLineCases.execute(this, row);
          else permits.execute(this, row);
      }
      if (sequence && this.active && this.fallEdges[this.pc] >= 0) {
        next = this.fallBook.take(this.pc,next,this.flow.active);
      }
      this.pc = next;
    }

    /** 只有原文自述对应的正常归档指令能签发本次初始化的运行回执。 */
    recordInitializationReceipt(row) {
      const report = this.program.selfReport;
      if (this.entry !== "初始化" || !report || this.pc !== report.pc) return;
      const version = this.program.fingerprint.toString(16).padStart(8, "0");
      this.initializationReceipt = {
        line: row.line, column: row.column, frame: this.permits.frame, version,
        summary: `初始化运行通过（仅限本次实例，源码指纹 ${version}，第 ${this.permits.frame} 拍）`
      };
      if (report.results) {
        const receipt = this.initializationReceipt;
        receipt.preface = report.preface;
        receipt.paragraphs = report.paragraphs.map((paragraph, index) => {
          if (index < report.summaryAt) return paragraph;
          return this.fillResults(paragraph);
        });
        if (report.prompt) {
          receipt.prompt = this.fillResults(report.prompt);
          receipt.choices = report.choices.map(choice => choice.label);
        }
        return;
      }
      if (report.paragraphs) {
        this.initializationReceipt.preface = report.preface;
        this.initializationReceipt.paragraphs = report.paragraphs.slice();
      }
    }

    /** 总结、补充和选中的答复只引用本篇明确交付的数值，其他引号照录。 */
    fillResults(text) {
      const columns = this.program.selfReport.results;
      return text.replace(/「([^」]+)」/gu, (quoted, name) => {
        if (columns.includes(name)) return this.output[name];
        return quoted;
      });
    }

    /** 宿主选择只对当次未答复的邀请生效。另发一份回执，让工作线程按原机制增量交付。 */
    answer(label) {
      const receipt = this.initializationReceipt;
      if (!receipt?.choices?.includes(label)) {
        throw diagnostic("HostContractError", "请从本次尚未回答的邀请中选择。", {line:1, column:1});
      }
      const choice = this.program.selfReport.choices.find(item => item.label === label);
      const {choices, ...statement} = receipt;
      this.initializationReceipt = {...statement, selection:label, answer:this.fillResults(choice.text)};
      return this.initializationReceipt;
    }

    /** 只有已提交的锁存值才取得真正的宿主交付回执。 */
    publishPort(key, value) {
      this.flow.write(this.flow.outputs, key, value);
      this.output[key] = this.flow.read(this.flow.outputs, key, value, this.pc, this.flow.host);
    }
  }
  globalThis.Feilong = {assemble, VM, limits, disclaimer, gateActions, localTarget};
  if (typeof module !== "undefined" && module.exports) {
    // 延迟加载：已发行的自举内核和 FLBC 加载器都可直接使用 assemble。
    let reference;
    globalThis.Feilong.compile = source => {
      reference ??= require("./bootstrap/reference.js")({assemble, limits, diagnostic, tooLarge, gateActions, proofQueries});
      return reference(source);
    };
  }
};
globalThis.installFeilong();
