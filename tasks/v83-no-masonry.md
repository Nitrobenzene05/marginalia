# 派活单：去掉「瀑布流」阅读方式

类型：简单
档位：中 —— 删除为主，但要在 app.js 里找准几处 masonry 分支，不能误删 book / continuous 共用的代码。

## 背景
用户决定取消重排正文的「瀑布」版式，只保留「连续」「翻书」。规范：`plans/20261208-v83-spec.md` §1（只读这一节）。

## 要做的
照 §1 改：`public/core/flow-modes.js`、`public/app.js`、`public/styles/flowmodes.css`、`public/i18n/ja.js`（只删 `"瀑布"` 一条）、`README.md`、`README.ja.md`（只改功能表那一行）。
- 以前存了 `marginalia.flowMode = 'masonry'` 的用户：回落到 `continuous` 并改写存储。
- `flowmodes.css` 里 masonry 和 book 共用的选择器（如第 2 行 `#flow[data-flow-mode="masonry"], #flow[data-flow-mode="book"]`）只去掉 masonry 那半，book 的样式一点都不能变。

## 不要做
- 不碰上面列出以外的文件（特别是 `electron/`、`public/core/updater-ui.js`、`public/core/theme.js`、`public/styles/themes.css`、`public/index.html`、`package.json`，别的单在改）。
- 不改「连续」「翻书」的任何行为。

## 验收标准
- [ ] `tests/flow-modes.test.mjs` 通过；`npm test` 除了 `themes.test.mjs` 里 ginkgo 的两条和 `updater.test.mjs`（别的单负责）之外全部通过（本机 Node 的 navigator 是日文时，设 `NODE_OPTIONS=--no-experimental-global-navigator`）
- [ ] 阅读页的版式切换只剩两个按钮；截图 `logs/v83-flowmodes.png`
- [ ] 回执列出删掉的函数和 app.js 里改动的位置
