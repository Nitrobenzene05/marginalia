# 0.8.1 应用内更新方案（Claude）

## 目标
发新版后，已装好的 Marginalia 自己发现、下载、装上新版，用户不用再去 Release 页面。Windows 和 Mac 都要支持。书架、收藏词和设置都要保留。

## 关键约束
| 平台 | 现状 | 能用什么 |
|---|---|---|
| Windows | NSIS 安装包，未签名 | `electron-updater` 的 NSIS 更新。未签名也能用；Release 上要多传 `latest.yml` 和 `.blockmap` |
| macOS | dmg，只有 ad-hoc 签名 | `electron-updater` 在 Mac 上靠 Squirrel.Mac，**要求 Developer ID 签名，ad-hoc 不行**。只能自己做：下载 zip → 解压 → 替换 `.app` → 重启 |

## 架构
1. **统一检查**：主进程新文件 `electron/updater.mjs`。启动 30 秒后检查一次，之后每 6 小时一次；菜单里加「检查更新…」。用 GitHub API `releases/latest` 读版本号、说明和资源列表，和 `app.getVersion()` 比较（semver）。
2. **Windows**：引入 `electron-updater`，`autoDownload = true`，`autoInstallOnAppQuit = true`。下载完成后提示「重启以完成更新」，用户不点的话，下次退出时自动安装。`package.json` 加 `publish: { provider: 'github', owner: 'Nitrobenzene05', repo: 'marginalia' }`，打包时会生成 `latest.yml`。
3. **macOS（自己实现）**：
   - Mac 构建多出一个 `zip` 目标（`Marginalia-x.y.z-arm64-mac.zip` / `-x64-mac.zip`），并生成 `latest-mac.yml`（里面带 sha512）。
   - 按 `process.arch` 下载对应的 zip，放到 `userData/updates/`。校验 sha512，用系统的 `ditto -x -k` 解压。
   - 用户点「重启并更新」后，写一个很小的 shell 脚本，交给 `/bin/sh` 以 detached 方式运行，然后 `app.quit()`。脚本等旧进程退出，先把旧 `.app` 改名成 `.app.old`，再把新 `.app` 移过去；成功就删掉旧的，失败就把旧的改回来；最后 `open` 新版。
   - 应用自己下载的文件不带隔离标记（quarantine），所以 Gatekeeper 不会再拦一次。
   - 应用不在 `/Applications` 里（比如还在 dmg 里直接运行），或者没有写权限：不自动替换，改为提示「下载新版」并打开 Release 页面。
4. **页面**：preload 加 `onUpdateState(cb)` 和 `updateAction(action)`。状态有 `idle / checking / available / downloading(percent) / ready / error`。
   - 顶栏同步标记旁边出现一个小圆点按钮「新版本 0.8.1」，只在 `ready` 时出现，不弹窗、不打断阅读。
   - 点开是一个小浮层：版本号、更新说明（取 Release 说明的前几条）、「重启并更新」和「稍后」。
   - 设置面板加「更新」一节：当前版本、「自动下载更新」开关（默认开）、「检查更新」按钮、上次检查时间。
5. **发布流程**：Windows 安装包也搬到 GitHub Actions 上构建（`windows-latest`），这样能绕开本机路径过长的问题。打 `v*` 标签后，一个 workflow 在 Windows 和 macOS 上并行构建，`electron-builder --publish always` 把 exe、dmg、zip、`latest*.yml` 都传到同一个 Release 草稿里，作者写好说明后点发布。作者的步骤：改版本号 → 打标签推送 → 在 GitHub 上写说明并发布。

## 风险与兜底
- 下载中断：文件先存成 `.part`，校验通过才改名；下次检查时重下。
- 替换失败：脚本会回滚到 `.app.old`；Windows 由 NSIS 处理。
- 新版启动不了：Mac 上 `.app.old` 留到新版成功启动后再删，可以手动恢复。
- 数据不受影响：数据在 `userData` 和 IndexedDB 里，不在 `.app` 里面。
- 0.8.0 本身没有更新功能，所以用户要手动装一次 0.8.1，从 0.8.1 以后才会自动更新。

## 派活拆分（裁定后）
| 单 | 类型 / 档位 | 文件 |
|---|---|---|
| `update-core` 主进程：检查、Windows 走 electron-updater、Mac 走自研替换、IPC | 复杂 / 重 | `electron/updater.mjs`（新）、`electron/main.mjs`、`electron/menu.mjs`、`electron/preload.cjs` |
| `update-ui` 页面：顶栏标记、浮层、设置一节、中日文案 | 复杂 / 中 | `public/app.js`、`public/index.html`、`public/styles/*.css`、`public/i18n/ja.js`、`public/core/update.js`（新） |
| `update-release` 打包与 CI：zip 目标、publish 配置、Windows + Mac 发布 workflow、README 发布说明 | 简单 / 中 | `package.json`、`.github/workflows/release.yml`（新，替换 `mac.yml`）、`README*.md` |

## 验收
- 单元测试：版本比较、选哪个资源（按平台和芯片）、sha512 校验、替换脚本的内容（回滚分支）、状态机。
- 真机演练：先发一个 `0.8.1-beta.1` 预发布，把装着 0.8.1-beta.0 的 Windows 和 Mac 升上去（检查时要允许预发布）。**Mac 这一步要你在 Mac 上配合。**

## 要你拍板
1. Mac 端自己实现替换（推荐），还是买 Apple 开发者账号走官方签名更新？
2. 下载好以后：默认「下次退出时自动装」（推荐，不打扰），还是每次都问？
3. Windows 安装包要不要也改到 GitHub Actions 上构建（推荐）？
