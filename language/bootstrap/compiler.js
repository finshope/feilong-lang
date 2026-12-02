// 肥龙语自举编译器的宿主 ABI。负责复制 UTF-16、装入常量、读取客体产生的指令与调试位置。
(() => {
  "use strict";
  if (typeof module === "object") { require("./words.js"); require("./optimization-cases.js"); }
  const CAPACITY = 1700000;
  const TOKENS = 200000, NODES = 600000, ROWS = 1000000, ROW_WIDTH = 40;
  const ENCODED = 1300000; // 肥龙语后端写入的变长节点段基址（词地址）。
  const nameFields = ["key","label","proof","basis","deed","condition",null,"part","consequence","fact",
    "scope","subject","action","alias","field","revision"];
  const errors = [
    null, ["LexicalEvidenceError","无法辨认源码字符。"], ["GateCheckFailedError","此位置不符合句型或门禁次序。"],
    ["QuotaError","超过案卷、词元或整数配额。"], ["ExtrapolationPanic","赋值缺少独立隔离声明或声明重复。"],
    ["UnsubstantiatedUncertaintyError","证据不足声明缺少可核验的依据或翻案条件。"],
    ["VacuousObjectionError","反方须提交具体谓词与撤回层级。"], ["AmbiguousOnlyError","须明确唯一的限定字段。"],
    ["ImpreciseRetractionError","须指明撤回对象。"], ["GateCheckFailedError","门禁名称重复。"],
    ["GateCheckFailedError","转交的目标门禁未登记。"],
    ["SilenceIsNotClearanceError","证据卷作整数使用或观察范围不足。"],
    ["EvidenceScopeError","检索依据的名字或证据类型不符。"]
  ];

  /** 在宿主边界将客体的数字退件码还原为项目统一诊断。 */
  function reject(id, line, column) {
    const [code, message] = errors[id];
    throw Object.assign(new Error(message), {name: code, code, line, column});
  }

  /** 从固定词汇生成只读前缀树。实际字符分类、最长匹配及标识读取由客体执行。 */
  function constants(tokens, grammar, custom = new Map()) {
    const table = new Int32Array(CAPACITY);
    let size = 0;
    const spellings = new Map(Object.entries(tokens));
    for (const [word,...aliases] of FeilongWords.groups) {
      for (const alias of aliases) spellings.set(alias,tokens[word]);
    }
    for (const [alias,word] of custom) spellings.set(alias,tokens[word]);
    for (const [word, kind] of spellings) {
      let parent = 0;
      for (let i = 0; i < word.length; i++) {
        const ch = word.charCodeAt(i);
        const head = i === 0 ? 80000 + ch : 150000 + parent * 4 + 1;
        let node = table[head];
        while (node && table[150000 + node * 4] !== ch) node = table[150000 + node * 4 + 2];
        if (!node) {
          node = ++size;
          table[150000 + node * 4] = ch;
          table[150000 + node * 4 + 2] = table[head];
          table[head] = node;
        }
        parent = node;
      }
      table[150000 + parent * 4 + 3] = kind;
    }
    FeilongGrammar.install(table, tokens, grammar);
    return [
      [80000, table.slice(80000, 145536)],
      [150000, table.slice(150000, 150000 + (size + 1) * 4)],
      [1200000, table.slice(1200000, 1250000)]
    ];
  }

  /** 给当前案卷建立指令视图。工作区只包含已经生成的行/词/后缀节点。 */
  function readProgram(source, tokens, nodes, rows, vocabulary, fromFile = false, packed = false, certificates = [], prose = null) {
    const text = prose?.text ?? source;
    const point = prose?.point ?? ((line, column) => ({line, column}));
    const terms = FeilongWords.profile(text,vocabulary);
    const physicalLines = /([^\n\r]*)(?:\r\n|\r|\n|$)/g;
    const indexedLines = fromFile && prose ? Array.from(text.matchAll(physicalLines)) : null;
    const names = [];
    for (const [word, id] of Object.entries(vocabulary)) names[id] = word;
    if (packed) nodes = expandNodes(nodes, vocabulary);
    const fileCases = new Map();
    if (fromFile) {
      if (!Array.isArray(certificates) || certificates.length > rows.length / ROW_WIDTH)
        throw Object.assign(new Error("旧裁定失效，随档裁定清单尺寸错误。"),{code:"StaleRulingError"});
      for (const c of certificates) {
        if (!c || !Number.isSafeInteger(c.index) || fileCases.has(c.index))
          throw Object.assign(new Error("旧裁定失效，随档裁定位置重复或无效。"),{code:"StaleRulingError"});
        fileCases.set(c.index,c);
      }
    }
    const cache = [];
    /** 指令文件的编译坐标只用于校验，面向宿主的退件使用原文位置。 */
    function rejectAt(id, line, column) {
      const site = point(line, column);
      reject(id, site.line, site.column);
    }
    // 字节码也可由本地文件载入，转为 BigInt 之前限制字面量的长度和位宽。
    function integer(site) {
      if (site.value.length > Feilong.limits.digits || !/^\d+$/.test(site.value)) reject(3, site.line, site.column);
      const value = BigInt(site.value);
      if (value >= (1n << 256n)) reject(3, site.line, site.column);
      return value;
    }
    function token(ptr, line) {
      const at = ptr - TOKENS;
      if (at < 0 || at % 4 || at + 4 > tokens.length) throw new Error("词元地址超出指令文件。");
      const start = tokens[at + 1];
      const length = tokens[at + 2];
      const column = tokens[at + 3];
      if (indexedLines) {
        const physical = indexedLines[line - 1];
        if (!physical || column < 1 || start !== physical.index + column - 1 || column - 1 + length > physical[1].length) {
          rejectAt(2, line, 1);
        }
      }
      const index = at / 4;
      if (!cache[index]) {
        if (start < 0 || length < 0 || start + length > text.length) throw new Error("词元超出源码范围。");
        const raw = text.slice(start, start + length);
        const value = tokens[at] < 10 ? raw : terms.canonical(raw);
        if (fromFile && tokens[at] >= 10 && vocabulary[value] !== tokens[at]) rejectAt(2, line, column);
        cache[index] = {value, ...point(line, column)};
      }
      return cache[index];
    }
    // 后缀指令已由客体决定运算次序；此处只恢复现有 VM 消费的节点表示。
    function expression(start, end, line) {
      if (start < NODES || end > NODES + nodes.length || end <= start ||
          (start - NODES) % 3 || (end - start) % 3 || end - start > Feilong.limits.tokens * 3) {
        throw new Error("表达式地址超出指令文件。");
      }
      const stack = [];
      for (let at = start - NODES; at < end - NODES; at += 3) {
        const op = nodes[at], site = token(nodes[at + 1], line);
        let node;
        if (op === 1) node = {op:"var", key:site.value};
        else if (op === 2) node = {op:"literal", value:integer(site)};
        else if (op === -4 && packed) node = {op:"literal", value:BigInt(nodes[at + 2])};
        else if (op === -5 && packed) {
          const right = stack.pop(), left = stack.pop();
          if (!left || !right || left.op !== "var" || right.op !== "var" || left.key !== right.key)
            throw Object.assign(new Error("常一放量缺少同一寄存器的两次读取。"),{code:"StaleRulingError"});
          node = {op:"非零同读常一", left, right};
        }
        else if (names[op] === "探针") node = {op:"input", key:token(nodes[at + 2], line).value};
        else if (names[op] === "确认未见" || names[op] === "已经命中") {
          node = {op:names[op], proof:token(nodes[at + 2], line).value};
        } else if (op < 0 || names[op] === "灰度") {
          const type = op < 0 ? ["load","neg","not"][-op - 1] : "random";
          if (!type || !stack.length) throw new Error("一元后缀指令缺少操作数。");
          node = {op:type, child:stack.pop()};
        } else {
          if (!names[op] || stack.length < 2) throw new Error("二元后缀指令缺少操作数。");
          const right = stack.pop();
          node = {op:names[op], left:stack.pop(), right};
        }
        node.token = site;
        stack.push(node);
      }
      if (stack.length !== 1) throw new Error("后缀指令栈未归一。");
      return stack[0];
    }
    /** 复核磁盘文件的逐行映射，使丢失的域记录、改名的域及伪造的围栏阶段在装载时退件。 */
    function verifySourceMap() {
      let at = 0;
      let line = 0;
      for (const physical of indexedLines ?? text.matchAll(physicalLines)) {
        line++;
        const physicalLine = physical[1];
        const start = physicalLine.search(/[^ \t]/);
        if (start < 0 || physicalLine[start] === "#" || terms.headers.has(line)) continue;
        if (at >= rows.length) rejectAt(2, line, start + 1);
        const site = token(rows[at], line);
        const head = /^[A-Za-z_\u4e00-\u9fff][A-Za-z0-9_\u4e00-\u9fff]*/.exec(physicalLine.slice(start));
        if (rows[at + 1] !== line || tokens[rows[at] - TOKENS + 1] !== physical.index + start ||
            !head || terms.canonical(head[0]) !== site.value) rejectAt(2, line, start + 1);
        const stage = rows[at + 3];
        if (rows[at + 2] || site.value === "门禁域") {
          const words = physicalLine.slice(start).split("#", 1)[0].trimEnd().split(/[ \t]+/).map(terms.canonical);
          if (site.value === "门禁域") {
            if (rows[at + 2] || words.length !== 2 || words[1] !== token(rows[at + 36], line).value) rejectAt(2, line, start + 1);
          } else if (stage === Feilong.gateActions.length) {
            if (words.join(" ") !== "进行 dry-run 以检验一致性") rejectAt(2, line, start + 1);
          } else if (words.length !== 1 || words[0] !== Feilong.gateActions[stage]) {
            rejectAt(2, line, start + 1);
          }
        }
        at += ROW_WIDTH;
      }
      if (at !== rows.length) rejectAt(2, line, 1);
    }
    if (fromFile) verifySourceMap();
    function* instructions() {
      let expectedPc = 0;
      let prior;
      for (let at = 0; at < rows.length; at += ROW_WIDTH) {
        const line = rows[at + 1], site = token(rows[at], line);
        const row = {op: site.value, line: site.line, column: site.column, cost:rows[at + 4]};
        if (row.cost < 1 || row.cost > Feilong.limits.tokens + 1) throw new Error("指令费用超出行词元配额。");
        if (row.op === "门禁域") row.domain = token(rows[at + 36], line).value;
        if (rows[at + 2]) {
          row.op = "围栏动作";
          row.stage = rows[at + 3];
        }
        if (packed) {
          const role = row.op === "门禁" ? 1 : row.op === "门禁域" ? 2 : 0;
          let mask = 0;
          for (let operand = 0; operand < 4; operand++) {
            if (rows[at + 5 + operand * 2]) mask += 1 << operand;
          }
          if (rows[at + 37] !== role || rows[at + 38] !== mask || rows[at + 39] !== expectedPc) {
            reject(2, site.line, site.column);
          }
          if (!role) expectedPc++;
        }
        for (const [i, field] of ["expr","address","total","prefix"].entries()) {
          const slot = at + 5 + i * 2;
          if (rows[slot]) row[field] = expression(rows[slot], rows[slot + 1], line);
          if (fromFile && rows[slot]) {
            for (let n=rows[slot]-NODES; n<rows[slot+1]-NODES; n+=3) {
              if (nodes[n] !== -5) continue;
              const current = row[field], guard = prior?.expr;
              if (i !== 0 || !["不是","记录指纹"].includes(row.op) || current.op !== "非零同读常一" ||
                  current.token.value !== "/" || prior?.op !== "审计" || !["!=","不等于"].includes(guard?.op) ||
                  guard.token.value !== guard.op || guard.left.op !== "var" || guard.left.key !== current.left.key ||
                  guard.right.op !== "literal" || guard.right.value !== 0n || !/^0+$/.test(guard.right.token.value))
                throw Object.assign(new Error("旧裁定失效，常一指令缺少相邻的同名非零断言。"),{code:"StaleRulingError"});
              const index=at/ROW_WIDTH*4+i, c=fileCases.get(index);
              const begin=rows[slot]-NODES, before=rows[at-ROW_WIDTH+5]-NODES;
              const left=nodes[begin+1], right=nodes[begin+4], where=nodes[begin+7];
              const symbol=nodes[before+1], zero=nodes[before+4], compare=nodes[before+7];
              const same=(a,b)=>Array.isArray(a) && a.length===b.length && a.every((v,j)=>v===b[j]);
              if (!c || c.issuer!=="代码优化" || c.receiver!=="后端编码" || c.id!==nodes[n+2] || c.id<1 ||
                  c.line!==line || c.variable!==current.left.key || !same(c.baseline,[1,left,left,1,right,right,108,where,0]) ||
                  !same(c.candidate,[1,left,left,1,right,right,-5,where,0]) ||
                  !same(c.condition,[1,symbol,symbol,2,zero,zero,nodes[before+6],compare,0]))
                throw Object.assign(new Error("旧裁定失效，随档签发部门、原式、候选或非零条件与当前位置不符。"),{code:"StaleRulingError"});
              fileCases.delete(index);
            }
          }
        }
        nameFields.forEach((field, i) => {
          const ptr = rows[at + 13 + i];
          if (field && ptr) row[field] = token(ptr, line).value;
        });
        if (row.label) row.target = rows[at + 35];
        if (row.condition) {
          row.conditionSite = token(rows[at + 18], line);
          const ptr = rows[at + 19], digits = token(Math.abs(ptr), line).value;
          row.value = integer(token(Math.abs(ptr), line)) * (ptr < 0 ? -1n : 1n);
          row.witnessTokens = ptr < 0 ? ["-", digits] : [digits];
          if (row.op === "另据事实为") row.expr = {op:"var", key:row.condition, token:row.conditionSite};
        }
        if (row.op === "不是" || row.op === "转述") {
          const tags = row.op === "不是", slot = at + (tags ? 31 : 29);
          const start = rows[slot], end = rows[slot + 1];
          if (end < start || end - start > Feilong.limits.tokens * 4) throw new Error("声明词元区间无效。");
          const values = [];
          for (let ptr = start + (tags ? 4 : 0); ptr < end; ptr += tags ? 8 : 4) values.push(token(ptr,line).value);
          if (tags) {
            row.tags = values;
            row.readLayers = rows[at + 33];
            row.layers = rows[at + 34];
          } else row.quote = values.join(" ");
        }
        prior = row;
        yield row;
      }
    }
    const program = Feilong.assemble(source, instructions(), prose?.selfReport);
    if (fileCases.size) throw Object.assign(new Error("旧裁定失效，后端指令未签收随档裁定。"),{code:"StaleRulingError"});
    return program;
  }

  /** 解包肥龙语后端已经编码的两词/三词节点，虚拟地址仍按三词索引。 */
  function expandNodes(stream, vocabulary) {
    const dense = new Int32Array(Math.floor(stream.length / 2) * 3);
    let read = 0, write = 0;
    while (read < stream.length) {
      const op = stream[read++];
      const hasArg = op === -5 || op === -4 || op === vocabulary["探针"] || op === vocabulary["已经命中"] || op === vocabulary["确认未见"];
      if (read + Number(hasArg) >= stream.length) throw new Error("FLBC/2 节点截断。");
      dense[write++] = op;
      dense[write++] = stream[read++];
      dense[write++] = hasArg ? stream[read++] : 0;
    }
    return dense.subarray(0, write);
  }

  /** 一个编译器实例复用只读词典和内核；每个源码任务拥有独立输入、输出、寄存器与预算。 */
  function create(kernel, vocabulary, grammar) {
    const tables = constants(vocabulary, grammar);
    function start(source) {
      if (source.length > Feilong.limits.source) reject(3, 1, 1);
      const prose = FeilongProse.read(source, vocabulary);
      const text = prose?.text ?? source;
      const machine = kernel.create(CAPACITY), m = machine.memory;
      const applications = machine.optimization = new FeilongOptimizations.Session(text,vocabulary,prose?.point);
      const terms = FeilongWords.profile(text,vocabulary);
      const lexicon = terms.custom.size ? constants(vocabulary,grammar,terms.custom) : tables;
      for (const [at, data] of lexicon) m.set(data, at);
      for (let i = 0; i < text.length; i++) m[i] = text.charCodeAt(i);
      for (const offset of terms.headers.values()) m[offset] = 35;
      m[65536] = text.length;
      return {
        pump: () => machine.run("初始化", Feilong.limits.steps),
        finish(emit = false) {
          const [count, error, line, column, tokenEnd, encodedEnd, folds, rawEnd] = machine.exportWords(65537, 65545);
          if (error) {
            const site = prose ? prose.point(line, column) : {line, column};
            reject(error, site.line, site.column);
          }
          const tokens = machine.exportWords(TOKENS, tokenEnd, "词法扫描");
          machine.verifyWords(NODES, rawEnd, "表达式解析");
          const nodes = machine.exportWords(ENCODED, encodedEnd, "后端编码");
          const rows = machine.exportWords(ROWS, ROWS + count * ROW_WIDTH);
          for (let i = 0; i < count; i++) machine.verifyWords(ROWS + i * ROW_WIDTH, ROWS + i * ROW_WIDTH + 1, "语句解析");
          // 每行消费这三个独立阶段的归属凭据。零值代表有效的局部结论，也必须由相应部门写过。
          for (const [base, owner, slot] of [[875000,"语义核验",37],[880000,"代码优化",38],[885000,"标签链接",39]]) {
            const submitted = machine.exportWords(base, base + count, owner);
            for (let i = 0; i < count; i++) {
              if (submitted[i] !== rows[i * ROW_WIDTH + slot]) throw new Error(owner + "交付的行记录与后端不符。");
            }
          }
          applications.checkOutput(nodes,rows);
          const program = readProgram(source, tokens, nodes, rows, vocabulary, false, true, [], prose);
          const result = {program, steps:machine.totalSteps, audit:machine.audit, folds, casebook:applications.book};
          if (emit) {
            result.artifact = {format:"FLBC/2", source, tokens:Array.from(tokens), nodes:Array.from(nodes), rows:Array.from(rows)};
            if (prose) result.artifact.proseFingerprint = program.fingerprint;
            if (applications.fileRulings.length) result.artifact.nonzeroRulings=applications.fileRulings;
          }
          return result;
        }
      };
    }
    function compile(source, emit = false) {
      const job = start(source);
      let done;
      do {
        done = job.pump();
      } while (!done);
      return job.finish(emit);
    }
    async function compileAsync(source, emit = false) {
      const job = start(source);
      let nextYield = performance.now() + 8;
      while (!job.pump()) {
        if (performance.now() >= nextYield) {
          await new Promise(resolve => setTimeout(resolve, 0));
          nextYield = performance.now() + 8;
        }
      }
      return job.finish(emit);
    }
    return {compile, compileAsync};
  }
  globalThis.FeilongSelf = {create, readProgram};
})();
