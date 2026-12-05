# 验收报告：Marginalia 桌面 App + Google 账号（交互与文案）

> 验收依据：[20261205-app-copy-gemini.md](file:///C:/Users/zhang/AppData/Local/Claude-Data/claude_pzs8sxrjxfjjc/scratch-workspaces/fdfb622b-0f54-48eb-9ffb-0e1ae840d9bf/4c70e619-e476-4485-bf4a-a38ee6e15815/scratch-2026-12-04-bd493c/marginalia/plans/20261205-app-copy-gemini.md) 与 [review-checklist.md](file:///D:/Agents/skills/design/review-checklist.md) 的 C、D、G 三节。  
> 四项已知有意偏离（启动停在书桌、已读 % 取最大值且滚动位置仅存本机、登录过期保留原账号书架并增加「切换为访客」、「开始导入」仅在「arXiv / 链接」页签显示）已按设计意图确认，不计入问题。

整体骨架、桌面端「收」的视觉克制、中文语气、键盘页签导航和零多余动效完成度很高；但有几处明确的交互 Bug、账号/过期状态脱节及文案拼接瑕疵需要修完再放行。

---

## 一、严重问题（P0 · 阻断主流程或产生错乱状态）

1. **✗ 在首页书桌拖选任何英文文字会画出墨迹线并抛异常**
   - **位置**：[public/index.html](file:///C:/Users/zhang/AppData/Local/Claude-Data/claude_pzs8sxrjxfjjc/scratch-workspaces/fdfb622b-0f54-48eb-9ffb-0e1ae840d9bf/4c70e619-e476-4485-bf4a-a38ee6e15815/scratch-2026-12-04-bd493c/marginalia/public/index.html#L35-L52)、[public/app.js](file:///C:/Users/zhang/AppData/Local/Claude-Data/claude_pzs8sxrjxfjjc/scratch-workspaces/fdfb622b-0f54-48eb-9ffb-0e1ae840d9bf/4c70e619-e476-4485-bf4a-a38ee6e15815/scratch-2026-12-04-bd493c/marginalia/public/app.js#L735-L776)
   - **现象**：`#empty` 改为 `.home` 后仍在 `#reader` 内，但 `onSelection` 只排除了 `.empty-sheet`，未判断 `!state.paper`。在书桌拖选 `Marginalia`、`Google Drive`、邮箱等英文文本时，`drawInk(range)` 会直接在首页画出墨迹下划线，随后 `contextOf` 调用 `findSentence` 访问 `state.paper.abstract` 抛出 `TypeError`。`onReaderClick` 同样缺 `!state.paper` 守卫。
   - **改法**：在 `onSelection` 与 `onReaderClick` 开头加 `if (!state.paper) return;`，并将 `.empty-sheet` 排除项同步改为 `.home`。

2. **✗ 从「Google Drive」页签登录完成后不加载列表，直接误报「Drive 里还没有 PDF 文件」**
   - **位置**：[public/app.js](file:///C:/Users/zhang/AppData/Local/Claude-Data/claude_pzs8sxrjxfjjc/scratch-workspaces/fdfb622b-0f54-48eb-9ffb-0e1ae840d9bf/4c70e619-e476-4485-bf4a-a38ee6e15815/scratch-2026-12-04-bd493c/marginalia/public/app.js#L1654)、[public/app.js](file:///C:/Users/zhang/AppData/Local/Claude-Data/claude_pzs8sxrjxfjjc/scratch-workspaces/fdfb622b-0f54-48eb-9ffb-0e1ae840d9bf/4c70e619-e476-4485-bf4a-a38ee6e15815/scratch-2026-12-04-bd493c/marginalia/public/app.js#L1880-L1903)
   - **现象**：在导入弹窗的 Google Drive 页签点「登录 Google」并授权完成后，`renderAccount()` 以 `{ reload: false }` 调用 `renderDrivePane()`。此时 `#drive-q` 刚被新建，但因 `reload` 为 `false`，跳过了 `loadDrive(true)` 直接执行 `paintDriveList()`，导致刚登录就显示空的「Drive 里还没有 PDF 文件」，违背等待态刚承诺的「授权完成后，这里会自动列出你的 PDF」。
   - **改法**：在 `renderDrivePane` 中，当 `!$('#drive-q', pane)`（首次从引导态切入列表态）时强制 `reload = true`（或判断 `if (reload || justMounted)` 时调用 `loadDrive(true)`）。

3. **✗ Google Drive 列表加载失败后点击「重试」会直接关闭导入弹窗**
   - **位置**：[public/index.html](file:///C:/Users/zhang/AppData/Local/Claude-Data/claude_pzs8sxrjxfjjc/scratch-workspaces/fdfb622b-0f54-48eb-9ffb-0e1ae840d9bf/4c70e619-e476-4485-bf4a-a38ee6e15815/scratch-2026-12-04-bd493c/marginalia/public/index.html#L86-L104)、[public/app.js](file:///C:/Users/zhang/AppData/Local/Claude-Data/claude_pzs8sxrjxfjjc/scratch-workspaces/fdfb622b-0f54-48eb-9ffb-0e1ae840d9bf/4c70e619-e476-4485-bf4a-a38ee6e15815/scratch-2026-12-04-bd493c/marginalia/public/app.js#L571)、[public/app.js](file:///C:/Users/zhang/AppData/Local/Claude-Data/claude_pzs8sxrjxfjjc/scratch-workspaces/fdfb622b-0f54-48eb-9ffb-0e1ae840d9bf/4c70e619-e476-4485-bf4a-a38ee6e15815/scratch-2026-12-04-bd493c/marginalia/public/app.js#L1954)
   - **现象**：`#ipane-drive` 位于 `<form method="dialog" id="form-import">` 内，`renderIssue()` 创建的「重试」按钮未设 `type="button"`（默认为 `submit`）。点击后 `form-import` 的 submit 监听因 `submitter.value !== 'default'` 未调用 `preventDefault()`，表单按 `method="dialog"` 提交并立即关闭 `#dlg-import`。
   - **改法**：在 `renderIssue()` 生成按钮时补上 `type: 'button'`。

4. **✗ 切换 Google 账号后不清空 Drive 缓存，新账号会看到上一个账号的文件列表**
   - **位置**：[public/app.js](file:///C:/Users/zhang/AppData/Local/Claude-Data/claude_pzs8sxrjxfjjc/scratch-workspaces/fdfb622b-0f54-48eb-9ffb-0e1ae840d9bf/4c70e619-e476-4485-bf4a-a38ee6e15815/scratch-2026-12-04-bd493c/marginalia/public/app.js#L1729-L1776)、[public/app.js](file:///C:/Users/zhang/AppData/Local/Claude-Data/claude_pzs8sxrjxfjjc/scratch-workspaces/fdfb622b-0f54-48eb-9ffb-0e1ae840d9bf/4c70e619-e476-4485-bf4a-a38ee6e15815/scratch-2026-12-04-bd493c/marginalia/public/app.js#L1878)
   - **现象**：`doLogout()` 与 `onSignedIn()` 均未重置 `drive`（`q`、`files`、`next`、`error`、`ctl`）。退出 A 账号再登录 B 账号后，打开 Drive 页签因 `drive.files.length > 0` 不会重新拉取，直接展示 A 账号的缓存列表与搜索词，点击导入会报 404。
   - **改法**：新增 `resetDrive()`（abort 请求并清空 `drive.q/files/next/error`），在 `doLogout()` 与 `onSignedIn()` 中调用。

5. **✗ 浏览器端取消授权或 OAuth 回调失败后，App 端卡在「等待浏览器授权…」长达 10 分钟**
   - **位置**：[google.mjs](file:///C:/Users/zhang/AppData/Local/Claude-Data/claude_pzs8sxrjxfjjc/scratch-workspaces/fdfb622b-0f54-48eb-9ffb-0e1ae840d9bf/4c70e619-e476-4485-bf4a-a38ee6e15815/scratch-2026-12-04-bd493c/marginalia/google.mjs#L251-L299)、[public/app.js](file:///C:/Users/zhang/AppData/Local/Claude-Data/claude_pzs8sxrjxfjjc/scratch-workspaces/fdfb622b-0f54-48eb-9ffb-0e1ae840d9bf/4c70e619-e476-4485-bf4a-a38ee6e15815/scratch-2026-12-04-bd493c/marginalia/public/app.js#L1696-L1718)
   - **现象**：用户在 Google 页面点取消（`access_denied`）或换取 token 失败（如密钥填错返回 502）时，`google.mjs` 只渲染了浏览器回调页，`/api/google/status` 不暴露这次登录结果。App 端 `pollLogin()` 只能一直轮询，直到用户手动点「取消登录」或 10 分钟超时（且超时后还调用 `cancelLogin()` 误报「已取消 Google 登录」）。
   - **改法**：`google.mjs` 在 `callback()` 失败/取消时暂存最近一次 `lastLoginError`（如 `{ code: 'cancelled' | 'failed', message }`，下一次 `login()` 或读走后清除），由 `/api/google/status` 返回；`pollLogin()` 检测到后立刻退出等待态并弹出对应失败/取消 Toast（方案 §2.2）；10 分钟超时单独提示「Google 登录已超时，请重新点击『登录 Google』。」。

6. **✗ 清空 Google 配置残留旧密钥，且已登录状态下清空/更换 Client ID 会导致账号库与界面错位**
   - **位置**：[public/index.html](file:///C:/Users/zhang/AppData/Local/Claude-Data/claude_pzs8sxrjxfjjc/scratch-workspaces/fdfb622b-0f54-48eb-9ffb-0e1ae840d9bf/4c70e619-e476-4485-bf4a-a38ee6e15815/scratch-2026-12-04-bd493c/marginalia/public/index.html#L134-L156)、[public/app.js](file:///C:/Users/zhang/AppData/Local/Claude-Data/claude_pzs8sxrjxfjjc/scratch-workspaces/fdfb622b-0f54-48eb-9ffb-0e1ae840d9bf/4c70e619-e476-4485-bf4a-a38ee6e15815/scratch-2026-12-04-bd493c/marginalia/public/app.js#L1365-L1376)、[public/core/google.js](file:///C:/Users/zhang/AppData/Local/Claude-Data/claude_pzs8sxrjxfjjc/scratch-workspaces/fdfb622b-0f54-48eb-9ffb-0e1ae840d9bf/4c70e619-e476-4485-bf4a-a38ee6e15815/scratch-2026-12-04-bd493c/marginalia/public/core/google.js#L27-L31)
   - **现象**：
     1. 缺少方案 §5.1 的「清除 Google 配置」操作；用户手动清空 Client ID 保存时，`google.saveConfig` 因 `if (clientSecret)` 不传 `clientSecret`，磁盘仍保留旧密钥，但 Toast 却提示「Google 配置已清除」，重开设置后密钥框仍显示「已保存（留空则不修改）」。
     2. 若清空 Client ID 前已登录，服务端清了 token，前端却未清 `marginalia.lastUser` 也未切回访客数据库 `marginalia`；下次启动 `initAccount()` 会进入 `!configured && expired` 的错乱态（顶栏显「✕ 登录过期」，书桌显「尚未配置 Google 同步」）。
   - **改法**：当 `clientId === ''` 时显式传 `clientSecret: ''` 一并清空；并在 Google 分组已配置时补上文字按钮「清除 Google 配置」；服务端因清空/变更 Client ID 导致会话失效时，前端同步清理登录状态（或先执行 `doLogout()` 切回访客书架）。

---

## 二、中等问题（P1 · 交互死胡同、规范违背或窄屏截断）

7. **✗ Drive / 拉取 PDF / Stub 论文遇到 401（登录过期）或未登录时状态脱节、缺少下一步按钮**
   - **位置**：[public/app.js](file:///C:/Users/zhang/AppData/Local/Claude-Data/claude_pzs8sxrjxfjjc/scratch-workspaces/fdfb622b-0f54-48eb-9ffb-0e1ae840d9bf/4c70e619-e476-4485-bf4a-a38ee6e15815/scratch-2026-12-04-bd493c/marginalia/public/app.js#L428-L432)、[public/app.js](file:///C:/Users/zhang/AppData/Local/Claude-Data/claude_pzs8sxrjxfjjc/scratch-workspaces/fdfb622b-0f54-48eb-9ffb-0e1ae840d9bf/4c70e619-e476-4485-bf4a-a38ee6e15815/scratch-2026-12-04-bd493c/marginalia/public/app.js#L1841-L1852)、[public/app.js](file:///C:/Users/zhang/AppData/Local/Claude-Data/claude_pzs8sxrjxfjjc/scratch-workspaces/fdfb622b-0f54-48eb-9ffb-0e1ae840d9bf/4c70e619-e476-4485-bf4a-a38ee6e15815/scratch-2026-12-04-bd493c/marginalia/public/app.js#L1885-L1890)、[public/app.js](file:///C:/Users/zhang/AppData/Local/Claude-Data/claude_pzs8sxrjxfjjc/scratch-workspaces/fdfb622b-0f54-48eb-9ffb-0e1ae840d9bf/4c70e619-e476-4485-bf4a-a38ee6e15815/scratch-2026-12-04-bd493c/marginalia/public/app.js#L1919)、[public/app.js](file:///C:/Users/zhang/AppData/Local/Claude-Data/claude_pzs8sxrjxfjjc/scratch-workspaces/fdfb622b-0f54-48eb-9ffb-0e1ae840d9bf/4c70e619-e476-4485-bf4a-a38ee6e15815/scratch-2026-12-04-bd493c/marginalia/public/app.js#L1975-L1980)
   - **现象**（违背清单 C「空和错误有下一步」）：
     1. `loadDrive` 收到 401 只调用 `refreshAccount()`，**未置 `acc.expired = true`**，导致书桌仍停在该账号书架，账号卡却误显「当前为访客模式」、顶栏误显「○ 未登录」；`importDrive` 和 `fetchMissingPdf` 收到 401 同样未处理过期态。
     2. `fetchMissingPdf` 针对「来自 Google Drive 且未登录/过期」仅给了「切回重排正文」，没给「登录 Google / 重新登录」按钮。
     3. 登录过期后点击书架上未下完正文的 stub 论文，`openPaper` 提示「还在从 Google Drive 同步，稍等片刻再打开」并调 `runSync`，但 `runSync` 在 `!signedIn` 时直接空返回，成了死胡同。
     4. Drive 页签引导态未区分 `acc.expired`（仍写「登录后即可导入」+「登录 Google」而非「Google 登录已过期」+「重新登录」）；且等待态（line 1885）少了「重新打开授权页」按钮。
   - **改法**：抽一个统一的 `handleAuthExpired()` 供 `runSync`/`loadDrive`/`importDrive`/`fetchMissingPdf` 在 401 时复用；在 `fetchMissingPdf` 的 Drive 未登录分支、`openPaper` 的 stub 分支和 Drive 页签引导态均补全「重新登录 / 登录 Google」操作按钮；Drive 等待态补上「重新打开授权页」。

8. **✗ Drive 列表的「已在书架」标签在长文件名下会被截断隐藏，且对比度不达标（4.18:1 < 4.5:1）**
   - **位置**：[public/app.js](file:///C:/Users/zhang/AppData/Local/Claude-Data/claude_pzs8sxrjxfjjc/scratch-workspaces/fdfb622b-0f54-48eb-9ffb-0e1ae840d9bf/4c70e619-e476-4485-bf4a-a38ee6e15815/scratch-2026-12-04-bd493c/marginalia/public/app.js#L1946)、[public/styles/app.css](file:///C:/Users/zhang/AppData/Local/Claude-Data/claude_pzs8sxrjxfjjc/scratch-workspaces/fdfb622b-0f54-48eb-9ffb-0e1ae840d9bf/4c70e619-e476-4485-bf4a-a38ee6e15815/scratch-2026-12-04-bd493c/marginalia/public/styles/app.css#L451-L452)
   - **现象**（违背清单 C「正文对比度 ≥ 4.5:1」）：
     1. `.tag` 放在带 `overflow: hidden; text-overflow: ellipsis` 的 `.drive-item .n` 内部末尾，英文论文 PDF 文件名稍长就会把「已在书架」直接裁掉。
     2. `.tag` 用了 `color: var(--faint)`（`#827868`）配 `--overlay`（`#FDFBF5`），对比度仅 **4.18:1**，且 `design-ui` §4 明确禁止将 `--faint` 用于可读文字。
   - **改法**：`.drive-item .n` 改为 `display: flex; align-items: center; gap: var(--space-2); min-width: 0;`，文件名放进独立 `<span class="name">` 做单行省略，`.tag` 加 `flex: none; color: var(--muted);`（对比度 > 7:1）。

9. **✗ Drive 列表加载与原版 PDF 重新拉取缺少超过 10 秒的已用时与取消操作**
   - **位置**：[public/app.js](file:///C:/Users/zhang/AppData/Local/Claude-Data/claude_pzs8sxrjxfjjc/scratch-workspaces/fdfb622b-0f54-48eb-9ffb-0e1ae840d9bf/4c70e619-e476-4485-bf4a-a38ee6e15815/scratch-2026-12-04-bd493c/marginalia/public/app.js#L1853-L1868)、[public/app.js](file:///C:/Users/zhang/AppData/Local/Claude-Data/claude_pzs8sxrjxfjjc/scratch-workspaces/fdfb622b-0f54-48eb-9ffb-0e1ae840d9bf/4c70e619-e476-4485-bf4a-a38ee6e15815/scratch-2026-12-04-bd493c/marginalia/public/app.js#L1905-L1923)、[public/app.js](file:///C:/Users/zhang/AppData/Local/Claude-Data/claude_pzs8sxrjxfjjc/scratch-workspaces/fdfb622b-0f54-48eb-9ffb-0e1ae840d9bf/4c70e619-e476-4485-bf4a-a38ee6e15815/scratch-2026-12-04-bd493c/marginalia/public/app.js#L1953)
   - **现象**（违背清单 C「超过 10 秒有进度和取消」及方案 §3）：
     1. `loadDrive` 虽然创建了 `drive.ctl`，但超过 10 秒不会补显 `已用时 {sec}s` 和「取消」按钮；关闭 `#dlg-import` 时也未 abort 正在进行的请求；加载期间「刷新列表」按钮未禁用。
     2. `fetchMissingPdf` 拉取最大 60 MB PDF 时没有 `AbortController`、没有超时/已用时显示、没有「取消」按钮，切回重排正文后下载仍在后台空跑。
   - **改法**：两处加载态参照 `lookup`/`runAnalysis` 加 10 秒计时器与「取消」按钮（触发 `abort()`）；`#dlg-import` close 时 `drive.ctl?.abort()`；`stopPaperWork` 与 `setView('flow')` 时中止正在进行的 `fetchMissingPdf`。

10. **✗ 375 宽下「继续阅读」区头与登录回调页排版溢出/贴边**
    - **位置**：[public/styles/app.css](file:///C:/Users/zhang/AppData/Local/Claude-Data/claude_pzs8sxrjxfjjc/scratch-workspaces/fdfb622b-0f54-48eb-9ffb-0e1ae840d9bf/4c70e619-e476-4485-bf4a-a38ee6e15815/scratch-2026-12-04-bd493c/marginalia/public/styles/app.css#L404)、[public/styles/app.css](file:///C:/Users/zhang/AppData/Local/Claude-Data/claude_pzs8sxrjxfjjc/scratch-workspaces/fdfb622b-0f54-48eb-9ffb-0e1ae840d9bf/4c70e619-e476-4485-bf4a-a38ee6e15815/scratch-2026-12-04-bd493c/marginalia/public/styles/app.css#L444)、[google.mjs](file:///C:/Users/zhang/AppData/Local/Claude-Data/claude_pzs8sxrjxfjjc/scratch-workspaces/fdfb622b-0f54-48eb-9ffb-0e1ae840d9bf/4c70e619-e476-4485-bf4a-a38ee6e15815/scratch-2026-12-04-bd493c/marginalia/google.mjs#L49-L51)
    - **现象**（违背清单 C「375 宽下重排而不是缩小或截断」）：
      1. 当书架超过 5 篇时，`.home-main-head` 内有「继续阅读」+「查看全部书架（N）」+「导入论文」（共约 328px），在 375px 下 `.home-main` 内部可用宽度约 293px，未设 `flex-wrap: wrap` 会直接横向溢出。
      2. `.import-tabs` 三个页签总宽约 301px，在 375px 弹窗内容区（约 304px）内极其逼仄，换字体易溢出。
      3. `google.mjs` 的 `callbackPage` 设了 `main { max-width: 26rem; margin: 18vh auto 0; }`（`26rem = 416px`），在 375px 下卡片紧贴屏幕左右边缘，无外边距。
    - **改法**：`.home-main-head` 加 `flex-wrap: wrap;`；`.import-tabs` 加 `max-width: 100%; flex-wrap: wrap;`（或在 `<= 480px` 缩小左右 padding）；`callbackPage` 的 `body` 加 `padding: 0 16px;`。

11. **✗ 书桌论文卡会出现「刚刚 · 未开始」配「继续阅读」的矛盾状态，且 2 秒内离开丢失进度**
    - **位置**：[public/app.js](file:///C:/Users/zhang/AppData/Local/Claude-Data/claude_pzs8sxrjxfjjc/scratch-workspaces/fdfb622b-0f54-48eb-9ffb-0e1ae840d9bf/4c70e619-e476-4485-bf4a-a38ee6e15815/scratch-2026-12-04-bd493c/marginalia/public/app.js#L459-L477)、[public/app.js](file:///C:/Users/zhang/AppData/Local/Claude-Data/claude_pzs8sxrjxfjjc/scratch-workspaces/fdfb622b-0f54-48eb-9ffb-0e1ae840d9bf/4c70e619-e476-4485-bf4a-a38ee6e15815/scratch-2026-12-04-bd493c/marginalia/public/app.js#L1569-L1576)
    - **现象**：
      1. 刚导入论文会立即 `openPaper` 写入 `openedAt`，但用户若停在第一屏就返回书桌（或短论文不足一屏导致 `span <= 0`），`progress` 仍为 0，卡片却会显示「刚刚 · 未开始」+ 悬停「继续阅读」。
      2. `trackProgress` 做了 2 秒节流，若用户在滚动后 2 秒内点「回到书桌」或切走论文，`state.paper !== p` 直接丢弃本次位置与进度，下次打不开上次位置。
    - **改法**：`openedAt` 存在但 `progress` 为 0 时显示 `已读 0%`（或 `刚打开`），仅在无 `openedAt` 且无 `progress` 时显示 `刚导入 · 未开始`；不足一屏的论文打开时直接记为已读或 100%；在 `stopPaperWork()` / `pagehide` 时同步落盘最后一次滚动位置与最大进度。

---

## 三、轻微问题（P2 · 文案准确性、拼接细节与样式尺度）

12. **✗ 等待授权文案承诺「会自动回到 Marginalia」，但桌面端实际不会自动唤回窗口**
    - **位置**：[public/app.js](file:///C:/Users/zhang/AppData/Local/Claude-Data/claude_pzs8sxrjxfjjc/scratch-workspaces/fdfb622b-0f54-48eb-9ffb-0e1ae840d9bf/4c70e619-e476-4485-bf4a-a38ee6e15815/scratch-2026-12-04-bd493c/marginalia/public/app.js#L1616)、[google.mjs](file:///C:/Users/zhang/AppData/Local/Claude-Data/claude_pzs8sxrjxfjjc/scratch-workspaces/fdfb622b-0f54-48eb-9ffb-0e1ae840d9bf/4c70e619-e476-4485-bf4a-a38ee6e15815/scratch-2026-12-04-bd493c/marginalia/google.mjs#L298)、[electron/main.mjs](file:///C:/Users/zhang/AppData/Local/Claude-Data/claude_pzs8sxrjxfjjc/scratch-workspaces/fdfb622b-0f54-48eb-9ffb-0e1ae840d9bf/4c70e619-e476-4485-bf4a-a38ee6e15815/scratch-2026-12-04-bd493c/marginalia/electron/main.mjs#L52-L82)
    - **现象**：账号卡写「授权完成后会自动回到 Marginalia」，但 `electron/main.mjs` 没有在 OAuth 回调后 `win.show(); win.focus()`，回调页也诚实地写着「可以回到 Marginalia 了」，两处矛盾（违背 `design-copywriting`「诚实」原则）。
    - **改法**：要么在回调成功时由 Electron 唤回窗口，要么把账号卡文案改为「授权完成后切回 Marginalia 即可自动更新；如果浏览器没有弹出，可以重新打开。」。

13. **✗ 账号卡同步失败写「点右侧重试」指错方向，且与顶栏 tooltip 出现文案重复与矛盾**
    - **位置**：[public/app.js](file:///C:/Users/zhang/AppData/Local/Claude-Data/claude_pzs8sxrjxfjjc/scratch-workspaces/fdfb622b-0f54-48eb-9ffb-0e1ae840d9bf/4c70e619-e476-4485-bf4a-a38ee6e15815/scratch-2026-12-04-bd493c/marginalia/public/app.js#L1631-L1640)、[public/app.js](file:///C:/Users/zhang/AppData/Local/Claude-Data/claude_pzs8sxrjxfjjc/scratch-workspaces/fdfb622b-0f54-48eb-9ffb-0e1ae840d9bf/4c70e619-e476-4485-bf4a-a38ee6e15815/scratch-2026-12-04-bd493c/marginalia/public/app.js#L1662-L1663)、[public/app.js](file:///C:/Users/zhang/AppData/Local/Claude-Data/claude_pzs8sxrjxfjjc/scratch-workspaces/fdfb622b-0f54-48eb-9ffb-0e1ae840d9bf/4c70e619-e476-4485-bf4a-a38ee6e15815/scratch-2026-12-04-bd493c/marginalia/public/app.js#L1793-L1798)
    - **现象**：
      1. 账号卡是纵向布局，「立即同步」按钮在**下方**而非右侧，line 1632 写「同步失败 · 点右侧重试」指错了位置；且紧接着 line 1637 又输出 `acc.syncError`，两行重复说「同步失败」。
      2. `syncMessage(e)` 在 status `0`/`401`/`403/429/507` 省略了「同步失败：」前缀（导致 line 1832 弹 Toast 时丢了第一句结论），默认分支 line 1797 却带了「同步失败（…）」，结果 line 1662 拼出 `上次同步失败：同步失败（…）…重试。 点击重试。`（双重「同步失败」、双重「重试」、句号后多半角空格）。
      3. line 1663 在刚登录尚未完成首次同步（`!acc.lastSync`）时，tooltip 拼出 `已同步到 Google Drive · 上次同步：尚未同步（点击立即同步）`，前后矛盾。
    - **改法**：
      - 账号卡失败时改为「同步失败 · 点下方「立即同步」重试」，下面只显示简短原因；
      - `syncMessage(e)` 统一返回纯原因（或拆分 `{ short, full }`），Toast 统一加「同步失败：」前缀，tooltip 改为 `上次同步失败：${short} 点击立即重试。`；
      - `!acc.lastSync` 时顶栏 tooltip 改为 `已登录 Google · 尚未同步（点击立即同步）`。

14. **✗ 几处零星文案细节与上下文不完全贴合**
    - **位置与问题**：
      - [public/app.js](file:///C:/Users/zhang/AppData/Local/Claude-Data/claude_pzs8sxrjxfjjc/scratch-workspaces/fdfb622b-0f54-48eb-9ffb-0e1ae840d9bf/4c70e619-e476-4485-bf4a-a38ee6e15815/scratch-2026-12-04-bd493c/marginalia/public/app.js#L1371)：保存 Google 设置后固定提示「回到书桌点『登录 Google』即可开始同步。」，但用户可能原本就在书桌、或原本已登录仅改了密钥。建议按 `state.account.status?.signedIn` 与 `state.paper` 区分文案。
      - [public/index.html](file:///C:/Users/zhang/AppData/Local/Claude-Data/claude_pzs8sxrjxfjjc/scratch-workspaces/fdfb622b-0f54-48eb-9ffb-0e1ae840d9bf/4c70e619-e476-4485-bf4a-a38ee6e15815/scratch-2026-12-04-bd493c/marginalia/public/index.html#L136)、[public/index.html](file:///C:/Users/zhang/AppData/Local/Claude-Data/claude_pzs8sxrjxfjjc/scratch-workspaces/fdfb622b-0f54-48eb-9ffb-0e1ae840d9bf/4c70e619-e476-4485-bf4a-a38ee6e15815/scratch-2026-12-04-bd493c/marginalia/public/index.html#L151)：第 136 行写「凭据由本机服务加密保存」（纯网页 `npm start` 下无 `safeStorage` 并非加密，建议写「凭据由本机服务保存（桌面端加密存储），不写入日志。」）；第 151 行 `…apps.googleusercontent.com` 漏了一个点，应为 `….apps.googleusercontent.com` 与第 139 行一致。
      - [electron/main.mjs](file:///C:/Users/zhang/AppData/Local/Claude-Data/claude_pzs8sxrjxfjjc/scratch-workspaces/fdfb622b-0f54-48eb-9ffb-0e1ae840d9bf/4c70e619-e476-4485-bf4a-a38ee6e15815/scratch-2026-12-04-bd493c/marginalia/electron/main.mjs#L114)：通用启动报错 `本地服务启动失败：${error.message}` 缺少下一步，建议补一句「请重新打开 Marginalia，或重启电脑后再试。」。
      - [google.mjs](file:///C:/Users/zhang/AppData/Local/Claude-Data/claude_pzs8sxrjxfjjc/scratch-workspaces/fdfb622b-0f54-48eb-9ffb-0e1ae840d9bf/4c70e619-e476-4485-bf4a-a38ee6e15815/scratch-2026-12-04-bd493c/marginalia/google.mjs#L56)、[google.mjs](file:///C:/Users/zhang/AppData/Local/Claude-Data/claude_pzs8sxrjxfjjc/scratch-workspaces/fdfb622b-0f54-48eb-9ffb-0e1ae840d9bf/4c70e619-e476-4485-bf4a-a38ee6e15815/scratch-2026-12-04-bd493c/marginalia/google.mjs#L296)：回调页 502 失败只说「请回到 Marginalia 重试」，可补「若多次失败，请到「API 设置」核对客户端 ID 与密钥。」；正文「这个页面可以关掉了」可略收为「可以关闭此标签页了。」。

15. **✗ 书桌与设置分组出现不在间距/字号阶梯的裸值（`2px`、`13px`、`17px`）**
    - **位置**：[public/styles/app.css](file:///C:/Users/zhang/AppData/Local/Claude-Data/claude_pzs8sxrjxfjjc/scratch-workspaces/fdfb622b-0f54-48eb-9ffb-0e1ae840d9bf/4c70e619-e476-4485-bf4a-a38ee6e15815/scratch-2026-12-04-bd493c/marginalia/public/styles/app.css#L413)、[public/styles/app.css](file:///C:/Users/zhang/AppData/Local/Claude-Data/claude_pzs8sxrjxfjjc/scratch-workspaces/fdfb622b-0f54-48eb-9ffb-0e1ae840d9bf/4c70e619-e476-4485-bf4a-a38ee6e15815/scratch-2026-12-04-bd493c/marginalia/public/styles/app.css#L417)、[public/styles/app.css](file:///C:/Users/zhang/AppData/Local/Claude-Data/claude_pzs8sxrjxfjjc/scratch-workspaces/fdfb622b-0f54-48eb-9ffb-0e1ae840d9bf/4c70e619-e476-4485-bf4a-a38ee6e15815/scratch-2026-12-04-bd493c/marginalia/public/styles/app.css#L423-L424)、[public/styles/app.css](file:///C:/Users/zhang/AppData/Local/Claude-Data/claude_pzs8sxrjxfjjc/scratch-workspaces/fdfb622b-0f54-48eb-9ffb-0e1ae840d9bf/4c70e619-e476-4485-bf4a-a38ee6e15815/scratch-2026-12-04-bd493c/marginalia/public/styles/app.css#L460-L464)
    - **现象**（违背清单 C「间距都在阶梯里」及 `design-ui` §11「字号差 ≤ 2px 假层级」）：`.recent-item` 用了 `row-gap: 2px`；`.account-card p` 与 `.guide summary / ol` 用了 `13px`，与同屏的 `14px`（`--text-body`）和 `12px`（`--text-xs`）只差 1px；`.recent-item .t`、`.account-card h3`、`.group legend` 用了裸值 `17px`。
    - **改法**：`row-gap` 改为 `var(--space-1)`（`4px`）；`13px` 统一收归 `var(--text-body)` 或 `var(--text-xs)`；`17px` 统一用 `var(--text-reading)`（`18px`）或 `var(--text-body)`（加 `font-weight: var(--fw-medium)`）。

---

## 四、验收清单核对摘要（C / D / G）

- **C. 界面（`design-ui`）**：
  - ✓ 一屏唯一主按钮（书桌仅「导入论文 / 导入第一篇论文」用 `.btn.primary`；顶栏在书桌正确隐藏重复按钮与阅读控件）。
  - ✓ 状态不只靠颜色区分（顶栏同步标记含 `✓/↻/✕/○` 图标 + 文字，窄屏隐字后仍有独立字形与 `aria-label`）。
  - ✓ 纸面层级只用一种手段，书桌单列列表仅 1px 分隔线不套双层框。
  - ✓ 导入页签键盘左右方向键、焦点环、Esc 关弹层、危险操作二次确认到位。
  - ✗ 见上文第 1–11、15 条（对比度 `.tag`、超过 10 秒反馈/取消、空/错下一步、375 宽区头换行、间距与字号阶梯）。
- **D. 动效（`design-motion`）**：
  - ✓ 首页切换、导入页签切换、列表 hover 均为 0ms 直接切换；普通 hover 120ms ≤ 150ms；无 `transition: all`；无多余新增动画；`prefers-reduced-motion` 完整可用。
- **G. 文案（`design-copywriting`）**：
  - ✓ 整体克制诚实，无空洞形容词；全站把「首页」进一步统一成了「书桌」，词表（书桌 / 书架 / 目录 / 评注 / 词卡 / 收藏词 / 重排正文 / 原版 PDF）高度一致；按钮均为明确动词。
  - ✗ 见上文第 5、6、11–14 条（自动回前台承诺不实、同步失败方向与重复拼接、未同步矛盾 tooltip、超时误报取消、启动报错缺下一步）。

---

## 结论：**小改后通过**

整体架构、视觉克制、中文词表和动效规范都过关，不需要返工；修复 **P0 的 6 个交互/状态 Bug** 以及 **P1 的 5 项体验与规范缺陷**（P2 文案与尺度顺手一并收口）后即可通过。
