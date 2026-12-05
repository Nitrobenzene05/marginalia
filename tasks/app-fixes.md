# 派活单：按 Gemini 验收意见修桌面 app 与账号流程

类型：复杂

## 背景
桌面 app + Google 账号第一版已完成并实测（登录、合并、Drive 导入、双机同步、退出、过期都跑通）。Gemini 验收结论「小改后通过」：`reviews/2026-12-05-app-gemini.md`，共 15 条，每条有位置和建议改法。

## 要做什么
按报告逐条修复第 1~15 条，默认采用报告里的「改法」。以下几条按主控的决定执行：

- **第 5 条（登录取消/失败）**：`google.mjs` 在 callback 失败或用户取消时记下最近一次结果；`GET /api/google/status` 增加字段 `lastLogin: { result: 'cancelled' | 'failed', message: string, at: number } | null`（message 为中文、不含任何令牌或密钥；下一次 `POST /api/google/login` 时清空；登录成功也清空）。`pollLogin()` 看到 `lastLogin.at` 晚于本次点击登录的时间就退出等待态并弹对应提示（取消：「已取消 Google 登录，当前仍为访客模式。」；失败：报告 §2.2 的失败文案，带「打开 API 设置」）。10 分钟超时单独提示「Google 登录已超时，请重新点击「登录 Google」。」。
- **第 12 条（回到窗口）**：做成真的会回来：`electron/preload.cjs` 增加 `focusWindow()`，`electron/main.mjs` 用 `ipcMain.handle('focus-window')` 执行 `win.show(); win.focus()`（最小化时先 restore）。`pollLogin()` 登录成功时调用 `window.marginaliaApp?.focusWindow?.()`。账号卡文案保持「授权完成后会自动回到 Marginalia」，网页版下（没有 marginaliaApp）改为「授权完成后切回这个页面即可，会自动更新」。
- **第 6 条（清除配置）**：Google 分组已配置时显示文字按钮「清除 Google 配置」：已登录则先 `doLogout()`（切回访客书架），再 `saveConfig('', '')` 清空 ID 和密钥（`google.js` 的 `saveConfig` 要能显式传空字符串清除密钥）。保存时若 Client ID 被改成别的值且当前已登录，同样先退出再保存，并提示「Google 客户端已更换，请重新登录。」。
- **第 7 条**：抽 `handleAuthExpired()`，统一处理 `runSync` / `loadDrive` / `importDrive` / `fetchMissingPdf` 的 401：置 `acc.expired = true`、刷新状态、弹「Google 登录已过期…」带「重新登录」。stub 论文在未登录/过期时提示「这篇论文的正文还没同步到这台电脑。重新登录 Google 后会自动下载。」并给「重新登录」。
- **第 11 条**：卡片规则——有 `openedAt`：`{相对时间} · 已读 {n}%`（n 可以是 0）；无 `openedAt` 且无 progress：`刚导入 · 未开始`；不足一屏（span ≤ 0）的论文打开即记 progress = 1。`stopPaperWork()` 和 `pagehide` 时立即写入最后一次位置和进度（不要等 2 秒节流）。
- **第 15 条**：字号用现有变量：标题类 17px → `var(--text-reading)`；13px → `var(--text-body)`；`row-gap: 2px` → `var(--space-1)`。

## 接口（必须严格遵守）
- `/api/google/status` 只新增 `lastLogin` 字段，其他字段与行为不变。
- 不改 `public/core/store.js`、`sync.js`、`parse.js`、`classify.js`、`srs.js`、`pdf.js`、`llm.js` 的导出与行为。
- 不改框选查词动效、书桌布局结构和既有文案词表（书桌 / 书架 / 目录 / 评注 / 词卡 / 收藏词 / 重排正文 / 原版 PDF）。
- 任何地方都不许打印或返回 access token、refresh token、client secret。

## 设计规范
- `design-ui`、`design-copywriting`、`design-motion`；变量取自 `public/styles/tokens.css`，间距只用 4 的倍数。

## 不要做
- 只改 `public/app.js`、`public/index.html`、`public/styles/app.css`、`public/core/google.js`、`google.mjs`、`electron/main.mjs`、`electron/preload.cjs`、`tests/google.test.mjs`。
- 不引入依赖，不重写整体结构。

## 验收标准
- [ ] `node --test tests/` 全部通过（现有 83 个；为 `lastLogin` 在 `tests/google.test.mjs` 加测试：取消、失败、下次 login 清空、成功清空、message 不含密钥）。若沙箱里 realpath 被拒，可以加 `NODE_OPTIONS="--preserve-symlinks --preserve-symlinks-main"`。
- [ ] `node --input-type=module --check < public/app.js` 无语法错误。
- [ ] 回执 notes 里逐条写 1~15 的处理结果（已修 / 部分修 + 原因）。

## 相关文件
- `reviews/2026-12-05-app-gemini.md`
- `plans/20261205-app-copy-gemini.md`（文案方案）
