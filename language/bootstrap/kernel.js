// 肥龙语自举编译器的整数执行内核。只降低已通过门禁的编译器本体，用户程序仍交给完整 VM。
(() => {
  "use strict";

  const MIN_WORD = -2147483648;
  const MAX_WORD = 2147483647;
  const MAX_WORDS = 16 * 1024 * 1024; // 最多 64 MiB，本体以词寻址。
  const TOTAL_STEPS = 64 * 1024 * 1024; // 单次编译会话的总保险丝，不能靠切片刷新。
  const SLICE_STEPS = 16384;
  const SLICE_MS = 4;
  const END_ROW = 64; // 同一个源语句的最后一个微指令设置此位，按源语句对外计费。
  const WIDTH = 4;    // 指令布局为操作码、目的槽、左槽、右槽，跳转目标使用词偏移。
  const images = new WeakMap();
  const op = Object.freeze({
    move: 1, load: 2, address: 3, store: 4, neg: 5, not: 6,
    add: 7, sub: 8, mul: 9, div: 10, mod: 11, eq: 12, ne: 13,
    lt: 14, le: 15, gt: 16, ge: 17, and: 18, or: 19,
    branch: 20, jump: 21, call: 22, ret: 23, stop: 24, gate: 25, assert: 26, stage: 27
  });
  const binary = new Map([
    ["+", op.add], ["-", op.sub], ["*", op.mul], ["/", op.div], ["非零同读常一",op.div], ["%", op.mod],
    ["==", op.eq], ["等同于", op.eq], ["!=", op.ne], ["不等于", op.ne],
    ["<", op.lt], ["<=", op.le], [">", op.gt], [">=", op.ge], ["&&", op.and], ["||", op.or]
  ]);

  /** 内核诊断只描述受信编译器的执行现场，保留本体的源行供维护者核对。 */
  function fault(code, detail, line) {
    const error = new Error(detail);
    error.name = code;
    error.code = code;
    error.line = line;
    throw error;
  }

  /** 将每条源语句展开为三地址运算。常量参与直接寻址，工作临时槽在下一条语句复用。 */
  class Lowerer {
    constructor(program) {
      this.program = program;
      this.words = [];
      this.lines = [];
      this.named = new Map();       // 名称到实例寄存器槽。
      this.literals = new Map();    // int32 字面量到只读槽。
      this.initial = [];
      this.offsets = [];           // 源指令地址到微指令的词偏移。
      this.fixups = [];            // 已链接源跳转到展开后地址的待修复位置。
      this.tempCount = 0;
      this.maxTemps = 0;
    }

    /** 名称和字面量拥有跨语句的固定槽。临时槽先编码成负数，统一在封装时重定位。 */
    slot(table, key, initial) {
      if (table.has(key)) return table.get(key);
      const index = this.initial.length;
      table.set(key, index);
      this.initial.push(initial);
      return index;
    }

    /** 追加固定长度指令及其源行映射。 */
    emit(operator, dst = 0, left = 0, right = 0) {
      this.words.push(operator, dst, left, right);
      this.lines.push(this.line);
    }

    /** 对表达式按求值顺序编址，简单赋值将最后一次算术直接写入目标。 */
    expression(node, destination) {
      let source;
      if (node.op === "neg" && node.child.op === "literal" && node.child.value === 2147483648n) {
        source = this.slot(this.literals, MIN_WORD, MIN_WORD);
      } else if (node.op === "var") {
        source = this.slot(this.named, node.key, 0);
      } else if (node.op === "literal") {
        const value = Number(node.value);
        if (value < MIN_WORD || value > MAX_WORD) fault("KernelWordError", "编译器常量超出 int32 范围。", this.line);
        source = this.slot(this.literals, value, value);
      } else {
        const dst = destination ?? -(++this.tempCount);
        if (node.child) {
          const code = {load: op.load, neg: op.neg, not: op.not}[node.op];
          if (!code) fault("KernelProfileError", "此一元运算不在自举整数配置内：" + node.op, this.line);
          const child = this.expression(node.child);
          this.emit(code, dst, child);
        } else {
          const code = binary.get(node.op);
          if (!code) fault("KernelProfileError", "此表达式不在自举整数配置内：" + node.op, this.line);
          const left = this.expression(node.left);
          const right = this.expression(node.right);
          this.emit(code, dst, left, right);
        }
        return dst;
      }
      if (destination === undefined) return source;
      this.emit(op.move, destination, source);
      return destination;
    }

    /** 使用既有链接后的指令地址，编译内核不接触被编译程序的标签或字符流。 */
    jump(operator, target, condition = 0) {
      this.fixups.push(this.words.length + 1);
      this.emit(operator, target, condition);
    }

    /** 降低源语句。完整保留十一道门禁及试运行，每一道独立占用一个源指令步数。 */
    row(row) {
      switch (row.op) {
        case "不是":
          this.expression(row.expr, this.slot(this.named, row.key, 0));
          break;
        case "存证": {
          const address = this.expression(row.address);
          this.emit(op.address, 0, address);
          const value = this.expression(row.expr);
          this.emit(op.store, 0, address, value);
          break;
        }
        case "核验": this.jump(op.branch, row.target, this.expression(row.expr)); break;
        case "证据链转交": this.jump(op.jump, row.target); break;
        case "先灰度再放量": this.jump(op.call, row.target); break;
        case "审计": this.emit(op.assert, 0, this.expression(row.expr)); break;
        case "复核完毕": this.emit(op.ret); break;
        case "证据链统一归档": this.emit(op.stop); break;
        case "审计围栏":
          if (row.returnPc >= this.program.code.length) fault("GateFlowError", "围栏缺少有效返回位置。", this.line);
          this.fixups.push(this.words.length + 1, this.words.length + 2);
          this.emit(op.gate, row.target, row.returnPc);
          break;
        case "围栏动作": this.emit(op.stage, row.stage); break;
        default: fault("KernelProfileError", "此指令不在自举整数配置内：" + row.op, this.line);
      }
    }

    /** 解析临时槽与跳转，生成以后可供多个独立编译会话共享的只读镜像。 */
    finish() {
      const domains = [];
      let previousDomain;
      const edges = [];
      for (const [sourcePc, row] of this.program.code.entries()) {
        this.tempCount = 0;
        this.line = row.line;
        this.offsets.push(this.words.length);
        const domain = row.domain ?? null;
        if (domain !== previousDomain) {
          domains.push([this.words.length, domain]);
          previousDomain = domain;
        }
        this.row(row);
        this.words[this.words.length - WIDTH] |= END_ROW;
        this.maxTemps = Math.max(this.maxTemps, this.tempCount);
        if (row.op === "核验" || row.op === "证据链转交") {
          const approved = Feilong.localTarget(this.program, sourcePc);
          if (approved < 0 || approved !== row.target) fault("GateFlowError", "降低的转交地址与已验证边不符。", row.line);
          edges.push(this.words.length - WIDTH, approved);
        }
      }
      for (let i = 0; i < this.words.length; i++) {
        if (this.words[i] < 0) this.words[i] = this.initial.length - this.words[i] - 1;
      }
      for (const i of this.fixups) this.words[i] = this.offsets[this.words[i]];
      for (let i = 1; i < edges.length; i += 2) edges[i] = this.offsets[edges[i]];
      const entries = new Map();
      for (const [name, pc] of this.program.labels) entries.set(name, this.offsets[pc]);
      return verifyImage({words: Int32Array.from(this.words), lines: Int32Array.from(this.lines), entries,
        initial: Int32Array.from(this.initial), slots: this.initial.length + this.maxTemps, domains, edges});
    }
  }

  /** 计算门禁状态指纹；整数时钟只在提交客体数据写入后递增。 */
  function mix(hash, word) { return Math.imul(hash ^ word, 16777619) >>> 0; }

  /** 验证物理入口、域区间、精确局部边，以及完整连续的围栏序列，再签发只读索引。 */
  function verifyImage(image) {
    const {words, domains, entries, edges} = image;
    const length = words.length;
    const rowCosts = new Uint32Array(length / WIDTH);
    const domainIds = new Uint32Array(length / WIDTH);
    const interior = new Uint8Array(length / WIDTH);
    const targets = new Int32Array(length).fill(-1);
    const claimedDomains = new Set();
    let fingerprint = 2166136261;
    let start = 0;
    if (!domains.length || domains[0][0] !== 0) throw new Error("内核镜像缺少起始门禁域。");
    for (let pc = 0; pc < length; pc += WIDTH) {
      const instruction = words[pc];
      const action = instruction & (END_ROW - 1);
      if (instruction !== action && instruction !== (action | END_ROW)) throw new Error("自举种子指令编码无效。");
      if (action < op.move || action > op.stage) throw new Error("自举种子操作码无效。");
      if (action >= op.branch && !(instruction & END_ROW)) throw new Error("自举种子控制流缺少计费边界。");
      if (instruction & END_ROW) {
        rowCosts[start / WIDTH] = (pc - start) / WIDTH + 1;
        start = pc + WIDTH;
      }
      fingerprint = mix(mix(fingerprint, instruction), words[pc + 1]);
    }
    if (start !== length) throw new Error("自举种子末条语句缺少计费边界。");
    function requireStart(pc) {
      if (!Number.isSafeInteger(pc) || pc < 0 || pc >= length || pc % WIDTH || !rowCosts[pc / WIDTH]) {
        throw new Error("自举种子入口未指向语句开头。");
      }
    }
    for (let id = 0; id < domains.length; id++) {
      const [pc, name] = domains[id];
      requireStart(pc);
      if (name === null ? domains.length !== 1 : typeof name !== "string" || !name.length) {
        throw new Error("无域旧程序与具名域不能混合登记。");
      }
      if ((id && pc <= domains[id - 1][0]) || claimedDomains.has(name)) throw new Error("自举种子域区间重叠或重开。");
      claimedDomains.add(name);
      const end = id + 1 < domains.length ? domains[id + 1][0] : length;
      domainIds.fill(id, pc / WIDTH, end / WIDTH);
    }
    // 围栏开头、十二张复核回执、放量指令连续且各占一条语句。放量目标与开头签字一致。
    for (let pc = 0; pc < length; pc += WIDTH) {
      const action = words[pc] & (END_ROW - 1);
      if (action === op.stage || action === op.call) throw new Error("内核调用或门禁动作缺少完整围栏。");
      if (action !== op.gate) continue;
      requireStart(pc);
      const call = pc + 13 * WIDTH;
      const resume = call + WIDTH;
      requireStart(resume);
      requireStart(words[pc + 1]);
      if (words[pc + 2] !== resume || words[call] !== (op.call | END_ROW) ||
          words[call + 1] !== words[pc + 1] || domainIds[pc / WIDTH] !== domainIds[resume / WIDTH]) {
        throw new Error("内核调用的目标、返回地址或围栏所属域无效。");
      }
      for (let stage = 0; stage < 12; stage++) {
        const at = pc + (stage + 1) * WIDTH;
        if (words[at] !== (op.stage | END_ROW) || words[at + 1] !== stage) throw new Error("内核围栏缺项或门禁次序不符。");
      }
      interior.fill(1, pc / WIDTH + 1, resume / WIDTH);
      pc = call;
    }
    function requireTarget(pc) {
      requireStart(pc);
      if (interior[pc / WIDTH]) throw new Error("内核转交禁止从围栏中段开始。");
    }
    for (const pc of entries.values()) requireTarget(pc);
    if (!entries.has("初始化") || !entries.has("心跳")) throw new Error("内核缺少宿主入口。");
    for (let i = 0; i < edges.length; i += 2) {
      const source = edges[i], destination = edges[i + 1];
      requireTarget(destination);
      const operation = words[source] & (END_ROW - 1);
      if (source % WIDTH || source < 0 || source >= length || (operation !== op.branch && operation !== op.jump) ||
          targets[source] !== -1 || domainIds[source / WIDTH] !== domainIds[destination / WIDTH]) {
        throw new Error("内核局部转交凭据的来源、唯一性或所属域无效。");
      }
      targets[source] = destination;
    }
    for (let pc = 0; pc < length; pc += WIDTH) {
      const action = words[pc] & (END_ROW - 1);
      if (action === op.branch || action === op.jump) {
        requireTarget(words[pc + 1]);
        if (targets[pc] < 0 || targets[pc] !== words[pc + 1]) throw new Error("内核局部转交与签发地址不一致。");
      } else if (action === op.call) requireTarget(words[pc + 1]);
      if (pc + WIDTH < length && action !== op.jump && action !== op.ret && action !== op.stop &&
          domainIds[pc / WIDTH] !== domainIds[pc / WIDTH + 1]) throw new Error("内核顺序执行不得跨域。");
    }
    const falls = new Int32Array(length).fill(-1);
    const namedEntries = new Set(entries.values());
    const namedWrites = new Uint8Array(image.initial.length);
    for (let pos = 0; pos < length; pos += WIDTH) {
      const instruction = words[pos], action = instruction & (END_ROW - 1);
      const writes = action <= op.or && action !== op.address && action !== op.store;
      if (writes && words[pos + 1] < namedWrites.length) namedWrites[words[pos + 1]] = 1;
      if (action === op.branch || ((instruction & END_ROW) && namedEntries.has(pos + WIDTH))) falls[pos] = pos + WIDTH;
    }
    // 指令及命名槽在装载时已冻结。预判每条微指令有哪些读写需查账，实际数据与接收者每次运行核对。
    const access = new Uint8Array(length / WIDTH);
    const domainNames = new Array(length / WIDTH);
    for (let pc = 0; pc < length; pc += WIDTH) {
      const opCode = words[pc] & (END_ROW - 1);
      const left = opCode <= op.branch || opCode === op.assert;
      const right = opCode === op.store || (opCode >= op.add && opCode <= op.or);
      const writes = opCode <= op.or && opCode !== op.address && opCode !== op.store;
      let mask = 0;
      if (left && namedWrites[words[pc + 2]]) mask |= 1;
      if (right && namedWrites[words[pc + 3]]) mask |= 2;
      if (writes && namedWrites[words[pc + 1]]) mask |= 4;
      access[pc / WIDTH] = mask;
      domainNames[pc / WIDTH] = domains[domainIds[pc / WIDTH]][1];
    }
    return Object.assign(image, {targets, falls, access, rowCosts, domainNames, domainIds, fingerprint});
  }

  /** 一个编译会话独占显存、寄存器与返回栈；run 在切片边界保留微指令 PC。 */
  class Session {
    #image;
    #passBook;
    #ramWords;
    #regWords;
    constructor(image, wordCapacity) {
      this.memory = new Int32Array(wordCapacity);
      this.#image = image;
      this.registers = new Int32Array(image.slots);
      this.registers.set(image.initial);
      this.stack = new Int32Array(Feilong.limits.calls);
      this.depth = 0;
      this.state = "idle";
      this.totalSteps = 0;
      this.pc = 0;
      this.entry = "";
      this.#passBook = new FeilongEdges.PassBook(image.targets, image.words.length, image.fingerprint);
      this.fallBook = new FeilongEdges.PassBook(image.falls, image.words.length, image.fingerprint);
      this.flow = new FeilongEdges.DataBook(image.fingerprint, image.words.length);
      this.#ramWords = new FeilongEdges.WordSpace(this.flow,1);
      this.#regWords = new FeilongEdges.WordSpace(this.flow,2);
      this.revision = 0;          // 客体写入的提交次数；围栏的只读预演不得改变它。
      this.gateChecks = 0;
      this.calls = 0;
      this.domainCalls = new Uint32Array(image.domains.length); // 按实际进入的目标域计数。
      this.dryRuns = 0;
      this.gate = {stage: -1, target: 0, resume: 0, baseline: 0, depth: 0, hash: 0, trialDepth: 0, trialPc: 0};
      this.trial = new Int32Array(Feilong.limits.calls); // 复用试栈；不触碰正在使用的返回地址。
    }

    /** 指示是否还在同一入口推进；归档仅结束该入口。 */
    get active() { return this.state === "paused"; }

    /** 会话已实际完成的检查与转交，不含未采取的条件分支。 */
    get audit() {
      const byDomain = [];
      this.domainCalls.forEach((count, id) => {
        if (count) byDomain.push([this.#image.domains[id][1] ?? "", count]);
      });
      return {gateChecks: this.gateChecks, dryRuns: this.dryRuns, calls: this.calls,
        transfers: this.#passBook.transfers, localReviews: this.#passBook.reviews,
        localChecks: this.#passBook.ledger.checks + this.fallBook.ledger.checks,
        localDryRuns: this.#passBook.ledger.dryRuns + this.fallBook.ledger.dryRuns, fallthroughs: this.fallBook.transfers,
        ...this.flow.summary(), byDomain: Object.fromEntries(byDomain)};
    }

    /** 逐步校验调用路径，每次只做当前门禁的工作，暂停可保留预演现场。 */
    gateStep(stage, line) {
      const g = this.gate;
      if (g.stage !== stage) fault("GateFlowError", "门禁回执顺序不符。", line);
      let ok = true;
      const costs = this.#image.rowCosts;
      switch (stage) {
        case 0: ok = Number.isInteger(g.target) && g.target % WIDTH === 0; break;
        case 1: ok = g.target >= 0 && g.target < this.#image.words.length && costs[g.target / WIDTH] > 0; break;
        case 2: ok = costs[g.resume / WIDTH] > 0; break;
        case 3:
          if (this.depth === this.stack.length) fault("QuotaError", "编译器调用栈已满。", line);
          break;
        case 4: ok = costs[g.target / WIDTH] <= Feilong.limits.work; break;
        case 5: g.baseline = this.revision; break;
        case 6: g.depth = this.depth; break;
        case 7: g.hash = mix(mix(g.baseline, g.target), g.resume); break;
        case 8:
          g.trialDepth = g.depth;
          for (let i = 0; i < g.depth; i++) this.trial[i] = this.stack[i];
          break;
        case 9: this.trial[g.trialDepth++] = g.resume; g.trialPc = g.target; break;
        case 10:
          ok = g.trialPc === g.target;
          g.trialPc = this.trial[--g.trialDepth];
          break;
        case 11:
          ok = g.trialPc === g.resume && g.trialDepth === this.depth && this.depth === g.depth &&
            g.baseline === this.revision && g.hash === mix(mix(this.revision, g.target), g.resume);
          for (let i = 0; ok && i < g.depth; i++) ok = this.trial[i] === this.stack[i];
          break;
      }
      if (!ok) fault("GateFlowError", "调用预演的目标、返回现场或存证基线失效。", line);
      g.stage++;
      if (stage === 11) this.dryRuns++;
      else this.gateChecks++;
    }

    /** 输出只能读取已归档的静止成果。可指定应当签字的实际生产域，用于最终码段的物理归属验收。 */
    exportWords(start, end, expectedDomain) {
      return this.#readArchive(start,end,expectedDomain,true);
    }

    /** 逐字签收只用于核对来源的中间产物，无须为每次核对额外复制一块显存。 */
    verifyWords(start, end, expectedDomain) {
      this.#readArchive(start,end,expectedDomain,false);
    }

    #readArchive(start,end,expectedDomain,copy) {
      if (this.state !== "idle" || !Number.isSafeInteger(start) || !Number.isSafeInteger(end) ||
          start < 0 || end < start || end > this.memory.length) throw new RangeError("导出范围或归档状态无效。");
      const result = copy ? new Int32Array(end - start) : null;
      for (let address = start; address < end; address++) {
        if (expectedDomain !== undefined && this.#ramWords.producerAt(address)?.domain !== expectedDomain) {
          throw new Error("成果字没有来自「" + expectedDomain + "」的写入凭证。");
        }
        const value = this.#ramWords.read(address,this.memory[address],this.pc,this.flow.host);
        if (copy) result[address - start] = value;
      }
      return result;
    }

    /** 宿主替换输入字时同步切换署名；与上次留下的业务写入不能混用。 */
    importWords(start, words) {
      if (this.state !== "idle") throw new Error("编译期间不可从宿主替换输入。");
      this.memory.set(words,start);
      this.#ramWords.clearRange(start,start + words.length);
    }

    /** 取消使当前实例不可恢复，新编译应建立独立会话。 */
    cancel() { this.state = "cancelled"; }

    /** 执行一个有界切片。局部寄存器保持紧凑，正常热路径不分配临时对象。 */
    run(entry, instructionBudget = SLICE_STEPS) {
      if (!Number.isSafeInteger(instructionBudget) || instructionBudget <= 0) {
        throw new RangeError("执行切片必须是正整数。");
      }
      if (this.state === "idle") {
        if (entry !== "初始化" && entry !== "心跳") throw new RangeError("宿主入口须为初始化或心跳。");
        this.pc = this.#image.entries.get(entry);
        this.flow.begin(this.#image.domains[this.#image.domainIds[this.pc / WIDTH]][1]);
        this.entry = entry;
      } else if (this.state !== "paused" || entry !== this.entry) {
        throw new Error("此编译会话无法从指定入口恢复。");
      }
      this.state = "faulted"; // 异常退出时锁定；仅切片完成或归档可重开入口。
      const {words, lines, access, falls, domainNames, domainIds} = this.#image;
      const r = this.registers;
      const mem = this.memory;
      let pc = this.pc;
      let count = 0;
      const allowed = Math.min(instructionBudget, SLICE_STEPS, TOTAL_STEPS - this.totalSteps);
      const deadline = performance.now() + SLICE_MS;
      while (count < allowed) {
        if (pc >= words.length) fault("GateFlowError", "编译器越过末尾而未归档。", lines[lines.length - 1]);
        const position = pc;
        const instruction = words[pc];
        const dst = words[pc + 1];
        const left = words[pc + 2], right = words[pc + 3];
        let a = r[left], b = r[right];
        pc += WIDTH;
        let value;
        const action = instruction & (END_ROW - 1);
        if (domainNames[position / WIDTH] !== this.flow.active.domain) fault("GateFlowError","微指令没有当前域激活凭证。",lines[position / WIDTH]);
        this.flow.site = position;
        let sequence = true;
        const mask = access[position / WIDTH];
        if (mask & 1) a = this.#regWords.read(left,a,position);
        if (mask & 2) b = this.#regWords.read(right,b,position);
        switch (action) {
          case op.move: r[dst] = a; break;
          case op.load:
            if (a < 0 || a >= mem.length) fault("AddressAuditError", "读取超出编译器显存。", lines[position / WIDTH]);
            if (this.optimization && a >= 1180000 && a < 1198192 && (a < 1188192 || a >= 1190000)) {
              const backend = a >= 1190000;
              const department = backend ? "后端编码" : "代码优化";
              if (this.flow.active.domain !== department) fault("GateFlowError",department + "缺少案卷端口写入凭证。",lines[position / WIDTH]);
              const word = (key, owner, versions) => {
                if (this.#ramWords.producerAt(key)?.domain !== owner) fault("StaleRulingError",owner + "的产物写入凭证已经失效。",lines[position / WIDTH]);
                const value = this.#ramWords.read(key,mem[key],position);
                if (versions) versions.push(this.#ramWords.pages[key >>> 8].revisions[key & 255]);
                return value;
              };
              r[dst] = this.optimization.receive(a - (backend ? 1190000 : 1180000),backend,word,this.flow.last);
            } else r[dst] = this.#ramWords.read(a,mem[a],position);
            break;
          case op.address:
            if (a < 0 || a >= mem.length) fault("AddressAuditError", "写入超出编译器显存。", lines[position / WIDTH]);
            break;
          case op.store: this.#ramWords.write(a,b,position); mem[a] = b; break;
          case op.neg:
            if (a === MIN_WORD) fault("KernelWordError", "int32 取负溢出。", lines[position / WIDTH]);
            r[dst] = -a;
            break;
          case op.not: r[dst] = Number(!a); break;
          case op.add: value = a + b; break;
          case op.sub: value = a - b; break;
          case op.mul: value = a * b; break;
          case op.div:
            if (!b) fault("ArithmeticAuditError", "编译器除数为零。", lines[position / WIDTH]);
            value = Math.trunc(a / b);
            break;
          case op.mod:
            if (!b) fault("ArithmeticAuditError", "编译器余数除数为零。", lines[position / WIDTH]);
            r[dst] = a % b;
            break;
          case op.eq: r[dst] = Number(a === b); break;
          case op.ne: r[dst] = Number(a !== b); break;
          case op.lt: r[dst] = Number(a < b); break;
          case op.le: r[dst] = Number(a <= b); break;
          case op.gt: r[dst] = Number(a > b); break;
          case op.ge: r[dst] = Number(a >= b); break;
          case op.and: r[dst] = Number(Boolean(a && b)); break;
          case op.or: r[dst] = Number(Boolean(a || b)); break;
          case op.branch:
            if (a) { sequence = false; pc = this.#passBook.take(position,dst,this.flow.active); }
            break;
          case op.jump: sequence = false; pc = this.#passBook.take(position,dst,this.flow.active); break;
          case op.call:
            if (this.gate.stage !== 12 || this.gate.target !== dst || this.gate.resume !== pc) {
              fault("GateFlowError", "调用未取得当前围栏的一次放量凭证。", lines[position / WIDTH]);
            }
            this.gate.stage = -1;
            sequence = false;
            this.flow.enter(domainNames[dst / WIDTH],pc);
            this.stack[this.depth++] = pc;
            this.calls++;
            this.domainCalls[domainIds[dst / WIDTH]]++;
            pc = dst;
            break;
          case op.ret:
            if (!this.depth) fault("GateFlowError", "编译器返回栈为空。", lines[position / WIDTH]);
            sequence = false;
            pc = this.flow.leave(position,this.stack[--this.depth]);
            break;
          case op.stop:
            this.totalSteps += count + 1;
            this.depth = 0;
            this.pc = position;
            this.state = "idle";
            return true;
          case op.gate:
            this.gate.stage = 0;
            this.gate.target = dst;
            this.gate.resume = words[position + 2];
            break;
          case op.stage: this.gateStep(dst, lines[position / WIDTH]); break;
          case op.assert:
            if (!a) fault("EvidenceAuditError", "断言审计失败。", lines[position / WIDTH]);
            break;
        }
        if (value !== undefined) {
          if (value < MIN_WORD || value > MAX_WORD) fault("KernelWordError", "编译器 int32 算术溢出。", lines[position / WIDTH]);
          r[dst] = value;
        }
        if (mask & 4) this.#regWords.write(dst,r[dst],position);
        if (sequence && falls[position] >= 0) pc = this.fallBook.take(position,pc,this.flow.active);
        if (instruction & END_ROW) {
          if (action < op.branch) this.revision++;
          count++;
          if (!(count & 255) && performance.now() >= deadline) break;
        }
      }
      this.pc = pc;
      this.totalSteps += count;
      if (this.totalSteps === TOTAL_STEPS) fault("QuotaError", "编译会话累计预算已用尽。", lines[pc / WIDTH]);
      this.state = "paused";
      return false;
    }
  }

  /** 每个输入文件使用新的有界显存。 */
  function newSession(image, wordCapacity) {
    if (!Number.isSafeInteger(wordCapacity) || wordCapacity <= 0 || wordCapacity > MAX_WORDS) {
      throw new RangeError("自举显存容量超出词地址空间。");
    }
    return new Session(image, wordCapacity);
  }

  /** 第一次降低编译器本体，后续会话复用同一份只读微指令。 */
  function lowered(program) {
    let image = images.get(program);
    if (!image) {
      image = new Lowerer(program).finish();
      images.set(program, image);
    }
    return image;
  }

  /** 从已经核验过的编译器 IR 创建新会话。 */
  function create(program, wordCapacity) {
    return newSession(lowered(program), wordCapacity);
  }

  /** 暴露已准备的会话工厂。返回对象只持有只读镜像，不复用可变寄存器。 */
  function factory(image) {
    return {create: capacity => newSession(image, capacity)};
  }

  /** 构建时导出可打包的 Stage1 数值镜像；入口表保留有序键值对以支持逐字比较。 */
  function image(program) {
    const {words, lines, entries, initial, slots, domains, edges} = lowered(program);
    return {format: 2, words: Array.from(words), lines: Array.from(lines),
      entries: Array.from(entries), initial: Array.from(initial), slots,
      domains: domains.map(pair => pair.slice()), edges: edges.slice()};
  }

  /** 从随程序分发的只读镜像启动。装配时检查分支边界，避免残缺的种子绕过语句计费。 */
  function fromImage(record) {
    const {words, lines, initial, slots} = record;
    if (record.format !== 2) throw new Error("自举镜像须使用带有控制流审计凭证的格式 2，请重新引导。");
    if (!words.length || words.length !== lines.length * WIDTH || !Array.isArray(record.domains) ||
        !Array.isArray(record.edges) || record.edges.length % 2 ||
        !Number.isSafeInteger(slots) || slots < initial.length || slots > MAX_WORDS) {
      throw new Error("自举种子格式或尺寸不符。");
    }
    return factory(verifyImage({words: Int32Array.from(words), lines: Int32Array.from(lines),
      initial: Int32Array.from(initial), slots, entries: new Map(record.entries),
      domains: record.domains.map(pair => pair.slice()), edges: record.edges.slice()}));
  }

  globalThis.FeilongKernel = {create, prepare: program => factory(lowered(program)), image, fromImage};
})();
