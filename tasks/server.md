# 派活单：本地服务 server.mjs

类型：简单

## 背景
Marginalia 是本地网页版论文阅读器。浏览器直连 LLM 接口和 arXiv 会遇到跨域，所以需要一个只用 Node 标准库的本地服务：托管静态文件、转发 LLM 请求、抓取远程 PDF 与 arXiv 元数据。

## 要做什么
- 新建 `server.mjs`（项目根目录，Node 18+，只用 `node:http`、`node:fs`、`node:path`、`node:url`、全局 `fetch`）。
- 新建 `tests/server.test.mjs`：在随机端口启动服务（导出 `createServer`），用 `fetch` 测静态文件、路径穿越防护、参数校验；LLM 转发用一个本地假上游测试。

## 接口（必须严格遵守）
```
启动：node server.mjs   端口取 env PORT，默认 5178；只监听 127.0.0.1；启动后打印 "Marginalia → http://127.0.0.1:5178"
导出：export function createServer() -> http.Server   （直接运行文件时才 listen）

GET /                      → public/index.html
GET /<path>                → public/<path>；正确的 Content-Type（html/js/mjs/css/svg/png/woff2/json/map）；
                             禁止路径穿越（规范化后必须仍在 public/ 内，否则 403）；不存在 404
GET /vendor/pdfjs/<file>   → node_modules/pdfjs-dist/build/<file>（同样防穿越）

POST /api/chat
  请求头：x-llm-key: <API key>      x-llm-base: <base URL，默认 https://api.deepseek.com>
  请求体：OpenAI 兼容 chat/completions 的 JSON（原样转发到 <base>/chat/completions；base 末尾的 / 和 /v1 都要兼容：
          若 base 已以 /v1 结尾则拼 /chat/completions，否则也直接拼 /chat/completions）
  转发时带 Authorization: Bearer <key>；支持 stream:true —— 上游 SSE 原样流式回传（不缓冲）
  base 必须是 http(s) URL，否则 400 {error}；缺 key 返回 401 {error:"缺少 API Key"}
  上游错误：原样回传状态码和 body
  绝不打印、记录 key

GET /api/fetch?url=<https 链接>
  只允许 https；跟随重定向；响应必须是 PDF（Content-Type 含 pdf 或 body 以 %PDF 开头），否则 415 {error}
  上限 60 MB，超过 413；返回 application/pdf 二进制
  arxiv.org/abs/<id> 自动改成 arxiv.org/pdf/<id>

GET /api/arxiv?id=<arXiv 号，如 2401.12345 或 2401.12345v2 或 hep-th/9901001>
  请求 https://export.arxiv.org/api/query?id_list=<id>，解析 Atom XML（正则即可，不引依赖）
  返回 JSON { id, title, authors:[string], summary, categories:[string], primary, published, pdfUrl }
  id 格式不对 400；未找到 404

所有 /api/* 错误统一返回 JSON { error: "中文说明" }
```

## 设计规范
- 不涉及界面。报错文案用中文、说明下一步（如「链接不是 PDF，请换成 PDF 直链或 arXiv 编号」）。

## 不要做
- 只建 `server.mjs` 和 `tests/server.test.mjs`。别的单在并行改 `public/` 下的文件，不要碰。
- 不要引入 npm 依赖；不要把 key 写进任何文件或日志。

## 验收标准
- [ ] `node --test tests/server.test.mjs` 全部通过（至少：静态文件 200 + 类型、`/../package.json` 403 或 404 且不泄露、vendor 映射、/api/chat 缺 key 401、/api/chat 非法 base 400、/api/chat 对假上游的转发含 Authorization 头、/api/fetch 非 https 400、/api/arxiv 非法 id 400）。
- [ ] 测试不访问外网。

## 相关文件
- `plans/2026-12-04-claude.md`
