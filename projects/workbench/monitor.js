// 肥龙语双面板中的合规监视器。统计以 Worker 提交的计数为准，事故确认以输入命令回送客体。
class AuditMonitor {
  /** 绑定实时指标、原生模态窗口和两种独立的确认操作。 */
  constructor(el, confirmGame, reactivate, write) {
    this.el = el;
    this.confirmGame = confirmGame;
    this.reactivate = reactivate;
    this.write = write;
    this.bars = Array.from({length: 24}, () => document.createElement("i"));
    el["layer-graph"].replaceChildren(...this.bars);
    el.incident.addEventListener("cancel", event => event.preventDefault());
    el["edit-after-freeze"].onclick = () => {
      el.incident.close();
      el["tab-source"].checked = true;
      el.source.focus();
    };
    el["incident-action"].onclick = () => {
      const safety = el.incident.dataset.kind === "safety";
      if (safety) {
        el.incident.close();
        this.reactivate();
      } else {
        el["incident-action"].disabled = true;
        this.confirmGame();
      }
    };
    el["open-paper"].onclick = () => el.paper.showModal();
    el["close-paper"].onclick = () => el.paper.close();
  }

  /** 每个新 Worker 都拥有独立的审计台账。 */
  reset() {
    const el = this.el;
    el.incident.close();
    this.history = Array(24).fill(0);
    this.lastLayers = 0;
    this.lastFrame = -1;
    this.lastDisplay = null;
    this.rollbacks = 0;
    this.bars.forEach(bar => { bar.style.height = "1px"; });
    el.events.replaceChildren();
    for (const id of ["pass-rate", "gate-count", "gate-stage", "hash", "stack"]) el[id].textContent = "—";
    for (const id of ["layers", "read-layers", "redundant-layers", "rollbacks"]) el[id].textContent = "0";
    el["total-copies"].textContent = "0 份";
    el["local-transfers"].textContent = "0 / 0";
    this.showPermit(null);
    el["evidence-report"].textContent = "尚无检索记录";
    el["gate-meter"].value = 0;
    this.log("已建立独立审计台账");
  }

  /** 审计记录仅保留最近六条，防止运行时间影响页面内存。 */
  log(text) {
    const row = document.createElement("li");
    row.textContent = text;
    const list = this.el.events;
    list.prepend(row);
    if (list.childElementCount > 6) list.lastElementChild.remove();
  }

  /** 记录每次完整回调新取得的叠甲层数，按窗口内最大值绘制真实趋势。 */
  sample(frame, layers) {
    if (frame === this.lastFrame) return;
    this.lastFrame = frame;
    this.history.shift();
    this.history.push(layers - this.lastLayers);
    this.lastLayers = layers;
    const peak = Math.max(1, ...this.history);
    this.history.forEach((value, i) => {
      const height = Math.max(1, Math.round(28 * value / peak)) + "px";
      if (this.bars[i].style.height !== height) this.bars[i].style.height = height;
    });
  }

  /** 只显示 VM 公开的票据副本；别名、消费状态、转述次数和取证时间由同一张票核算。 */
  showPermit(permit) {
    const el = this.el;
    if (!permit) {
      this.write(el["permit-name"], "尚未签发");
      this.write(el["permit-status"], "");
      for (const id of ["permit-scope", "permit-baseline", "permit-fact", "permit-withdrawn", "permit-objection"]) this.write(el[id], "—");
      return;
    }
    this.write(el["permit-name"], permit.name);
    this.write(el["permit-status"], permit.status);
    this.write(el["permit-scope"], `${permit.scope} · ${permit.subject} / ${permit.action} / ${permit.object}`);
    this.write(el["permit-baseline"], `第 ${permit.frame} 拍 · 显存版本 ${permit.version} · 本票已转述 ${permit.copies} 份`);
    this.write(el["permit-fact"], `${permit.fact} = ${permit.value}`);
    this.write(el["permit-withdrawn"], permit.withdrawn || "无");
    this.write(el["permit-objection"], permit.objection);
    this.write(el["total-copies"], permit.totalCopies + " 份");
  }

  /** 从公开审计快照和已提交的游戏事件更新左栏及调用栈。 */
  observe(snapshot) {
    const el = this.el;
    const a = snapshot.audit;
    this.write(el.rollbacks, a.rollbacks);
    if (snapshot.redacted) {
      this.write(el.stack, "事务封存");
    } else {
      const rate = a.checked ? 100 * a.passed / a.checked : 0;
      this.write(el["pass-rate"], a.checked ? rate.toFixed(1) + "%" : "—");
      if (el["gate-meter"].value !== rate) el["gate-meter"].value = rate;
      this.write(el["gate-count"], a.passed + " / " + a.checked + " 道通过");
      this.write(el["local-transfers"], a.transfers + " / " + a.localReviews);
      this.write(el.layers, a.layers);
      this.write(el["read-layers"], a.readLayers);
      this.write(el["redundant-layers"], a.redundantLayers);
      this.showPermit(a.permit);
      this.write(el["evidence-report"], a.evidence || "尚无检索记录");
      this.write(el.hash, a.hash || "—");
      this.write(el["gate-stage"], a.stage || "待核验");
      this.write(el.stack, snapshot.stack.length
        ? snapshot.stack.slice().reverse().map(pc => "↳ 返回 PC " + pc).join("\n")
        : "空栈");
      if (!snapshot.active) this.sample(snapshot.frame, a.layers);
    }
    if (a.rollbacks > this.rollbacks) {
      this.rollbacks = a.rollbacks;
      this.log("事务已回滚 · 事故链统一归档");
      el.diagnostic.textContent = a.disclaimer;
    }
    const display = snapshot.display;
    if (!display) return;
    const previous = this.lastDisplay;
    this.lastDisplay = display;
    if (display.reverse > (previous?.reverse || 0)) this.log("检测到反向自杀图谋，已紧急防御性回滚");
    this.write(el.tier, display.tier ? `高频核验中 · L${display.tier} · 本拍 ${display.rounds} 复检` : "基础核验");
    el.tier.classList.toggle("hot", display.tier > 0);
    if (display.tier > (previous?.tier || 0)) this.log("升级至高频核验 L" + display.tier);
    if (display.state === 3 && previous?.state !== 3 && a.disclaimer) {
      this.modal("game", "事故链已归档", a.disclaimer, `本局得分 ${display.score} · 蛇身 ${display.body.length} 节`, "签收事故卷宗并重新开始");
    }
  }

  /** 模态窗口只有显式签收或重新激活才能解除。 */
  modal(kind, title, copy, detail, action) {
    const el = this.el;
    el.incident.dataset.kind = kind;
    el["incident-title"].textContent = title;
    el["incident-copy"].textContent = copy;
    el["incident-detail"].textContent = detail;
    el["incident-action"].textContent = action;
    el["incident-action"].disabled = false;
    el["edit-after-freeze"].hidden = kind !== "safety";
    if (!el.incident.open) el.incident.showModal();
    el["incident-title"].focus();
  }

  /** 看门狗中断和预算中断均要求建立全新的执行实例。 */
  interrupt(data) {
    const detail = data.reason === "budget" ? `预算耗尽 · ${data.steps} 条指令 / ${data.work} 工作量` : "连续 240 毫秒未收到有效安全心跳";
    this.log("安全合规中断 · " + detail);
    this.modal("safety", "安全合规中断", "当前运行不构成任何性能承诺，已自动进入避险回滚状态", detail, "重新激活 · 从初始化开始");
  }
}

// 调试器的按需案卷视图。菜单保存编号，选中后才向同一个 Worker 申请该张正式回执。
class CaseInspector {
  // 绑定可见问题、回执编号，以及详情中的上游链接。
  constructor(el, send) {
    this.el = el;
    this.send = send;
    for (const tab of el["tab-cases"].parentNode.querySelectorAll(".tab-radio")) {
      tab.addEventListener("change", () => {
        if (this.isOpen()) this.refresh();
      });
    }
    el["case-kind"].onchange = () => { this.reset(); this.refresh(); };
    el["case-id"].onchange = () => { this.pinned = true; this.hideDetail(); };
    el["case-open"].onclick = () => this.expand(Number(el["case-id"].value));
    el["case-parent"].onclick = () => this.follow(Number(el["case-parent"].value));
    this.reset();
  }

  // 仅可见的案卷页订阅目录版本。
  isOpen() { return this.el["tab-cases"].checked; }
  // 问题选择器与 Worker 共用三种卷类标识。
  get kind() { return this.el["case-kind"].value; }

  // 运行实例或问题发生变化时清空旧编号与旧解释。
  reset() {
    this.revision = undefined;
    this.pinned = false;
    const menu = this.el["case-id"];
    menu.replaceChildren();
    menu.disabled = true;
    this.el["case-open"].disabled = true;
    this.el["case-count"].textContent = "等待本次运行的回执";
    this.hideDetail();
  }

  // 换选、封存或重新部署时移除旧裁定和链接。
  hideDetail() {
    this.el["case-detail"].hidden = true;
    this.el["case-explanation"].textContent = "";
    this.el["case-facts"].replaceChildren();
    this.el["case-verdict"].textContent = "";
    this.el["case-parent"].hidden = true;
    this.el["case-children"].replaceChildren();
  }

  // 目录查询只请求简要编号；展开查询才请求公开正文。
  refresh() { this.send({type:"caseIndex", kind:this.kind}); }
  // 点击展开会固定当前编号，后续心跳仍可更新目录。
  expand(id) {
    this.pinned = true;
    this.send({type:"caseDetail", kind:this.kind, id});
  }
  // 回到上游，或顺着这张回执查看其下游的签收与重审。
  follow(id) {
    const menu = this.el["case-id"];
    if (!Array.from(menu.options).some(option => option.value === String(id))) {
      menu.add(new Option("关联回执 #" + id, String(id)));
    }
    menu.value = String(id);
    this.expand(id);
  }

  // 活事务与捕获后的隔离场景禁止保留上个快照的业务详情。
  observe(snapshot) {
    if (!this.isOpen()) return;
    if (snapshot.caseKind === this.kind && snapshot.caseRevision === null) {
      this.receive({kind:this.kind, sealed:true});
    } else if (snapshot.request === "load") this.refresh();
    else if (snapshot.caseKind === this.kind && snapshot.caseRevision !== this.revision) this.refresh();
  }

  // 迟到的旧问题/旧编号应答不写回当前选区；部署实例的隔离由页面消息入口负责。
  receive(reply) {
    if (!this.isOpen() || reply.kind !== this.kind) return;
    if (reply.sealed) {
      if (this.revision === null) return;
      this.reset();
      this.revision = null;
      this.el["case-count"].textContent = "本次事务现场已封存";
      return;
    }
    if (reply.query === "caseIndex") this.showIndex(reply);
    else if (String(reply.id) === this.el["case-id"].value) this.showDetail(reply.record, reply.children);
  }

  // 默认定位当前拍的退件，手动固定的编号仍在目录时保留选区。
  showIndex({revision, total, rows}) {
    const menu = this.el["case-id"];
    const previous = menu.value;
    this.revision = revision;
    menu.replaceChildren(...rows.map(row => {
      const tick = typeof row.until === "number" ? " · 第" + row.until + "拍" : "";
      return new Option("#" + row.id + tick + " · " + row.status + " · " + row.subject +
        " · " + row.issuer + " → " + row.receiver, String(row.id));
    }));
    if (this.pinned && rows.some(row => String(row.id) === previous)) menu.value = previous;
    else {
      this.hideDetail();
      this.pinned = false;
      const latestTick = rows[0]?.until;
      const first = rows.find(row => row.blocked && (typeof latestTick !== "number" || row.until === latestTick)) || rows[0];
      if (first) menu.value = String(first.id);
    }
    menu.disabled = !rows.length;
    this.el["case-open"].disabled = !rows.length;
    this.el["case-count"].textContent = rows.length
      ? "本类回执 " + total + " 笔 · 已列出 " + rows.length + " 笔"
      : "本次运行尚未产生这类回执";
  }

  // 文案、条件和版本取自 Worker 刚签发的详情，所有客体文本只进入文本节点。
  showDetail(record, children) {
    this.hideDetail();
    if (!record) {
      this.el["case-count"].textContent = "该编号已超出本次留存窗口";
      return;
    }
    const el = this.el;
    el["case-detail"].hidden = false;
    el["case-verdict"].textContent = "#" + record.id + " · " + record.status + " · " + record.subject;
    el["case-explanation"].textContent = record.explanation;
    const fields = [
      ["签发部门", record.issuer], ["接收方", record.receiver], ["裁定版本", record.revision],
      ["首次阻挡", record.blocker === record.explanation ? "" : record.blocker],
      ["执行路径", record.path], ["证据", record.evidence], ["适用范围", record.scope],
      ["允许动作", record.action], ["可写位置", record.write], ["时限", record.until],
      ["翻案条件", record.overturn], ["关联回执", record.parent || null]
    ];
    for (const [key,value] of Object.entries(record.detail || {})) fields.push([CaseInspector.caption(key),value]);
    for (const [label,value] of fields) {
      if (value === undefined || value === null || value === "") continue;
      const term = document.createElement("dt"), fact = document.createElement("dd");
      term.textContent = label;
      fact.textContent = CaseInspector.format(value);
      el["case-facts"].append(term, fact);
    }
    if (record.parent) {
      el["case-parent"].hidden = false;
      el["case-parent"].value = String(record.parent);
      el["case-parent"].textContent = "追溯回执 #" + record.parent;
    }
    for (const child of children) {
      const jump = document.createElement("button");
      jump.type = "button";
      jump.textContent = "后续 #" + child.id + " · " + (child.path || child.status);
      jump.onclick = () => this.follow(child.id);
      el["case-children"].append(jump);
    }
  }

  // 已公开的结构化值在展开时逐行排版，包括空的恢复/交付/补偿集合。
  static format(value) {
    if (value == null) return "—";
    if (Array.isArray(value)) {
      if (!value.length) return "无";
      const separator = value.some(item => item && typeof item === "object") ? "\n" : " · ";
      return value.map(CaseInspector.format).join(separator);
    }
    if (value && typeof value === "object") {
      return Object.entries(value).map(([key, item]) => CaseInspector.caption(key) + " " + CaseInspector.format(item)).join(" · ");
    }
    return String(value);
  }

  // 格式化共享案卷和领域专有字段，扩展字段使用其登记名。
  static caption(key) { return Object.hasOwn(CaseInspector.fieldLabels,key) ? CaseInspector.fieldLabels[key] : key; }
  static fieldLabels = {
    restored:"已恢复的客体状态", delivered:"已交付的宿主动作", compensated:"已执行的补偿",
    refused:"拒绝列入原样恢复", versions:"生效版本", bindings:"绑定条件", line:"源码行",
    rule:"机械规则", baseline:"唯一基线", candidate:"候选改写", conditions:"前置条件",
    fixture:"本次判据夹具", missing:"缺少的证据", code:"条文编号", frame:"总线拍",
    level:"引脚电平", prior:"前拍电平", current:"本拍电平", version:"证据版本",
    fromActivation:"签发激活", toActivation:"接收激活", activation:"本次激活", term:"有效期",
    discardedPorts:"撤销的暂存端口数", uncertain:"待对账交付", receiver:"接收方", issuer:"签发方",
    fixtures:"夹具结果", observations:"核对行为", samples:"样例结果", mechanical:"已机械证明",
    firstDifference:"最早分叉", left:"基线", right:"候选", input:"输入", applicable:"适用",
    value:"值", error:"异常", site:"节点位置", events:"求值顺序", stateWrites:"状态写入次数",
    hostCalls:"宿主调用次数", gateReads:"签收次数", gateChecks:"门禁次数", count:"数量",
    kind:"类别", port:"公报", phase:"阶段", compensates:"所补偿交付", id:"编号"
  };
}
