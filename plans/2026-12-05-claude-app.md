# 方案：Marginalia 桌面 app + Google 账号（Claude）

用户已裁定：账号用 Google 登录，读过的文章和收藏词同步到用户自己 Google Drive 的隐藏应用数据区（appDataFolder），不自建服务器。

## 结构

```
Electron 主进程 (electron/main.mjs)
 ├─ 启动本地服务 createServer({ dataDir: userData, secretStore: safeStorage }) → 127.0.0.1:5178
 ├─ BrowserWindow 打开 http://127.0.0.1:5178（preload 暴露 window.marginaliaApp）
 ├─ 单实例；外部链接一律交给系统浏览器；禁止窗口跳离本地地址
 └─ 「在浏览器中打开网页版」= shell.openExternal(本地地址)，app 开着时网页版可用
本地服务 (server.mjs + google.mjs)
 ├─ 原有：静态文件、/api/chat、/api/fetch、/api/arxiv
 ├─ Google OAuth（桌面客户端 + 回环地址 + PKCE），令牌只在服务端，Electron 下用 safeStorage 加密落盘
 ├─ /api/google/drive/*：列出、下载用户 Drive 里的 PDF
 └─ /api/google/sync/*：读写 appDataFolder 里的同步文件
前端
 ├─ store.js：按账号分库（访客 marginalia / 账号 marginalia-u-<sub>），记录 updatedAt，删除留墓碑
 ├─ sync.js：library.json、vocab.json、paper-<id>.json 三类文件，按 updatedAt 后写者胜
 └─ app.js：首页（账号卡 + 继续阅读 + 网页版入口）、顶栏账号按钮、导入弹窗加 Google Drive 页、同步状态
```

## 安全
- 所有请求校验 Host 必须是 127.0.0.1/localhost + 本端口（防 DNS rebinding）。
- /api/google/* 必须带自定义头 `x-marginalia: 1`（逼出预检，别的网站无法跨站调用）。
- 令牌、client secret 不写日志、不进前端；回调用 state + PKCE 校验。

## 同步规则
- 读过的文章：书架元数据（标题、作者、学科、来源、导入时间、最后打开时间、阅读进度）。
- 论文正文：paper-<id>.json（解析结果 + 评注，不含 PDF）。另一台电脑打开时，来源是 Drive / arXiv / 链接的自动重新下载原版 PDF；本地文件导入的只能看重排正文。
- 收藏词：整条记录含复习进度。
- 时机：登录后、app 启动时、改动后 5 秒、手动「立即同步」。

## 分工（orch）
- Codex ①（复杂）：google.mjs + server.mjs 安全中间件 + 测试（假 Google 服务）。
- Codex ②（复杂）：store.js 分库/墓碑/同步状态 + sync.js 合并与编排 + 测试。
- Gemini：首页、登录、Drive 导入、同步状态、Google Cloud 配置指引的文案与交互建议；最后验收。
- Claude：Electron 外壳、界面接线、图标、打包、验收。

## 设计
沿用牛皮纸主题与 design-ui / design-motion / design-copywriting。首页是「收」：一张书桌，左侧继续阅读的论文卡，右侧账号卡；不加新动效。
