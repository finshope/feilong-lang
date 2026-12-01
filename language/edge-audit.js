// 肥龙语运行时的控制边和数据交接审计；每张回执只用于签发它的那一次操作。
(() => {
  "use strict";
  /** 叠入一项证据，实际授权另行核对原始的地址、域和激活实例。 */
  function mix(hash, word) { return Math.imul(hash ^ word, 16777619) >>> 0; }

  /** 当次交接的十一项顺序验收；对照生产者账本中的原件在隔离夹具内试投、撤回，然后单次消费。 */
  class Ledger {
    constructor(image, onRefusal) {
      this.onRefusal = onRefusal;
      this.image = image;
      this.liveStages = null;
      this.partialChecks = 0;
      this.dryRuns = 0;
      this.serial = 0;
      this.trial = {recipient:null, packet:null};
    }
    /** 完整回执等量记入十一项。只有观察者取走逐项数组时才维护共享的实时视图。 */
    get stages() {
      return this.liveStages ??= new Float64Array(11).fill(this.dryRuns);
    }
    get checks() { return this.dryRuns * 11 + this.partialChecks; }

    /** 失败保留准确完成的前缀，在通知宿主前即可读到。 */
    refuseAfter(completed, message) {
      const counts = this.stages;
      for (let i = 0; i < completed; i++) counts[i]++;
      this.partialChecks += completed;
      this.refuse(message);
    }
    /** 入账仅发生在对应操作完成之后。packet 与 registered 均从独立的请求端和账本端传入。 */
    review(sender, receiver, packet, registered, site, key, revision, bound) {
      this.site = site;
      if (!Number.isSafeInteger(site) || site < 0 || site >= bound) this.refuseAfter(0,"来件位置越界");
      if (registered === undefined) this.refuseAfter(1,"未检索到登记原件");
      if (registered !== packet) this.refuseAfter(2,"申请和登记原件不同");
      if (!sender || !receiver || sender.authority !== receiver.authority || sender.serial < 0 || receiver.serial < 0) this.refuseAfter(3,"发收实例未建立");
      if (!(revision >= 0) || this.trial.packet !== null) this.refuseAfter(4,"版本或夹具占用不符");
      const baseline = revision;
      const serial = ++this.serial;
      if (!Number.isSafeInteger(serial)) this.refuseAfter(5,"一次性收据序号用尽");
      const previous = this.trial.recipient;
      const saved = this.trial.packet;
      const scope = mix(mix(mix(this.image, sender.serial), receiver.serial), key);
      const seal = mix(mix(mix(scope, site), baseline), serial);
      this.trial.recipient = receiver;
      this.trial.packet = registered;
      if (this.trial.recipient !== receiver || this.trial.packet !== packet) this.refuseAfter(9,"试投未抵达指定窗口");
      this.trial.recipient = previous;
      this.trial.packet = saved;
      if (this.trial.recipient !== previous || this.trial.packet !== null) this.refuseAfter(10,"夹具未恢复");
      if (serial !== this.serial || mix(mix(mix(scope, site), revision), this.serial) !== seal) this.refuseAfter(11,"回执失效");
      this.dryRuns++;
      if (this.liveStages) {
        for (let i = 0; i < 11; i++) this.liveStages[i]++;
      }
      return registered;
    }
    /** 退件使用公开流程错误码。 */
    refuse(message) {
      if (this.onRefusal) this.onRefusal(this.site,message);
      throw Object.assign(new Error(message), {name:"GateFlowError",code:"GateFlowError"});
    }
  }

  const host = Object.freeze({serial:0, domain:null});
  /** 域内每次采取的控制转交均审；首次路径数仅作覆盖统计。 */
  class PassBook {
    #targets;
    #signed;
    #bounds;
    #onRefusal;
    constructor(targets, bounds, image, onRefusal) {
      this.#targets = targets.slice();
      this.#signed = new Uint8Array(targets.length);
      this.#bounds = bounds;
      this.#onRefusal = onRefusal;
      this.ledger = new Ledger(image,onRefusal);
      this.transfers = 0;
      this.reviews = 0;
    }
    /** 取出与当前源 PC 同位置的登记用于这一跳，后续跳转另行验收。 */
    take(source, requested, activation = host) {
      const target = this.#targets[source];
      if (target < 0 || target !== requested || target >= this.#bounds) {
        const reason = "转交目标与已核准控制边不符。";
        if (this.#onRefusal) this.#onRefusal(source, reason);
        this.ledger.refuse(reason);
      }
      const approved = this.ledger.review(activation, activation, requested, target, source, source, 0, this.#bounds);
      if (!this.#signed[source]) { this.#signed[source] = 1; this.reviews++; }
      this.transfers++;
      return approved;
    }
  }

  /** 隔离的执行实例维护所有权账本，地址/名字与最后一次写入一一对应。 */
  class DataBook {
    constructor(image, bound, onRefusal) {
      this.bound = bound;
      this.host = Object.freeze({serial:0, domain:"宿主",authority:{}});
      this.active = this.host;
      this.activations = 0;
      this.version = 0;
      this.frames = [];
      this.ledger = new Ledger(image,onRefusal);
      this.returns = new Ledger(image,onRefusal);
      this.last = {from:null,to:null,fromActivation:0,toActivation:0,site:0,revision:0};
      this.registers = new Map();
      this.memory = new Map();
      this.documents = new Map();
      this.inputs = new Map();
      this.outputs = new Map();
      this.tickets = new WeakMap();
      this.spaces = new Map([[this.memory,1],[this.registers,2],[this.documents,3],[this.tickets,4],[this.inputs,5],[this.outputs,6]]);
      this.keyHashes = new Map();
      this.site = 0; // 从正在执行的已验证指令设置；供所有权改写时核验。
    }
    get dataStages() { return this.ledger.stages; }
    /** 入口激活与旧拍分离；其存留的数据继续由原先的写入实例署名。 */
    begin(domain) {
      this.frames.length = 0;
      this.active = Object.freeze({domain,serial:++this.activations,authority:this.host.authority});
    }
    /** 只有已完成调用围栏的入口能在这条栈上建立新部门激活。 */
    enter(domain, resume) {
      this.frames.push({caller:this.active,resume});
      this.active = Object.freeze({domain,serial:++this.activations,authority:this.host.authority});
    }
    /** 返还控制前把实际返回地址与调用时登记的上一层匹配，再执行独立完整十一审。 */
    leave(pc, destination) {
      const frame = this.frames.pop();
      if (!frame) this.returns.refuse("未取得跨部门返回登记");
      const approved = this.returns.review(this.active,frame.caller,destination,frame.resume,pc,pc,0,this.bound);
      this.active = frame.caller;
      return approved;
    }
    /** 存留原值与版本；同一域在下一次调用中拥有新的激活号。 */
    write(table, key, value) {
      const previous = table.get(key);
      if (previous && previous.producer !== this.active) this.read(table,key,previous.value,this.site);
      table.set(key, {producer:this.active, version:++this.version, value});
    }
    /** 词地址的完整 Map 键决定真实位置；固定宽摘要折入收据哈希。标识摘要由本实例复用。 */
    keyWord(key) {
      if (typeof key === "number") return key;
      if (typeof key === "bigint") return Number(key & 0xffffffffn);
      if (typeof key !== "string") return 0; // 许可实例的身份使用 WeakMap 对象键校验。
      let hash = this.keyHashes.get(key);
      if (hash !== undefined) return hash;
      hash = 2166136261;
      for (let i = 0; i < key.length; i++) hash = mix(hash,key.charCodeAt(i));
      this.keyHashes.set(key,hash);
      return hash;
    }
    /** 值在客体空间读出前按实际数据位置核销；未写入字（含宿主常量区）由宿主提供。 */
    read(table, key, value, pc, recipient = this.active) {
      const record = table.get(key);
      const producer = record ? record.producer : this.host;
      if (recipient !== this.active && recipient !== this.host) this.ledger.refuse("目的激活没有当前授权");
      if (producer === recipient) return value;
      const stored = record ? record.value : value;
      const revision = record ? record.version : 0;
      // Map 用完整 bigint/字符串键查原件；指纹附带可装入32位的一份键摘要。
      const keyWord = mix(this.keyWord(key),this.spaces.get(table));
      const target = this.ledger.review(producer,recipient,value,stored,pc,keyWord,revision,this.bound);
      if (table.get(key) !== record) this.ledger.refuse("签发后数据版本变化");
      this.recordDelivery(producer,recipient,pc,revision);
      return target;
    }
    /** 记下已完成的交付，供普通 VM 调试面板和整数内核读取同一格式。 */
    recordDelivery(producer,recipient,pc,revision) {
      const last = this.last;
      last.from = producer.domain;
      last.to = recipient.domain;
      last.fromActivation = producer.serial;
      last.toActivation = recipient.serial;
      last.site = pc;
      last.revision = revision;
    }
    /** 更新面板所需的完整收据数。受保护客体看不到内部的原值。 */
    summary() {
      return {dataTransfers:this.ledger.dryRuns,dataChecks:this.ledger.checks,
        returnTransfers:this.returns.dryRuns,returnChecks:this.returns.checks};
    }
  }
  // 整数内核按 256 词分配有签名的页。原值与客体显存独立，不需要哈希表或逐次分配版本对象。
  class WordSpace {
    constructor(flow, space) {
      this.flow = flow;
      this.space = space;
      this.pages = [];
    }
    producerAt(key) {
      return this.pages[key >>> 8]?.producers[key & 255];
    }
    clearRange(start,end) {
      for (let key = start; key < end;) {
        const index = key >>> 8;
        const next = Math.min((index + 1) * 256,end);
        const page = this.pages[index];
        if (page) page.producers.fill(undefined,key & 255,next - index * 256);
        key = next;
      }
    }
    read(key,value,pc,recipient = this.flow.active) {
      const page = this.pages[key >>> 8];
      const slot = key & 255;
      const producer = page?.producers[slot];
      if (producer === recipient || (!producer && recipient === this.flow.host)) return value;
      return this.deliver(page,slot,key,value,pc,producer,recipient);
    }
    /** 数据原件和版本从独立计账页读取，归档时按同一位置复核写入版本。 */
    deliver(page,slot,key,value,pc,owner,recipient) {
      const flow = this.flow;
      if (recipient !== flow.active && recipient !== flow.host) flow.ledger.refuse("目的激活没有当前授权");
      const producer = owner || flow.host;
      const stored = owner ? page.values[slot] : value;
      const revision = owner ? page.revisions[slot] : 0;
      const approved = flow.ledger.review(producer,recipient,value,stored,pc,mix(key,this.space),revision,flow.bound);
      const current = this.pages[key >>> 8];
      if (current?.producers[slot] !== owner || (owner && current.revisions[slot] !== revision))
        flow.ledger.refuse("签发后数据版本变化");
      flow.recordDelivery(producer,recipient,pc,revision);
      return approved;
    }
    write(key,value,pc) {
      const index = key >>> 8;
      const slot = key & 255;
      const page = this.pages[index] ??= {
        producers:new Array(256), values:new Int32Array(256), revisions:new Float64Array(256)
      };
      const owner = page.producers[slot];
      const active = this.flow.active;
      if (owner && owner !== active) this.deliver(page,slot,key,page.values[slot],pc,owner,active);
      page.producers[slot] = active;
      page.values[slot] = value;
      page.revisions[slot] = ++this.flow.version;
    }
  }
  /** 宿主夹具直接写入时将该格还给宿主，客体提交则同步登记本次激活与写入版本。 */
  class Bank extends Map {
    #flow;
    #owners;
    constructor(flow, owners) { super(); this.#flow = flow; this.#owners = owners; }
    set(key, value) { this.#owners.delete(key); return super.set(key, value); }
    delete(key) { this.#owners.delete(key); return super.delete(key); }
    clear() { this.#owners.clear(); super.clear(); }
    commit(key, value) { this.#flow.write(this.#owners, key, value); return super.set(key,value); }
  }
  globalThis.FeilongEdges = {PassBook,DataBook,WordSpace,Bank};
})();

// 业务、优化和事务共享的案卷格式。每次 VM 运行或编译任务各自持有一册。
(() => {
  "use strict";
  const outcomes = new Set(["已证实", "已证伪", "待补证"]);
  const retention = 192; // 调试历史的近期窗口；另保留各类最近退件和仍待后端验签的案卷。
  const bindingFields = ["issuer", "receiver", "baseline", "candidate", "conditions"];

  /** 只复制案卷提交的事实及版本，保留数组次序，避免签发者事后修改原件。 */
  function seal(value) {
    if (value === null || typeof value !== "object") return value;
    if (Array.isArray(value) || ArrayBuffer.isView(value)) return Object.freeze(Array.from(value, seal));
    return Object.freeze(Object.fromEntries(Object.entries(value).map(([key, item]) => [key, seal(item)])));
  }

  /** 逐项核对版本和结构，不使用可能碰撞的摘要作授权。 */
  function same(a, b) {
    if (Object.is(a, b)) return true;
    if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
    const sequence = Array.isArray(a);
    if (sequence !== (Array.isArray(b) || ArrayBuffer.isView(b))) return false;
    if (sequence && a.length !== b.length) return false;
    const keys = Object.keys(a);
    if (keys.length !== Object.keys(b).length) return false;
    return keys.every(key => Object.hasOwn(b, key) && same(a[key], b[key]));
  }

  function stale(field) {
    const error = new Error("旧裁定失效，须重新举证：" + field);
    error.code = "StaleRulingError";
    return error;
  }

  /** 查询时才把已记录的短字段排成理由，诊断只来自该条实际裁定。 */
  function explain(row) {
    const facts = row.detail;
    if (facts?.code === "opt.zero") return row.blocker;
    if (facts?.code === "nmi.high") return "你证明了线路当前是高的。请补交它上一拍是低的。";
    if (row.kind === "transaction" && facts?.refused?.length) {
      return "宿主已签收「" + facts.refused[0].port + "」，拒绝列入原样恢复清单。";
    }
    return [row.blocker || row.status, row.path, typeof row.overturn === "string" ? row.overturn : ""].filter(Boolean).join("。");
  }

  class Book {
    constructor() {
      this.serial = 0;
      this.recent = new Map();
      this.byKind = new Map();
      this.blocked = new Map();
      this.grants = new Map();
      this.signed = new WeakSet();
      this.handoffs = new WeakMap();
    }
    /** 登记不可变的签发事实。id 同时是本册中裁定的单调版本。 */
    record(fields) {
      if (!outcomes.has(fields.status) || !fields.kind || !fields.subject || !fields.issuer ||
          !fields.receiver || !fields.scope || !fields.action || !fields.overturn || !Array.isArray(fields.evidence)) {
        throw new Error("案卷缺少结论、证据、签收双方、范围、动作或翻案条件。");
      }
      const id = ++this.serial;
      const row = seal({...fields, id, revision:id});
      this.recent.set(id, row);
      if (this.recent.size > retention) this.recent.delete(this.recent.keys().next().value);
      const group = this.byKind.get(row.kind);
      this.byKind.set(row.kind, {total:(group?.total ?? 0) + 1, row});
      if (row.status !== "已证实" || row.blocker) this.blocked.set(row.kind, row);
      return id;
    }
    summary(kind) {
      if (!kind) return {total:this.serial, latest:this.serial, revision:this.serial};
      const group=this.byKind.get(kind);
      return group ? {total:group.total, latest:group.row.id, revision:group.row.id} : {total:0, latest:0, revision:0};
    }
    lookup(id) {
      const row = this.recent.get(id) || this.grants.get(id)?.row;
      if (row) return row;
      for (const group of this.byKind.values()) if (group.row.id === id) return group.row;
      for (const blocked of this.blocked.values()) if (blocked.id === id) return blocked;
      return null;
    }
    list(kind, limit = 24) {
      const rows = new Map(this.recent);
      for (const group of this.byKind.values()) rows.set(group.row.id, group.row);
      for (const row of this.blocked.values()) rows.set(row.id, row);
      const selected = [...rows.values()].filter(row => !kind || row.kind === kind)
        .sort((a,b) => b.id - a.id).slice(0, Math.min(retention, Math.max(0,limit)));
      const lastRefusal = this.blocked.get(kind);
      if (lastRefusal && selected.length > 1 && !selected.includes(lastRefusal)) selected[selected.length-1] = lastRefusal;
      return selected.map(({id,kind,issuer,receiver,subject,status,blocker,path,parent,until}) =>
        ({id,kind,issuer,receiver,subject,status,blocker,path,parent,until}));
    }
    describe(id) {
      const row = this.lookup(id);
      return row ? {...row, handoff:this.handoffs.get(row), explanation:explain(row)} : null;
    }
    /** 附上消费者刚完成的实名数据签收，原裁定字段保持不可变。 */
    attachReceipt(id, transfer) {
      const row = this.lookup(id);
      if (row) this.handoffs.set(row,seal(transfer));
    }
    /** 只有已证实的原案可以签发一次；内容与双方分别冻结。 */
    issue(id, binding) {
      const row = this.lookup(id);
      if (!row || row.status !== "已证实" || this.signed.has(row)) throw stale("签发资格");
      if (row.issuer !== binding.issuer || row.receiver !== binding.receiver) throw stale("签收部门");
      for (const key of bindingFields) if (binding[key] === undefined) throw stale(key);
      this.signed.add(row);
      this.grants.set(id, {row, binding:seal(binding)});
      return id;
    }
    /** 消费者从实际产物重建绑定；最早不匹配项即为旧裁定失效的原因。 */
    verify(id, actual) {
      const grant = this.grants.get(id);
      if (!grant) throw stale("裁定编号");
      for (const key of bindingFields) if (!same(grant.binding[key], actual[key])) throw stale(key);
      return true;
    }
    retire(id) { this.grants.delete(id); }
  }
  globalThis.FeilongCases = {Book};
})();
