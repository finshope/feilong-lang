/** 安装肥龙语的许可案卷链接与一次性用印规则。可独立序列化到 Worker。 */
globalThis.installFeilongPermits = function installFeilongPermits() {
  "use strict";
  const form = ["拟就", "所据事实为", "另据事实为", "反方举证", "但保留", "准予", "案卷签发完毕"];
  /** 构造静态退件，使用原有编译器的物理行列约定。 */
  function reject(code, message, site) {
    const error = new Error(message);
    Object.assign(error, {name: code, code, line: site.line, column: site.column});
    throw error;
  }

  /** 取证和复核不得再次抽取随机数。对非字面前提还要有至少一项可观测资料。 */
  function observations(node, site) {
    if (!node) return false;
    if (node.op === "random") reject("VacuousObjectionError", "许可复核必须重读同一份资料，请先单独完成灰度采样。", site);
    const left = observations(node.left, site);
    const right = observations(node.right, site);
    const child = observations(node.child, site);
    // 证据查询节点自带卷名；卷的类型和有效期统一由引擎在编译和求值时核验。
    return Boolean(node.proof) || ["var", "input", "load"].includes(node.op) || left || right || child;
  }

  /** 装配七行案卷，拒绝中途入场、空洞异议与无法精确定位的撤回。 */
  function compileForm(rows, entries) {
    const [head, basis, premise, objection, kept, policy, seal] = rows;
    form.forEach((op, i) => {
      const row = rows[i];
      if (!row || row.op !== op) reject("GateCheckFailedError", "许可案卷下一行须为「" + op + "」。", row || head);
      if (i && entries.has(row)) reject("GateCheckFailedError", "许可案卷中段不得设置可跳入的门禁。", row);
    });
    if (!observations(basis.expr, basis)) reject("VacuousObjectionError", "正面依据必须能够观察到程序中的事实。", basis);
    if (!observations(kept.expr, kept)) reject("VacuousObjectionError", "保留事实必须指向实际取证值。", kept);
    observations(policy.expr, policy);
    if (premise.condition !== objection.condition || premise.value === objection.value) {
      reject("VacuousObjectionError", "反例须给同一必要前提代入不同的值，以推翻本次放行。", objection);
    }
    const effect = objection.consequence ? ["将致", objection.consequence] : [];
    const quote = ["本拍", "若", objection.condition, "等同于", ...objection.witnessTokens, ...effect,
      "则撤回", objection.part, "但保留", kept.fact].join(" ");
    const record = {head, basis, premise, objection, kept, policy, quote};
    seal.record = record;
    // 签发时一次求值，额外复核在转述及用印时同样计费。
    seal.cost += basis.cost + premise.cost + kept.cost + policy.cost;
    return record;
  }

  /** 顺序链接案卷、别名与引文；普通控制流和宿主入口不能跳入半份案卷。 */
  function link(code, labels) {
    const entries = new Set(Array.from(labels.values(), pc => code[pc]));
    const records = new Map();
    const aliases = new Map();
    for (let i = 0; i < code.length; i++) {
      const row = code[i];
      if (row.lineCase) continue;
      if (row.op === "拟就") {
        if (records.has(row.deed)) reject("GateCheckFailedError", "同名许可案卷被重复定义。", row);
        records.set(row.deed, compileForm(code.slice(i, i + form.length), entries));
        i += form.length - 1;
      } else if (form.includes(row.op)) {
        reject("GateCheckFailedError", "许可语句必须位于完整案卷内。", row);
      } else if (row.op === "更名") {
        if (aliases.has(row.alias)) reject("GateCheckFailedError", "每个别名只能登记一个来源。", row);
        aliases.set(row.alias, row.deed);
      }
    }
    for (const row of code) {
      if (row.lineCase) continue;
      if (!row.deed || row.op === "拟就") continue;
      if (row.op === "更名" && records.has(row.alias)) reject("GateCheckFailedError", "别名不可覆盖案卷原名。", row);
      // 将长链路径一次压平；循环别名和未声明来源均无原始案卷。
      const names = new Set();
      let key = row.deed;
      while (aliases.has(key) && !names.has(key)) {
        names.add(key);
        key = aliases.get(key);
      }
      const record = records.get(key);
      if (!record) reject("GateCheckFailedError", "许可来源未知或更名链没有原件。", row);
      for (const name of names) aliases.set(name, key);
      if (row.op === "转述" && row.quote !== record.quote) {
        reject("VerbatimObjectionError", "转述被退件。完整引文应为「" + record.quote + "」。", row);
      }
      row.cost += record.basis.cost + record.premise.cost;
    }
  }

  /** 许可台账仅以静态名为键；签发的所有别名共享同一张限次原件。 */
  function create() {
    // begin 每次递增一次；初始化记作第 0 帧，卷面与宿主调试器使用同一拍号。
    return {frame: -1, version: 0, tickets: new Map(), banned: new Set(), totalCopies: 0};
  }

  /** 记录可以公开给监视器的最近一份凭据及事实快照。 */
  function publish(vm, ticket, phase) {
    const producer = vm.flow.tickets.get(ticket)?.producer ?? vm.flow.active;
    vm.flow.write(vm.flow.tickets, ticket, ticket);
    const stamp = vm.flow.tickets.get(ticket);
    const denied = ticket.status === "已过期" || ticket.status === "已撤回";
    ticket.caseId = vm.casebook.record({kind:"permit", subject:ticket.name,
      issuer:producer.domain || "默认域", receiver:vm.flow.active.domain || "默认域",
      parent:ticket.caseId, status:denied ? "已证伪" : (ticket.status === "待转述" ? "待补证" : "已证实"),
      evidence:[ticket.frame,ticket.version,ticket.fact,String(ticket.value)], scope:ticket.scope,
      action:ticket.action, write:String(ticket.object), until:ticket.frame, path:phase,
      overturn:ticket.record.quote, blocker:denied ? ticket.status : "",
      detail:{version:stamp.version,fromActivation:producer.serial,toActivation:vm.flow.active.serial,
        intended:ticket.subject,copies:ticket.copies,remaining:Number(ticket.token),useStatus:ticket.status}});
    vm.audit.permit = {
      name: ticket.name, scope: ticket.scope, subject: ticket.subject, action: ticket.action,
      object: String(ticket.object), frame: ticket.frame, version: ticket.version, copies: ticket.copies,
      totalCopies: vm.permits.totalCopies, objection: ticket.record.quote, fact: ticket.fact, value: String(ticket.value),
      status: ticket.status, withdrawn: ticket.withdrawn, issuer: !vm.permits.banned.has(ticket.name),
      judgment: ticket.judgment, token: ticket.token, phase,
      requiredCopies: Math.max(1, vm.callPath.length - ticket.origin.length + 1)
    };
  }

  /** 返回地址会在循环与递归中重用；只用唯一调用实例号核验前缀。 */
  function includesPrefix(path, prefix, length) {
    if (!path || path.length < length || prefix.length < length) return false;
    for (let i = 0; i < length; i++) {
      if (path[i] !== prefix[i]) return false;
    }
    return true;
  }

  /** 签发帧和中途经手的每一层都必须亲自复述；兄弟调用不能借用上一次的接收章。 */
  function requireChain(vm, ticket, row, consuming) {
    const path = vm.callPath;
    const issuedHere = includesPrefix(path, ticket.origin, ticket.origin.length);
    const needed = consuming ? path.length : path.length - 1;
    const firstCopy = !consuming && path.length === ticket.origin.length;
    if (!issuedHere || (!firstCopy && !includesPrefix(ticket.citedPath, path, needed))) {
      vm.fail("VerbatimObjectionError", "当前调用传递链缺少本级或上一级的完整异议副本。", row);
    }
  }

  /** 将反方已经明示的层级撤回，保留事实值；撤销签发权限制未来签发。 */
  function withdraw(vm, ticket, part) {
    ticket.withdrawn = part;
    if (part === "签发权限") vm.permits.banned.add(ticket.name);
    else {
      if (part === "判断") ticket.judgment = false;
      ticket.token = false;
      ticket.status = "已撤回";
    }
    publish(vm, ticket, "定点撤回");
  }

  /** 检查事实、期限、用印次数和具体异议。引用别名不会产生新的时间或显存版本。 */
  function inspect(vm, ticket, row) {
    const t = ticket.record;
    if (ticket.frame !== vm.permits.frame || ticket.version !== vm.permits.version) {
      ticket.status = "已过期";
      publish(vm, ticket, "退件");
      vm.fail("RenamingIsNotReinspectionError", "许可的心跳或显存版本已过期，更名与转述均不能续期。", row);
    }
    if (!ticket.token) vm.fail("PermitUseError", "此原件已用印或撤回。", row);
    const observed = vm.evaluate(t.premise.expr);
    if (observed === t.objection.value) {
      withdraw(vm, ticket, t.objection.part);
      vm.fail("CounterexampleSustainedError", "反方提交的具体反例成立，已执行指定撤回。", row);
    }
    if (observed !== t.premise.value || vm.evaluate(t.basis.expr) === 0n) {
      vm.fail("PermitEvidenceError", "放行所需的两项事实当前未获证实。", row);
    }
  }

  /** 执行签发、转述、撤回和一次性用印。所有游戏规则和主体、动作名字均取自来件。 */
  function execute(vm, row) {
    const state = vm.permits;
    if (row.op === "案卷签发完毕") {
      const r = row.record;
      const name = r.head.deed;
      if (state.banned.has(name)) vm.fail("IssuerRevokedError", "该案卷的签发权限已撤回。", row);
      const ticket = {name, record: r, frame: state.frame, version: state.version,
        object: vm.evaluate(r.policy.expr), fact: r.kept.fact, value: vm.evaluate(r.kept.expr),
        scope: r.policy.scope, subject: r.policy.subject, action: r.policy.action, copies: 0,
        token: true, judgment: true, status: "待转述", withdrawn: "", origin: vm.callPath.slice(), citedPath: null};
      inspect(vm, ticket, row);
      state.tickets.set(name, ticket);
      publish(vm, ticket, "本拍签发");
      return;
    }
    if (form.includes(row.op)) return;
    const t = state.tickets.get(row.deed);
    if (!t) vm.fail("PermitUseError", "该许可尚未取得签发原件。", row);
    vm.flow.read(vm.flow.tickets,t,t,vm.pc);
    if (row.op === "复核留存") {
      if (row.fact !== t.fact || vm.evaluate(row.expr) !== t.value) vm.fail("PermitEvidenceError", "留存事实的名字或签发时取值不符。", row);
      publish(vm, t, "复核留存");
      return;
    }
    if (row.op === "定点撤回") {
      withdraw(vm, t, row.part);
      return;
    }
    inspect(vm, t, row);
    switch (row.op) {
      case "更名":
        state.tickets.set(row.alias, t);
        publish(vm, t, "更名为 " + row.alias);
        return;
      case "修订":
        if (t.scope === "仅限" + row.field) vm.fail("AmbiguousOnlyError", "这项修订越过了明示的仅字作用域。", row);
        if (row.field === "主体") t.subject = row.revision;
        else t.action = row.revision;
        t.copies = 0;
        t.citedPath = null;
        t.status = "待转述";
        break;
      case "转述":
        requireChain(vm, t, row, false);
        t.citedPath = vm.callPath.slice();
        t.copies++;
        state.totalCopies++;
        t.status = "可用印";
        break;
      case "用印":
        requireChain(vm, t, row, true);
        if (row.subject !== t.subject || row.action !== t.action || vm.evaluate(row.expr) !== t.object) {
          vm.fail("PermitScopeError", "主体、动作或对象与签发记录不符。", row);
        }
        t.status = "已用印";
        t.token = false;
        break;
    }
    publish(vm, t, row.op);
  }

  globalThis.FeilongPermits = {link, create, execute};
};
globalThis.installFeilongPermits();

// 线路调查卷与许可。语句两端共享装配结果；普通整数没有权限凭证的表示。
globalThis.FeilongLineCases = (() => {
  "use strict";
  const operations = new Set(["登记线路","只能证明","封存电平","显示引脚","推证上升沿","签发边沿票","逐级转签","核销边沿票"]);
  const missingLow = "你证明了线路当前是高的。请补交它上一拍是低的。";
  const timelines = new WeakMap();
  const status = {yes:"已证实", no:"已证伪", wait:"待补证"};

  /** 两个前端与磁盘装载器都由此核对类型、真实指令的部门及只写位置。 */
  function link(code, opaque, scans, diagnostic) {
    if (!code.some(row => operations.has(row.op))) return null;
    const lines = new Map(), defs = new Map(), resolved = new Map(), protectedWrites = new Map();
    const domains = new Set(code.map(row => row.domain));
    const oldTickets = new Set(code.filter(row => row.op === "拟就").map(row => row.deed));
    const fail = (row, reason) => { throw diagnostic("CaseScopeError", reason, row); };
    function define(name, row, kind, source) {
      if (defs.has(name) || opaque.has(name) || scans.has(name) || oldTickets.has(name)) fail(row, "案卷名称重复或与既有凭证冲突：" + name);
      defs.set(name,{row,kind,source});
      opaque.add(name);
    }
    for (const row of code) {
      if (!operations.has(row.op)) continue;
      row.lineCase = true;
      if (!row.domain) fail(row,"线路案卷必须登记物理门禁域。");
      if (row.op === "登记线路") {
        if (lines.has(row.scope) || !domains.has(row.subject)) fail(row,"线路重复登记或终端部门未声明。");
        if (protectedWrites.has(row.field)) fail(row,"该位置已有线路写权限：" + row.field);
        lines.set(row.scope,row);
        protectedWrites.set(row.field,row);
      } else if (row.op === "只能证明") define(row.fact,row,"sample",null);
      else if (row.op === "推证上升沿") define(row.fact,row,"edge",row.part);
      else if (row.op === "签发边沿票") define(row.fact,row,"ticket",row.part);
      else if (row.op === "逐级转签") define(row.fact,row,"relay",row.part);
    }
    // 别名链可前向引用。同一张线票的每一级更名仍属于原能力类型。
    const aliases = new Map();
    for (const row of code) {
      if (row.op !== "更名") continue;
      if (aliases.has(row.alias) || defs.has(row.alias)) fail(row,"别名重复：" + row.alias);
      aliases.set(row.alias,row);
    }
    const conventional = new Set();
    for (const alias of aliases.keys()) {
      let name = alias;
      const path = [];
      const seen = new Set();
      while (aliases.has(name) && !defs.has(name) && !conventional.has(name) && !seen.has(name)) {
        seen.add(name); path.push(name); name = aliases.get(name).deed;
      }
      if (!defs.has(name)) { for (const item of path) conventional.add(item); continue; }
      for (const item of path.reverse()) {
        const row = aliases.get(item);
        row.lineCase = true;
        define(item,row,"alias",row.deed);
      }
    }
    function requireType(row, name) {
      const value = resolved.get(name);
      if (!value) fail(row,"没有所引的线路案卷：" + name);
      return value;
    }
    for (const name of defs.keys()) {
      const chain = [], visited = new Set();
      let cursor = name;
      while (!resolved.has(cursor)) {
        const def = defs.get(cursor);
        if (!def || visited.has(cursor)) fail(defs.get(name).row,"案卷依赖缺失或循环：" + cursor);
        visited.add(cursor); chain.push(cursor);
        if (!def.source) break;
        cursor = def.source;
      }
      for (const item of chain.reverse()) {
        const {row, kind, source} = defs.get(item);
        const prior = source ? requireType(row,source) : null;
        const line = prior ? prior.line : lines.get(row.scope);
        if (!line) fail(row,"线路尚未登记：" + row.scope);
        let descriptor = {kind,line,issuer:row.domain};
        if (kind === "sample") {
          if (line.domain !== row.domain) fail(row,"只有登记部门能为这条线路采样。");
        } else if (kind === "edge") {
          if (prior.kind !== "sample" || row.domain !== line.domain) fail(row,"上升沿须由原线路部门以观测卷推证。");
          if (!["补查","延期","撤回"].includes(row.revision)) fail(row,"必须选择实际的待补证动作：补查、延期或撤回。");
        } else if (kind === "ticket") {
          if (prior.kind !== "edge") fail(row,missingLow);
          if (row.domain !== line.domain || row.subject !== line.subject || row.action !== line.action || row.field !== line.field ||
              !domains.has(row.consequence)) fail(row,"签发的接收部门、动作或唯一写位置与线路登记不符。");
          descriptor = {...descriptor,next:row.consequence,subject:row.subject,action:row.action,write:row.field,term:"总线拍内"};
        } else {
          if (prior.kind !== "ticket" && prior.kind !== "relay") fail(row,"转签和更名只接受已登记的线票。");
          if (kind === "alias") {
            if (row.domain !== prior.issuer && row.domain !== prior.next) fail(row,"更名部门不持有这张票。");
            descriptor = prior;
          } else {
            if (row.domain !== prior.next || row.subject !== prior.subject) fail(row,"转述越权：经手人或最终接收方不符。");
            if ((row.action !== prior.action && row.action !== "仅查阅") ||
                (row.field !== prior.write && row.field !== "无写入") ||
                (row.action === "仅查阅" && row.field !== "无写入")) fail(row,"转述越权：用途和写入集合只能缩小。");
            if (!["总线拍内","接收激活"].includes(row.revision) ||
                (prior.term === "接收激活" && row.revision !== prior.term)) fail(row,"转述越权：有效窗口不能增加。");
            descriptor = {...descriptor,next:row.subject,subject:prior.subject,action:row.action,write:row.field,term:row.revision};
          }
        }
        resolved.set(item,descriptor);
      }
    }
    for (const row of code) {
      if (["签发边沿票","逐级转签","核销边沿票"].includes(row.op) && !["延期","撤回"].includes(row.alias)) {
        fail(row,"接收待补证裁定须明确延期或撤回；历史补查由线路签发部门办理。");
      }
      if (row.op === "登记线路" && (opaque.has(row.field) || scans.has(row.field) || oldTickets.has(row.field) || row.field === "无写入")) {
        fail(row,"受保护位置必须是独立的可写寄存器。");
      }
      if (row.op === "封存电平" && lines.get(row.scope)?.domain !== row.domain) fail(row,"原始采样须由线路登记部门签收。");
      if (row.op === "显示引脚" && requireType(row,row.part).kind !== "sample") fail(row,"显示引脚须引用电平观测。");
      if (row.op === "核销边沿票") {
        const ticket = requireType(row,row.part);
        if (ticket.kind !== "relay" && ticket.kind !== "ticket") fail(row,missingLow);
        if (row.domain !== row.subject || ticket.next !== row.domain || ticket.subject !== row.domain ||
            ticket.action !== row.action || ticket.write !== row.field || row.field === "无写入") fail(row,"核销越权：部门、用途或唯一可写位置不匹配。");
      }
      if (row.op === "不是" && protectedWrites.has(row.key)) fail(row,"此位置只能由带票核销写入：" + row.key);
    }
    return {lines,resolved};
  }

  /** 每个实例仅保留上一拍与本拍原件、各具名案卷的当前绑定。 */
  function state(vm) {
    if (!timelines.has(vm)) timelines.set(vm,{lines:new Map(),docs:new Map(),grants:[],frame:0});
    const book = timelines.get(vm);
    if (book.frame !== vm.permits.frame) {
      for (const id of book.grants) vm.casebook.retire(id);
      book.grants.length = 0;
      book.frame = vm.permits.frame;
    }
    return book;
  }
  function lineAt(vm, name) {
    const lines = state(vm).lines;
    return lines.get(name);
  }
  /** 在现有跨部门地址账本上提交对象或向当前激活签收原件。 */
  function put(vm, name, doc) {
    vm.flow.write(vm.flow.documents,name,doc);
    state(vm).docs.set(name,doc);
  }
  function read(vm, name, row) {
    const doc = state(vm).docs.get(name);
    if (!doc) vm.fail("MissingCaseEvidence","案卷尚未执行签发：" + name,row);
    const stamp = vm.flow.documents.get(name);
    const value = vm.flow.read(vm.flow.documents,name,doc,vm.pc);
    if (stamp.producer !== vm.flow.active) {
      record(vm,row,{parent:doc.id,issuer:stamp.producer.domain,receiver:row.domain,status:doc.edge?.status || doc.status || status.yes,
        subject:name,evidence:[doc.id],scope:"当前接收激活",action:"签收原件",path:"十一审后签收",
        detail:{version:stamp.version,fromActivation:stamp.producer.serial,toActivation:vm.flow.active.serial}});
    }
    return value;
  }
  function record(vm,row,fields) {
    const descriptor = vm.program.linePolicy.resolved.get(row.fact || row.part || row.deed);
    const subject = descriptor ? descriptor.line.scope : row.scope;
    return vm.casebook.record({kind:"nmi",issuer:row.domain,receiver:row.domain,subject,scope:"本线路相邻总线拍",
      action:row.op,until:vm.permits.frame,overturn:"证据修订或进入新拍须重审",...fields});
  }
  /** 每个原始记录只可由此物理线路的生产者生成；同拍重采会撤销旧版本。 */
  function sample(vm,row,publish) {
    const line = lineAt(vm,row.scope), frame = vm.permits.frame, level = vm.evaluate(row.expr);
    if (!line) vm.fail("MissingCaseEvidence","请先在执行路径上登记线路 "+row.scope+"。",row);
    if (level !== 0n && level !== 1n) vm.fail("SignalLevelError","引脚观测只接受低 0 或高 1。",row);
    for (const [tick, old] of line.raw) {
      if (tick < frame-1 || tick === frame) {
        vm.flow.documents.delete(old);
        line.raw.delete(tick);
        line.published.delete(tick);
      }
    }
    const version = ++line.revision;
    const id = record(vm,row,{status:status.yes,scope:row.scope+" 第"+frame+"拍",action:publish?"显示引脚":"封存电平",
      evidence:[version],path:publish?"显示":"封存",detail:{frame,level:Number(level),version}});
    const doc = {line,frame,level:Number(level),version,id};
    line.raw.set(frame,doc);
    vm.flow.write(vm.flow.documents,doc,doc);
    if (publish) { line.published.set(frame,doc); put(vm,row.fact,doc); }
  }
  /** 从真实相邻拍与版本计算三态，补查只使用在前一拍已经封存的样本。 */
  function judge(vm,row) {
    const frame = vm.permits.frame;
    const declared = vm.program.linePolicy.resolved.get(row.part);
    const line = lineAt(vm,declared.line.scope);
    if (!line) vm.fail("MissingCaseEvidence","推证前须登记原始线路。",row);
    const latest = state(vm).docs.has(row.part) ? read(vm,row.part,row) : null;
    let now = latest?.frame === frame && line.raw.get(frame) === latest ? latest : null;
    let before = line.published.get(frame-1);
    if (before !== line.raw.get(frame-1)) before = null;
    let parent = latest?.id;
    function verdict(previous,path) {
      const current = now !== null;
      const pair = current && previous;
      let result = status.wait, blocker = "";
      if (!current) blocker = "缺少"+line.name+"本拍的有效电平。";
      else if (now.level === 0) { result = status.no; blocker = "本拍为低，上升沿已证伪。"; }
      else if (!pair) blocker = missingLow;
      else if (previous.level !== 0) { result = status.no; blocker = "上一拍实测为高，本拍仍为高，未形成低到高的跳变。"; }
      else result = status.yes;
      if (previous) vm.flow.read(vm.flow.documents,previous,previous,vm.pc);
      const id = record(vm,row,{parent,status:result,evidence:[previous?.id,now?.id].filter(Boolean),
        action:"上升沿判定",path:result === status.wait ? row.revision : path,blocker,
        detail:{code:blocker.startsWith(missingLow) ? "nmi.high" : "nmi.edge",frame,prior:previous?.level??null,
          level:now?.level??null,previousFrame:previous?.frame??null,previousVersion:previous?.version??null,version:now?.version??null}});
      return {line,frame,before:previous,now,status:result,id,blocker,withdrawn:result===status.wait && row.revision==="撤回"};
    }
    let decision = verdict(before,"核对相邻拍");
    if (decision.status === status.wait && row.revision === "补查") {
      const archived = line.raw.get(frame-1);
      const archivedNow = line.raw.get(frame);
      if ((archived && archived !== before) || (archivedNow && !now)) {
        parent = decision.id;
        if (archivedNow) {
          now = vm.flow.read(vm.flow.documents,archivedNow,archivedNow,vm.pc);
          line.published.set(frame,now);
        }
        decision = verdict(archived,"补查后重审");
        if (archived) line.published.set(frame-1,archived);
      }
    }
    put(vm,row.fact,decision);
  }
  /** 将线路本次证据、写权限和时限交给与编译器共用的签章核验器。 */
  function binding(ticket) {
    const e = ticket.edge;
    return {issuer:ticket.signedBy.domain,receiver:ticket.next,baseline:[e.line.name,e.before?.version??0,e.now.version],
      candidate:[ticket.subject,ticket.action,ticket.write],conditions:[e.frame,ticket.term,ticket.signedBy.serial]};
  }
  /** 核对真实使用人、当前证据原件、期限、受理现场及共用的一次额度。 */
  function inspect(vm,row,ticket,consume=false) {
    const decision = ticket.edge;
    let reason = "";
    if (vm.permits.frame !== decision.frame) reason = "许可已过期：只在签发的总线拍有效。";
    else if ((decision.now && decision.line.raw.get(decision.frame) !== decision.now) ||
             (decision.before && decision.line.raw.get(decision.frame-1) !== decision.before)) reason = "证据版本已更新，必须重审。";
    else if (ticket.next !== vm.flow.active.domain) reason = "实际接收部门不符。";
    else if (ticket.windows.some(w => {
      const recipient = vm.flow.read(vm.flow.tickets,w,w.recipient,vm.pc);
      return recipient ? recipient !== vm.flow.active : vm.flow.frames.at(-1)?.caller !== w.issuer;
    })) reason = "许可已离开约定的直接受理现场。";
    else if (vm.flow.read(vm.flow.documents,decision.line,decision.line.spentAt,vm.pc) === decision.frame && decision.status === status.yes) reason = "该拍上升沿的一次许可已经核销。";
    else if (consume && (ticket.subject !== row.subject || ticket.action !== row.action || ticket.write !== row.field)) reason = "实际动作或写位置越权。";
    if (reason) {
      record(vm,row,{parent:ticket.id,issuer:ticket.signedBy.domain,receiver:row.domain,status:status.no,
        evidence:[decision.id],blocker:reason,path:"拒绝核销",action:row.action||row.op,write:row.field});
      vm.fail("CasePermitError",reason,row);
    }
    if (decision.now) vm.flow.read(vm.flow.documents,decision.now,decision.now,vm.pc);
    if (decision.before) vm.flow.read(vm.flow.documents,decision.before,decision.before,vm.pc);
    for (const w of ticket.windows) {
      if (w.recipient) continue;
      vm.flow.write(vm.flow.tickets,w,vm.flow.active);
      w.recipient = vm.flow.active;
    }
    if (decision.status === status.yes) vm.casebook.verify(ticket.id,binding(ticket));
  }
  function execute(vm,row) {
    const frame = vm.permits.frame;
    if (row.op === "登记线路") {
      if (!lineAt(vm,row.scope)) {
        const line = {name:row.scope,raw:new Map(),published:new Map(),revision:0,spentAt:0};
        state(vm).lines.set(row.scope,line);
        vm.flow.write(vm.flow.documents,line,0);
      }
      return;
    }
    if (row.op === "只能证明" || row.op === "封存电平") { sample(vm,row,row.op === "只能证明"); return; }
    if (row.op === "推证上升沿") { judge(vm,row); return; }
    if (row.op === "显示引脚") {
      const doc = read(vm,row.part,row);
      if (doc.frame !== frame || doc.line.raw.get(frame) !== doc) vm.fail("CasePermitError","显示凭据已经失效。",row);
      vm.flow.write(vm.flow.outputs,row.key,doc.level);
      vm.output[row.key] = vm.flow.read(vm.flow.outputs,row.key,doc.level,vm.pc,vm.flow.host);
      return;
    }
    if (row.op === "更名") { put(vm,row.alias,read(vm,row.deed,row)); return; }
    const original = read(vm,row.part,row);
    if (row.op === "签发边沿票" || row.op === "逐级转签") {
      const issue = row.op === "签发边沿票";
      const edge = issue ? original : original.edge;
      if (!issue) inspect(vm,row,original);
      if (edge.frame !== frame || (edge.now && edge.now !== edge.line.raw.get(frame))) vm.fail("CasePermitError","签发时的总线拍或线路版本已失效。",row);
      const policy = vm.program.linePolicy.resolved.get(row.fact);
      const windows = issue ? [] : original.windows.slice();
      if (policy.term === "接收激活") {
        const window = {issuer:vm.flow.active,recipient:null};
        vm.flow.write(vm.flow.tickets,window,null);
        windows.push(window);
      }
      const withdrew = edge.withdrawn || (!issue && original.withdrawn) || (edge.status === status.wait && row.alias === "撤回");
      const ticket = {...policy,edge,windows,withdrawn:withdrew,signedBy:vm.flow.active};
      const verdict = edge.status;
      ticket.id = record(vm,row,{parent:original.id,issuer:row.domain,receiver:ticket.next,status:verdict,
        evidence:[edge.id,edge.now?.version??0],scope:edge.line.name,action:ticket.action,write:ticket.write,
        until:edge.frame,path:verdict === status.yes ? row.op : (verdict === status.no ? "退件转达" : (withdrew ? "撤回" : "延期转达")),blocker:edge.blocker,
        detail:{frame,term:ticket.term,receiver:ticket.subject,activation:vm.flow.active.serial}});
      if (verdict === status.yes) {
        vm.casebook.issue(ticket.id,binding(ticket));
        state(vm).grants.push(ticket.id);
      }
      put(vm,row.fact,ticket);
      return;
    }
    inspect(vm,row,original,true);
    const {edge} = original;
    if (edge.status === status.yes) {
      edge.line.spentAt = frame;
      vm.flow.write(vm.flow.documents,edge.line,frame);
      vm.vars.commit(row.field,1n);
    }
    record(vm,row,{parent:original.id,issuer:original.signedBy.domain,receiver:row.domain,status:edge.status,
      evidence:[edge.id,edge.now?.version??0],action:row.action,write:row.field,until:edge.frame,
      path:edge.status === status.yes ? "核销并写入" : (edge.status === status.no ? "保留原值" : (original.withdrawn ? "撤回" : row.alias)),blocker:edge.blocker,
      detail:{frame,code:edge.blocker.startsWith(missingLow)?"nmi.high":"nmi.latch",version:edge.now?.version??0}});
  }
  return {operations,link,execute};
})();
