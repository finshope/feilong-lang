// 肥龙语开发用离线同步器。编织独立 HTML 与白皮书阅读页，不加载网络资源。
import {mkdir, readFile, readdir, writeFile} from "node:fs/promises";
import {rebuild, vocabulary, grammar} from "../language/bootstrap/node.mjs";

const root = new URL("../", import.meta.url);
const check = process.argv.includes("--check");

/** 源文件与开发构建路径均相对仓库定位，不依赖调用者当前目录。 */
function local(name) {
  return new URL(name, root);
}

/** 仓库签出换行不影响内置源码和静态文档的内容。 */
async function readText(name) {
  return (await readFile(local(name), "utf8")).replace(/\r\n/g, "\n");
}

/** 源码和文档的任意文本都仅作为可见文本进入 HTML。 */
function escapeText(value) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

/** 白皮书使用的行内排版只包含代码和强调。 */
function inline(value) {
  return escapeText(value).replace(/`([^`]+)`|\*\*(.+?)\*\*/g, (_, code, strong) =>
    code === undefined ? "<strong>" + strong + "</strong>" : "<code>" + code + "</code>");
}

/** 将白皮书中的标题、段落、表格和代码块排成可双击阅读的本地页面。 */
function article(markdown) {
  const rows = markdown.split("\n");
  const html = [];
  let fence = false;
  let table = false;
  for (const line of rows) {
    if (line.startsWith("```") || line.startsWith("~~~")) {
      html.push(fence ? "</code></pre>" : "<pre><code>");
      fence = !fence;
      continue;
    }
    if (fence) {
      html.push(escapeText(line) + "\n");
      continue;
    }
    if (line.startsWith("|")) {
      if (/^\|[\s|:\-]+$/.test(line)) continue;
      const tag = table ? "td" : "th";
      if (!table) html.push('<div class="scroll"><table>');
      table = true;
      const cells = line.replace(/^\||\|$/g, "").split("|");
      html.push("<tr>" + cells.map(cell => "<" + tag + ">" + inline(cell.trim()) + "</" + tag + ">").join("") + "</tr>");
      continue;
    }
    if (table) html.push("</table></div>");
    table = false;
    const title = /^(#{1,4}) (.+)$/.exec(line);
    if (title) {
      const level = title[1].length;
      html.push("<h" + level + ">" + inline(title[2]) + "</h" + level + ">");
    } else if (line.trim()) {
      html.push("<p>" + inline(line.replace(/^- /, "• ")) + "</p>");
    }
  }
  if (table) html.push("</table></div>");
  return html.join("");
}

/** 写入指定的派生文件，检查模式仅读回并与本次内容比对。 */
async function generate(name, content) {
  if (check) {
    if (await readText(name) !== content) throw new Error(name + " 已过期，请运行 node tools/sync.mjs");
    return;
  }
  await writeFile(local(name), content, "utf8");
}

// 运行台内按章展开，首次打开文档时只排版第一章。独立阅读页仍输出完整排版。
function paperChapters(html) {
  const [title, ...chapters] = html.split("<h2>");
  return title + chapters.map((chapter, i) => {
    const end = chapter.indexOf("</h2>");
    const heading = chapter.slice(0, end);
    return '<details class="paper-chapter"' + (i === 0 ? " open" : "") + "><summary>" + heading +
      "</summary>" + chapter.slice(end + 5) + "</details>";
  }).join("");
}
// 闭合脚本标签只在外层模板生成；程序和客体源码在 HTML 的原始文本节点里传递。
function scriptText(text) {
  return text.replace(/<\/script/gi, "<\\/script");
}
/** 使用本地源码、规范和自举镜像编织独立浏览器工作台，不写回任何原件。 */
async function buildWorkbench(selfHost) {
  const snake = await readText("projects/snake/snake.feilong");
  // 词典由实际可编译的拼法生成，离线白皮书与 CLI 的词表同源。
  const glossary = ["## 可换写的近义词速查", "", "| 规范拼法 | 同义拼法 |", "| --- | --- |",
    ...FeilongWords.lookup().map(([term,...aliases]) => "| "+(term==="||" ? "逻辑或（双竖线）" : term)+" | "+aliases.join("、")+" |")].join("\n");
  const paper = article(await readText("docs/WHITEPAPER.md")+"\n\n"+glossary);
  const template = await readText("projects/workbench/workbench.template.html");
  const examples = {};
  for (const name of (await readdir(local("examples/"))).sort()) {
    if (name.endsWith(".feilong")) examples[name] = await readText("examples/" + name);
  }
  const workerFiles = [
    "language/edge-audit.js", "language/permits.js", "language/bootstrap/reading-expressions.js",
    "language/bootstrap/case-sentences.js", "language/bootstrap/reply.js", "language/bootstrap/prose.js", "language/engine.js",
    "language/bootstrap/words.js", "language/bootstrap/optimization-cases.js", "language/bootstrap/kernel.js",
    "language/bootstrap/grammar-table.js", "language/bootstrap/compiler.js", "projects/workbench/worker.js"
  ];
  const workerCode = await Promise.all(workerFiles.map(readText));
  const compilerBoot = "runFeilongWorker(FeilongSelf.create(FeilongKernel.fromImage(" +
    JSON.stringify(selfHost.image) + ")," + JSON.stringify(vocabulary) + "," + JSON.stringify(grammar) + "));";
  const pieces = {
    DRAGON: "data:image/svg+xml," + encodeURIComponent(await readText("projects/workbench/dragon.svg")),
    STYLE: await readText("projects/workbench/style.css"),
    PAPER: paperChapters(paper),
    GUEST: JSON.stringify(snake).replaceAll("<", "\\u003c"),
    EXAMPLES: JSON.stringify(examples).replaceAll("<", "\\u003c"),
    COMPILER_SOURCE: JSON.stringify(selfHost.source).replaceAll("<", "\\u003c"),
    EXAMPLE_OPTIONS: Object.keys(examples).map(name =>
      '<option value="' + escapeText(name).replaceAll('"', "&quot;") + '">' + escapeText(name.slice(0, -8)) + '</option>').join(""),
    WORKER: scriptText(workerCode.join("\n") + "\n" + compilerBoot),
    RENDER: scriptText(await readText("language/bootstrap/words.js") + "\nFeilongWords.vocabulary=" +
      JSON.stringify(vocabulary) + ";\n" + await readText("language/bootstrap/reading-expressions.js") +
      "\n" + await readText("language/bootstrap/case-sentences.js") + "\n" + await readText("language/bootstrap/reply.js") +
      "\n" + await readText("language/bootstrap/prose.js") +
      "\n" + await readText("projects/workbench/render.js")),
    MONITOR: scriptText(await readText("projects/workbench/monitor.js")),
    APP: scriptText(await readText("projects/workbench/app.js"))
  };
  const playable = template.replace(/\{\{([A-Z_]+)\}\}/g, (_, key) => {
    if (!Object.hasOwn(pieces, key)) throw new Error("未知单页模板字段 " + key);
    return pieces[key];
  });
  await generate("build/index.html", playable);
  await generate("projects/snake/index.html", playable);
  await generate("build/规范.html", `<!doctype html>
  <html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>肥龙语语言规范白皮书</title>
  <style>
  *{box-sizing:border-box}body{margin:0;background:#151a19;color:#e2e7dd;font:16px/1.85 system-ui,sans-serif}main{max-width:900px;margin:auto;padding:32px clamp(18px,5vw,64px) 80px}a{color:#d4fa79}h1{font-size:clamp(28px,4vw,44px);line-height:1.25}h2{margin-top:2em;border-bottom:1px solid #455045;padding-bottom:.3em}h3,strong{color:#c8ec98}p{margin:.55em 0}pre,.scroll{overflow:auto}pre{background:#212822;padding:1em;border-left:3px solid #b8e56e;border-radius:4px}code{font: .91em/1.7 Consolas,monospace;color:#d5edb9}table{border-collapse:collapse;font-size:.91em}td,th{padding:.45em .7em;border:1px solid #435041;text-align:left}th{background:#29342a}
  </style><main><nav><a href="index.html">← 返回肥龙语运行台</a></nav>${paper}</main></html>
  `);
}

// 两种构建入口共用阶段零、阶段一与阶段二的实审，不需要预置可执行种子。
const compilerOnly = process.argv.includes("--compiler-only");
for (const flag of process.argv.slice(2)) {
  if (flag !== "--compiler-only" && flag !== "--check") throw new Error("未知构建参数 " + flag);
}
if (!check) await mkdir(local("build/"), {recursive:true});
const selfHost = await rebuild();
await generate("build/compiler.feilong", selfHost.source);
await generate("build/compiler-image.json", JSON.stringify(selfHost.image) + "\n");
if (!compilerOnly) await buildWorkbench(selfHost);
