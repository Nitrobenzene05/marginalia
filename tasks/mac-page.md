# 派活单：Mac 版页面适配（红绿灯让位、快捷键提示、菜单联动）

类型：复杂
档位：中 —— 接口已经写死，改动分散在几个文件，要读懂一部分 app.js。

## 背景
Marginalia 0.8.0 要出 macOS 版，规范在 `plans/20261207-v80-spec.md`。本单只负责 `public/` 下的页面。主进程那边由另一张单按同一份规范并行实现（§1 的 IPC），你只按接口调用，不用等它。

## 要做什么
- 新建 `public/core/platform.js`（规范 §3.1）。
- `public/index.html` `<head>` 内联脚本里加 `is-mac-app` 判断（规范 §3.2）。
- CSS（规范 §3.3）：`public/styles/app.css`、`public/styles/cosmos.css`。
- `public/app.js`：只改规范 §3.4 列出的地方（`onKey`、`onReadingZoomShortcut`、同步文件夹占位、启动时设置 title、新增菜单 / 全屏 / 打开 PDF 的绑定）。
- `public/core/theme.js`（规范 §3.5）。
- 新文案进 `public/i18n/ja.js`。

## 接口（必须严格遵守）
见规范 §1（`window.marginaliaApp` 的新字段）和 §3.1。所有调用都写成可选：`window.marginaliaApp?.onMenuAction?.(…)`，网页版和旧版主进程下不能报错。

## 设计规范
- `design-ui`：拖动区不能挡住按钮；`#theme-pop`、`#account-pop` 里的按钮必须能点。
- 几何数值照规范，不要自己改。

## 不要做
- 不碰 `electron/`、`package.json`、`README*`、`folder-sync.mjs`、`tests/`（测试已写好，不许改断言）。
- 不做 ⌘1/⌘2/⌘3 切页面，不在主题弹窗里加「跟随系统」（用户已否决）。
- Windows 和网页版的外观、快捷键提示（仍是 `Ctrl + O`）不能变。

## 验收标准
- [ ] `node --test tests/platform.test.mjs tests/i18n.test.mjs` 全部通过
- [ ] `npm test` 中，除 `mac-menu.test.mjs`、`mac-build.test.mjs` 和 folder-sync 的 darwin 用例外全部通过
- [ ] 用 `npm start` 起服务，在浏览器里打开首页没有报错；用开发者工具手动给 `<html>` 加 `is-mac-app` 后，顶栏左侧让出 92px、复习 HUD 下移（回执里附两张截图的路径，放 `logs/`）

## 相关文件
- 规范 `plans/20261207-v80-spec.md` §1、§3
- `public/app.js`：`onKey` 约第 605 行，`onReadingZoomShortcut` 约第 2659 行，同步文件夹占位约第 6463 行，`openImport` 第 656 行，`importFile` 第 702 行，`openSettings` 第 5606 行
- `public/styles/app.css` 第 19 行 `.topbar`、第 952 行 media；`public/styles/cosmos.css` 第 106–117 行
