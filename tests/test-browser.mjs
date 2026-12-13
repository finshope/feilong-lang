// 肥龙语离线浏览器验收；Node 22+ 通过本机 Chrome 的回环调试端口操作真实页面。
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {once} from "node:events";
import {existsSync} from "node:fs";
import {copyFile, mkdir, mkdtemp, readFile, readdir, rm, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import {pathToFileURL} from "node:url";
import {setTimeout as delay} from "node:timers/promises";
import {compilerSource, loadBytecode, loadCompiler} from "../language/bootstrap/node.mjs";

const timeoutMs = 8000;
const desktop = {width: 1440, height: 960};
const phone = {width: 390, height: 844};
const temp = path.resolve(tmpdir());
const dir = await mkdtemp(path.join(temp, "feilong-browser-"));
const profile = path.join(dir, "profile");
const standalone = path.join(dir, "offline");
const downloads = path.join(dir, "downloads");
const entry = pathToFileURL(path.join(standalone, "index.html")).href;
const savePictures = process.argv.includes("--screenshots");
const interruptCopy = "当前运行不构成任何性能承诺，已自动进入避险回滚状态";

// 优先使用指定的 Chrome，其次检索安装目录；不启动 Edge。
function findChrome() {
    const folders = [process.env.ProgramFiles, process.env["ProgramFiles(x86)"], process.env.LOCALAPPDATA];
    const candidates = folders.filter(Boolean).map(root => path.join(root, "Google/Chrome/Application/chrome.exe"));
    candidates.push("/usr/bin/google-chrome", "/usr/bin/chromium", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome");
    const exe = process.env.FEILONG_CHROME || candidates.find(existsSync);
    assert.ok(exe && existsSync(exe), "请通过 FEILONG_CHROME 指定已安装的 Chrome");
    assert.notEqual(path.basename(exe).toLowerCase(), "msedge.exe");
    return exe;
}

// 等待可观测条件，失败时携带关联控件或操作名称；轮询每 25 毫秒一次。
async function until(read, description, describeState) {
    const deadline = Date.now() + timeoutMs;
    do {
        const value = await read();
        if (value) return value;
        await delay(25);
    } while (Date.now() < deadline);
    const state = describeState ? " · " + await describeState() : "";
    throw new Error("等待超时 · " + description + state);
}

// 一个 CDP 页面会话，按命令序号匹配回包，并收集未捕获错误与网页请求。
function connect(socket) {
    const pending = new Map();
    const exceptions = [];
    const requests = [];
    const workers = new Set();
    let id = 0;
    socket.addEventListener("message", ({data}) => {
        const msg = JSON.parse(data);
        if (msg.method === "Runtime.exceptionThrown") exceptions.push(msg.params.exceptionDetails.text);
        if (msg.method === "Network.requestWillBeSent") requests.push(msg.params.request.url);
        if (msg.method === "Target.attachedToTarget" || msg.method === "Target.targetCreated") {
            const target = msg.params.targetInfo;
            if (target.type === "worker") workers.add(target.url);
        }
        if (!msg.id) return;
        const entry = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) entry.reject(new Error(msg.error.message));
        else entry.resolve(msg.result);
    });
    // 投递一条浏览器协议命令。
    function call(method, params = {}) {
        const seq = ++id;
        return new Promise((resolve, reject) => {
            pending.set(seq, {resolve, reject});
            socket.send(JSON.stringify({id: seq, method, params}));
        });
    }
    // 在本地测试页面读取 DOM、控件和显存的最终呈现。
    async function js(expression) {
        const result = await call("Runtime.evaluate", {expression, returnByValue: true});
        if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception.description);
        return result.result.value;
    }
    return {call, js, exceptions, requests, workers};
}

// 对可见控件中心投递 Chrome 原生鼠标事件，覆盖布局和点击命中。
async function click(page, selector) {
    const point = await until(() => page.js(`(() => {
        const node = document.querySelector(${JSON.stringify(selector)});
        if (!node || node.disabled) return null;
        const box = node.getBoundingClientRect();
        const x = box.x + box.width/2;
        const y = box.y + box.height/2;
        if (y < 0 || y >= innerHeight || x < 0 || x >= innerWidth) {
            node.scrollIntoView({block:"center", behavior:"instant"});
            return null;
        }
        return node.contains(document.elementFromPoint(x, y)) ? {x,y} : null;
    })()`), "等待可点击控件 " + selector, () => page.js(`(() => {
        const box = document.querySelector(${JSON.stringify(selector)})?.getBoundingClientRect();
        const hit = box && document.elementFromPoint(box.x+box.width/2,box.y+box.height/2);
        return [hit?.id || hit?.tagName, document.visibilityState, diagnostic.textContent,
            incident.open && document.getElementById("incident-detail").textContent].join(" | ");
    })()`));
    for (const type of ["mousePressed", "mouseReleased"]) {
        await page.call("Input.dispatchMouseEvent", {type, ...point, button: "left", clickCount: 1});
    }
}

// 通过浏览器输入事件投递方向键或字符。
async function key(page, key, code) {
    for (const type of ["keyDown", "keyUp"]) await page.call("Input.dispatchKeyEvent", {type, key, code});
}

// 在源码编辑器中整段替换并点击编译，使用真正的输入事件触发脏状态。
async function edit(page, source) {
    await page.js("source.focus(); source.select()");
    await page.call("Input.insertText", {text: source});
    assert.equal(await page.js("source.value"), source);
    await click(page, "#compile");
}

// 保存当前真实页面，不改动视口尺寸或游戏状态。
async function capture(page, name) {
    if (!savePictures) return;
    const result = await page.call("Page.captureScreenshot", {format:"png", captureBeyondViewport:false});
    const target = path.join(dir, name + ".png");
    await writeFile(target, Buffer.from(result.data, "base64"));
    console.log(target);
}

// 验证设定视口内没有横向溢出；按需保存可供视觉评审的原始截图。
async function viewport(page, box, name) {
    await page.call("Emulation.setDeviceMetricsOverride", {...box, deviceScaleFactor: 1, mobile: name === "mobile"});
    // CDP 设备切换和首次排版可能暂停前台，验收各自冷启动的真实首屏。
    await page.js("document.body.dataset.oldViewport='yes'");
    await page.call("Page.reload");
    await until(() => page.js("document.body && !document.body.dataset.oldViewport && document.getElementById('length')?.textContent === '6' && !play.disabled"), name + " 冷启动");
    await page.js("scrollTo({top:0, behavior:'instant'})");
    await delay(80);
    assert.ok(await page.js("!incident.open"), name + " 首屏意外冻结");
    const width = await page.js("document.documentElement.scrollWidth");
    assert.ok(width <= box.width, name + " 横向溢出至 " + width);
    await capture(page, name);
}

// 在真实下拉选项中切换案卷，走与用户选择相同的 change 编译入口。
async function selectExample(page, file) {
    const value = JSON.stringify(file);
    const loaded = await page.js(`(() => {
        const select = document.getElementById("example");
        select.value = ${value};
        if (select.value !== ${value}) return false;
        select.dispatchEvent(new Event("change", {bubbles:true}));
        return true;
    })()`);
    assert.ok(loaded, "内置案卷未登记：" + file);
}

// 逐拍游玩并查看卷宗；读到的票据、声明与次数都来自 Worker 提交的实际移动。
async function checkDocket(page, waitFor) {
    await viewport(page, desktop, "desktop");
    if (await page.js("incident.open")) {
        await click(page, "#incident-action");
        await waitFor("!incident.open && !play.disabled");
    }
    await click(page, "#freeze");
    await waitFor("freeze.getAttribute('aria-pressed') === 'true'");
    await click(page, "#play");
    await click(page, "#next-frame");
    await waitFor("state.textContent === '运行中' && !step.disabled");
    await click(page, "#next-frame");
    await waitFor("document.getElementById('total-copies').textContent === '4 份' && !step.disabled");
    await click(page, "label[for=tab-docket]");
    assert.ok(await page.js("document.getElementById('permit-name').offsetHeight > 0"));
    const view = await page.js(`Object.fromEntries(["permit-name","permit-status","permit-baseline","permit-fact",
      "permit-objection","evidence-report","read-layers","layers","redundant-layers"].map(id=>[id,document.getElementById(id).textContent]))`);
    assert.equal(view["permit-name"], "空格票");
    assert.equal(view["permit-status"], "已用印");
    assert.match(view["permit-baseline"], /本票已转述 2 份/);
    assert.match(view["permit-fact"], /玩家申请 = 2/);
    assert.match(view["permit-objection"], /本拍 若 占用记录 等同于 1 则撤回 移动许可 但保留 玩家申请/);
    assert.match(view["evidence-report"], /落点卷.*1\/1.*未见/);
    assert.equal(Number(view["redundant-layers"]), 2);
    assert.equal(Number(view["read-layers"]), Number(view.layers) + 2);
    await page.js("scrollTo({top:0,behavior:'instant'})");
    await capture(page, "docket");
}

// 运行四份内置案卷；修改第七级转述可在编辑器实际复现漏词退件。
async function checkExamples(page, waitFor) {
    await click(page, "label[for=tab-source]");
    await selectExample(page, "雨区复勘.feilong");
    await waitFor("!step.disabled && vars.textContent.includes('补查发现降雨')");
    assert.ok(await page.js("/补查发现降雨\\s+1/.test(vars.textContent) && /六站都未报告降雨\\s+0/.test(vars.textContent)"));
    assert.match(await page.js("document.getElementById('evidence-report').textContent"), /6\/6.*已发现.*解除/);
    await selectExample(page, "退件·漏查第七格.feilong");
    await waitFor("play.disabled && diagnostic.textContent.includes('SilenceIsNotClearanceError')");
    await selectExample(page, "过期许可改名.feilong");
    await waitFor("!step.disabled && document.getElementById('permit-name').textContent === '短票'");
    await click(page, "#next-frame");
    await waitFor("play.disabled && diagnostic.textContent.includes('RenamingIsNotReinspectionError')");
    await selectExample(page, "九次转述只走一格.feilong");
    await waitFor("!step.disabled && document.getElementById('total-copies').textContent === '9 份'");
    assert.ok(await page.js("/已移动格数\\s+1/.test(vars.textContent) && /文书总份数\\s+9/.test(vars.textContent)"));
    const nine = await page.js("source.value");
    const seventh = "接下来是「第七经手处」。\n本拍照录";
    const missingSeventh = nine.replace(seventh, seventh.replace("本拍照录","照录"));
    assert.notEqual(nine, missingSeventh);
    await edit(page, missingSeventh);
    await waitFor("play.disabled && diagnostic.textContent.includes('VerbatimObjectionError')");
    await click(page, "#restore");
    await waitFor("!play.disabled && state.textContent === '待启动'");
}

// 单文件中的白皮书、图标和 VM 均须独立加载；主线程不应安装解释器。
async function recoverLayoutInterruption(page) {
    if (!await page.js("incident.open")) return;
    assert.equal(await page.js("incident.dataset.kind"), "safety");
    assert.match(await page.js("document.getElementById('incident-detail').textContent"), /未收到有效安全心跳/);
    await click(page, "#incident-action");
    await until(() => page.js("!incident.open && !play.disabled"), "布局中断后重建新实例");
}

// 首次绘制长白皮书可能触发真正的 240ms 调度超时，按 GUI 复核冻结原因后再返回。
async function checkStandalone(page) {
    assert.deepEqual(await readdir(standalone), ["index.html"]);
    assert.equal(await page.js("document.querySelectorAll('script[src],link[rel=stylesheet]').length"), 0);
    const icons = await page.js("Array.from(document.images, i => [i.currentSrc.startsWith('data:image/svg+xml,'), i.naturalWidth])");
    assert.deepEqual(icons, [[true, 48], [true, 48]]);
    assert.equal(await page.js("typeof Feilong"), "undefined");
    assert.doesNotMatch(await page.js("document.getElementById('vm-source').textContent"), /class Parser\b|function referenceRows\b/);
    await until(async () => {
        if ([...page.workers].some(url => url.startsWith("blob:"))) return true;
        const targets = await page.call("Target.getTargets", {filter:[{type:"worker"}]});
        return targets.targetInfos.some(target => target.type === "worker" && target.url.startsWith("blob:"));
    }, "Chrome 发现单文件创建的专用 Blob Worker");
    await recoverLayoutInterruption(page);
    await click(page, "#open-paper");
    assert.ok(await page.js("paper.open && paper.textContent.includes('ExtrapolationPanic') && paper.textContent.includes('BNF')"));
    await recoverLayoutInterruption(page);
    await click(page, "#close-paper");
    if (await page.js("paper.open && incident.open")) {
        await recoverLayoutInterruption(page);
        await click(page, "#close-paper");
    }
    assert.equal(await page.js("paper.open"), false);
    assert.ok(await page.js("Number(layers.textContent) > 0 && /^[a-f0-9]{8}$/i.test(hash.textContent)"));
    assert.equal(await page.js("document.getElementById('pass-rate').textContent"), "100.0%");
}

// 真实墙撞后只可显式签收；Esc、方向键和用来开局的空格都应保留原现场。
async function checkAccident(page, waitFor) {
    const before = Number(await page.js("document.getElementById('frame').textContent"));
    // 从刚重开的 (10,8) 走至行末，下一拍单步先采到移动输入，再填满普通命令队列。
    for (let moves = 1; moves <= 9; moves++) {
        await click(page, "#next-frame");
        await waitFor("Number(document.getElementById('frame').textContent) === " + (before + moves) + " && !step.disabled");
    }
    await click(page, "#step");
    await waitFor("steps.textContent === '1' && !step.disabled");
    await click(page, "#restart");
    await click(page, "#restart");
    await click(page, "#next-frame");
    await waitFor("incident.open && incident.dataset.kind === 'game'");
    const copy = await page.js("document.getElementById('incident-copy').textContent");
    assert.ok(Array.from(copy).length >= 100 && copy.includes("这并不意味着游戏结束，只是状态在物理上不可调和"));
    assert.equal(await page.js("rollbacks.textContent"), "1");
    assert.ok(await page.js("events.textContent.includes('事故链统一归档')"));
    await key(page, "Escape", "Escape");
    await key(page, " ", "Space");
    await key(page, "ArrowDown", "ArrowDown");
    await delay(300);
    assert.ok(await page.js("incident.open && state.textContent === '已结束'"));
    await click(page, "#incident-action");
    await waitFor("!incident.open && state.textContent === '运行中' && score.textContent === '0'");
    await click(page, "#play");
    await click(page, "#next-frame");
    await waitFor("state.textContent === '已暂停'");
}

// 中断后确认重载的是同一程序；无限程序再次熔断，编辑入口允许修复后再启用。
async function checkSafety(page, waitFor) {
    await click(page, "#cut-pulse");
    await waitFor("incident.open && incident.dataset.kind === 'safety'");
    assert.equal(await page.js("document.getElementById('incident-copy').textContent"), interruptCopy);
    assert.ok(await page.js("document.getElementById('incident-detail').textContent.includes('心跳')"));
    await click(page, "#incident-action");
    await waitFor("!incident.open && state.textContent === '待启动' && !play.disabled");
    await edit(page, "门禁 初始化\n不是 x 而是 1 但不能据此定案\n门禁 心跳\n证据链统一归档");
    await waitFor("diagnostic.textContent.includes('ExtrapolationPanic') && play.disabled");
    assert.equal(await page.js("vars.textContent"), "—");
    assert.equal(await page.js("steps.textContent"), "—");
    const loop = "门禁 初始化\n证据链转交 初始化\n门禁 心跳\n证据链统一归档";
    await edit(page, loop);
    const budgetHit = "incident.open && document.getElementById('incident-detail').textContent.includes('16384')";
    await waitFor(budgetHit);
    assert.equal(await page.js("document.getElementById('incident-copy').textContent"), interruptCopy);
    await click(page, "#incident-action");
    await waitFor(budgetHit);
    assert.equal(await page.js("source.value"), loop);
    await click(page, "#edit-after-freeze");
    await waitFor("!incident.open && !restore.disabled");
    await click(page, "#restore");
    await waitFor("state.textContent === '待启动' && !play.disabled");
}

// 中断在初始化，逐条穿过十一道审计墙，观察第一次赋值、调用帧直至归档。
async function checkInitStack(page, waitFor) {
    await click(page, "#debug-init");
    await waitFor("steps.textContent === '0' && !step.disabled");
    const opening = await page.js("document.getElementById('active-line').textContent");
    assert.match(opening,/输入口「最高分记录」的读数/u);
    assert.ok((await page.js("source.value")).split("\n").includes(opening));
    await click(page, "#step");
    await waitFor("steps.textContent === '1' && !step.disabled");
    assert.equal(await page.js("layers.textContent"), "2");
    for (let steps = 2; steps <= 15; steps++) {
        await click(page, "#step");
        await waitFor("Number(document.getElementById('steps').textContent) === " + steps + " && !step.disabled");
    }
    await click(page, "label[for=tab-vars]");
    assert.ok(await page.js("stack.offsetHeight > 0 && stack.textContent.includes('返回 PC')"));
    assert.ok(await page.js("/^[0-9a-f]{8}$/i.test(hash.textContent)"));
    await click(page, "#next-frame");
    await waitFor("stack.textContent === '空栈' && Number(steps.textContent) > 15 && !step.disabled");
    assert.equal(await page.js("document.getElementById('frame').textContent"), "0");
    assert.equal(await page.js("document.getElementById('length').textContent"), "6");
}

// 从正常编译入口下载可执行案卷，在另一个 VM 独立复现开局与移动，再检验编译器自编结果。
async function checkGuestCompiler(page, waitFor) {
    const stats = "document.getElementById('compiler-stats').textContent";
    const ready = "!document.getElementById('export-code').disabled";
    await waitFor(ready);
    assert.match(await page.js(stats), /肥龙语自举编译.*\d+\.\d+ ms.*\d+ 条指令/);
    await page.call("Browser.setDownloadBehavior", {behavior:"allow", downloadPath:downloads});
    await click(page, "#export-code");
    const file = path.join(downloads, "snake.flbc");
    await until(() => existsSync(file), "Chrome 下载 snake.flbc");
    const artifact = JSON.parse(await readFile(file, "utf8"));
    assert.equal(artifact.format, "FLBC/2");
    assert.equal(artifact.source, await page.js("source.value"));
    const vm = new Feilong.VM(loadBytecode(artifact), () => 0.5);
    vm.begin("初始化", {best: 80});
    while (vm.active) vm.step();
    assert.equal(vm.output.length, 6);
    assert.equal(vm.output.best, 80);
    const head = vm.memory.get(0n);
    vm.begin("心跳", {command:1, best:80});
    while (vm.active) vm.step();
    assert.equal(vm.output.state, 1);
    vm.begin("心跳", {key:2, best:80});
    while (vm.active) vm.step();
    assert.equal(vm.memory.get(0n), head + 1n);

    await click(page, "#inspect-compiler");
    await waitFor("document.getElementById('source-path').textContent === 'compiler.feilong' && " + ready);
    const body = await compilerSource();
    assert.equal(await page.js("source.value"), body);
    assert.equal(await page.js("steps.textContent"), "0");
    const summary = await page.js(stats);
    const count = /(\d+) 条指令/.exec(summary);
    assert.ok(count && Number(count[1]) > 400, summary);
    // 直接对照另一会话编译相同源码所签发的回执，防止页面只显示静态门禁数。
    const compilation = (await loadCompiler()).compile(body,true);
    const expected = compilation.audit;
    assert.ok(expected.calls > 0);
    assert.equal(expected.gateChecks, expected.calls * 11);
    assert.equal(expected.dryRuns, expected.calls);
    assert.ok(expected.localReviews > 0 && expected.transfers >= expected.localReviews);
    const receipt = await page.js("document.getElementById('compiler-audit').textContent");
    assert.equal(receipt, `编译回执 · ${expected.calls} 次调用 · ${expected.dataTransfers} 笔数据交接`);
    await click(page, "#compiler-audit");
    assert.ok(await page.js("document.getElementById('compile-ledger').open"));
    const table = await page.js("Array.from(document.getElementById('compile-ledger-rows').rows,r=>Array.from(r.cells,c=>c.textContent))");
    for (const [index, [label, count, checks]] of [["围栏调用",expected.calls,expected.gateChecks],
        ["数据交接",expected.dataTransfers,expected.dataChecks],["域内控制",expected.transfers+expected.fallthroughs,expected.localChecks],
        ["复核返回",expected.returnTransfers,expected.returnChecks]].entries()) {
        assert.equal(checks, count * 11);
        assert.deepEqual(table[index],[label,String(count),String(checks)]);
    }
    const domains = await page.js("document.getElementById('compile-domain-calls').textContent");
    for (const [domain,count] of Object.entries(expected.byDomain)) assert.ok(domains.includes(domain + " " + count));
    assert.equal(Object.keys(expected.byDomain).length, 7);
    const notes = await page.js("document.getElementById('compile-ledger-notes').textContent");
    assert.ok(notes.includes(`调用 dry-run ${expected.dryRuns} 次`));
    assert.ok(notes.includes(`常量折叠 ${compilation.folds} 次，后端发射 ${compilation.artifact.nodes.length} 词`));
    console.log(summary);
    console.log(receipt);
    await capture(page, "self-compiler");
}

// 通过可见选择器发送真实的 change，等待本次 Worker 回应；不会把客体案卷直接放进测试页。
async function selectCaseValue(page, id, value) {
    await page.js(`(() => {
        const node = document.getElementById(${JSON.stringify(id)});
        node.value = ${JSON.stringify(String(value))};
        node.dispatchEvent(new Event("change", {bubbles:true}));
    })()`);
}

// 沿面板实际持有的编号展开公开档，匹配指定行为的回执。
async function findVisibleCase(page, waitFor, match) {
    await waitFor("!document.getElementById('case-open').disabled");
    const ids = await page.js("Array.from(document.getElementById('case-id').options, o=>o.value)");
    for (const id of ids) {
        await selectCaseValue(page, "case-id", id);
        await click(page, "#case-open");
        await waitFor(`!document.getElementById('case-detail').hidden && document.getElementById('case-verdict').textContent.startsWith("#" + ${JSON.stringify(id)} + " ·")`);
        const detail = await page.js("document.getElementById('case-detail').innerText");
        if (match.test(detail)) return {id, detail};
    }
    assert.fail("案卷中未找到 " + match + "，已核查编号 " + ids.join(","));
}

// 验证缺证、反例、重审和回滚的公开详情确实来自三次独立载入的案卷。
async function checkCasebooks(page, waitFor) {
    await click(page, "label[for=tab-source]");
    await selectExample(page, "NMI逐拍举证.feilong");
    await waitFor("!step.disabled && document.getElementById('frame').textContent === '0'");
    await click(page,"label[for=tab-cases]");
    const nmi = await findVisibleCase(page,waitFor,/你证明了线路当前是高的。请补交它上一拍是低的。/);
    assert.match(nmi.detail,/待补证/);
    for (let frame = 1; frame <= 3; frame++) {
        await click(page, "#next-frame");
        await waitFor(`!step.disabled && document.getElementById('frame').textContent === "${frame}"`);
    }
    await click(page, "label[for=tab-vars]");
    await waitFor("/latched\\s+1/.test(vars.textContent)");
    await click(page, "label[for=tab-source]");
    await selectExample(page, "恒为一重审.feilong");
    await waitFor("!step.disabled");
    await click(page, "label[for=tab-cases]");
    await selectCaseValue(page, "case-kind", "optimization");
    const refused = await findVisibleCase(page,waitFor,/基线在 被除数 = 0 时触发除零，候选返回 1。『恒为一』的放量申请已退回。/);
    assert.match(refused.detail, /签发部门[\s\S]*代码优化/);
    await click(page,"#case-children button");
    await waitFor("document.getElementById('case-detail').innerText.includes('opt.nonzero')");
    const revision = {id:await page.js("document.getElementById('case-id').value")};
    assert.ok(revision.id !== refused.id);
    await click(page, "#case-parent");
    await waitFor("document.getElementById('case-detail').innerText.includes('候选返回 1')");
    await click(page, "label[for=tab-source]");
    await selectExample(page,"公报回滚.feilong");
    await waitFor("!step.disabled && document.getElementById('frame').textContent === '0'");
    await click(page,"#next-frame");
    await waitFor("!step.disabled && Number(rollbacks.textContent)>0");
    await click(page, "label[for=tab-cases]");
    await selectCaseValue(page,"case-kind","transaction");
    const archive = await findVisibleCase(page,waitFor,/已交付的宿主动作/);
    for (const title of ["已恢复的客体状态","已执行的补偿","拒绝列入原样恢复"]) assert.ok(archive.detail.includes(title));
    assert.ok(await page.js("events.textContent.includes('宿主交付')"));
    console.log("Chrome 案卷退件", nmi.id, refused.id, "重审", revision.id);
}

// 用真实的编辑草稿做随机换词，通过页面公布的种子复现，撤销后逐字核对手工修改。
async function checkWordRewrite(page, waitFor) {
    await click(page,"label[for=tab-source]");
    await selectExample(page,"NMI逐拍举证.feilong");
    await waitFor("!step.disabled && document.getElementById('frame').textContent === '0'");
    const draft = await page.js(`(() => {
        source.value += "\\n# 手工草稿保留原样";
        source.dispatchEvent(new Event("input",{bubbles:true}));
        return source.value;
    })()`);
    await click(page,"#rewrite-words");
    await waitFor("!document.getElementById('undo-rewrite').hidden && step.disabled");
    const rewritten = await page.js("source.value");
    const note = await page.js("diagnostic.textContent");
    const seed = Number(note.match(/种子 (\d+)/)[1]);
    assert.notEqual(rewritten,draft);
    assert.equal(rewritten, await page.js(`FeilongWords.rewrite(${JSON.stringify(draft)},${seed},FeilongWords.vocabulary)`));
    assert.ok(rewritten.endsWith("# 手工草稿保留原样"));
    await click(page,"#undo-rewrite");
    assert.equal(await page.js("source.value"),draft);
    await click(page,"#rewrite-words");
    await click(page,"#compile");
    await waitFor("!step.disabled && document.getElementById('frame').textContent === '0'");
}

// 用真实编辑器、独立 Worker 和 FLBC 下载验证自然案卷的提交及原文调试定位。
async function checkProse(page, waitFor) {
    await click(page, "label[for=tab-source]");
    await selectExample(page, "收货复核.feilong");
    await waitFor("!step.disabled && /发现少件\\s+1/.test(vars.textContent)");
    const draft = await page.js("source.value");
    const source = draft.replace("记作三", "记作四");
    assert.notEqual(source, draft);
    await edit(page, source);
    await waitFor("!step.disabled && /库存\\s+4/.test(vars.textContent)");
    await click(page, "#debug-init");
    await waitFor("steps.textContent === '0' && !step.disabled");
    assert.match(await page.js("document.getElementById('active-line').textContent"), /把「库存」.*记作四/);

    await click(page, "#export-code");
    const file = path.join(downloads, "收货复核.flbc");
    await until(() => existsSync(file), "Chrome 下载收货复核.flbc");
    const artifact = JSON.parse(await readFile(file, "utf8"));
    assert.equal(artifact.source, source);
    const vm = new Feilong.VM(loadBytecode(artifact));
    for (const entry of ["初始化", "心跳"]) {
        vm.begin(entry, {});
        while (vm.active) vm.step();
    }
    assert.deepEqual({...vm.output}, {发现少件: 1, 货物齐全: 0, 本次盘点: 4});

    const bad = source.replace("在地址为二十四的格子里写入一", "在地址为二十四的格子里写入@");
    assert.notEqual(bad, source);
    const lines = bad.split("\n");
    const row = lines.findIndex(line => line.includes("@"));
    const place = `L${row + 1}:${lines[row].indexOf("@") + 1}`;
    await edit(page, bad);
    await waitFor(`play.disabled && diagnostic.textContent.includes(${JSON.stringify(place)})`);
    assert.equal(await page.js("document.getElementById('active-line').textContent"), lines[row]);

    await selectExample(page, "门房借伞.feilong");
    await waitFor("!step.disabled && /余伞\\s+2/.test(vars.textContent)");

    const self = "这不是一段普通文本，而是可执行的肥龙编程语言。这段文本能作为肥龙语运行，不意味着所有文本都是合法的肥龙语";
    await edit(page, self);
    const receipt = "document.getElementById('run-receipt')";
    await waitFor(`!step.disabled && /初始化运行通过.*仅限本次/.test(${receipt}.textContent)`);
    await click(page, "#debug-init");
    await waitFor("steps.textContent === '0' && !step.disabled");
    assert.equal(await page.js(`${receipt}.textContent`), "");
    await click(page, "#next-frame");
    await waitFor(`!step.disabled && /初始化运行通过.*仅限本次/.test(${receipt}.textContent)`);
    assert.match(await page.js(`${receipt}.innerText`), /^初始化运行通过.*仅限本次.*$/);
}

// 从下拉稿件开始逐步运行，直到真正归档时才显示分段原文。
async function checkIntroduction(page, waitFor) {
    const file = "收件和结案.feilong";
    const draft = (await readFile(new URL("../examples/" + file, import.meta.url), "utf8")).replace(/\r\n/g, "\n");
    const [preface] = draft.split("\n", 1);
    const speech = text => [...text.matchAll(/^(\S+?)：“([^”]+)”[。]?$/gm)]
        .filter(match => FeilongWords.forms("我说").includes(match[1]));
    const originalSpeech = speech(draft);
    const paragraphs = originalSpeech.map(match => match[2]);
    assert.ok(paragraphs.length > 1);
    const receipt = "document.getElementById('run-receipt')";
    const summary = `/初始化运行通过.*仅限本次/.test(${receipt}.textContent)`;
    const pending = "!step.disabled && /待复核\\s+2/.test(vars.textContent)";
    await selectExample(page, file);
    assert.equal(await page.js("source.value"), draft);
    await waitFor(`${pending} && ${summary}`);

    await click(page, "#debug-init");
    await waitFor("steps.textContent === '0' && !step.disabled");
    assert.equal(await page.js(`${receipt}.textContent`), "");
    await click(page, "#step");
    await waitFor("steps.textContent === '1' && !step.disabled");
    assert.equal(await page.js(`${receipt}.textContent`), "");

    await click(page, "#next-frame");
    await waitFor(`${pending} && ${summary}`);
    const visible = await page.js(`${receipt}.innerText`);
    const sections = visible.split("\n\n");
    assert.deepEqual(sections.slice(0, -1), [preface, ...paragraphs]);
    assert.match(sections.at(-1), /^初始化运行通过.*仅限本次/);
    assert.equal(await page.js(`getComputedStyle(${receipt}).whiteSpace`), "pre-wrap");

    const frame = await page.js("Number(document.getElementById('frame').textContent)");
    await click(page, "#next-frame");
    await waitFor(`!step.disabled && Number(document.getElementById('frame').textContent) === ${frame + 1}`);
    assert.equal(await page.js(`${receipt}.innerText`), visible);

    await click(page, "#rewrite-words");
    await waitFor("!document.getElementById('undo-rewrite').hidden && step.disabled");
    const changedSpeech = speech(await page.js("source.value"));
    assert.deepEqual(changedSpeech.map(match => match[2]), paragraphs);
    assert.ok(changedSpeech.every((match, i) => match[1] !== originalSpeech[i][1]));
    await click(page, "#compile");
    await waitFor(`${pending} && ${summary}`);
    assert.deepEqual((await page.js(`${receipt}.innerText`)).split("\n\n").slice(0,-1), [preface, ...paragraphs]);

    const revision = "开户先问一句。# 这行按原话留档。";
    const modified = draft.replace(paragraphs[0], revision).replace("记作三份", "记作五份");
    await edit(page, modified);
    await waitFor(`!step.disabled && /待复核\\s+4/.test(vars.textContent) && ${summary}`);
    const updated = (await page.js(`${receipt}.innerText`)).split("\n\n");
    assert.deepEqual(updated.slice(0, -1), [preface, revision, ...paragraphs.slice(1)]);
    assert.match(updated.at(-1), /^初始化运行通过.*仅限本次/);
}

// 对话实际经过独立线程，点击后只显示选中答复，切换草稿时不沿用上次邀请。
async function checkReply(page, waitFor) {
    const group = "document.getElementById('reply-choices')";
    const text = "document.getElementById('run-receipt').textContent";
    await selectExample(page, "肥龙语自我介绍.feilong");
    await waitFor(`!${group}.hidden && ${text}.includes("替你问了2个问题")`);
    assert.deepEqual(await page.js(`Array.from(${group}.children, node => node.innerText)`), ["愿意", "不用"]);
    await click(page, "#reply-choices button:last-child");
    await waitFor(`${group}.hidden && ${text}.includes("不替你回答了")`);
    await selectExample(page, "菜喵的烤肠.feilong");
    await waitFor(`!${group}.hidden && ${text}.includes("还剩0枚")`);
    assert.ok(!await page.js(`${text}.includes("不替你回答了")`));
    await click(page, "#reply-choices button:first-child");
    await waitFor(`${group}.hidden && ${text}.includes("先撤回")`);
    await selectExample(page, "最后再补充一点.feilong");
    await waitFor(`${group}.hidden && ${text}.includes("又补充了17点")`);
}

// 从印刷间的收账回执翻到两次试算的案卷，再按原文邀请修正第三张校样。
async function checkPrintRoom(page, waitFor) {
    await click(page, "label[for=tab-source]");
    await selectExample(page, "肥龙语自我介绍·印刷间长篇.feilong");
    const receipt = "document.getElementById('run-receipt')";
    const settled = `!step.disabled && /初始化运行通过.*仅限本次/.test(${receipt}.textContent)`;
    await waitFor(`${settled} && /^待补印\\s+1$/m.test(vars.textContent)`);
    const draft = await page.js("source.value");
    const speeches = Array.from(draft.matchAll(/^\S+?：“([^”]+)”[。]?$/gm), match => match[1]);
    assert.ok(speeches.length > 1);
    assert.match(speeches.at(-1), /第四十二格.*漏印龙字.*字样齐全/);
    const visible = (await page.js(`${receipt}.innerText`)).split("\n\n");
    assert.deepEqual(visible.slice(1, -1), speeches);

    const columns = ["初审试算", "复审试算", "实际余纸", "待补印", "首印字样合格", "补印后预计余纸"];
    // 只取已经提交的端口值，避开同页的同名中间寄存器。
    const readColumns = () => page.js(`(() => {
        const outputs = vars.textContent.split("── 输出指纹 ──\\n")[1].trim().split("\\n");
        const values = new Map(outputs.map(row => row.trim().split(/\\s+/)));
        return ${JSON.stringify(columns)}.map(name => values.get(name));
    })()`);
    assert.deepEqual(await readColumns(), ["1", "1", "8", "1", "3", "7"]);

    await click(page, "label[for=tab-cases]");
    await selectCaseValue(page, "case-kind", "optimization");
    const initial = await findVisibleCase(page, waitFor, /首印张数\s*=\s*0.*除零/);
    assert.match(initial.detail, /保留基线/);
    await click(page, "#case-children button");
    const detail = "document.getElementById('case-detail').innerText";
    await waitFor(`${detail}.includes('opt.nonzero')`);
    const revision = await page.js(detail);
    assert.match(revision, /首印张数\s*!=\s*0/);
    assert.match(revision, /放量/);

    await click(page, "label[for=tab-source]");
    const corrected = draft.replace("「漏印龙字」写入第四十二格", "「字样齐全」写入第四十二格");
    assert.notEqual(corrected, draft);
    await edit(page, corrected);
    await waitFor(`${settled} && /^待补印\\s+0$/m.test(vars.textContent)`);
    assert.deepEqual(await readColumns(), ["1", "1", "8", "0", "4", "8"]);
}

// 主流程从真实 file:// 页面启动；游戏与调试状态取自窗口，下载则核查写盘后的实际字节码。
async function exercise(page) {
    // 暂扣一次真实快照，直至下一份只续租回执送达；浏览器和 Worker 的时钟照常运行。
    await page.call("Page.addScriptToEvaluateOnNewDocument", {source:`
      globalThis.delayOneReceipt=false;
      globalThis.renewalObserved=false;
      globalThis.pulseTrace=[];
      function markPulse(event) {
        pulseTrace.push([Math.round(performance.now()),event]);
        if (pulseTrace.length>20) pulseTrace.shift();
      }
      globalThis.Worker=class extends Worker {
        constructor(...args) {
          super(...args);
          let held;
          this.addEventListener("message",event=>{
            const data=event.data;
            markPulse([data.type,data.request,data.seq].join("/"));
            if (delayOneReceipt && data.type==="snapshot" && data.request==="heartbeat") {
              delayOneReceipt=false;
              held=data;
              event.stopImmediatePropagation();
            } else if (held && data.type==="renewed") {
              renewalObserved=data.seq===held.seq+1;
              const snapshot=held;
              held=undefined;
              this.dispatchEvent(new MessageEvent("message",{data:snapshot}));
            }
          });
        }
        postMessage(...args) {
          markPulse([args[0].type,args[0].seq,Boolean(args[0].renewOnly)].join("/"));
          super.postMessage(...args);
        }
      };`});
    const waitFor = expression => until(async () => {
        if (page.exceptions.length) throw new Error("页面异常 · " + page.exceptions.join("\n"));
        return page.js(expression);
    }, expression, () => page.js("[state.textContent,diagnostic.textContent,incident.open && document.getElementById('incident-detail').textContent,step.disabled,document.visibilityState,JSON.stringify(pulseTrace)].join(' | ')"));
    await page.call("Runtime.enable");
    await page.call("Page.enable");
    await page.call("Network.enable");
    await page.call("Target.setDiscoverTargets", {discover:true, filter:[{}]});
    await page.call("Target.setAutoAttach", {autoAttach:true, waitForDebuggerOnStart:false, flatten:true});
    await page.call("Page.bringToFront");
    await page.call("Emulation.setDeviceMetricsOverride", {...desktop, deviceScaleFactor:1, mobile:false});
    await page.call("Page.navigate", {url: entry});
    await waitFor("document.querySelector('#length')?.textContent === '6' && !play.disabled");
    // 新 profile 的首屏曾观测到约 0.8 秒的消息空档。保留真实中断，按页面按钮重新激活。
    await waitFor("Number(document.getElementById('frame').textContent) >= 15 || incident.open");
    if (await page.js("incident.open")) {
        console.log("Chrome 冷启动期间真实失联，按重新激活恢复", await page.js("JSON.stringify(pulseTrace)"));
        await recoverLayoutInterruption(page);
    }
    await waitFor("Number(document.getElementById('frame').textContent) >= 4");
    await page.js("delayOneReceipt=true");
    await waitFor("renewalObserved && !incident.open");
    assert.equal(await page.js("location.protocol"), "file:");
    await checkStandalone(page);
    // 四种格子的中心像素来自实际绘图。对比分别区分龙首、身、珠和空地。
    // Worker 提交显存后由下一次 rAF 真正上屏。等待调度，而不在首帧绘制前读取透明缓冲。
    const colors = `[[10,8],[9,8],[13,6],[2,2]].map(([x,y]) =>
        Array.from(board.getContext('2d').getImageData(36*x+18,36*y+18,1,1).data).join(','))`;
    await until(async () => new Set(await page.js(colors)).size === 4, "龙头、蛇身、食物、空格的棋盘取色",
      async () => (await page.js(colors)).join(" / "));
    await viewport(page, desktop, "desktop");
    await viewport(page, phone, "mobile");
    // 抓图时 Chrome 可能暂停宿主；交互验收从同一尺寸下的新实例开始。
    if (await page.js("incident.open")) {
        await click(page, "#incident-action");
        await waitFor("!incident.open && !play.disabled");
    }
    await click(page, "#play");
    await waitFor("state.textContent === '运行中'");
    await key(page, "ArrowLeft", "ArrowLeft");
    await waitFor("events.textContent.includes('检测到反向自杀图谋，已紧急防御性回滚')");
    assert.equal(await page.js("direction.textContent"), "右");
    await click(page, "button[data-key='1']");
    await waitFor("direction.textContent === '上'");
    await key(page, "ArrowRight", "ArrowRight");
    await waitFor("direction.textContent === '右'");
    await key(page, "w", "KeyW");
    await waitFor("direction.textContent === '上'");
    await click(page, "#play");
    await waitFor("state.textContent === '已暂停' && !overlay.hidden");
    await click(page, "#freeze");
    await waitFor("freeze.getAttribute('aria-pressed') === 'true'");
    await delay(120);
    const before = Number(await page.js("document.getElementById('frame').textContent"));
    await delay(220);
    assert.equal(Number(await page.js("document.getElementById('frame').textContent")), before);
    await click(page, "#step");
    await waitFor("steps.textContent === '1' && !step.disabled");
    await click(page, "#next-frame");
    await waitFor("Number(steps.textContent) > 1 && !step.disabled");
    assert.equal(Number(await page.js("document.getElementById('frame').textContent")), before + 1);
    await click(page, "label[for=tab-vars]");
    assert.ok(await page.js("vars.offsetHeight > 0 && vars.textContent.includes('阶段')"));
    await click(page, "label[for=tab-source]");
    await click(page, "#restart");
    await click(page, "#next-frame");
    await waitFor("state.textContent === '运行中' && direction.textContent === '右'");
    await checkAccident(page, waitFor);
    await checkSafety(page, waitFor);
    await checkInitStack(page, waitFor);
    // 冻结模式排队开局。两个向上、三个向右正好吃到首颗珠，重新打开同一文件可恢复纪录。
    await click(page, "#play");
    await click(page, "#next-frame");
    await waitFor("state.textContent === '运行中' && !step.disabled");
    for (const [index, arrow] of ["ArrowUp","ArrowUp","ArrowRight","ArrowRight","ArrowRight"].entries()) {
        await key(page, arrow, arrow);
        await click(page, "#next-frame");
        await waitFor("Number(document.getElementById('frame').textContent) === " + (index + 2) + " && !step.disabled");
    }
    assert.equal(await page.js("score.textContent"), "10");
    assert.equal(await page.js("best.textContent"), "10");
    assert.ok(await page.js("tier.textContent.includes('高频核验中') && tier.textContent.includes('L1')"));
    assert.ok(await page.js("events.textContent.includes('升级至高频核验 L1')"));
    await page.call("Page.reload");
    await waitFor("document.querySelector('#state')?.textContent === '待启动' && best.textContent === '10'");
    assert.equal(await page.js("score.textContent"), "0");
    await checkDocket(page, waitFor);
    await checkExamples(page, waitFor);
    await checkGuestCompiler(page, waitFor);
    await checkCasebooks(page, waitFor);
    await checkWordRewrite(page, waitFor);
    await checkProse(page, waitFor);
    await checkIntroduction(page, waitFor);
    await checkReply(page, waitFor);
    await checkPrintRoom(page, waitFor);
    assert.deepEqual(page.exceptions, []);
    assert.deepEqual(page.requests.filter(url => /^https?:/i.test(url)), []);
    assert.deepEqual(page.requests.filter(url => url.startsWith("file:") && url !== entry), []);
}

// 使用 Chrome 的真实 DOM 和独立 Worker，记录待机 20 拍的改动、传输字节与同一可见区换行高亮耗时。
async function benchmarkUI(page) {
    await page.call("Page.enable");
    await page.call("Runtime.enable");
    await page.call("Page.addScriptToEvaluateOnNewDocument", {source: `
      globalThis.sample = {frames:0, bytes:0, edits:0};
      globalThis.Worker = class extends Worker {
        constructor(...args) {
          super(...args);
          this.addEventListener('message', ({data}) => {
            if (data.type === 'snapshot' && data.request === 'heartbeat' && sample.frames < 20) {
              sample.bytes += new TextEncoder().encode(JSON.stringify(data)).length;
              sample.frames++;
            }
          });
        }
      };
      document.addEventListener('DOMContentLoaded', () => {
        new MutationObserver(changes => {
          if (sample.frames && sample.frames <= 20) sample.edits += changes.length;
        }).observe(document.body, {subtree:true, childList:true, characterData:true, attributes:true});
      });`});
    await page.call("Emulation.setDeviceMetricsOverride", {...desktop, deviceScaleFactor:1, mobile:false});
    await page.call("Page.navigate", {url:entry});
    await until(() => page.js("globalThis.sample?.frames === 20"), "20 拍待机采样",
      async () => JSON.stringify({runtime:page.exceptions, page:await page.js("[sample, diagnostic.textContent, document.querySelector('#incident-detail').textContent]")}));
    const measurements = await page.js(`(() => {
      const timings = [];
      for (let round=0; round<5; round++) {
        const start = performance.now();
        for (let i=0;i<200;i++) FeilongUI.refreshSource(1 + i % 8);
        timings.push(performance.now()-start);
      }
      return {...sample, highlight200ms:timings.sort((a,b)=>a-b)[2]};
    })()`);
    console.log("Chrome 工作台基准", JSON.stringify(measurements));
}

await mkdir(standalone);
await mkdir(downloads);
await copyFile(new URL("../projects/snake/index.html", import.meta.url), path.join(standalone, "index.html"));
const chrome = spawn(findChrome(), [
    "--headless=new", "--disable-background-networking", "--disable-component-update", "--disable-sync",
    "--disable-backgrounding-occluded-windows", "--disable-renderer-backgrounding",
    "--no-first-run", "--no-default-browser-check", "--disable-background-timer-throttling",
    "--user-data-dir=" + profile, "--remote-debugging-port=0", "about:blank"
], {windowsHide:true, stdio:["ignore","ignore","pipe"]});
let log = "";
chrome.stderr.on("data", data => { log = (log + data).slice(-12000); });
const closed = once(chrome, "close");
let socket;
try {
    const endpoint = await until(() => /DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//.exec(log), "Chrome 回环端口 " + profile);
    const targets = await (await fetch("http://127.0.0.1:" + endpoint[1] + "/json/list")).json();
    socket = new WebSocket(targets.find(target => target.type === "page").webSocketDebuggerUrl);
    await once(socket, "open");
    if (process.argv.includes("--bench-ui")) await benchmarkUI(connect(socket));
    else {
        await exercise(connect(socket));
        console.log("Chrome 单文件 file:// 验收通过，零外部请求。已验证自编译、真实 FLBC 下载和重新执行、自我介绍归档、印刷间重审及补印，以及游戏、调试与窄屏回归。");
    }
} finally {
    socket?.close();
    chrome.kill();
    await closed;
    // 仅清理本次新建的临时隔离配置；截图仅在显式选择时保留。
    assert.equal(path.dirname(dir), temp);
    assert.ok(path.basename(dir).startsWith("feilong-browser-"));
    assert.equal(path.dirname(profile), dir);
    await rm(savePictures ? profile : dir, {recursive:true, force:true, maxRetries:5, retryDelay:150});
    if (savePictures) {
        assert.equal(path.dirname(standalone), dir);
        await rm(standalone, {recursive:true, force:true});
        assert.equal(path.dirname(downloads), dir);
        await rm(downloads, {recursive:true, force:true});
    }
}
