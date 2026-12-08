# 派活单：「这次更新了什么」通知补全

类型：复杂
档位：中 —— 接口已写死在规范里，改动集中在两个文件，需要读懂现有的 updater 状态机。

## 背景
应用内更新已经有升级后首次启动的 toast，但手动覆盖安装、从 0.8.0 升上来、或安装前没拿到说明正文时，不弹或者没有正文。规范：`plans/20261208-v83-spec.md` §3（只读这一节）。现有实现：`electron/updater.mjs` 第 118–140 行（justUpdated 的判断）和第 355–410 行（install / markBootReady），`public/core/updater-ui.js` 第 428 行附近（toast）。

## 要做的
照 §3 第 1–4 条：
1. `electron/updater.mjs` 导出 `detectJustUpdated`（签名和返回值见规范），`createUpdater` 改用它；`hasUserData` 看 `userData` 下有没有 `Local Storage` 或 `IndexedDB` 目录。
2. `justUpdated.body` 为空时请求 `releases/tags/v<当前版本>` 补正文和 `html_url`，然后推送状态；失败静默。请求复用现有的 fetch / User-Agent 写法。
3. `public/core/updater-ui.js`：「查看本次变化」的对话框按当前语言显示说明；正文为空显示「在 GitHub 上查看本次变化」链接；`from` 为 null 时不显示来源版本。

## 不要做
- 只改 `electron/updater.mjs`、`public/core/updater-ui.js`，确实需要时 `electron/main.mjs`。**不要改 `public/i18n/ja.js`**（另一张单同时在改）：如果新增了中文文案，在回执里列出「中文 → 建议日文」，由 Claude 补进去。
- 不改 `UpdaterState` 的其他字段，不改 Windows / Mac 的下载安装流程。

## 验收标准
- [ ] `tests/updater.test.mjs` 全部通过；`npm test` 除了 flow-modes 和 themes 里 ginkgo 相关的（别的单负责）之外全部通过（本机 Node 的 navigator 是日文时，设 `NODE_OPTIONS=--no-experimental-global-navigator`）
- [ ] 回执写明：补正文请求在什么时机发出、失败时界面显示什么；新增的中文文案清单
