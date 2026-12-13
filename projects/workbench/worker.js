// 肥龙语的专用 Worker 启动器，内联到离线入口后在独立线程安装。
function runFeilongWorker(compiler) {
  "use strict";

  const SLICE_MS = 5;        // 每份执行许可的墙钟切片，硬指令预算跨切片累计。
  const LEASE_MS = 240;      // 120ms 安全心跳，额外留一拍浏览器调度容差。
  const DISPLAY_CELLS = 20 * 16;
  const INSPECT_ROWS = 128;  // 一份快照每表最多传回的调试行。
  // 对外退件回执只选取固定条文。客体变量、异常消息、地址、源码行和栈都不进入回执。
  const publicRefusals = new Map([
    ["CasePermitError", "消费许可未通过核验；可在案卷追问中查看本次签收记录。"],
    ["MissingCaseEvidence", "缺少本次结论所引用的观测。"],
    ["SignalLevelError", "线路观测只接受低电平和高电平。"],
    ["RenamingIsNotReinspectionError", "原许可已经到期，改名与转述均不能续期。请重新取证。"],
    ["PermitUseError", "未持有可核销的一次许可。"],
    ["CounterexampleSustainedError", "反方异议成立，签发或用印条件未通过。"],
    ["PermitEvidenceError", "现有凭据未满足案卷列出的条件。"],
    ["IssuerRevokedError", "签发权限已撤回。"],
    ["AmbiguousOnlyError", "此次修改超出了「仅」所绑定的范围。"],
    ["VerbatimObjectionError", "异议须沿本次调用链逐级全文转述。"],
    ["PermitScopeError", "本次申请与票面主体、动作或对象不符。"],
    ["EvidenceScopeError", "卷上范围与本次可核验的检索域不符。"],
    ["UnsubstantiatedUncertaintyError", "请提交可复核的检索结果、待查范围与翻案条件。"]
  ]);
  let vm;
  let artifact;              // 当前已通过验证的 FLBC，可按需投递给显式导出操作。
  let compilation;           // 本次编译（含共享验证与指令解码）的墙钟与源语句数量。
  let compilerCases;         // 只属于本次载入；调试器展开时才生成裁定全文。
  const caseKinds = new Set(["nmi", "optimization", "transaction"]);
  let publicFaultArchive = false;
  let mode = "empty";        // 仅 live、paused 持有租约。Frozen 与 fault 均为终态。
  let expiresAt = 0;         // Worker 自己的单调时钟截止值，不采信宿主时间戳。
  let timer;
  let lastSeq = 0;           // 该 Worker 实例上最后一次已接纳的安全心跳。
  let lastPc = 0;
  let lastDisplay;
  let lastDisplayVersion = -1;
  let lastInitializationReceipt = null; // 最近投递的可见回执，封存时投递 null。

  // 负责向页面发放唯一一次合规中断；恢复由页面显式创建新 Worker。
  function interrupt(reason) {
    mode = "Frozen";
    clearTimeout(timer);
    const notice = {type: "interrupt", code: "SecurityComplianceInterrupt", mode, reason};
    if (reason === "budget") {
      notice.steps = vm.steps;
      notice.work = vm.work;
    }
    postMessage(notice);
  }

  // 在接收消息与执行切片之后也查期限，防止计时器在后台延迟派发时接受过期消息。
  function checkExpiry() {
    if (performance.now() < expiresAt) return false;
    interrupt("heartbeat");
    return true;
  }

  // 独立看门狗即使再也收不到 postMessage，也会在第一个可运行的到期时刻报告中断。
  function watch() {
    if (checkExpiry()) return;
    timer = setTimeout(watch, Math.max(1, Math.ceil(expiresAt - performance.now())));
  }

  // 已提交帧才向宿主暴露显示端口和身体显存。显示区严格有界。
  function captureDisplay(pc, compact) {
    const o = vm.output;
    const length = Math.min(o.length || 0, DISPLAY_CELLS);
    const fields = {
      state: o.state ?? 0, food: o.food ?? -1, direction: o.direction ?? 2,
      best: o.best ?? 0, score: o.score ?? 0, reverse: o.reverse ?? 0, tier: o.tier ?? 0,
      rounds: o.rounds ?? 0
    };
    if (compact && vm.permits.version === lastDisplayVersion && lastDisplay.body.length === length &&
        Object.keys(fields).every(name => fields[name] === lastDisplay[name])) return null;
    const body = [];
    for (let i = 0; i < length; i++) {
      const address = BigInt(i);
      body.push(Number(vm.flow.read(vm.flow.memory, address, vm.memory.get(address) ?? 0n, pc, vm.flow.host)));
    }
    lastDisplayVersion = vm.permits.version;
    lastDisplay = {...fields, body};
    return lastDisplay;
  }

  // 寄存器分页在 Worker 内签收实际要送给观察者的值，事务封存始终优先于订阅。
  function inspectRegisters(pc, hidden) {
    const registers = [];
    const ports = [];
    if (!hidden) {
      for (const [name, value] of vm.vars) {
        if (registers.length === INSPECT_ROWS) break;
        const approved = vm.flow.read(vm.flow.registers, name, value, pc, vm.flow.host);
        registers.push([name, String(approved)]);
      }
      for (const name of Object.keys(vm.output).slice(0, INSPECT_ROWS)) {
        ports.push([name, vm.output[name]]);
      }
    }
    return {registers, ports};
  }

  // 单步、暂停和首次装载给出完整快照；游戏心跳只交付当前可见的调试页。
  function snapshot(request) {
    const hidden = Boolean(vm.transaction || vm.redacted);
    const pc = vm.active ? vm.pc : lastPc;
    const a = vm.audit;
    const audit = {rollbacks: a.rollbacks, disclaimer: a.disclaimer};
    if (!hidden) {
      Object.assign(audit, {
        checked: a.checked, passed: a.passed, hash: a.hash, stage: a.stage,
        transfers: vm.edgeBook.transfers, localReviews: vm.edgeBook.reviews,
        layers: a.layers, readLayers: a.readLayers, redundantLayers: a.redundantLayers,
        evidence: a.evidence, permit: a.permit
      });
    }
    const receipt = hidden ? null : vm.initializationReceipt;
    const result = {
      type: "snapshot", request: request.type, seq: lastSeq, mode, active: vm.active,
      ...(request.caseKind ? {caseRevision:caseRevision(request.caseKind), caseKind:request.caseKind} : {}),
      compilation: request.type === "load" ? compilation : undefined,
      frame: vm.permits.frame, entry: vm.entry, redacted: hidden, pc: hidden ? null : pc,
      line: hidden ? 0 : vm.program.code[pc]?.line ?? 0,
      column: hidden ? 0 : vm.program.code[pc]?.column ?? 0,
      steps: hidden ? null : vm.steps, work: hidden ? null : vm.work,
      cells: hidden ? null : vm.memory.size,
      ...(!request.compact || request.showRegisters ? inspectRegisters(pc, hidden) : {}),
      stack: hidden ? [] : vm.stack.slice(), audit,
      display: vm.active ? null : captureDisplay(pc, request.compact)
    };
    if (receipt !== lastInitializationReceipt) {
      result.initializationReceipt = receipt;
      lastInitializationReceipt = receipt;
    }
    return result;
  }

  // 活事务期间不导出中间案卷；捕获后只公开事务档案与编译时已经公开的裁定。
  function canInspectCase(kind) {
    if (kind === "optimization") return true;
    if (vm.transaction) return false;
    return kind === "transaction" || !vm.redacted;
  }

  // 选中的问题随帧传一个游标，目录与详情各在独立的显式查询中传递。
  function caseRevision(kind) {
    if (!caseKinds.has(kind) || !canInspectCase(kind)) return null;
    const book = kind === "optimization" ? compilerCases : vm.casebook;
    return book.summary(kind).revision;
  }

  // 查阅保持原工作线程与回执编号；运行退件后的只读查询也不续租或推进。
  function inspectCases(request) {
    const kind = request.kind;
    const reply = {type:"caseReply", kind, query:request.type, id:request.id};
    if (!caseKinds.has(kind) || !canInspectCase(kind)) {
      postMessage({...reply, sealed:true});
      return;
    }
    const book = kind === "optimization" ? compilerCases : vm.casebook;
    if (request.type === "caseIndex") {
      const rows = book.list(kind, 48).map(row => ({
        id:row.id, subject:row.subject, status:row.status, blocked:Boolean(row.blocker),
        issuer:row.issuer, receiver:row.receiver, until:row.until
      }));
      postMessage({...reply, rows, ...book.summary(kind)});
      return;
    }
    const found = book.lookup(request.id);
    const record = found?.kind === kind ? book.describe(request.id) : null;
    const children = record ? book.list(kind, Infinity).filter(row => row.parent === record.id)
      .map(({id, path, status}) => ({id, path, status})) : [];
    postMessage({...reply, record, children});
  }

  // 一个请求只执行当前入口的一个切片；同一回调的输入、费用和栈在续片时保持。
  function advance(request) {
    if (!vm.active) {
      vm.begin("心跳", request.inputs);
    }
    const until = Math.min(expiresAt, performance.now() + SLICE_MS);
    do {
      lastPc = vm.pc;
      vm.step();
    } while (!request.single && vm.active && performance.now() < until);
    if (!checkExpiry()) postMessage(snapshot(request));
  }

  // 该实例只能登记一次程序；首次许可覆盖初始化，断在入口时保留第 0 步。
  async function load(request) {
    mode = "compiling";
    const start = performance.now();
    const result = await compiler.compileAsync(request.source, true);
    compilation = {ms:performance.now() - start, instructions:result.program.code.length,
      folds:result.folds, encodedWords:result.artifact.nodes.length, audit:result.audit};
    artifact = result.artifact;
    compilerCases = result.casebook;
    vm = new Feilong.VM(result.program, Math.random, event => postMessage({type:"hostAction", event}));
    mode = request.paused ? "paused" : "live";
    expiresAt = performance.now() + LEASE_MS;
    timer = setTimeout(watch, LEASE_MS);
    vm.begin("初始化", request.inputs);
    if (request.breakAtEntry) postMessage(snapshot(request));
    else advance(request);
  }

  // 活动实例按单调序号核验。重复序号、过期输入和调试请求均不可续约。
  function dispatch(request) {
    const type = request.type;
    if (mode === "empty" && type === "load") {
      return load(request);
    }
    const mayQuery = mode === "live" || mode === "paused" || publicFaultArchive;
    if (mayQuery && (type === "caseIndex" || type === "caseDetail")) {
      if (mode !== "fault" && checkExpiry()) return;
      inspectCases(request);
      return;
    }
    if (mode === "empty" || mode === "compiling" || mode === "Frozen" || mode === "fault") {
      postMessage({type: "ignored", request: type, mode});
      return;
    }
    if (checkExpiry()) return;
    if (type === "answer") {
      if (!vm.initializationReceipt?.choices) return;
      const receipt = vm.answer(request.label);
      lastInitializationReceipt = receipt;
      postMessage({type:"answer", receipt});
      return;
    }
    if (type === "inspectRegisters") {
      const redacted = Boolean(vm.transaction || vm.redacted);
      const pc = vm.active ? vm.pc : lastPc;
      postMessage({type: "registers", redacted, entry: vm.entry, cells: redacted ? null : vm.memory.size,
        ...inspectRegisters(pc, redacted)});
      return;
    }
    if (type === "export") {
      const file = new Blob([JSON.stringify(artifact)], {type:"application/json"});
      postMessage({type:"artifact", file});
      return;
    }
    if (type === "heartbeat" && Number.isSafeInteger(request.seq) && request.seq > lastSeq) {
      lastSeq = request.seq;
      expiresAt = performance.now() + LEASE_MS;
      if (request.renewOnly) postMessage({type: "renewed", request: type, seq: lastSeq, mode});
      else if (mode === "paused") postMessage({type: "ack", request: type, seq: lastSeq, mode});
      else advance(request);
      return;
    }
    if (type === "pause" || type === "resume") {
      mode = type === "pause" ? "paused" : "live";
      postMessage(snapshot(request));
      return;
    }
    if (type === "advance" && mode === "paused") {
      advance(request);
      return;
    }
    postMessage({type: "ignored", request: type, mode});
  }

  // 线程全局错误出口：编译错误定位源码；运行时统一归档固定文案；预算超额直接熔断。
  self.onmessage = async ({data}) => {
    try {
      await dispatch(data);
    } catch (error) {
      if (vm && error.code === "HeartbeatFuseError") {
        console.error("[肥龙语/安全审计] 本回调超过核验预算");
        interrupt("budget");
        return;
      }
      mode = "fault";
      clearTimeout(timer);
      if (!vm) {
        console.error("[肥龙语/编译门禁]", error);
        postMessage({type: "fault", mode, code: error.code, message: error.message,
          line: error.line, column: error.column, scene: null});
        return;
      }
      if (!vm.transaction && !vm.redacted && publicRefusals.has(error.code)) {
        publicFaultArchive = true;
        console.error("[肥龙语/文书退件]", error.code);
        postMessage({type: "fault", mode, code: error.code, message: publicRefusals.get(error.code),
          line: 0, column: 0, scene: null, publicPermit: vm.audit.permit, caseArchive:true});
        return;
      }
      console.error("[肥龙语/运行归档] 运行期异常已统一封存");
      postMessage({type: "fault", mode, code: "ArchivedIncident", message: Feilong.disclaimer,
        line: 0, column: 0, scene: null});
    }
  };
}
