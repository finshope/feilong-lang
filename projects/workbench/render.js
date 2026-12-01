// 肥龙语运行台的显示层，只消费客体提交的显存快照和源码执行位置。
(() => {
  "use strict";

  const COLUMNS = 20;
  const ROWS = 16;
  const CELL = 36;
  const WIDTH = COLUMNS * CELL;
  const HEIGHT = ROWS * CELL;
  const landscape = document.createElement("canvas");
  landscape.width = WIDTH;
  landscape.height = HEIGHT;

  // 在固定分辨率上预绘远山、栅格和四角准星。运行中直接复用这张底图。
  function makeBackdrop() {
    const g = landscape.getContext("2d");
    const sky = g.createLinearGradient(0, 0, 0, HEIGHT);
    sky.addColorStop(0, "#18251e");
    sky.addColorStop(.69, "#1c2b23");
    sky.addColorStop(1, "#243329");
    g.fillStyle = sky;
    g.fillRect(0, 0, WIDTH, HEIGHT);
    ridge(g, [12,16,15,18,22,21,26,30,29,34,33,37,35,30,27,25,28,23,22,18,17,11,12,17,20,17,22,25,22,21,23,20,17,17,13,11,14], "#23362a");
    ridge(g, [18,20,16,15,13,11,10,8,10,12,11,13,15,13,12,11,8,5,6,8,10,8,11,13,15,17,19,22,20,20,23,19,21,24,23,27,24], "#29382a");
    g.strokeStyle = "#42524488";
    g.lineWidth = 1;
    g.beginPath();
    for (let x = CELL; x < WIDTH; x += CELL) {
      g.moveTo(x + .5, 0);
      g.lineTo(x + .5, HEIGHT);
    }
    for (let y = CELL; y < HEIGHT; y += CELL) {
      g.moveTo(0, y + .5);
      g.lineTo(WIDTH, y + .5);
    }
    g.stroke();
    g.fillStyle = "#60735a99";
    for (let row = 2; row < ROWS; row += 4) {
      for (let col = 2; col < COLUMNS; col += 4) g.fillRect(col * CELL - 1, row * CELL - 1, 3, 3);
    }
    g.fillStyle = "#849c6788";
    for (const [x, y, sx, sy] of [[5,5,1,1],[WIDTH-5,5,-1,1],[5,HEIGHT-5,1,-1],[WIDTH-5,HEIGHT-5,-1,-1]]) {
      g.fillRect(x, y, sx * 11, sy * 2);
      g.fillRect(x, y, sx * 2, sy * 11);
    }
  }

  // 将远山的高度采样绘制成像素阶梯，轮廓严格属于背景图层。
  function ridge(g, heights, color) {
    g.fillStyle = color;
    for (let i = 0; i < heights.length - 1; i++) {
      for (let j = 0; j < 4; j++) {
        const height = Math.round(heights[i] + (heights[i + 1] - heights[i]) * j / 4) * 4;
        g.fillRect(i * 20 + j * 5, HEIGHT - height, 5, height);
      }
    }
  }

  // 地址到屏幕左上角的位置换算；调用方提供已提交的有效格号。
  function point(address) {
    return [(address % COLUMNS) * CELL, Math.floor(address / COLUMNS) * CELL];
  }

  // 按相邻节段画连接和鳞甲。姿势完全来自显存中的格号。
  function drawBody(g, body) {
    for (let i = body.length - 1; i > 0; i--) {
      const [x, y] = point(body[i]);
      const [nextX, nextY] = point(body[i - 1]);
      if (Math.abs(nextX - x) + Math.abs(nextY - y) === CELL) {
        g.fillStyle = "#8bb65a";
        g.fillRect(Math.min(x, nextX) + 10, Math.min(y, nextY) + 10, Math.abs(nextX - x) + 16, Math.abs(nextY - y) + 16);
      }
    }
    for (let i = body.length - 1; i > 0; i--) {
      const [x, y] = point(body[i]);
      g.fillStyle = "#668747";
      g.fillRect(x + 4, y + 7, 28, 26);
      g.fillStyle = i % 2 ? "#a5d66e" : "#9ac967";
      g.fillRect(x + 4, y + 5, 28, 24);
      g.fillStyle = "#c9ea94";
      g.fillRect(x + 7, y + 5, 18, 3);
      g.fillStyle = "#85af59";
      g.fillRect(x + 16, y + 17, 4, 3);
      g.fillRect(x + 20, y + 14, 4, 3);
    }
  }

  // 角、口鼻与眼睛均使用同一套像素画。根据端口朝向旋转龙头。
  function drawHead(g, address, direction) {
    const [x, y] = point(address);
    g.save();
    g.translate(x + CELL / 2, y + CELL / 2);
    g.rotate((direction - 2) * Math.PI / 2);
    g.fillStyle = "#d8aa69";
    g.fillRect(-15, -17, 5, 11);
    g.fillRect(-17, -17, 5, 4);
    g.fillRect(-15, 7, 5, 9);
    g.fillStyle = "#739350";
    g.fillRect(-13, -9, 25, 24);
    g.fillStyle = "#d7f29b";
    g.fillRect(-12, -12, 23, 23);
    g.fillRect(7, -7, 9, 17);
    g.fillStyle = "#b8da80";
    g.fillRect(-11, 8, 25, 4);
    g.fillStyle = "#1c2b1e";
    g.fillRect(3, -9, 5, 5);
    g.fillRect(13, -4, 3, 3);
    g.fillRect(10, 5, 6, 2);
    g.fillStyle = "#ffefbe";
    g.fillRect(4, -9, 2, 2);
    g.restore();
  }

  // 龙珠独用珊瑚色调与十字闪光，保证形状和颜色都能区分龙身。
  function drawPearl(g, address) {
    const [x, y] = point(address);
    g.save();
    g.translate(x, y);
    g.fillStyle = "#ffad6324";
    g.fillRect(2, 8, 32, 21);
    g.fillRect(7, 3, 22, 30);
    g.fillStyle = "#c77046";
    g.fillRect(8, 10, 19, 17);
    g.fillRect(12, 6, 12, 25);
    g.fillStyle = "#ff9b69";
    g.fillRect(9, 9, 18, 15);
    g.fillRect(13, 6, 10, 20);
    g.fillStyle = "#ffdda1";
    g.fillRect(13, 10, 6, 4);
    g.fillRect(11, 14, 3, 3);
    g.fillRect(28, 3, 2, 7);
    g.fillRect(26, 5, 6, 2);
    g.restore();
  }

  // 向游戏画布合成一幅已归档的快照，显存可以为空。
  function renderBoard(canvas, model) {
    const g = canvas.getContext("2d");
    g.imageSmoothingEnabled = false;
    g.drawImage(landscape, 0, 0);
    if (model.food >= 0) drawPearl(g, model.food);
    drawBody(g, model.body);
    if (model.body.length) drawHead(g, model.body[0], model.direction);
  }

  const source = document.getElementById("source");
  const editor = source.closest(".editor");
  const color = document.getElementById("source-color");
  const gutter = document.getElementById("gutter");
  const ROW_HEIGHT = 22; // 与 .editor 的 --line 保持相同像素高度。
  const TOP_PAD = 10; // 与原生编辑框内边距一致。
  const SIDE_PAD = 10;
  let currentText = null;
  let sourceLines = [];
  let lineMark = 0;
  const codeRows = document.createElement("span");
  const numbers = document.createElement("span");
  codeRows.style.display = numbers.style.display = "block";
  color.replaceChildren(codeRows);
  gutter.replaceChildren(numbers);
  let firstDrawn = -1, endDrawn = -1;
  let markedLine = 0;
  let drawnLeft = NaN, drawnTop = NaN;
  // 编辑器仅负责着色，准确的类型、作用域与文书检查由 Worker 的编译器完成。
  const docketWords = new Set(("门禁域 拟就 所据事实为 另据事实为 反方举证 但保留 准予 案卷签发完毕 转述 用印 更名 修订 定点撤回 复核留存 " +
    "局部检索 完整检索 证据不足 补查余项 确认未见 已经命中 登记线路 显示引脚 推证上升沿 签发边沿票 逐级转签 核销边沿票 投递公报 投递可补偿公报 申请原样恢复").split(" "));
  const qualifierWords = new Set(("仅限主体 仅限动作 本拍 一次 全文 缺项 翻案条件 不保证安全 无法承诺安全 安全性未获保证 " +
    "且不能推出 且不足以证明").split(" "));

  // 仅给视口内的词元着色。编译器仍独立校验每条指令。
  function coloredRow(content) {
    const row = document.createElement("span");
    row.className = "source-row";
    const tokens = /#[^\n]*|[A-Za-z_\u4e00-\u9fff][A-Za-z0-9_\u4e00-\u9fff]*|\d+|[^A-Za-z_\u4e00-\u9fff0-9#]+/gu;
    for (const [token] of content.matchAll(tokens)) {
      const canonical = FeilongWords.canonical(token);
      let kind = "";
      if (token.startsWith("#")) kind = "remark";
      else if (/^[0-9]+$/.test(token)) kind = "literal";
      else if (docketWords.has(canonical)) kind = "keyword";
      else if (qualifierWords.has(canonical)) kind = "boundary";
      else if (/^(门禁|存证|核验|证据链转交|记录指纹|证据链统一归档|先灰度再放量|复核完毕|探针|灰度|审计|审计围栏|检查|评估|冻结|快照|哈希|夹具|回滚|备份与恢复演练|事故归档|发现异常立即回滚并统一归档)$/.test(canonical)) kind = "keyword";
      else if (/^(不是|而是|但不能据此定案|且不代表|且不必然导致|只能证明|不等于|等同于|并非|否则冻结证据链)$/.test(canonical)) kind = "boundary";
      if (kind) {
        const span = document.createElement("span");
        span.className = kind;
        span.textContent = token;
        row.append(span);
      } else row.append(token);
    }
    return row;
  }

  // 执行位置在同一视口内移动时，仅切换旧行和新行的样式。
  function markVisible(line, enabled) {
    const offset = line - 1 - firstDrawn;
    if (offset < 0 || line > endDrawn) return;
    numbers.children[offset].classList.toggle("current", enabled);
    codeRows.children[offset]?.classList.toggle("current", enabled);
  }

  // 当前行仅由执行位置决定。频繁单步时无需读取 DOM 的布局尺寸。
  function selectLine(line) {
    if (line === markedLine) return;
    markVisible(markedLine, false);
    markVisible(line, true);
    markedLine = line;
  }

  // 对齐真实 textarea 的可见行；只有文本或可见行范围改变才重新分词。
  function refreshSource(line = lineMark, follow = false, viewportChanged = false) {
    lineMark = line;
    if (currentText !== source.value) {
      currentText = source.value;
      sourceLines = currentText.split("\n");
      firstDrawn = -1;
    }
    if (!follow && !viewportChanged && firstDrawn >= 0) {
      selectLine(line);
      return;
    }
    if (!source.clientHeight) return;
    const targetY = TOP_PAD + (line - 1) * ROW_HEIGHT;
    if (follow && line > 0 && (targetY < source.scrollTop || targetY + ROW_HEIGHT > source.scrollTop + source.clientHeight)) {
      source.scrollTop = Math.max(0, targetY - 2 * ROW_HEIGHT);
    }
    const first = Math.max(0, Math.floor((source.scrollTop - TOP_PAD) / ROW_HEIGHT));
    const end = Math.min(sourceLines.length, first + 2 + Math.ceil(source.clientHeight / ROW_HEIGHT));
    const top = TOP_PAD + first * ROW_HEIGHT - source.scrollTop;
    const left = SIDE_PAD - source.scrollLeft;
    if (left !== drawnLeft || top !== drawnTop) {
      codeRows.style.transform = `translate(${left}px,${top}px)`;
      numbers.style.transform = `translateY(${top}px)`;
      drawnLeft = left;
      drawnTop = top;
    }
    if (first !== firstDrawn || end !== endDrawn) {
      const visible = sourceLines.slice(first, end);
      const useColor = visible.every(content => content.length <= 1024);
      const digits = visible.map((_, index) => {
        const number = document.createElement("span");
        number.textContent = String(first + index + 1);
        return number;
      });
      numbers.replaceChildren(...digits);
      codeRows.replaceChildren(...(useColor ? visible.map(coloredRow) : []));
      editor.classList.toggle("ready", useColor);
      firstDrawn = first;
      endDrawn = end;
      markedLine = 0;
    }
    selectLine(line);
  }

  makeBackdrop();
  const refreshViewport = () => refreshSource(lineMark, false, true);
  source.addEventListener("scroll", refreshViewport);
  document.getElementById("tab-source").addEventListener("change", refreshViewport);
  new ResizeObserver(refreshViewport).observe(source);
  globalThis.FeilongUI = {renderBoard, refreshSource};
})();
