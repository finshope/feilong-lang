/* 肥龙语优化裁定端口。客体提出带位置的后缀候选，规则核验器只认识下列有限产生式。 */
(() => {
  "use strict";
  const OPT = "代码优化", BACK = "后端编码", PARSER = "表达式解析", LEX = "词法扫描";
  const ROWS = 1000000, RAW = 600000, CANDIDATE = 1500000, PACKETS = 1100000;
  const SAME_ONE = -5, IMMEDIATE = -4;
  const identical = (a,b) => a.length === b.length && a.every((v,i) => v === b[i]);

  /** 所有签名验证在实际交付处中断，并给出第一项失效的依据。 */
  function stale(reason) {
    throw Object.assign(new Error("旧裁定失效，须重新举证：" + reason), {code:"StaleRulingError"});
  }

  /** 执行提交的后缀片段。夹具输入、宿主调用次序与真实十一项读签收都在这次运行中采集。 */
  function replay(words, token, input) {
    const stack = [], events = [];
    let gates = 0, checks = 0, hostCalls = 0, flow;
    const read = (space,key,value) => {
      flow ??= new FeilongEdges.DataBook(731,1);
      if (flow.active === flow.host) flow.begin("反例夹具");
      const result = flow.read(flow[space],key,value,0);
      gates=flow.ledger.dryRuns;
      checks=flow.ledger.checks;
      events.push(space+"."+key);
      return result;
    };
    function outcome(value,error,site) {
      return {value,error,site,events,stateWrites:0,hostCalls,gateReads:gates,gateChecks:checks};
    }
    const bound = 1n << 256n;
    for (let i=0;i<words.length;i+=3) {
      const op=words[i], site=words[i+1], arg=words[i+2];
      let value;
      if (op===1) value=read("registers",token(site),input);
      else if (op===2) value=BigInt(token(site));
      else if (op===IMMEDIATE) value=BigInt(arg);
      else if (op===22) { hostCalls++; value=read("inputs",token(arg),input); }
      else if (op===64 || op===65) value=read("documents",token(arg),0n);
      else if (op<0 && op!==SAME_ONE || op===23) {
        const a=stack.pop();
        if (a===undefined) return outcome(undefined,"无效后缀",site);
        if (op===-1) {
          if (a<0n) return outcome(undefined,"AddressAuditError",site);
          value=read("memory",a,0n);
        } else if (op===-2) value=-a;
        else if (op===-3) value=BigInt(a===0n);
        else if (op===23) {
          if (a<1n || a>BigInt(Number.MAX_SAFE_INTEGER)) return outcome(undefined,"PortAuditError",site);
          hostCalls++; value=read("inputs","灰度",0n);
        } else return outcome(undefined,"未知指令",site);
      } else {
        const b=stack.pop(), a=stack.pop();
        if (a===undefined || b===undefined) return outcome(undefined,"无效后缀",site);
        if (op===SAME_ONE) value=BigInt(a===b);
        else if (op===105) value=a+b;
        else if (op===106) value=a-b;
        else if (op===107) value=a*b;
        else if (op===108 || op===109) {
          if (b===0n) return outcome(undefined,"ArithmeticAuditError",site);
          value=op===108 ? a/b : a%b;
        } else if (op===99 || op===25) value=BigInt(a===b);
        else if (op===100 || op===24) value=BigInt(a!==b);
        else if (op===101) value=BigInt(a<b);
        else if (op===102) value=BigInt(a<=b);
        else if (op===103) value=BigInt(a>b);
        else if (op===104) value=BigInt(a>=b);
        else if (op===97) value=BigInt(a!==0n || b!==0n);
        else if (op===98) value=BigInt(a!==0n && b!==0n);
        else return outcome(undefined,"未知指令",site);
      }
      if (value>=bound || value<=-bound) return outcome(undefined,"QuotaError",site);
      stack.push(value);
    }
    return stack.length===1 ? outcome(String(stack[0])) : outcome(undefined,"无效后缀");
  }

  /** 比较在同一确定性夹具实际观察到的轨迹；返回首次不一致的观察点。 */
  function compare(raw,candidate,token,input,register,applicable=true) {
    const left=replay(raw,token,input), right=replay(candidate,token,input);
    let firstDifference="";
    for (let i=0;i<Math.max(left.events.length,right.events.length);i++) {
      if (left.events[i]!==right.events[i]) { firstDifference="求值顺序["+i+"]"; break; }
    }
    if (!firstDifference && (left.error!==right.error || left.site!==right.site)) firstDifference="异常";
    if (!firstDifference && left.value!==right.value) firstDifference="返回值";
    if (!firstDifference && (left.gateChecks!==right.gateChecks || left.hostCalls!==right.hostCalls ||
        left.stateWrites!==right.stateWrites)) firstDifference="副作用或门禁";
    return {input:register ? {[register]:String(input)} : {默认输入:String(input)}, left,right,firstDifference,applicable};
  }

  /** 单个受签发区域的值及逐字写入版本。每次读取均经内核当前部门的账本。 */
  function region(read,start,end,owner,lower,upper) {
    if (start < lower || end <= start || end > upper || (end - start) % 3 ||
        (start-lower)%3 || end - start > Feilong.limits.tokens*3) stale("表达式范围");
    const values = [], revisions = [];
    for (let p=start;p<end;p++) values.push(read(p,owner,revisions));
    return {start,values,revisions};
  }

  /** 以原始词形和有界算术独立重建规范候选。未经规则覆盖的节点按原顺序完整保留。 */
  function prove(raw, candidates, token, guard) {
    const expected = [], cases = [];
    let division = "";
    for (let i=0;i<raw.length;i+=3) {
      const op = raw[i], site = raw[i+1], arg = raw[i+2];
      if (op === 2) {
        const digits = token(site);
        if (/^\d{1,4}$/.test(digits)) {
          const value = Number(digits);
          expected.push(IMMEDIATE,site,value);
          cases.push({rule:"内联小整数",input:digits,left:String(BigInt(digits)),right:String(value)});
          continue;
        }
      }
      const n = expected.length;
      if (op >= 105 && op <= 107 && n >= 6 && expected[n-6] === IMMEDIATE && expected[n-3] === IMMEDIATE) {
        const a = expected[n-4], b = expected[n-1];
        if (Math.abs(a) <= 32767 && Math.abs(b) <= 32767) {
          let computed = a*b;
          if (op===105) computed=a+b;
          if (op===106) computed=a-b;
          cases.push({rule:"有界常量折叠", value:Number(computed)});
          expected.length -= 6;
          expected.push(IMMEDIATE,site,Number(computed));
          continue;
        }
      }
      if (i === 6 && raw.length === 9 && op === 108 && raw[0] === 1 && raw[3] === 1 &&
          token(raw[1]) === token(raw[4])) {
        division = token(raw[1]);
        // 两次变量读取保留在候选中，带来源的变量也执行原有的新鲜度检查。
        expected.push(SAME_ONE,site,arg);
        continue;
      }
      expected.push(op,site,arg);
    }
    const known = identical(expected,candidates);
    const fixtures = division
      ? [compare(raw,candidates,token,0n,division,guard!==division),compare(raw,candidates,token,1n,division),
          compare(raw,candidates,token,-1n,division)]
      : [compare(raw,candidates,token,0n,"")];
    return {known, division, cases, fixtures, firstBad:fixtures.find(test=>test.applicable && test.firstDifference)};
  }

  /** 一次编译的申请、裁定与签收。接收器按表达式位置寻址，编号无法跨会话复用。 */
  class Session {
    constructor(source,vocabulary,point) {
      this.source = source;
      this.vocabulary = vocabulary;
      this.point = point;
      this.book = new FeilongCases.Book();
      this.applications = new Map();
      this.rejected = new Map();
      this.fileRulings = [];
    }

    /** 所有参与签发的事实从带来源的格中提取；版本按次保留，包括等值重写。 */
    inspect(index,read,backend) {
      const row = ROWS + Math.floor(index/4)*40;
      const field = row+5+(index%4)*2;
      const packet = PACKETS+index*5;
      const directory = [], addresses = [];
      for (let i=0;i<4;i++) addresses.push(read(packet+i,OPT,directory));
      const [r0,r1,c0,c1] = addresses;
      const fieldOwner = backend ? OPT : "语句解析";
      if (read(field,fieldOwner) !== (backend ? c0 : r0) || read(field+1,fieldOwner) !== (backend ? c1 : r1))
        stale("行操作数目录");
      const raw = region(read,r0,r1,PARSER,RAW,800000);
      const candidate = region(read,c0,c1,OPT,CANDIDATE,1700000);
      const lexical = [], names = new Map();
      const token = ptr => {
        if (names.has(ptr)) return names.get(ptr);
        const start = read(ptr+1,LEX,lexical), length = read(ptr+2,LEX,lexical);
        const name = this.source.slice(start,start+length);
        names.set(ptr,name);
        return name;
      };
      for (let i=0;i<raw.values.length;i+=3) {
        token(raw.values[i+1]);
        if ([22,64,65].includes(raw.values[i])) token(raw.values[i+2]);
      }
      const conditions = [];
      const line = read(row+1,"语句解析",conditions);
      const head = read(read(row,"语句解析",conditions),LEX,conditions);
      let guard = "";
      let guardRaw;
      // 未带标签的相邻行只有前行的顺序后继可以进入。谓词相等由实际词形核验。
      if (raw.values.length === 9 && raw.values[6] === 108 && index%4 === 0 && row > ROWS &&
          [11,18].includes(head)) {
        const prev = row-40;
        if (read(read(prev,"语句解析",conditions),LEX,conditions) === this.vocabulary["审计"]) {
          const prevPacket = packet-20;
          const start = read(prevPacket,OPT,conditions), end = read(prevPacket+1,OPT,conditions);
          const expr = region(read,start,end,PARSER,RAW,800000);
          conditions.push(...expr.revisions);
          const words = expr.values;
          if (words.length === 9 && words[0] === 1 && words[3] === 2 &&
              (words[6] === 100 || words[6] === 24) && /^0+$/.test(token(words[4]))) {
            guard=token(words[1]);
            guardRaw=words;
          }
        }
      }
      return {raw,candidate,token,guard,guardRaw,line, binding:{
        issuer:OPT, receiver:BACK, baseline:[index,r0,r1,...raw.revisions,...lexical],
        candidate:[c0,c1,...candidate.revisions,...directory], conditions:[guard,...conditions]
      }};
    }

    /** 由两个客体域分别调用。退件依然须签收同一份基线与候选，然后只准输出原件。 */
    receive(index,backend,read,lastTransfer) {
      const data = this.inspect(index,read,backend);
      const {raw,candidate,binding} = data;
      if (backend) {
        const old = this.applications.get(index);
        if (!old || old.accepted || read(PACKETS+index*5+4,OPT) !== old.id) stale("裁定编号");
        for (const key of ["baseline","candidate","conditions"])
          if (!identical(old.binding[key],binding[key])) stale(key);
        if (old.id && this.book.lookup(old.id)) this.book.attachReceipt(old.id,lastTransfer);
        if (old.id && old.release) {
          this.book.verify(old.id,binding);
          if (old.division) {
            this.fileRulings.push({index,id:old.id,issuer:OPT,receiver:BACK,line:data.line,variable:old.division,
              baseline:raw.values, candidate:candidate.values, condition:data.guardRaw});
          }
          this.book.retire(old.id);
        }
        old.accepted = true;
        return Number(old.release);
      }
      if (this.applications.has(index)) stale("重复申请");
      const app = {id:0,binding,release:true,accepted:false,words:raw.values};
      this.applications.set(index,app);
      if (identical(raw.values,candidate.values)) return 0;
      const proof = prove(raw.values,candidate.values,data.token,data.guard);
      app.release = proof.known && !proof.firstBad;
      const name = proof.division;
      const fold = proof.cases.some(item => item.rule === "有界常量折叠");
      const code = !proof.known ? "opt.unknown" : proof.firstBad ? "opt.zero" : name ? "opt.nonzero" : fold ? "opt.fold" : "opt.literal";
      // 签发文件按编译源记录行序；面向作者的案卷沿用原文行号。
      const line = this.point ? this.point(data.line, 1).line : data.line;
      const scope = "第"+line+"行，第"+(index%4+1)+"操作数";
      let blocked = proof.known ? "" : "候选超出受限证明规则，请补交结构化证明。";
      if (proof.firstBad) blocked = "第"+line+"行，夹具在"+proof.firstBad.firstDifference+"处分叉。";
      if (code==="opt.zero") blocked = "基线在 "+name+" = 0 时触发除零，候选返回 1。『恒为一』的放量申请已退回。";
      const id = this.book.record({kind:"optimization",subject:name ? name+" / "+name+" → 1" : fold ? "有界常量折叠" : "小整数字面量",
        issuer:OPT, receiver:BACK, status:proof.firstBad ? "已证伪" : app.release ? "已证实" : "待补证", scope,
        evidence:["已签收后缀", "受限整数类型", "可执行夹具"], action:"编码候选指令", write:"本行后缀",
        until:"当前 IR 版本", overturn:"原式、候选、约束版本或任一可观察行为发生变化时重审",
        blocker:blocked, path:app.release ? "放量" : "保留基线", parent:name ? this.rejected.get(name) : undefined,
        detail:{code,line,rule:name ? "保留两次读取的常一" : fold ? "有界常量折叠" : "十进制字面量",
          baseline:raw.values,candidate:candidate.values,conditions:data.guard ? [data.guard+" != 0"] : [],
          observations:["值","异常","求值顺序","状态写入","宿主调用","门禁读取"],
          samples:proof.firstBad ? "样例分叉" : "样例一致", fixture:proof.firstBad ?? proof.fixtures.find(test=>test.applicable),
          fixtures:proof.fixtures, mechanical:proof.known && !proof.firstBad}});
      app.id = id;
      if (name && !app.release) this.rejected.set(name,id);
      if (app.release) { this.book.issue(id,binding); app.words=candidate.values; app.division=name; }
      return id;
    }

    /** 归档验收把实际编码流逐字与曾在后端核准的选择比对。 */
    checkOutput(nodes,rows) {
      let physical=0, virtual=RAW, operands=0;
      for (let at=0;at<rows.length;at+=40) {
        for (let slot=0;slot<4;slot++) {
          const start=rows[at+5+2*slot], end=rows[at+6+2*slot];
          if (!start) continue;
          const app=this.applications.get(at/40*4+slot);
          if (!app?.accepted || start!==virtual || end-start!==app.words.length) stale("后端编码的操作数");
          for (let i=0;i<app.words.length;i+=3) {
            const op=app.words[i];
            if (nodes[physical++]!==op || nodes[physical++]!==app.words[i+1]) stale("实际编码");
            if (op===SAME_ONE && nodes[physical++]!==app.id) stale("随指令编码的裁定号");
            if ((op===IMMEDIATE || op===22 || op===64 || op===65) && nodes[physical++]!==app.words[i+2]) stale("实际编码值");
          }
          virtual=end; operands++;
        }
      }
      if (physical!==nodes.length || operands!==this.applications.size) stale("后端签收数量");
    }
  }
  globalThis.FeilongOptimizations = {Session};
})();
