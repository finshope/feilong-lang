// 肥龙语 2.0 安全心跳验收，使用独立 Node 线程装载与单 HTML 相同的解释器与 Worker 启动代码。
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const {readFileSync} = require("node:fs");
const path = require("node:path");
const {once} = require("node:events");
const {Worker} = require("node:worker_threads");
require("../language/engine.js");

const singlePage = readFileSync(path.join(__dirname, "../build/index.html"), "utf8");
const workerBundle = singlePage.match(/<script id="vm-source" type="text\/plain">([\s\S]*?)<\/script>/)[1];
const closeFrame = "证据链统一归档";
const source = [
  "门禁 初始化", "记录指纹 score 而是 37", "记录指纹 length 而是 1", "存证 [0] 而是 18", closeFrame,
  "门禁 心跳", "记录指纹 score 而是 探针(key)", closeFrame
].join("\n");

// 仅测试适配器提供本地时钟跳变，用于确定性覆盖“消息先于超时器送达”。
// 不使用该参数时，看门狗、租期、消息队列与独立线程时钟均为实际运行。
function isolatedWorker(t, clockFixture = false) {
  const bridge = [
    'const {parentPort} = require("node:worker_threads");',
    "globalThis.self = globalThis;",
    "globalThis.postMessage = data => parentPort.postMessage(data);",
    "let offset = 0;"
  ];
  if (clockFixture) {
    bridge.push(
      "const wall = globalThis.performance;",
      "Object.defineProperty(globalThis,'performance',{value:{now:() => wall.now()+offset}});"
    );
  }
  bridge.push(
    "(function(module){" + workerBundle + "})(undefined);",
    "parentPort.on('message', ({request, jump}) => {offset += jump; self.onmessage({data:request});});"
  );
  const worker = new Worker(bridge.join("\n"), {eval: true, stderr: true});
  t.after(() => worker.terminate());
  return worker;
}

// 同一线程同一轮先订阅再发包，jump 按毫秒推进夹具时钟，产品收不到该字段。
async function request(worker, data, jump = 0) {
  const reply = once(worker, "message");
  worker.postMessage({request: data, jump});
  const [message] = await reply;
  return message;
}

// 公报先于本次执行快照到达；测试采集独立的宿主交付消息并等到请求的最终答复。
async function caseRequest(worker, data, deliveries = []) {
  const reply = new Promise(resolve => {
    const receive = message => {
      if (message.type === "hostAction") {
        deliveries.push(message.event);
        return;
      }
      worker.off("message", receive);
      resolve(message);
    };
    worker.on("message", receive);
  });
  worker.postMessage({request:data, jump:0});
  return reply;
}

// 推进当前回调到提交位置，保留中间可能送达的真实公报。
async function caseFrame(worker, data, deliveries) {
  let response = await caseRequest(worker, data, deliveries);
  while (response.type === "snapshot" && response.active) {
    response = await caseRequest(worker, {type:"advance"}, deliveries);
  }
  assert.equal(response.type, "snapshot", JSON.stringify(response));
  return response;
}

test("独立 Worker 按需给出 NMI 缺证与已证实的两拍证据", async t => {
  const worker = isolatedWorker(t);
  const program = readFileSync(path.join(__dirname, "../examples/NMI逐拍举证.feilong"), "utf8");
  const first = await caseFrame(worker, {type:"load", paused:true, source:program});
  assert.equal(Object.hasOwn(first, "caseRevision"), false);
  const index = await request(worker, {type:"caseIndex", kind:"nmi"});
  assert.equal(index.type, "caseReply");
  assert.ok(index.rows.length);
  assert.ok(index.rows.every(row => !Object.hasOwn(row,"detail") && !Object.hasOwn(row,"explanation")));
  const blocked = index.rows.find(row => row.blocked);
  assert.ok(blocked);
  const detail = await request(worker,{type:"caseDetail",kind:"nmi",id:blocked.id});
  assert.match(detail.record.explanation, /上一拍.*低/);
  let committed = first;
  for (let i = 0; i < 3; i++) committed = await caseFrame(worker,{type:"advance",caseKind:"nmi"});
  assert.equal(Object.fromEntries(committed.ports).latched,1);
  const updated = await request(worker,{type:"caseIndex",kind:"nmi"});
  assert.ok(updated.revision > index.revision);
  assert.ok(updated.rows.some(row => row.status === "已证实"));
});

test("事务回滚时真正发送宿主消息，封存现场只开放事务的公开回执", async t => {
  const worker = isolatedWorker(t);
  const program = readFileSync(path.join(__dirname, "../examples/公报回滚.feilong"), "utf8");
  const deliveries = [];
  await caseFrame(worker, {type:"load", paused:true, source:program}, deliveries);
  const scene = await caseFrame(worker, {type:"advance"}, deliveries);
  assert.ok(deliveries.some(row => row.phase === "交付"));
  assert.ok(scene.redacted);
  assert.equal((await request(worker,{type:"caseIndex",kind:"nmi"})).sealed, true);
  const index = await request(worker,{type:"caseIndex",kind:"transaction"});
  assert.ok(index.rows.length);
  const response = await request(worker,{type:"caseDetail",kind:"transaction",id:index.rows[0].id});
  const archive = response.record.detail;
  for (const key of ["restored","delivered","compensated","refused"]) assert.ok(Array.isArray(archive[key]),key);
  assert.ok(archive.delivered.length && archive.restored.length && archive.refused.length);
});

// 校验合规中断没有 PC、栈、临时变量或原始异常。
function isInterruption(notice, reason) {
  assert.equal(notice.type, "interrupt");
  assert.equal(notice.code, "SecurityComplianceInterrupt");
  assert.equal(notice.mode, "Frozen");
  assert.equal(notice.reason, reason);
  for (const key of ["message", "line", "column", "pc", "scene", "stack"]) {
    assert.equal(Object.hasOwn(notice, key), false);
  }
}

test("独立线程交接九份全文才走一格，第七份漏写本拍时拒绝整个案卷", async t => {
  const file = path.join(__dirname, "../examples", "九次转述只走一格.feilong");
  const guest = readFileSync(file, "utf8").replaceAll("\r\n", "\n");
  const worker = isolatedWorker(t);
  let scene = await request(worker, {type: "load", source: guest, paused: true});
  while (scene.active) scene = await request(worker, {type: "advance"});
  assert.equal(scene.type, "snapshot");
  assert.equal(Object.fromEntries(scene.ports)["已移动格数"], 1);
  assert.equal(scene.audit.permit.totalCopies, 9);
  assert.equal(scene.audit.permit.frame, scene.frame);
  assert.equal(scene.frame, 0);
  assert.equal(scene.audit.permit.status, "已用印");

  const original = "接下来是「第七经手处」。\n本拍照录";
  const missing = guest.replace(original, original.replace("本拍照录","照录"));
  assert.notEqual(missing, guest);
  const refusal = await request(isolatedWorker(t), {type: "load", source: missing, paused: true});
  assert.equal(refusal.type, "fault");
  assert.equal(refusal.code, "VerbatimObjectionError");
  assert.equal(refusal.scene, null);
});

test("独立 Worker 实际无消息，live 与 paused 模式均自行冻结；旧实例无法重新登记", {timeout: 3000}, async t => {
  for (const paused of [false, true]) {
    const worker = isolatedWorker(t);
    assert.equal((await request(worker, {type: "load", source, paused})).type, "snapshot");
    const [notice] = await once(worker, "message");
    isInterruption(notice, "heartbeat");
    for (const late of [{type: "heartbeat", seq: 4}, {type: "resume"}, {type: "load", source}]) {
      assert.equal((await request(worker, late)).mode, "Frozen");
    }
  }
  const next = isolatedWorker(t);
  const initial = await request(next, {type: "load", source, paused: true, breakAtEntry: true});
  assert.equal(initial.frame, 0);
  assert.equal(initial.steps, 0);
});

test("连续安全心跳同一序号只采样一次，调试单步只执行一条且心跳续约与客体帧解耦", async t => {
  const worker = isolatedWorker(t, true);
  const initial = await request(worker, {type: "load", source, paused: true, breakAtEntry: true});
  assert.equal(initial.display, null);
  const step = await request(worker, {type: "advance", single: true});
  assert.equal(step.steps, 1);
  assert.equal(step.line, 3);
  assert.equal(step.display, null);
  assert.deepEqual(step.stack, []);
  const ack = await request(worker, {type: "heartbeat", seq: 1, inputs: {key: 999}}, 90);
  assert.equal(ack.type, "ack");
  const committed = await request(worker, {type: "advance"});
  assert.equal(committed.frame, 0);
  assert.equal(committed.steps, 4);
  assert.deepEqual(committed.display.body, [18]);
  assert.equal(committed.display.score, 37);
  assert.equal((await request(worker, {type: "resume"})).mode, "live");
  const next = await request(worker, {type: "heartbeat", seq: 2, inputs: {key: 8}}, 110);
  assert.equal(next.frame, 1);
  assert.equal(next.display.score, 8);
  const renewal = await request(worker, {type: "heartbeat", seq: 3, renewOnly:true}, 130);
  assert.equal(renewal.type, "renewed");
  const nextFrame = await request(worker, {type: "heartbeat", seq: 4, inputs: {key: 9}}, 130);
  assert.equal(nextFrame.frame, 2);
  assert.equal(nextFrame.display.score, 9);
  const again = await request(worker, {type: "heartbeat", seq: 4, inputs: {key: 0}}, 130);
  assert.equal(again.type, "ignored");
  // 对已过期心跳先做工单再续租，会使下面这次消息非法复活 Worker。
  isInterruption(await request(worker, {type: "heartbeat", seq: 5, renewOnly:true}, 125), "heartbeat");
});

test("暂停、恢复和手动执行不延长租期，到期时迟到的首次心跳也会被拒绝", async t => {
  const worker = isolatedWorker(t, true);
  await request(worker, {type: "load", source});
  await request(worker, {type: "pause"}, 80);
  await request(worker, {type: "advance", single: true}, 50);
  await request(worker, {type: "resume"}, 50);
  isInterruption(await request(worker, {type: "heartbeat", seq: 1}, 70), "heartbeat");
});

test("紧凑心跳跳过相同显存与隐藏寄存器，独立打开调试页立即签收", async t => {
  const worker = isolatedWorker(t);
  const initial = await request(worker, {type:"load", source});
  assert.deepEqual(initial.display.body, [18]);
  const first = await request(worker, {type:"heartbeat", seq:1, inputs:{key:8}, compact:true});
  assert.equal(first.display.score, 8);
  assert.ok(!Object.hasOwn(first, "registers"));
  const details = await request(worker, {type:"inspectRegisters"});
  assert.equal(details.type, "registers");
  assert.equal(Object.fromEntries(details.ports).score, 8);
  const same = await request(worker, {type:"heartbeat", seq:2, inputs:{key:8}, compact:true, showRegisters:true});
  assert.equal(same.frame, first.frame + 1);
  assert.equal(same.display, null);
  assert.deepEqual(same.ports, details.ports);
});

test("全围栏单步可观察十一道通过门禁、指纹、叠甲计量和真实返回地址", async t => {
  const worker = isolatedWorker(t);
  const fixture = [
    "门禁 初始化", "不是 票数 而是 票数 + 1 但不能据此定案 且不代表 授信 且不必然导致 定论",
    "审计围栏", "核验", "探针", "检查", "审计", "评估", "冻结", "快照", "哈希", "夹具", "门禁", "回滚",
    "进行 dry-run 以检验一致性", "先灰度再放量 复验", closeFrame,
    "门禁 心跳", closeFrame, "门禁 复验", "复核完毕"
  ].join("\n");
  await request(worker, {type: "load", source: fixture, paused: true, breakAtEntry: true});
  const stages = new Set();
  let scene;
  for (let step = 0; step < 20; step++) {
    scene = await request(worker, {type: "advance", single: true});
    assert.equal(scene.type, "snapshot");
    if (scene.audit.stage) stages.add(scene.audit.stage);
    if (scene.stack.length) break;
  }
  assert.equal(stages.size, 12);
  assert.equal(scene.audit.passed, 11);
  assert.equal(scene.audit.checked, 11);
  assert.equal(scene.audit.layers, 2);
  assert.match(scene.audit.hash, /^[0-9a-f]{8}$/);
  assert.equal(scene.stack.length, 1);
  const [returnPc] = scene.stack;
  scene = await request(worker, {type: "advance", single: true});
  assert.equal(scene.pc, returnPc);
  assert.deepEqual(scene.stack, []);
});

test("跨时间片自跳在 16384 条截停；中断后单步与新心跳都无法再推进", {timeout: 3000}, async t => {
  const worker = isolatedWorker(t);
  const endless = ["门禁 初始化", closeFrame, "门禁 心跳", "证据链转交 心跳"].join("\n");
  await request(worker, {type: "load", source: endless, paused: true});
  let message = await request(worker, {type: "advance", single: true});
  assert.equal(message.steps, 1);
  let seq = 0;
  do {
    seq++;
    await request(worker, {type: "heartbeat", seq});
    message = await request(worker, {type: "advance"});
    if (message.type === "snapshot") {
      assert.ok(message.active);
      assert.equal(message.frame, 1);
    }
  } while (message.type === "snapshot");
  isInterruption(message, "budget");
  assert.equal(message.steps, 16384);
  assert.equal(message.work, 16384);
  assert.equal((await request(worker, {type: "advance"})).type, "ignored");
});

test("编译错误有位置，捕获的运行错误仅返回统一声明与已归档画面", async t => {
  const bad = isolatedWorker(t);
  const syntax = await request(bad, {type: "load", source: "门禁 初始化\n@\n门禁 心跳\n" + closeFrame});
  assert.equal(syntax.type, "fault");
  assert.equal(syntax.line, 2);
  const worker = isolatedWorker(t);
  const incident = [
    "门禁 初始化", "记录指纹 state 而是 3", "备份与恢复演练",
    "记录指纹 临时私有 而是 920301", "记录指纹 错误现场 而是 7 / 0",
    "发现异常立即回滚并统一归档", closeFrame, "门禁 心跳", closeFrame
  ].join("\n");
  await request(worker, {type: "load", source: incident, paused: true, breakAtEntry: true});
  let scene;
  let hiddenSteps = 0;
  do {
    scene = await request(worker, {type: "advance", single: true});
    assert.equal(scene.type, "snapshot");
    if (scene.redacted) {
      hiddenSteps++;
      assert.equal(scene.line, 0);
      assert.equal(scene.pc, null);
      assert.deepEqual(scene.registers, []);
      assert.deepEqual(scene.ports, []);
      assert.deepEqual(scene.stack, []);
      assert.doesNotMatch(JSON.stringify(scene), /ArithmeticAuditError|临时私有|920301|错误现场|除数/);
    }
  } while (scene.active);
  assert.ok(hiddenSteps >= 2);
  assert.ok(scene.redacted);
  const inspection = await request(worker, {type:"inspectRegisters"});
  assert.equal(inspection.redacted, true);
  assert.deepEqual(inspection.registers, []);
  assert.deepEqual(inspection.ports, []);
  assert.equal(scene.display.state, 3);
  assert.equal(scene.audit.rollbacks, 1);
  assert.equal(scene.audit.disclaimer, Feilong.disclaimer);
  assert.ok([...scene.audit.disclaimer].length >= 100);
  const next = await request(worker, {type: "advance"});
  assert.equal(next.frame, 1);
  assert.equal(next.redacted, false);
});
