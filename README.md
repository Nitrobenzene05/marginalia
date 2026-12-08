[简体中文](README.md) · [日本語](README.ja.md)

# Marginalia · 页边

帮研究者读英文论文、顺手学英文单词的桌面应用。三栏：左边是目录，中间是重排后的正文，右边是页边批注。界面可以在**简体中文**和**日本語**之间切换，查词、翻译、评注也会跟着用对应的语言输出。选一个网盘文件夹就能在多台电脑之间同步书架和收藏词。

## 安装

### Windows

从 [GitHub Releases](https://github.com/Nitrobenzene05/marginalia/releases/latest) 下载最新的 `Marginalia-Setup-x.y.z.exe`，按提示安装（可以选安装位置），完成后桌面和开始菜单会有「Marginalia」快捷方式。新版本直接覆盖安装，数据会保留。

- 安装包没有数字签名，Windows 可能提示「已保护你的电脑」，点「更多信息 → 仍要运行」。
- app 自带运行环境，不需要另外装 Node.js。
- 打开 app 后停在「书桌」首页：左边是「继续阅读」，右边是 Google 账号卡和「在浏览器中打开网页版」。网页版和 app 用同一份本地书架，只在 app 开着时可用。

### macOS

从 [GitHub Releases](https://github.com/Nitrobenzene05/marginalia/releases/latest) 下载对应芯片的 `.dmg` 安装包：

- **Apple Silicon（M1 / M2 / M3 / M4）**：下载 `Marginalia-x.y.z-arm64.dmg`
- **Intel Mac**：下载 `Marginalia-x.y.z-x64.dmg`
- 不确定芯片型号：点屏幕左上角  →「关于本机」，看「芯片」或「处理器」一栏。

安装步骤：

1. 双击打开 `.dmg`，把 **Marginalia** 拖进右侧的 **应用程序（Applications）** 文件夹。
2. 升级新版本时同样拖入并选择「替换」，书架、收藏词与设置会保留。

#### 首次打开提示「无法验证开发者」怎么办？

Marginalia 是开源项目，目前尚未加入 Apple 开发者计划进行公证（99 美元/年），因此 macOS 首次启动会拦截一次。只需手动放行一次，以后直接双击打开即可：

1. 在「应用程序」里双击打开 **Marginalia**。系统弹出「无法打开 “Marginalia”」或「Apple 无法验证……」时，点 **完成**（**不要点「移到废纸篓」**）。
2. 打开 **系统设置 → 隐私与安全性**，滑到最底部的「安全性」一栏，能看到「已阻止 “Marginalia”」，点 **仍要打开**。
3. 在二次确认窗口再点一次 **仍要打开**，输入开机密码或按 Touch ID 即可启动。

如果你习惯用终端，也可以打开「终端（Terminal）」运行这一行命令，移除应用的下载隔离标记后直接打开：

```bash
xattr -dr com.apple.quarantine /Applications/Marginalia.app
```

> 书架与收藏词保存在本机 IndexedDB。Google 登录令牌和自行填写的客户端密钥保存在 `~/Library/Application Support/Marginalia/data/`。系统加密可用时，应用通过 Electron 的 `safeStorage`（macOS 钥匙串）加密这两项。

## 能做什么

| 功能 | 说明 |
|---|---|
| 中文 / 日文界面 | 顶栏「中」按钮：屏幕变暗，中央发光的「简体中文」左右拖动就转成「日本語」，松手即切换（也可以用 ← → 和 Enter）。日文模式下界面、Electron 菜单，以及 LLM 的查词、段落翻译、论文评注、标重点都输出日语；另一种语言生成的旧内容会标出来，可一键用当前语言重新生成 |
| 文件夹同步 | 顶栏「同步」：选一个 Google 云端硬盘（桌面版）/ OneDrive / Dropbox / iCloud 文件夹，书架、笔记、收藏词、复习进度和 PDF 原文写进这个文件夹，由网盘客户端同步到其他电脑；不用登录。API Key 默认不写进文件夹 |
| 导入论文 | 三种方式：本地 PDF（也可直接拖进窗口）、arXiv 编号 / PDF 链接、Google Drive 里的 PDF（`Ctrl + O` / `⌘O`） |
| 找论文 | 顶栏「找论文」：按关键词、机构（大学 / 企业 / 研究所，带联想）或作者搜索 OpenAlex 与 arXiv，只列可免费获取全文的论文；可按相关度、最新、引用最多排序；「加入书架」直接下载开放获取 PDF，可同时放进文件夹 |
| 为你推荐 | 首页根据书架里的论文和「API 设置 → 研究兴趣」，每天推荐近三年的开放获取论文，可「换一批」 |
| 书架文件夹 | 书架里可新建、重命名、删除文件夹，一篇论文可放进多个文件夹，按文件夹筛选；导入时也能直接选文件夹；文件夹随账号同步 |
| 大纲与正文分离 | 自动识别标题、作者、摘要、关键词、多级章节、图表标题、公式、参考文献；按行距、缩进、句末分段；过滤期刊页眉页脚、收稿日期、版权行；论文里的图会从 PDF 截取出来，排在对应图注前。v0.1 导入的论文第一次打开时会自动按新规则重新整理 |
| 学科分类 | 导入时先离线判断（约 20 个学科的关键词库），arXiv 论文直接用 arXiv 分类；生成评注后由 LLM 精分类 |
| 框选查词 | 在「重排正文」或「原版 PDF」里框选英文词或短语：选中的词浮起、沿弧线飘到右上角词卡成为词头，解释按阅读顺序逐字显现（点词卡或按空格跳过；系统开启「减弱动态效果」时只淡入）。词卡给出释义、所属知识领域的讲解、它在本文中的作用、原句出处 |
| 论文评注与标重点 | 概览提炼问题、方法、成就和局限。可另行分析关键数据、核心结论与同源数据，在原文逐字核对引文，聚焦同源组并跳读各处证据 |
| 公式与原稿对照 | KaTeX 离线排版标题、摘要中的公式。重排校对可复原正文公式，点击公式对照 PDF 原文，按住 `Alt`（macOS 为 `Option`）临时显示原文 |
| 主题与阅读版式 | 晨光、墨夜、松烟、褐卷、银杏五套主题，也可跟随系统。重排正文支持连续、翻书，切换时保留阅读位置 |
| 书脊学科词 | 按书脊宽度排版英文学科词，长词使用缩略或双行 |
| 查词与用量 | 同篇论文的同词查词结果可以复用，也可结合当前句重查。设置里显示请求次数、前缀缓存和本地命中 |
| 收藏词 | 词卡右上角「收藏」，连同原句一起存下；正文里已收藏的词有朱色点线，点一下就能回看；可导出 CSV |
| 宇宙复习 | 按遗忘曲线（SM-2）安排。深空场景中按 `Space` 翻面、`1–4` 评分、`Esc` 返回。减少动效时保留静态场景与淡入淡出 |
| 阅读记录 | 记录每篇论文最后打开的时间和已读百分比，重新打开时回到上次的位置 |
| Google 账号（可选） | 不想用文件夹同步时的备选：登录后书架（读过的论文）、论文正文与评注、收藏词和复习进度同步到你 Drive 的应用数据区；多台电脑登录同一账号自动合并 |

## 文件夹同步（推荐）

1. 先在电脑上装好网盘的桌面客户端（例如 Google 云端硬盘桌面版，会出现 `G:\我的云端硬盘`）。
2. 点顶栏「同步」。Marginalia 会列出这台电脑上找到的网盘文件夹，点「用 Google 云端硬盘同步」之类的按钮即可；也可以「选择其他文件夹…」。
3. 另一台电脑装好 Marginalia 后，选同一个文件夹。

打开应用、切回窗口和内容有改动时会自动同步；两台电脑都改过的记录按修改时间合并。「同时同步 API Key」默认关闭。

## 连接 Google（可选，一次性设置，约 5 分钟）

点书桌账号卡上的「使用 Google 账号登录」。第一次使用会弹出 4 步向导，每步都有直达 Google Cloud 对应页面的按钮；最后一步把 Google 下载的 `client_secret_….json` 拖进去即可，之后就是一键登录。

如果打包时在 `build/google-client.json` 放了一个「桌面应用」类型的客户端（Google 下载的 JSON 原样放进去），app 会直接用它，用户不需要做任何设置。

向导做的事情（也可以手动完成）：

1. 打开 <https://console.cloud.google.com>，新建项目，名称填 Marginalia。
2. 「API 和服务 → 库」，搜索 **Google Drive API** 并启用。
3. 打开 **Google Auth Platform**（旧版叫「OAuth 同意屏幕」），填应用名称和邮箱，受众选 **外部（External）**。
4. 在「受众」页的 **测试用户** 里加入你要登录的 Gmail 地址。
5. 「客户端 → 创建客户端」，应用类型选 **桌面应用（Desktop app）**。
6. 把客户端 ID 和客户端密钥填进 app 的「API 设置 → Google 账号与云同步」，保存。
7. 回到书桌，点「使用 Google 账号登录」，在弹出的浏览器里授权。

说明：

- 应用处于「测试」状态时，Google 会让登录约 7 天后过期，到时点「重新登录」即可，数据不会丢。
- 权限只有两项：读取你 Drive 里的文件（用于导入 PDF）、读写本应用自己的隐藏数据区（用于同步）。不会改动或删除你 Drive 里的其他文件。
- 第一次在某台电脑登录时，会问要不要把未登录时的书架和收藏词并入这个账号。
- 同步内容不包含本地导入的原版 PDF；另一台电脑上，来自 Drive / arXiv / 链接的论文会自动重新下载原版 PDF，本地文件导入的只能看重排正文。

## API 设置（LLM）

右上角「API 设置」，预设了 DeepSeek Flash（`https://api.deepseek.com`，模型 `deepseek-flash`；旧名 `deepseek-v4-flash` 仍可用），也可以填任何 OpenAI 兼容接口。
API Key 只存在本机，经本机服务转发，不写入日志。

省 token 的做法：所有请求共用同一段固定的系统提示，同一篇论文的请求再共用一段论文信息，可变内容放在最后，这样接口的前缀缓存能命中（DeepSeek 缓存命中的输入价格约为未命中的 1/50）；DeepSeek 的思考模式默认开启，Marginalia 会关掉它；查词与段落翻译的结果存在本机，同一个词、同一段话不会重复请求；同时发出的相同请求只发一次。「API 设置」里能看到今天和近 30 天的请求数、输入输出 token 和缓存命中率。

「找论文」用 OpenAlex 的免费接口，不填 key 时所有人共享每天一小笔免费额度，用完会自动改用 arXiv。可在 <https://openalex.org> 免费注册 API Key，填进「API 设置 → OpenAlex 检索」。

## 数据存在哪里

- 论文和收藏词：本机 IndexedDB（每个 Google 账号一个库，未登录时用访客库）；登录后另有一份在你 Drive 的应用数据区。
- Google 登录令牌和自行填写的客户端密钥保存在桌面端的数据目录。Windows 为 `%APPDATA%\Marginalia\data\`，macOS 为 `~/Library/Application Support/Marginalia/data/`。系统加密可用时使用 `safeStorage`，否则以明文保存。

## 开发

```powershell
npm install
npm run app
```

| 命令 | 作用 |
|---|---|
| `npm run app` | 以开发模式打开桌面 app |
| `npm start` | 只启动本地服务（浏览器打开 <http://127.0.0.1:5178>） |
| `npm test` | 运行测试 |
| `npm run dist` | 生成 Windows 安装包到 `release/` |
| `npm run icon` | 重新生成 `build/icon.png` |

`npm run dist` 用的 NSIS 不支持超过 260 个字符的路径。如果项目放在很深的文件夹里报 `could not open file ... .nsh`，把项目复制到短路径（例如 `C:\mg`）再打包。

| 文件 | 内容 |
|---|---|
| `electron/main.mjs` / `preload.cjs` | 桌面外壳：在 app 内启动本地服务、窗口、菜单、外链交给系统浏览器 |
| `server.mjs` | 本地服务：静态文件、`/api/chat` 转发、`/api/fetch` 抓 PDF、`/api/arxiv` 元数据、Host 校验 |
| `google.mjs` | Google 登录（桌面客户端 + PKCE）、Drive 列表与下载、应用数据区读写 |
| `public/core/google.js` / `sync.js` | 前端调用 Google 接口 / 同步合并（后写者胜，删除留墓碑 90 天） |
| `public/core/parse.js` | 论文结构分析（纯函数） |
| `public/core/pdf.js` | pdf.js 读取、去掉旋转文字和脚注、渲染原版页面 |
| `public/core/classify.js` | 离线学科分类 |
| `public/core/llm.js` / `llm-prompt.js` | 提示词（中文 / 日文各一份，字节固定以命中前缀缓存）与调用 |
| `public/core/i18n.js` / `public/i18n/ja.js` | 界面语言：以中文原文为键的日文词典 |
| `public/core/lang-dial.js` | 语言切换遮罩 |
| `folder-sync.mjs` / `public/core/folder.js` | 文件夹同步 |
| `public/core/store.js` / `srs.js` | IndexedDB 存储（按账号分库） / 复习算法 |
| `public/app.js` | 界面与交互 |
| `public/styles/` | 纸面主题变量、布局、动效 |

多 agent 分工记录见 `plans/`、`tasks/`、`receipts/`、`reviews/`（由 orch 调度：Claude 架构、界面与 Electron 外壳，Codex 写解析器 / 服务 / 存储 / Google 接口 / 同步，Gemini 出视觉与文案方案并验收）。

## 发布新版

1. 写更新说明 `release-notes/vx.y.z.md`，中日双语用 `<!-- lang:zh -->` 和 `<!-- lang:ja -->` 分节。用户升级后，应用会弹出「已更新到 x.y.z · 查看本次变化」，显示当前界面语言的那一段。
2. 把 `package.json` 和 `tests/mac-build.test.mjs` 里的版本号改成 `x.y.z`，提交到 `main`。
3. 打标签并推送：`git tag -a vx.y.z -m vx.y.z`，然后 `git push origin main vx.y.z`。

GitHub Actions 收到 `v*` 标签后，会构建 Windows 和 macOS 安装包，生成 `SHA256SUMS.txt`，并直接发布 Release。已安装 0.8.1 及以后版本的用户，会在应用内收到更新。如果没有对应的更新说明文件，流水线只建草稿，等你在网页上补写说明后手动发布。

需要手动触发发布流程时，运行 `gh workflow run release.yml --ref vx.y.z`，指定已推送的版本标签。

0.8.0 及更早版本没有应用内更新，需要手动安装一次新版，之后可以自动更新。

## 许可证

Marginalia 以 [MIT 许可证](LICENSE) 开源。可以自由使用、修改和再发布，请保留版权声明。

## 字体与第三方许可

Exo 2、Kazesawa 和 Source Serif 4 均随应用离线提供，采用 SIL Open Font License 1.1。字体许可及 Kazesawa 上游授权见 [public/fonts/licenses](public/fonts/licenses)。

离线公式排版使用 [KaTeX](https://katex.org/)，采用 [MIT 许可证](public/vendor/katex/LICENSE)。

测试用 PDF（`tests/fixtures/`）采用 CC BY 4.0，出处见 [tests/fixtures/README.md](tests/fixtures/README.md)。
