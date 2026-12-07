# 验收：应用内更新的交互和文案（Gemini）

规范：`plans/20261207-v81-spec.md`；你的原方案：`plans/20261207-2320-gemini.md`。只读代码，逐项给「通过 / 有问题（引用文件和行号）」：

1. `public/core/updater-ui.js`、`public/styles/updater.css`、`public/index.html`：状态表（要点 3）是否落实；阅读和复习中是否完全静默；960px 顶栏是否会挤；四套主题是否只用了 token。
2. 截图 `logs/update-ui-available.png`、`-downloading.png`、`-ready.png`、`-error.png`、`-justUpdated.png`、`-web-topbar.png`：视觉是否符合要点 3 的「新印次夹页」意象；Popover 标题上的焦点框是否合适。
3. `public/i18n/ja.js` 新增条目和 `electron/menu.mjs` 的更新菜单项：中日文案是否和要点 7 一致、是否自然。
4. `electron/updater-mac.mjs` 的替换脚本：从交互角度看，管理员授权框什么时候弹、取消后用户看到什么，是否合理。
5. `README.md`、`README.ja.md` 的「发布新版」一节是否清楚。

只写结论和具体问题，不要改任何文件。
