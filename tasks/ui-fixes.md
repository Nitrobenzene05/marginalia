# 派活单：按 Gemini 验收意见修界面

类型：复杂

## 背景
Marginalia 第一版前端已完成，Gemini 验收结论「小改后通过」。验收报告：`reviews/2026-12-04-v1-gemini.md`（13 条，按严重程度排序，每条有位置和建议改法）。

## 要做什么
按报告逐条修复第 1~13 条，采用报告里的「建议改法」，以下几处按主控的决定执行：
- 第 6 条（一屏一个主按钮）：空书桌时隐藏顶栏的「导入论文」（`#btn-import`），打开论文后再显示；页边的「生成评注」「先配置 API」「开始复习」改为次级按钮（`.btn.ghost`）。复习页、弹窗内的主按钮不变。
- 第 7 条（窄屏）：≤ 900px 时顶栏允许换成两行（`flex-wrap: wrap`），不要横向滚动；加一个只在窄屏出现的「目录」按钮，点开用 `<dialog class="drawer">` 显示目录（复用 `renderToc` 生成的内容，点条目后关闭抽屉并跳转）。
- 第 2 条：复习层保持 `<div id="review">`，但打开时把焦点移到卡片上的第一个按钮，关闭时把焦点还给 `#btn-review`；`Space`/`Enter` 只在焦点不在按钮/链接上时才接管。
- 第 9 条的 JSON 兜底：`llm.js` 解析失败时抛出的错误对象带上 `raw`（原始回复，截断 2000 字），词卡和评注的错误框里用已有的 `.raw` 样式显示，并给「重新解析」按钮；文案别出现「JSON」，改成「模型返回的内容没能按结构解析」。
- 第 13 条的「译」按钮：保持 hover 显示，但在 `@media (hover: none)` 下常显（透明度 .6），并在词卡空状态加一行提示「把鼠标移到段落左侧，可以整段翻译」。

## 接口（必须严格遵守）
- 不改 `public/core/parse.js`、`classify.js`、`store.js`、`srs.js`、`pdf.js`、`server.mjs` 的导出与行为。
- `llm.js` 只允许改错误处理和文案；`LlmError` 增加可选字段 `raw`。
- 不改动画的设计（墨线 → 页边竖线 → 引线 → 词卡；朱印），只按第 5 条修属性和减弱动效覆盖。

## 设计规范
- `design-ui`、`design-motion`、`design-copywriting`；变量取自 `public/styles/tokens.css`，间距只用 4 的倍数。
- 文案统一用词：书架 / 目录 / 评注 / 词卡 / 收藏词 / 重排正文 / 原版 PDF / 未分类 / 返回论文。

## 不要做
- 只改 `public/app.js`、`public/index.html`、`public/styles/*.css`、`public/core/llm.js`。
- 不要引入依赖，不要加构建步骤，不要重写整体结构。

## 验收标准
- [ ] `node --test tests/` 全部通过（现有 58 个）。
- [ ] `node --check public/app.js` 无语法错误（app.js 是 ES module，可用 `node --input-type=module --check < public/app.js` 或同等方式）。
- [ ] 回执 notes 里逐条写 1~13 的处理结果（已修 / 部分修 + 原因）。

## 相关文件
- `reviews/2026-12-04-v1-gemini.md`
- `plans/20261204-1533-gemini.md` §5（文案手册）
