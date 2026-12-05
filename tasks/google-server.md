# 派活单：本地服务接入 Google 登录、Drive 与同步存储

类型：复杂

## 背景
Marginalia 要做成桌面 app（Electron，主进程会 `import { createServer } from './server.mjs'`），并用 Google 账号登录：从用户 Drive 导入 PDF，把书架和收藏词同步到用户 Drive 的 appDataFolder。OAuth 令牌只放在本地服务里，前端只调本地接口。

## 要做什么
1. 新建 `google.mjs`：Google OAuth（**桌面应用类型客户端**，回环地址 + PKCE S256）、令牌存取与自动刷新、Drive 与 appDataFolder 的封装、下面列出的路由处理函数。
2. 改 `server.mjs`：
   - `createServer(options)` 接收选项（见接口），把 `/api/google/*` 和 `/oauth/callback` 交给 google.mjs。
   - **所有请求**先校验 `Host` 头：只允许 `127.0.0.1:<本服务端口>` 和 `localhost:<本服务端口>`，否则 403（防 DNS rebinding）。端口用 `server.address().port`。
   - 删掉打包成 Node 单文件 exe 的支持（`node:sea` 相关代码、`packaged` 分支、`openBrowser`、`isMarginalia`、`MARGINALIA_NO_BROWSER`），恢复成普通的从磁盘读文件；`node server.mjs` 直接运行时照旧监听 5178 并打印地址。不再自动打开浏览器。
3. 新建 `tests/google.test.mjs`：起一个假的 Google HTTP 服务（通过 `googleEndpoints` 覆盖地址），覆盖下面「验收标准」列的情形。

## 接口（必须严格遵守）
```
createServer(options = {}) → http.Server
  options.dataDir      : string，默认 process.env.MARGINALIA_DATA 或 ~/.marginalia（不存在则创建）
  options.secretStore  : 可选 { encrypt(text: string): Buffer, decrypt(buf: Buffer): string }
                         （Electron 传 safeStorage 的封装）；没有时明文 JSON 落盘
  options.googleEndpoints : 可选，测试用，覆盖 { auth, token, revoke, userinfo, drive, upload } 的基础地址
                         默认 auth=https://accounts.google.com/o/oauth2/v2/auth
                              token=https://oauth2.googleapis.com/token
                              revoke=https://oauth2.googleapis.com/revoke
                              userinfo=https://openidconnect.googleapis.com/v1/userinfo
                              drive=https://www.googleapis.com/drive/v3
                              upload=https://www.googleapis.com/upload/drive/v3

数据文件（dataDir 下）：
  google-config.json   { clientId, clientSecret }      clientSecret 经 secretStore 加密时存 base64
  google-token.json    { refreshToken, accessToken, expiresAt, user:{sub,email,name,picture} }  有 secretStore 时整个文件加密

/api/google/* 一律要求请求头 x-marginalia: 1，缺了 403 {error}。返回 JSON，错误为 {error: "中文说明"}。
GET    /api/google/config            → { clientId: string, hasSecret: boolean }
POST   /api/google/config            body { clientId, clientSecret? }（不带 clientSecret 表示保留原值）→ { ok: true }
GET    /api/google/status            → { configured: boolean, signedIn: boolean, user: {sub,email,name,picture} | null }
POST   /api/google/login             → { url }  未配置 clientId 时 400
         scope = "openid email profile https://www.googleapis.com/auth/drive.readonly https://www.googleapis.com/auth/drive.appdata"
         access_type=offline, prompt=consent, code_challenge_method=S256,
         redirect_uri = http://127.0.0.1:<port>/oauth/callback；state 和 verifier 存内存，10 分钟过期，一次性
GET    /oauth/callback?code&state    （不要求 x-marginalia 头）换令牌 → 取 userinfo → 存 google-token.json
         → 返回一页简单 HTML（中文，背景 #ECE3D0，文字 #2B2620，衬线字体）：成功「已登录 Google，可以回到 Marginalia 了。」
           失败（state 不对/过期、用户拒绝 error=access_denied、换令牌失败）各给一句中文说明。页面里不要出现令牌。
POST   /api/google/logout            → 尽力撤销 refresh token，删除 google-token.json → { ok: true }
GET    /api/google/drive/list?q=&pageToken=
         → { files: [{ id, name, size, modifiedTime }], nextPageToken: string | null }
         Drive 查询：mimeType='application/pdf' and trashed=false，有 q 时加 and name contains '<q>'（单引号和反斜杠要转义），
         orderBy=modifiedTime desc，pageSize=50，supportsAllDrives=true，includeItemsFromAllDrives=true
GET    /api/google/drive/file?id=    → application/pdf 原始字节；id 必须匹配 /^[\w-]{10,200}$/；超过 60 MB 返回 413
GET    /api/google/sync/list         → { files: [{ id, name, modifiedTime, size }] }   （spaces=appDataFolder）
GET    /api/google/sync/file?name=   → 文件原文（application/json）；不存在 404 {error}
PUT    /api/google/sync/file?name=   body 为 JSON（≤ 20 MB，必须能解析）→ 同名存在则更新内容，否则在 appDataFolder 新建
         → { id, modifiedTime }
DELETE /api/google/sync/file?name=   → { ok: true }（不存在也返回 ok）
         name 必须匹配 /^[\w.-]{1,100}$/

未登录时 drive/* 和 sync/* 返回 401 {error:"还没有登录 Google"}。
令牌过期前 60 秒自动刷新；Google 返回 401 时刷新一次再重试；刷新得到 invalid_grant → 删除令牌文件，返回 401 {error:"Google 登录已过期，请重新登录"}。
```

## 设计规范
- 后端为主；回调 HTML 页遵守 `design-copywriting`（短句、说清下一步）。
- 不引入任何 npm 依赖，只用 Node 内置模块和全局 fetch。

## 不要做
- 只改 `server.mjs`、新建 `google.mjs`、新建 `tests/google.test.mjs`；可以按需要小改 `tests/server.test.mjs`（`createServer()` 无参调用必须照样能用）。
- 不要碰 `public/` 下任何文件（另一张单在改 `public/core/store.js` 和新建 `public/core/sync.js`）。
- **任何地方都不许打印或返回 access token、refresh token、client secret**（包括错误信息和日志）。
- 不要连真实的 Google；测试全部用假服务。

## 验收标准
- [ ] `node --test tests/` 全部通过（现有 58 个 + 新测试）。
- [ ] 新测试至少覆盖：Host 头不对 → 403；/api/google/* 缺 x-marginalia → 403；login 返回的 URL 含 code_challenge、S256、state、正确的 redirect_uri 和 scope；callback 用错误 state → 失败页且不存令牌；正常 callback → status 显示已登录和 user；drive/list 发给 Google 的 q 参数正确（含转义）；drive/file 超 60 MB → 413；sync PUT 新建与更新两条路径、GET 不存在 → 404；令牌过期自动刷新；invalid_grant → 令牌文件被删且返回 401；带 secretStore 时令牌文件不是明文。
- [ ] 回执 notes 写清：数据文件格式、刷新逻辑、哪些地方偏离了本单。

## 相关文件
- `server.mjs`、`tests/server.test.mjs`
- 方案：`plans/2026-12-05-claude-app.md`
