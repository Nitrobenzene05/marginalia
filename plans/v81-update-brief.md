# 需求：应用内更新（不用再去 Release 页面手动下载）

Marginalia 0.8.0 现在有 Windows 版（NSIS 安装包，未签名）和 macOS 版（arm64 / x64 两个 dmg，只做 ad-hoc 签名，未公证）。安装包都发布在 GitHub Release（`Nitrobenzene05/marginalia`，公开仓库）。
用户希望：以后发新版时，已安装的应用能自己发现新版本并更新，用户不用再去 Release 页面下载、重新安装。

请独立出一份并列方案，**侧重交互设计和文案**，写到 `plans/` 下。

## 现状（只读这些）
- `electron/main.mjs`：主进程，菜单在 `electron/menu.mjs`（中日双语）。
- `package.json` 的 `build`：`win`（nsis）、`mac`（dmg，`identity: "-"`）。
- `.github/workflows/mac.yml`：macOS 上构建 dmg。Windows 安装包目前是作者在本机 `npm run dist` 打的。
- 界面语言：简体中文 + 日文。

## 已知技术约束（请在方案里正面处理）
- macOS 上 Electron 自带的自动更新（Squirrel.Mac / electron-updater）**要求应用用 Developer ID 签名**；我们只有 ad-hoc 签名，所以 Mac 端很可能要自己实现「下载新版 → 替换 /Applications 里的 .app → 重启」。
- Windows 上 electron-updater 对未签名的 NSIS 包可以工作。

## 请回答
1. **何时检查、何时安装**：启动时检查？定期检查？下载在后台进行吗？「现在重启」还是「下次启动时自动安装」？
2. **界面**：发现新版本、下载中、下载完成待重启、失败，这几种状态分别在哪里、用什么样子提示（顶栏小标记、toast、设置面板里的一节、菜单项「检查更新…」）？要克制，不打扰正在读论文的人。给出中日两套文案。
3. **更新说明**：要不要在应用里显示这一版的更新内容（取自 Release 说明）？怎么显示？
4. **用户控制**：要不要「自动更新」开关、「跳过这个版本」？
5. **发布流程**：作者以后发新版要做哪些步骤（越少越好）。Windows 安装包要不要也改成在 GitHub Actions 上构建？
6. **风险**：下载中断、替换失败、新版启动不了时，怎么保证用户手里的旧版还能用。

## 约束
- 不改阅读、复习、同步的功能逻辑；用户数据必须保留。
- 设计规范按 skills 索引里的 `design` 入口（尤其 `design-ui`、`design-copywriting`、`design-motion`）。
