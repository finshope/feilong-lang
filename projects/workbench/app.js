// 肥龙语街机的页面入口，负责宿主节拍、输入采样、工作线程生命周期与调试视图。
(() => {
  "use strict";
  const HEARTBEAT_MS = 120;
  const SOURCE_LIMIT = document.getElementById("source").maxLength;
  const FILE_BYTES = SOURCE_LIMIT * 4;
  const BEST_KEY = "feilong.snake.v1.best";
  const WORKER_SOURCE = document.getElementById("vm-source").textContent;
  const FEILONG_SNAKE = JSON.parse(document.getElementById("guest-source").textContent);
  const examples = JSON.parse(document.getElementById("examples-source").textContent);
  const states = ["待启动", "运行中", "已暂停", "已结束", "已通关"];
  const playLabels = ["开始游戏", "暂停游戏", "继续游戏", "再来一局", "再来一局"];
  const headings = ["—", "上", "右", "下", "左"];
  const keys = new Map(Object.entries({
    arrowup: 1, w: 1, arrowright: 2, d: 2, arrowdown: 3, s: 3, arrowleft: 4, a: 4
  }));
  const el = Object.fromEntries(Array.from(document.querySelectorAll("[id]"), node => [node.id, node]));
  let worker;
  let workerUrl;
  let animation;
  let pulseTimer;
  let sequence = 0;
  let pulsePending = false;
  let cutPulse = false;
  let pending = false;
  let frozen = false;
  let finishingFrame = false;
  let dirty = false;
  let faulted = false;
  let best = 0;
  let storage;
  let compiledText = "";
  let lines = [];
  let scene;
  let initializationReceipt = null; // 当前 Worker 最近投递的可见初始化回执。
  let board;
  let followedLine = -1;
  let manualQueued;
  let signingIncident = false;
  let importVersion = 0;
  let previousDraft;        // 单次换词之前的原文和选区；用户另行编辑后立即失效。
  const directions = [];
  const commands = [];
  const monitor = new AuditMonitor(el, () => {
    directions.length = 0;
    commands.splice(0, commands.length, 3);
    signingIncident = true;
    if (frozen) manual(false);
  }, () => deploy(el.source.value, el["source-path"].textContent, false), write);
  const casePanel = new CaseInspector(el, request => {
    if (worker && (scene || faulted)) worker.postMessage(request);
  });

  // 所有控件共用这一消息区。浏览器 I/O 由页面入口统一报告原始异常。
  function message(text) {
    el.diagnostic.textContent = text;
  }

  // 高分为浏览器本地设置，受限文件环境可在本次打开期间继续保存于内存。
  function browserIO(operation, action) {
    try {
      return action();
    } catch (error) {
      console.error(`[肥龙语/页面入口/${operation}]`, error);
      message(`${operation}失败 · ${error.message}`);
    }
  }

  // 更新变化的文本，避免实时围观期间反复替换相同节点。
  function write(node, value) {
    const text = String(value);
    if (node.textContent !== text) node.textContent = text;
  }

  // 面板按钮可含独立图标，局部替换标签保留键盘焦点。
  function label(button, value) {
    write(button.querySelector("[data-label]") || button, value);
  }

  // 共享存档接受较新的纪录。得分计算与纪录授予仍由客体完成。
  function readRecord() {
    const saved = Number(storage.getItem(BEST_KEY));
    return Number.isSafeInteger(saved) && saved > 0 ? saved : 0;
  }

  // 多窗口游戏写入前核对持久值，避免较早开启的一局覆盖更新的纪录。
  function persistRecord(value) {
    if (value <= best) return;
    best = value;
    if (!storage) return;
    browserIO("保存最高分", () => {
      const saved = readRecord();
      if (saved < value) storage.setItem(BEST_KEY, String(value));
      else best = saved;
    });
  }

  // 显示已经归档的客体端口；地图、增长、最高分和状态机均由客体计算。
  function paintDisplay(display) {
    const boardChanged = !board || board.food !== display.food || board.direction !== display.direction ||
      board.state !== display.state || board.body.length !== display.body.length ||
      display.body.some((cell, index) => cell !== board.body[index]);
    board = display;
    const state = states[board.state] ?? "自定义";
    if (boardChanged) scheduleDraw();
    write(el.score, board.score);
    write(el.best, board.best);
    write(el.state, state);
    write(el.length, board.body.length);
    write(el.food, board.food < 0 ? "—" : `${board.food % 20}, ${Math.floor(board.food / 20)}`);
    write(el.direction, headings[board.direction] || "—");
    label(el.play, playLabels[board.state] ?? "发送启动指令");
    const notices = ["准备就绪 · 按空格开始", "", "游戏暂停 · 按空格继续",
      "事故卷宗待签收", `全盘通过 · 得分 ${board.score} · 按空格再来一局`];
    const notice = notices[board.state] || "";
    write(el.overlay, notice);
    if (el.overlay.hidden !== !notice) el.overlay.hidden = !notice;
    if (compiledText === FEILONG_SNAKE) persistRecord(board.best);
  }

  // 编译位置与编辑器中的行只在草稿匹配已部署程序时对应。
  function showLine(line, follow, column = 0) {
    write(el.line, line && column ? `L${line}:${column}` : line || "—");
    write(el["active-line"], line ? (lines[line - 1] || "").trim() : "等待入口");
    const visible = dirty ? 0 : line;
    if (visible !== followedLine || follow) {
      FeilongUI.refreshSource(visible, follow);
      followedLine = visible;
    }
  }

  // 寄存器页读取当前回执；事务一旦开始封存即清除先前展示的数据。
  function showRegisters(snapshot) {
    if (snapshot.redacted) {
      write(el.vars, "事务现场已封存");
      return;
    }
    if (!snapshot.registers) return;
    const vars = snapshot.registers.map(([name, value]) => `${name.padEnd(8, " ")} ${value}`);
    const ports = snapshot.ports.map(([name, value]) => `${name.padEnd(8, " ")} ${value}`);
    write(el.vars, [`入口  ${snapshot.entry}    非零内存格  ${snapshot.cells}`, "", ...vars, "", "── 输出指纹 ──", ...ports].join("\n"));
  }

  // 工作线程只返回有界的寄存器、指令位置与已提交的显存视图。
  function inspect(snapshot, follow) {
    scene = snapshot;
    write(el.steps, snapshot.steps ?? "封存");
    write(el.frame, snapshot.frame);
    write(el.pc, snapshot.pc ?? "封存");
    showLine(snapshot.line, follow, snapshot.column);
    if (snapshot.initializationReceipt !== undefined) {
      initializationReceipt = snapshot.initializationReceipt;
      showInitializationReceipt();
    }
    showRegisters(snapshot);
    monitor.observe(snapshot);
    casePanel.observe(snapshot);
    if (snapshot.display) paintDisplay(snapshot.display);
    if (signingIncident && snapshot.display && snapshot.display.state !== 3) {
      signingIncident = false;
      el.incident.close();
    }
  }

  // 只显示当前部署实例对当前源文版本签发的初始化回执。
  function showInitializationReceipt() {
    const receipt = !dirty && !faulted ? initializationReceipt : null;
    const group = el["reply-choices"];
    group.replaceChildren();
    group.hidden = !receipt?.choices;
    if (!receipt) {
      write(el["run-receipt"], "");
      return;
    }
    const paragraphs = [...(receipt.paragraphs ?? [])];
    if (receipt.prompt) paragraphs.push(receipt.prompt);
    if (receipt.answer) paragraphs.push(receipt.answer);
    paragraphs.push(receipt.summary);
    for (const label of receipt.choices ?? []) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = label;
      button.onclick = () => {
        for (const option of group.children) option.disabled = true;
        worker.postMessage({type:"answer", label});
      };
      group.append(button);
    }
    if (receipt.preface) paragraphs.unshift(receipt.preface);
    write(el["run-receipt"], paragraphs.join("\n\n"));
  }

  // 运行与门禁调试分别控制游戏状态和宿主时钟。
  function controls() {
    const locked = faulted || dirty || !scene;
    el.play.disabled = locked;
    el.restart.disabled = locked;
    el["export-code"].disabled = locked;
    el.freeze.disabled = locked;
    el["cut-pulse"].disabled = faulted || cutPulse || !scene;
    el.step.disabled = locked || (pending && frozen);
    el["next-frame"].disabled = el.step.disabled;
    label(el.freeze, frozen ? "恢复执行" : "冻结执行");
    if (el.freeze.getAttribute("aria-pressed") !== String(frozen)) el.freeze.setAttribute("aria-pressed", String(frozen));
  }

  // 终止旧实例并清空尚未投递的控制输入。
  function releaseWorker() {
    if (worker) worker.terminate();
    if (workerUrl) URL.revokeObjectURL(workerUrl);
    worker = null;
    workerUrl = null;
    manualQueued = undefined;
    signingIncident = false;
    commands.length = 0;
    directions.length = 0;
    pending = false;
    pulsePending = false;
  }

  // 工作线程与脚本装载失败共用这一终态，编译按钮可创建全新实例。
  function stopWithFault(text, retainArchive = false) {
    faulted = true;
    frozen = true;
    finishingFrame = false;
    if (!retainArchive) releaseWorker();
    showInitializationReceipt();
    message(text);
    controls();
  }

  // 一次客体入口只接收一份输入；续片沿用工作线程持有的原快照。
  function takeInputs() {
    const command = scene?.active ? 0 : commands.shift() || 0;
    const key = scene?.active || command ? 0 : directions.shift() || 0;
    return {key, command, best};
  }

  // 调试执行许可与安全租约相互独立。暂停、单步和按帧续片都不会替代心跳。
  function dispatchControls() {
    if (!worker || !scene || pending || pulsePending || faulted) return;
    const paused = scene.mode === "paused";
    if (paused !== frozen) {
      pending = true;
      worker.postMessage({type: frozen ? "pause" : "resume", caseKind:casePanel.isOpen() ? casePanel.kind : undefined});
      return;
    }
    if (!paused || (dirty && !signingIncident) || (manualQueued === undefined && !finishingFrame)) return;
    const single = manualQueued === true;
    manualQueued = undefined;
    pending = true;
    worker.postMessage({type: "advance", single, inputs: takeInputs(), caseKind:casePanel.isOpen() ? casePanel.kind : undefined});
    controls();
  }

  // 只有收到新画面或画布尺寸变化才申请动画帧；静止棋盘不循环重绘。
  function scheduleDraw() {
    if (animation) return;
    animation = requestAnimationFrame(() => {
      animation = 0;
      FeilongUI.renderBoard(el.board, board);
    });
  }

  // 前台静止画面也须续约。用独立定时许可避免浏览器合并绘制帧导致误中断；迟到不补发。
  function sendPulse() {
    if (!document.hidden && worker && scene && !faulted && !cutPulse) {
      const seq = ++sequence;
      if (pulsePending) {
        // 上一拍的执行回执仍在路上。本拍只续租，不重复采样按键或推进帧。
        worker.postMessage({type: "heartbeat", seq, renewOnly:true});
      } else {
        pulsePending = true;
        const inputs = scene.mode === "live" && !frozen ? takeInputs() : {key: 0, command: 0, best};
        worker.postMessage({type: "heartbeat", seq, inputs, compact:true, showRegisters:el["tab-vars"].checked,
          caseKind:casePanel.isOpen() ? casePanel.kind : undefined});
      }
    }
    pulseTimer = setTimeout(sendPulse, HEARTBEAT_MS);
  }

  // 唯一的 Worker 消息入口。异步安全中断优先于任何待确认的单步或画面快照。
  function receive(data) {
    if (data.type === "renewed") return;
    if (data.type === "answer") {
      initializationReceipt = data.receipt;
      showInitializationReceipt();
      return;
    }
    if (data.type === "caseReply") {
      casePanel.receive(data);
      return;
    }
    if (data.type === "hostAction") {
      const event = data.event;
      const related = event.compensates === null ? "" : " · 对应交付 #" + event.compensates;
      monitor.log("宿主" + event.phase + " #" + event.id + " · " + event.port + related);
      return;
    }
    if (data.type === "registers") {
      showRegisters(data);
      return;
    }
    if (data.type === "artifact") {
      const url = URL.createObjectURL(data.file);
      const link = document.createElement("a");
      link.href = url;
      link.download = el["source-path"].textContent.replace(/\.[^.]*$/, "") + ".flbc";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      return;
    }
    if (data.type === "interrupt") {
      stopWithFault("安全合规中断 · Worker 已冻结");
      if (data.reason === "budget") write(el.steps, data.steps);
      monitor.interrupt(data);
      return;
    }
    if (data.request === "heartbeat") pulsePending = false;
    else pending = false;
    if (data.type === "ack" || data.type === "ignored") {
      dispatchControls();
      return;
    }
    if (data.type === "fault") {
      if (!scene) write(el["compiler-stats"], "自举编译器 · 源码未通过核验");
      if (data.line) showLine(data.line, true, data.column);
      if (data.publicPermit) monitor.showPermit(data.publicPermit);
      monitor.log("退件 · " + data.code);
      const place = data.line ? " · L" + data.line + ":" + data.column : "";
      stopWithFault(data.code + place + "\n" + data.message, data.caseArchive);
      if (data.caseArchive && casePanel.isOpen()) casePanel.refresh();
      return;
    }
    const first = !scene;
    if (data.compilation) showCompilation(data.compilation);
    inspect(data, frozen && !dirty);
    if (!data.active && (data.request === "advance" || data.request === "load")) finishingFrame = false;
    if (first && !dirty && !data.redacted) message("门禁通过 · 独立审计线程已上线");
    controls();
    dispatchControls();
  }

  // 展开编译回执可查看四种交接的实际笔数、门禁数和各编译部门的消费记录。
  function showCompilation({ms, instructions, audit, folds, encodedWords}) {
    write(el["compiler-stats"], `肥龙语自举编译 · ${ms.toFixed(1)} ms · ${instructions} 条指令`);
    write(el["compiler-audit"], `编译回执 · ${audit.calls} 次调用 · ${audit.dataTransfers} 笔数据交接`);
    const body = el["compile-ledger-rows"];
    body.replaceChildren();
    for (const row of [["围栏调用",audit.calls,audit.gateChecks],["数据交接",audit.dataTransfers,audit.dataChecks],
      ["域内控制",audit.transfers + audit.fallthroughs,audit.localChecks],["复核返回",audit.returnTransfers,audit.returnChecks]]) {
      const tr = body.insertRow();
      for (const value of row) tr.insertCell().textContent = String(value);
    }
    write(el["compile-domain-calls"], "编译调度发起 · " + Object.entries(audit.byDomain).map(([domain, n]) => domain + " " + n).join(" · "));
    write(el["compile-ledger-notes"], `调用 dry-run ${audit.dryRuns} 次。域内已采取跳转 ${audit.transfers} 次、顺序推进 ${audit.fallthroughs} 次、dry-run ${audit.localDryRuns} 次。常量折叠 ${folds} 次，后端发射 ${encodedWords} 词。`);
  }

  // 从单页的惰性脚本文本建立新 Worker。解释器安装与客体编译只在线程内部执行。
  function deploy(source, name, keepFrozen, breakAtEntry = false) {
    releaseWorker();
    clearRewrite();
    importVersion++;
    compiledText = source;
    lines = source.split(/\r\n?|\n/);
    el.source.value = source;
    write(el["source-path"], name);
    write(el["compiler-stats"], "自举编译器正在处理源码…");
    write(el["compiler-audit"], "等待本次编译的审计回执");
    el["compile-ledger"].open = false;
    el["compile-ledger-rows"].replaceChildren();
    write(el["compile-domain-calls"], "");
    write(el["compile-ledger-notes"], "");
    dirty = false;
    frozen = keepFrozen;
    faulted = false;
    cutPulse = false;
    sequence = 0;
    finishingFrame = keepFrozen && !breakAtEntry;
    scene = null;
    initializationReceipt = null;
    showInitializationReceipt();
    followedLine = -1;
    for (const field of [el.steps, el.frame, el.pc, el.vars]) write(field, "—");
    monitor.reset();
    casePanel.reset();
    showLine(0, false);
    controls();
    message("正在核验隔离修饰符、调用围栏与入口门禁…");
    workerUrl = URL.createObjectURL(new Blob([WORKER_SOURCE], {type: "text/javascript"}));
    const instance = new Worker(workerUrl);
    worker = instance;
    instance.onerror = event => {
      if (worker !== instance) return;
      console.error("[肥龙语/工作线程入口]", event.message);
      stopWithFault("审计线程装载失败");
    };
    instance.onmessage = ({data}) => {
      if (worker === instance) receive(data);
    };
    pending = true;
    instance.postMessage({type: "load", source, paused: keepFrozen, breakAtEntry, inputs: {best, key: 0, command: 0}});
  }

  // 方向缓存仅记录最近的两次按键；反向和碰撞都在客体中裁决。
  function queueDirection(direction) {
    if (!dirty && !faulted && directions.length < 2) directions.push(direction);
  }

  // 控制输入独占采样，放弃旧方向，避免暂停或重开前的按键延迟生效。
  function queueCommand(command) {
    if (!scene || dirty || faulted) return;
    directions.length = 0;
    if (commands.length < 2) commands.push(command);
    if (frozen) message("控制指令已入队 · 推进一帧或恢复时钟后投递");
  }

  // 单步冻结时钟；按帧则自动完成同一入口剩余的全部时间片。
  function manual(single) {
    frozen = true;
    finishingFrame = !single;
    manualQueued = single;
    controls();
    dispatchControls();
  }

  // 编辑自动冻结运行，保留正在输入的文本与最近一帧现场。
  function markDraft() {
    importVersion++;
    clearRewrite();
    dirty = el.source.value !== compiledText;
    showInitializationReceipt();
    frozen = true;
    finishingFrame = false;
    manualQueued = undefined;
    directions.length = 0;
    commands.length = 0;
    FeilongUI.refreshSource(dirty ? 0 : scene?.line || 0);
    message(dirty ? "草稿待核验 · 编译后从初始化入口执行" : "源码与运行版本一致 · 时钟已冻结");
    controls();
    dispatchControls();
  }

  // 只更新编辑草稿；保留上一步的完整原文，让手工改过的案卷也能原样撤销。
  function rewriteDraft() {
    const source = el.source;
    const seed = crypto.getRandomValues(new Uint32Array(1))[0];
    const changed = FeilongWords.rewrite(source.value, seed, FeilongWords.vocabulary);
    if (changed.length > SOURCE_LIMIT) {
      message("种子 " + seed + " 换词后超过编辑器源码上限，草稿已保留。");
      return;
    }
    if (changed === source.value) {
      message("种子 " + seed + " · 本次没有需要替换的词。");
      return;
    }
    const before = {source:source.value, from:source.selectionStart, to:source.selectionEnd};
    source.setRangeText(changed, 0, source.value.length, "start");
    markDraft();
    previousDraft = before;
    el["undo-rewrite"].hidden = false;
    message("随机换词 · 种子 " + seed + " · 草稿待编译");
  }

  function clearRewrite() {
    previousDraft = null;
    el["undo-rewrite"].hidden = true;
  }

  function undoRewrite() {
    const before = previousDraft;
    el.source.setRangeText(before.source, 0, el.source.value.length, "start");
    el.source.setSelectionRange(before.from, before.to);
    markDraft();
    message("已还原换词前的草稿");
  }

  // 载入的文件始终作为编辑草稿，编译按钮负责实际切换程序。
  async function importFile(file) {
    if (!file) return;
    if (file.size > FILE_BYTES) {
      message(`文件超过 ${FILE_BYTES} 字节的载入上限`);
      return;
    }
    const version = ++importVersion;
    const source = await file.text();
    if (version !== importVersion) return;
    if (source.length > SOURCE_LIMIT) {
      message(`源码超过 ${SOURCE_LIMIT} 个 UTF-16 单元`);
      return;
    }
    el.source.value = source;
    write(el["source-path"], file.name);
    markDraft();
  }

  // 游戏区键盘保留原生按钮激活与编辑器输入，仅接收已映射的游戏键。
  function keyboard(event) {
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    if (el.incident.open || el.paper.open) return;
    if (event.target.closest("textarea,input,select,[contenteditable=true]")) return;
    const key = event.key.toLowerCase();
    const direction = keys.get(key);
    if (direction) {
      event.preventDefault();
      if (!event.repeat) queueDirection(direction);
    } else if (key === " " && (!event.target.closest("button,a") || event.target.closest("#game"))) {
      event.preventDefault();
      if (!event.repeat) queueCommand(1);
    }
  }

  // 页面生命周期拥有全部事件、定时器与工作线程，前进后退缓存恢复时重建时钟。
  function mount() {
    browserIO("读取本地最高分", () => {
      storage = window.localStorage;
      best = readRecord();
    });
    window.addEventListener("storage", event => {
      if (event.storageArea === storage && event.key === BEST_KEY) {
        browserIO("同步本地最高分", () => { best = Math.max(best, readRecord()); });
      }
    });
    el.source.addEventListener("input", markDraft);
    el["case-example"].onclick = () => {
      const file = el["case-kind"].selectedOptions[0].dataset.example;
      deploy(examples[file], file, true);
    };
    el["rewrite-words"].onclick = () => browserIO("随机换词", rewriteDraft);
    el["undo-rewrite"].onclick = undoRewrite;
    el["tab-vars"].addEventListener("change", () => {
      if (el["tab-vars"].checked && worker && scene) worker.postMessage({type:"inspectRegisters"});
    });
    el.play.onclick = () => queueCommand(1);
    el.restart.onclick = () => queueCommand(2);
    document.querySelectorAll("button[data-key]").forEach(button => {
      button.onclick = () => queueDirection(Number(button.dataset.key));
    });
    el.freeze.onclick = () => {
      frozen = !frozen;
      finishingFrame = false;
      manualQueued = undefined;
      dispatchControls();
      controls();
      message(frozen ? "执行已暂停 · 安全心跳继续送达" : "客体执行已恢复");
    };
    el["cut-pulse"].onclick = () => {
      cutPulse = true;
      controls();
      monitor.log("试验已切断安全心跳");
    };
    el.step.onclick = () => manual(true);
    el["next-frame"].onclick = () => manual(false);
    el.compile.onclick = () => deploy(el.source.value, el["source-path"].textContent, true);
    el["export-code"].onclick = () => worker.postMessage({type:"export"});
    el["inspect-compiler"].onclick = () => {
      const source = JSON.parse(document.getElementById("compiler-source").textContent);
      deploy(source, "compiler.feilong", true, true);
    };
    el["debug-init"].onclick = () => deploy(el.source.value, el["source-path"].textContent, true, true);
    el.restore.onclick = () => deploy(FEILONG_SNAKE, "snake.feilong", false);
    el.example.onchange = () => {
      const name = el.example.value;
      if (!name) return;
      deploy(examples[name], name, true);
      el.example.value = "";
    };
    el["import-source"].onchange = event => {
      const file = event.target.files[0];
      event.target.value = "";
      importFile(file).catch(error => {
        console.error("[肥龙语/页面入口/读取本地源码]", error);
        message(`源码读取失败 · ${error.message}`);
      });
    };
    document.addEventListener("keydown", keyboard);
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) directions.length = 0;
    });
    window.addEventListener("resize", () => {
      if (board) scheduleDraw();
    });
    deploy(FEILONG_SNAKE, "snake.feilong", false);
    pulseTimer = setTimeout(sendPulse, HEARTBEAT_MS);
    window.addEventListener("pagehide", event => {
      cancelAnimationFrame(animation);
      animation = 0;
      clearTimeout(pulseTimer);
      if (!event.persisted) releaseWorker();
    });
    window.addEventListener("pageshow", event => {
      if (event.persisted) {
        if (board) scheduleDraw();
        sendPulse();
      }
    });
  }

  browserIO("启动工作台", mount);
})();
