# 验收：Marginalia 0.6.7（交互、视觉、文案、逻辑风险）

请对照 `plans/20261205-v67-spec.md`（主控取舍）和你自己的方案 `plans/20261205-2129-gemini.md` 验收 0.6.7 的实现。三张单的回执：`receipts/v67-core.json`、`receipts/v67-visual.json`、`receipts/v67-integrate.json`。

主控已在浏览器实测通过：四套主题切换、arXiv 标题/摘要公式 KaTeX 排版、书脊学科词（AI / CHEM）、标重点（模拟回复：高亮、同源聚光、连线、目录编号、幻觉引文丢弃）、三种视图、翻书键盘翻页、宇宙复习翻卡打分。
主控自己修了三处：
1. 书脊标题、飘字背景、窗口标题里露出 `\bar{B} \to` 等 TeX 源码 → 新增 `public/core/texplain.js`（TeX → Unicode 可读文本），`bookshelf.spineTitle` 与 app 的 `plainTex` 改用它。
2. 翻书模式下焦点停在「连续/瀑布/翻书」切换钮上时，← → 会切换视图而不是翻页 → 翻书模式下这两个键改为翻页。
3. 复习卡入场动画与悬浮动画共用元素，`:focus-within` 暂停规则把入场动画也停在透明第一帧，卡片看不见 → 暂停规则排除入场/出场类。

## 请重点看（读代码）
- `public/core/math.js`、`texplain.js`：XSS 风险（KaTeX 输出插入 DOM 的方式、`trust:false`）、货币误判、`validateMathPatch` 是否能挡住 LLM 借公式改写正文。
- `public/core/analysis.js` 与 app.js 里标重点的接线：引文校验、Range 重建时机（视图切换、缩放、翻页、重排校对完成后）、同步合并。
- `public/core/llm.js`：前缀是否真正逐字节稳定（概览与标重点、查词）；同词复用的词形规则会不会把不同词并到一起。
- `public/core/flow-modes.js`：翻书分页在缩放、窗口尺寸变化、展开译文后的正确性；点读查词是否仍然可用。
- `public/core/cosmos.js` / `cosmos.css`：rAF 与 WebGL 上下文在关闭复习、切后台时是否释放；减少动效降级；卡片翻面后的文字清晰度（3D 变换 + backdrop-filter）。
- `public/styles/themes.css` 等：三种暗色主题下是否还有残留的浅色硬编码（对话框、toast、菜单、找论文页、设置页、PDF 原版视图工具条）。
- 所有新文案是否符合 `design-copywriting`。

## 输出
按「必须修 / 建议修 / 可以不修」分级，每条写文件和行号、问题、建议改法。最后给结论：通过 / 小改后通过 / 不通过。
