# 派活单：0.6.7 接线——把公式、主题、论文分析、阅读视图、宇宙复习、书脊学科词、token 优化接进 app.js

类型：复杂

## 背景
T1（`tasks/v67-core.md`）和 T2（`tasks/v67-visual.md`）已经交付了模块、样式和 index.html 骨架。**先读两份回执**：`receipts/v67-core.json`、`receipts/v67-visual.json`。回执 notes 里逐条写了 T3 要接的调用点，**照做**。
规范：`plans/20261205-v67-spec.md`（主控取舍）+ `plans/20261205-2129-gemini.md`（细节、文案见要点 08）。

## 要做什么（都在 `public/app.js`，必要时小改 index.html / CSS）
1. **版本与迁移**：`package.json` 版本改成 `0.6.7`；`PARSE_VERSION` 6 → 7（补 mathHint）；ASSIST_VERSION 2 已由 T1 升好。
2. **公式**：
   - 元数据显示（标题、摘要、藏书签/书封、目录、找论文结果、推荐、书脊标题若能放得下就用纯文本去掉 `$`）走 `splitTex` + `renderTex`，节点挂 `data-raw-tex`；书脊、窗口标题、通知这类纯文本处用去掉定界符的可读文本（写个小函数，不要显示 `$`）。
   - 正文：`block.mathLatex` 整块渲染（行间），`block.mathPatches` 用 `applyMathPatches` 渲染行内；渲染失败回退原文。
   - LLM 复原的公式 `<span class="m-math" data-math-src="llm" tabindex="0">`，悬停 400ms / 点击浮出「公式原稿对照」气泡（PDF 原文、LaTeX 源码、复制 LaTeX、还原为原文）；按住 Alt 全页临时显示原文；「查看原始解析」关闭全部补丁。
   - 查词、翻译、上下文取句时用 `mathToPlain`，把公式序列化为 `$tex$`；点读查词不能因为 KaTeX 节点而错位（KaTeX 节点内点击不触发查词）。
3. **主题**：启动 `applyTheme(currentTheme())`；`#btn-theme` / `#theme-pop` 交互（Esc 关闭、点外部关闭、键盘可达）；设置弹窗 `name=theme` 五项同步；跟随 `motion.js` 的动画打开浮层。
4. **书脊学科词**：`spineFoot(paper, metrics.width)` 返回 `{ text, size, tracking, lines }`，按回执渲染（双行分别渲染）。
5. **论文分析（标重点）**：
   - 页边「评注」里加「概览 / 标重点」子标签；`#flow-zoom` 工具条加 `.an-tools`（`.an-pill` + `.an-filter`），文案照 G 要点 08。
   - 点「分析这篇论文」调用 `llm.analyzeHighlights(paper, { signal, force })`；有加载、取消、≥10s 显示已用时、错误重试、空状态（未分析 / 无同源组 / 全部引文失配）。结果存进论文记录 `paper.highlights = { version, at, model, data }` 并随同步保存（像 `paper.analysis` 一样）。
   - 用 `blockIndex` / 回执里说的 bN 对应关系给 DOM 段落打 `data-bid`，`locateQuote` 求偏移，建 Range 注册到 `CSS.highlights`（`hl-metric`、`hl-claim`、`hl-s1..s4`，第 5 组起循环）；不拆文本节点。段首侧标 `.hl-badge`。
   - 过滤浮层可分别开关三类、全部隐藏、重新分析；同源组聚光灯：点正文标记或侧栏卡片 → 其他高亮降淡、目录里对应章节亮编号点、侧栏卡片展开，Esc 退出；提示条「正在聚焦「{名称}」· 共 {n} 处 · 退出聚焦」。点击卡片里的位置跳读到对应段落并闪一下。
   - 视图切换、缩放、重排校对完成、翻书翻页后重建 Range。
6. **阅读视图**：`#flow-zoom` 里缩放组之后加 `.seg` 三段（连续 / 瀑布 / 翻书，aria-label「阅读版式」），存 `marginalia.flowMode`；按回执调用 `setFlowMode`，保持阅读位置；翻书模式下目录跳转、搜索定位、恢复进度要能翻到对应页；翻书里点「译」用浮层卡片；切到原版 PDF 时隐藏三段控件；首访翻书提示「点击页边或按 ← / → 翻页」（只出一次）。翻书模式下 ← → 不能和其它快捷键冲突。
7. **宇宙复习**：按回执接 `mountCosmos` / `pulse` / `step` / `setPaused` / `setReduced` / `destroy`，加左右邻卡、`.is-flipped` 翻面、`.rv-out-again` / `.rv-out-good` 出场、四角 HUD 文案；删掉旧的翻面和飞出代码（回执列了）。焦点管理、键盘（Space、1–4、Esc、Tab 困在对话框内）保持可用。
8. **token**：查词卡展示 `reusedFromPaper`（「已复用本文查词记录（未消耗 token）」+「结合本句重查」，重查 `force:true`）；`#usage-line` 用 `usageSummary(getUsage())`；重排校对用 `ASSIST_MAX_TOKENS`；概览分析改用 T1 的新 `analyzePaper` 结构。
9. **README**：功能列表补上本版内容；字体与第三方许可段落加 KaTeX（MIT）。

## 设计规范
- `design`、`design-ui`、`design-motion`、`design-copywriting`；复习页 `design-showcase`。
- 所有新出现 / 消失的界面元素都经过动画（沿用 `core/motion.js`），减少动效下降级。

## 不要做
- 不要改 T1/T2 模块的导出接口；确实要改，写进回执并同步改测试。
- 不要把 API key 写进任何文件；`tests/private/` 的 PDF 不要复制到别处。
- 不要留下 `public/_demo*` 或 `public/_tmp`。
- 运行时错误要避免：改完用 `node --check public/app.js`，并在真实浏览器里打开 `http://127.0.0.1:5178`（`node server.mjs`）看控制台没有报错（0.6.0 曾因为一个未定义变量导致整页脚本挂掉，单元测试没发现）。

## 验收标准
- [ ] `NODE_OPTIONS="--preserve-symlinks --preserve-symlinks-main" node --test tests/` 全部通过。
- [ ] 浏览器实测（可用 `tests/fixtures/*.pdf` 临时放到 `public/_tmp/` 导入，结束后删除；LLM 回复可用拦截 `/api/chat` 的模拟数据）：四套主题切换；arXiv 标题公式排版；书脊学科词；标重点高亮与聚光；三种视图切换不丢位置；复习宇宙场景翻卡打分；减少动效降级；控制台无报错。回执里写清每项结果。

## 相关文件
- `public/app.js`、`public/index.html`、`public/styles/*.css`、`package.json`、`README.md`
