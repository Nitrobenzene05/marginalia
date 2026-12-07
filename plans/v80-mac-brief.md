# 需求：Marginalia 的 macOS 版（完全移植）

Marginalia 0.7.2 现在只有 Windows 版（Electron 45 + 本地 Node 服务 `server.mjs`，窗口里加载 `http://127.0.0.1:5178/`）。
要做一份和 Windows 版功能完全一致、但用起来像原生 Mac 应用的 macOS 版。请独立出一份并列方案，**侧重设计和文案**，写到 `plans/` 下。

## 现状（供参考，只读这些）
- `electron/main.mjs`（167 行）：窗口、菜单（文件 / 编辑 / 视图，中日双语）、单实例、关窗即退出、`autoHideMenuBar`。
- `package.json` 的 `build`：只有 `win` + `nsis`。
- `public/index.html` 第 107 行：导入按钮提示写死 `Ctrl + O`；`README.md` / `README.ja.md` 也写 `Ctrl + O`。界面快捷键已同时认 `metaKey`。
- 界面语言：简体中文 + 日文（`public/i18n/ja.js`）。

## 请回答
1. **窗口外观**：保留系统标题栏，还是用 `titleBarStyle: 'hiddenInset'` 把红绿灯融进页面顶栏？如果融进去，顶栏要怎么让位（左侧留多宽、拖动区域放哪）、深色主题下怎么处理。给出你的推荐和理由。
2. **菜单栏**：Mac 的应用菜单（关于 Marginalia / 设置… ⌘, / 隐藏 / 退出）、文件、编辑、视图、窗口、帮助各放什么；中文和日文两套菜单文案。
3. **快捷键与提示文字**：所有出现 `Ctrl` 的地方在 Mac 上怎么写（⌘O 还是 Cmd + O），中日文案。
4. **Mac 特有的体验**：关掉最后一个窗口后的行为、Dock 图标、拖 PDF 到 Dock 图标打开、深色模式跟随系统、触控板捏合缩放 PDF 等——哪些值得做、哪些不做。
5. **安装与首次打开**：未签名应用在 macOS 上会被 Gatekeeper 拦（「无法验证开发者」）。如果先不买 Apple 开发者账号，README 和安装页要怎么写引导文案（中日两版），让普通研究者也能顺利打开。
6. **DMG 安装窗口**的视觉（背景、图标位置、文案）。

## 约束
- 不改任何阅读、复习、同步的功能逻辑；Windows 版行为必须保持不变。
- 设计规范按 skills 索引里的 `design` 入口（尤其 `design-ui`、`design-copywriting`）。
