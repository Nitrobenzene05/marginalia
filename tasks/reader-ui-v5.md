# 派活单：重排正文缩放、点读查词、检索结果「先打开再加入书架」

类型：复杂

## 背景
用户的三个新需求，都在 `public/app.js` 的阅读与检索部分，按顺序做完。

## 1. 重排正文缩放
- 「重排正文」视图也要有和「原版 PDF」相同的缩放工具条（复用 `createPdfZoomBar` 的样式与结构，抽成通用组件；两个视图各自记倍率）：「−」「100%」「＋」「适合宽度」→ 重排正文里第四个按钮叫「默认大小」。
- 实现：给 `#flow` 设 CSS 变量 `--reading-scale`（档位 80% 90% 100% 110% 120% 135% 150% 175% 200%），正文、标题、图注、公式、参考文献的字号按比例放大（在 `public/styles/app.css` 用 `calc(原字号 * var(--reading-scale))`），行长 `--measure` 也随之放宽，但不超过阅读区宽度。图片宽度不变（图本身按栏宽显示）。
- 快捷键：重排正文视图下 Ctrl/Cmd + 滚轮（按 deltaY 累计 ≥ 60px 才走一档，参照现有 `onPdfZoomShortcut`）、Ctrl/Cmd + = / - / 0。
- 缩放后保持阅读位置：记下视口顶部所在段落及段内比例，缩放后滚回；墨迹底痕（`#ink`）用 `clearInk(true)` 清掉或重画。
- 倍率存 `localStorage` 的 `marginalia.flowZoom`。

## 2. 点读查词
- 在「重排正文」和「原版 PDF」的文字层里，**单击一个英文单词就查这个词**（不必拖选）。用 `document.caretPositionFromPoint`（回退 `caretRangeFromPoint`）定位点击处字符，向两边扩展到词边界（字母、数字、词内连字符和撇号；去掉两端标点），构造 Range 后走现有的查词流程（`drawInk` → `flyWord` → `lookup`，与框选完全一致，包括飘字动效）。
- 不触发的情况：点击发生在拖选结束时（mouseup 时选区非空）、双击/三击（`e.detail > 1`，交给浏览器原生选词，原生选词仍走框选查词）、点在按钮/链接/图片/图注工具/译文/`.para-tools` 上、点在空白处（caret 不在文字上或点击点离字符框超过 4px）、点在已收藏的词上（保持现有 `onReaderClick` 回看收藏词的行为）、点在中文或纯数字上。
- 防误触：mousedown 与 mouseup 位移 > 4px 或按住 > 500ms 不算点击。
- 开关：设置里加「点击单词即查词（点读）」勾选，默认开；`localStorage` 的 `marginalia.clickLookup`。第一次在一篇论文里点读成功后，toast 一次：「已开启点读：单击单词即可查词，拖选可以查短语。可在「API 设置」里关闭。」（只提示一次）。
- 鼠标悬停在单词上时光标用 `cursor: text` 不变，不加悬停高亮（不要逐词包 span）。

## 3. 检索结果「先打开、再决定加入书架」（试读）
- 检索结果卡片和首页「为你推荐」卡片的主按钮改为「打开阅读」（`btn primary sm`），原「加入书架 ▾」降为次按钮（`btn ghost sm`，保留文件夹弹层）。已在书架上的论文仍显示「在书架中 · 打开」。
- 点「打开阅读」：用现有下载与解析流程（`addWorkToShelf` 里 `ingest` 的路径）导入，但记录带 `trial: true`，然后直接打开阅读。**试读论文不出现在**书架、首页「继续阅读」、书架计数、推荐去重，也**不同步**到 Drive（`store.exportSyncState` 过滤掉 `trial`，`public/core/store.js` 里改；`listPapers` 一类接口加参数或在调用处过滤，选侵入最小的做法）。
- 阅读试读论文时，顶栏下方（阅读区顶部，吸顶）显示一条横幅：
  左侧「试读中 · 尚未加入书架」，右侧按钮「加入书架」（`btn primary sm`，带 ▾ 文件夹选择，复用 `folderPopover`）和「返回检索结果」（`btn link`，回到 `openSearch()` 并保留原检索结果与滚动位置）。从推荐卡片打开时，第二个按钮叫「回到书桌」。
- 点「加入书架」：把记录改成 `trial: false`（带选中的文件夹），触发同步，横幅换成一条 toast「已加入书架」+ 横幅消失。
- 试读期间查的词照常进收藏词（来源记该论文）；阅读进度照常记录。
- 清理：试读论文最多保留最近 8 篇（按打开时间），超出删除最旧的（`store.deletePaper` 的硬删除，不留墓碑，因为从未同步过）。
- 文案（直接用）：横幅「试读中 · 尚未加入书架」；按钮「打开阅读」「加入书架」「返回检索结果」「回到书桌」；toast「已加入书架」「已加入书架 · 放进「{文件夹}」」。

## 接口（必须严格遵守）
```
paper.trial?: boolean          // true = 试读，未进书架；缺省视为 false
localStorage: marginalia.flowZoom（数字，默认 1）、marginalia.clickLookup（'0' 关闭，其余开启）
不改 public/core/parse.js、pdf.js、figures.js、letterflight.js 的接口。
```

## 设计规范
- 遵守 `design-ui`（按钮最小 24px、焦点环、tabular-nums、主次按钮层级）、`design-motion`（缩放即时生效不加动画；横幅出现用现有 `--dur-2` 淡入即可）、`design-copywriting`（文案照上面）。变量取自 `public/styles/tokens.css`，样式写在 `public/styles/app.css` 末尾新开 `/* v0.4 */`。

## 不要做
- 不要碰 `public/core/parse.js`、`public/core/pdf.js`、`public/core/figures.js`、`tests/parse.test.mjs`、`tests/figures.test.mjs`、`tests/private-papers.test.mjs`（另一张单在改）。
- 不要改查词动效 `public/core/letterflight.js`、`measureGlyphs / flyWord / launch`（只调用它们）。
- 不要把试读论文同步到 Drive。

## 验收标准
- [ ] `node --check public/app.js`；`NODE_OPTIONS="--preserve-symlinks --preserve-symlinks-main" node --test tests/` 全部通过；为 store 的 `trial` 过滤（exportSyncState 不含试读）和点读的「扩展到词边界」纯函数各加测试（可把词边界函数放进 `public/core/` 新文件以便测试）。
- [ ] 回执 notes：改动的函数列表；点读的触发/不触发判定；试读记录的生命周期。

## 相关文件
- `public/app.js`（`onSelection`、`onReaderClick`、`createPdfZoomBar`、`onPdfZoomShortcut`、`workCard`、`workActions`、`addWorkToShelf`、`ingest`、`openPaper`、`renderHome`、`openShelf`、`openSearch`）、`public/core/store.js`、`public/index.html`（设置表单）、`public/styles/app.css`
