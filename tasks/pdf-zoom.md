# 派活单：原版 PDF 视图的缩放

类型：简单

## 背景
「原版 PDF」视图现在固定按阅读区宽度（上限 1.5 倍）渲染，用户要能放大缩小。

## 要做什么
- `public/app.js` 的 `renderPdfView` / `renderPdfPage`（约 913–970 行）：缩放倍率 `state.pdfZoom`（相对「适合宽度」的倍数，默认 1 = 适合宽度），实际 scale = fitScale × pdfZoom，限制在 0.5–3 之间。
- 在 `#pdfview` 顶部加一个**吸顶的小工具条**（`position: sticky; top: 0`，只在 PDF 视图显示）：「−」「100%」（点击回到适合宽度）「＋」，以及「适合宽度」按钮。百分比用 tabular-nums。按钮 `aria-label` 分别为「缩小」「重置为适合宽度」「放大」。档位：50% 67% 80% 90% 100% 110% 125% 150% 175% 200% 250% 300%。
- 快捷键：PDF 视图下 Ctrl + 滚轮、Ctrl + = / Ctrl + - / Ctrl + 0（阻止 Electron 默认整页缩放，只缩放 PDF）。
- 缩放后保持阅读位置：记录缩放前视口中心所在的页码和页内比例，重排后滚回同一位置。页面宽于阅读区时允许横向滚动（`#pdfview` 内部 `overflow-x: auto`，页面居中）。
- 重新渲染：已渲染的页先用 CSS 尺寸占位（不要整页闪白），重新渲染进入视口附近的页；连续点击时防抖 150ms；渲染中的旧任务结果在 scale 变了以后丢弃。
- 文字层（textLayer）要跟着缩放，框选查词在缩放后仍然对准（renderPage 已设置 `--scale-factor`）。
- 倍率按论文记在 `localStorage` 的 `marginalia.pdfZoom`（全局一个值即可），重新打开论文沿用。
- 窗口宽度变化时（resize 防抖 200ms）按新的适合宽度重算。

## 接口（必须严格遵守）
```
state.pdfZoom: number（默认 1）
不改 public/core/pdf.js 的 renderPage(doc, n, container, scale) 签名。
```

## 设计规范
- 遵守 `design-ui`（按钮最小 24px 点击区、焦点环、tabular-nums）和 `design-motion`（不加动画；缩放即时生效）。变量取自 `public/styles/tokens.css`，样式写在 `public/styles/app.css` 末尾新开一段 `/* pdf zoom */`。工具条用现有 `.btn ghost sm` 样式、底色用 `var(--panel)`，细边框 `var(--line)`。
- 文案：中文，按钮文字用符号 「−」「＋」，中间是百分比，最右「适合宽度」。

## 不要做
- 只改 `public/app.js` 中 PDF 视图相关函数（以及 `setView` 里显示/隐藏工具条需要的一两行）、`public/index.html`（如需要）、`public/styles/app.css` 末尾。
- 不要碰 `public/core/*`、查词动效（flyWord / launch / typeReveal / renderCard）、设置与同步代码（另一边在改）。

## 验收标准
- [ ] `node --check public/app.js` 通过；`NODE_OPTIONS="--preserve-symlinks --preserve-symlinks-main" node --test tests/` 全部通过。
- [ ] 回执 notes：改动的函数列表、快捷键如何拦截 Electron 默认缩放。

## 相关文件
- `public/app.js`（renderPdfView、renderPdfPage、setView）、`public/core/pdf.js`（renderPage，只读）、`public/styles/app.css`
