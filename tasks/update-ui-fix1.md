# 返工单：应用内更新 · 页面（第 1 轮）

类型：复杂
档位：中 —— 问题都已经定位到行，改动集中在两个文件。

## 背景
`tasks/update-ui.md` 已经验收，Gemini 的验收（`reviews/20261207-update-gemini.md` 第 1、2、4 节）发现下面几个问题。规范仍是 `plans/20261207-v81-spec.md`。

## 要修的问题（只修这些）
1. **阅读中用户主动操作被吞掉**（验收 §1 问题 1）：「静默」只针对被动通知。用户自己点顶栏胶囊、点菜单「检查更新…」（`'check-updates'`）、在设置里点「检查更新」时，阅读中也必须照常打开 `#dlg-update` 或 Popover，并当场显示结果。手动检查的结果不能排进队列等回到书库再弹。
2. **960px 阅读态顶栏挤出右边界**（§1 问题 2）：窗口 ≤ 1179px 时，胶囊在所有状态（包括 `↓ 42%`）都只显示图标，文字放进 `title` / `aria-label`；`html.is-mac-app:not(.is-fullscreen)` 下这个断点放宽到 1256px。在 960px 下，中文和日文、显示和不显示 `API 设置 ● 未配置`、`html.is-mac-app` 加和不加的组合都要截图确认不溢出。
3. **安装失败后的「重试」调错了函数**（§1 问题 3、§4 第 2 条）：`operation === 'install'` 时，重试要调 `installNow`（带上续读位置），不能调 `check()`。
4. **Mac 取消授权后的处理**（§4 第 1、2 条）：`error.code === 'permission'` 且 `release` 还在时，视为「仍然就绪」：胶囊和书库夹页继续显示，Popover 不要突然关掉；错误只显示一次（toast 和书库红条二选一，选 toast）；toast 的主按钮是「现在重启更新」。
5. **Popover 打开时标题上出现焦点框**（§2 问题 1）：初始焦点放到第一个可交互按钮上（参照 `#theme-pop` 的做法）。
6. **底部多行错误 toast 的圆角过大**（§2 问题 2）：`#toasts .update-toast` 改用 `var(--radius-md)`。
7. `showDialog` 的默认值和调用签名不一致（§1 附注）：改成一致。

## 不要做
- 只改 `public/core/updater-ui.js`、`public/styles/updater.css`；确实需要时可以改 `public/index.html`、`public/i18n/ja.js`。其他文件都不碰。
- 不改 `UpdaterState` 的结构。

## 验收标准
- [ ] `npm test` 全部通过（本机 Node 的 navigator 是日文时，按你上次的办法设 `NODE_OPTIONS=--no-experimental-global-navigator`）
- [ ] 截图放在 `logs/update-fix1-*.png`：阅读中手动检查（显示「已是最新」和「有新版」两种结果）；960px 下的四种顶栏组合；permission 错误后的书库；打开的 Popover（标题上没有焦点框）；多行错误 toast
- [ ] 回执逐条写明 1–7 各自怎么改的
