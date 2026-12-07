# 派活单：应用内更新 · 页面

类型：复杂
档位：中 —— 接口已经写死，但有一套新的界面组件，还要接上续读。

## 背景
0.8.1 加应用内更新，规范在 `plans/20261207-v81-spec.md`（用户已裁定）。本单负责 `public/` 下的页面。主进程那张单按同一份规范的 §1 并行实现，你只按接口调用（`window.marginaliaApp?.updater?.…`，全部写成可选调用）。

## 要做什么
- 新建 `public/core/release-notes.js`（规范 §3）。
- 新建 `public/core/updater-ui.js`、`public/styles/updater.css`，并在 `public/index.html` 里接上。界面、状态表、动效照 `plans/20261207-2320-gemini.md` 要点 3、4、5，文案照要点 7-A。
- **不做**要点 6（不改「API 设置」这个名字）。
- `public/app.js`：只加接线（导入、`'check-updates'` 菜单动作、启动时续读）。
- 新文案进 `public/i18n/ja.js`；`tests/i18n-keys.mjs` 的 `UI_FILES` 加上两个新文件（这是唯一允许改的测试辅助文件）。

## 接口（必须严格遵守）
规范 §1、§3。

## 设计规范
- `design-ui`、`design-motion`、`design-copywriting`。四套主题都只用现有 token，不要写死颜色；最小窗口 960px 时顶栏不能换行。

## 不要做
- 不碰 `electron/`、`package.json`、`.github/`、`README*`；除 `tests/i18n-keys.mjs` 外不碰 `tests/`。
- 网页版（没有 `window.marginaliaApp`）不能出现任何更新入口。
- 阅读中（`body.reading`）和复习中不能弹任何东西。

## 验收标准
- [ ] `node --test tests/release-notes.test.mjs tests/i18n.test.mjs` 全部通过
- [ ] `npm test` 中，除 `updater.test.mjs`、`mac-menu.test.mjs`、`mac-build.test.mjs` 外全部通过
- [ ] 用 `npm start` 在浏览器里打开，注入一个假的 `window.marginaliaApp.updater`，依次推送 available / downloading / ready / error / justUpdated 状态，各截一张图放 `logs/update-ui-*.png`，回执里列出路径；再截一张网页版（不注入）的顶栏，证明没有入口

## 相关文件
- 规范 `plans/20261207-v81-spec.md` §1、§3
- `public/app.js`：语言切换后恢复当前论文的写法在第 305–336 行附近（`LANG_SWITCH_KEY`），续读可以照这个思路；`bindChrome` 在第 431 行附近
