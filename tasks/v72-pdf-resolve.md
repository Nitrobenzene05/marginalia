# 派活单：找论文的 PDF 解析链（多来源 + 落地页抓取 + 可选 LLM 辅助）

类型：复杂

## 背景
「找论文」用 OpenAlex / arXiv 检索（`scholar.mjs`、`public/core/scholar.js`）。很多结果点「加入书架 / 打开」时拿不到 PDF：`normalizeOpenAlex` 只给出 `best_oa_location.pdf_url` 或以 .pdf 结尾的 `oa_url`，很多出版社的 pdf_url 实际返回 HTML 落地页、需要跳转 cookie、或拒绝非浏览器 UA；`server.mjs` 的 `fetchPdf` 只做一次直链下载。

## 要做什么
1. **服务端解析链**：新路由 `GET /api/resolve-pdf`（需 `x-marginalia: 1` 头，同 `/api/scholar/*` 的校验），参数 `doi`、`arxiv`、`pdf`、`landing`、`title`（都可选）。按顺序尝试，找到第一个**确实是 PDF**（响应头部字节以 `%PDF-` 开头）的地址就返回 `{ url, source, tried: [{ source, url, ok, reason }] }`；都失败返回 404 和 `tried`，外加 `candidates`（落地页里抓到的候选链接，最多 60 条 `{ href, text }`，供客户端 LLM 辅助）：
   1. 传入的 `pdf`；
   2. arXiv（`arxiv` 参数，或 DOI 为 `10.48550/arXiv.*`；没有时可用 `title` 在 arXiv API 精确匹配标题，归一化后完全相等才算）；
   3. OpenAlex 按 DOI 取 work，遍历 `locations[].pdf_url` 与 `best_oa_location`；
   4. Semantic Scholar Graph API `paper/DOI:{doi}?fields=openAccessPdf,externalIds`（无 key，遇 429 跳过）；
   5. Europe PMC：有 PMCID 时用 `https://europepmc.org/articles/{PMCID}?pdf=render`；
   6. Unpaywall：**仅当**用户在设置里填了联系邮箱时（Unpaywall 要求 `email` 参数）。邮箱随 OpenAlex key 一起存本机配置（`scholar.mjs` 现有的 config 读写），不写进代码、日志或派活单；
   7. 落地页抓取：GET `landing`（或 DOI 解析 `https://doi.org/{doi}` 后的页面），从 HTML 取 `<meta name="citation_pdf_url">`、`<link rel="alternate" type="application/pdf">`、`og:` 之外常见的 `a[href*=".pdf"]`/文字含 PDF 的链接，按可信度排序逐个校验。
   所有出站请求：只允许 https（arXiv/doi 跳转同样要求）；拒绝回环、内网、链路本地地址（解析后的 IP 也要查）；单请求超时 15 s，整条链 45 s；带浏览器式 `User-Agent` 与 `Accept: application/pdf,text/html;q=0.9,*/*;q=0.8`；跨跳转保留同站 cookie；下载上限沿用 60 MB。
2. **`fetchPdf` 加固**：同样的 UA / Accept / cookie / 内网拒绝；若拿到的是 HTML，取一次 `citation_pdf_url` 再试；不是 `%PDF-` 开头就返回 422 和明确中文错误（「这个地址返回的是网页，不是 PDF」）。
3. **客户端** 新文件 `public/core/pdf-resolve.js`：
   ```js
   // work: 检索结果对象（有 doi / arxivId / oa.pdfUrl / oa.landingUrl / title）
   export async function resolvePdf(work, { signal, onStep, llmAssist = false } = {}) // → { bytes: Uint8Array, url, source }
   ```
   先调 `/api/resolve-pdf`，成功则 `/api/fetch` 下载；失败且 `llmAssist` 为真、`llm.hasKey()` 时，把 `candidates`（只发链接文本和地址，不发页面正文）交给 `llm.chat`（新增一个短提示，中日文各一，放在 `llm.js` 或本文件；要求只返回 JSON `{"index": n}` 或 `{"index": -1}`），再校验并下载所选链接。`onStep(label)` 报告进度（「正在查询 Semantic Scholar…」等）。抛出的错误带 `tried` 列表。
4. **接线**（`public/app.js` 只改这些函数）：`addWorkToShelf` 改用 `resolvePdf`；URL 导入函数（`/api/arxiv` 与 `/api/fetch` 那段，约 725–760 行）在直链失败时也走 `/api/resolve-pdf`（把输入当作 `landing`）。失败 toast 增加「打开原网页」操作（`landingUrl` 或 `https://doi.org/{doi}`），并提示可以把下载好的 PDF 拖进窗口。
5. **设置**：在 `index.html` 的「OpenAlex 检索（可选）」fieldset 里加两项：Unpaywall 联系邮箱（可选，说明用途）、「找不到 PDF 时用 LLM 从网页挑选链接（会消耗少量 token）」复选框（默认开）。保存/读取跟随现有 OpenAlex key 的流程（`openSettings`/`saveSettingsFromForm` 里 scholar 相关的几行，以及 `scholar.mjs` config）。**不要动** LLM 区的字段和预设按钮——那部分主控同时在改。
6. **测试** `tests/pdf-resolve.test.mjs`（node:test，mock `fetch`）：解析链顺序与短路；`%PDF-` 校验（HTML 冒充 PDF 被拒）；meta `citation_pdf_url` 抽取（相对地址解析）；内网/回环/http 被拒；Unpaywall 无邮箱时跳过；Semantic Scholar 429 跳过；候选链接截断到 60；客户端 LLM 辅助只发 `{href,text}`、解析 `{"index":n}`、`-1` 时抛错。

## 不要做
- 不要绕过付费墙、不要用 Sci-Hub 等侵权来源、不要伪造登录。只取开放获取的 PDF。
- 不要改 `public/core/llm.js` 里的 `PRESETS`/`loadSettings`/`saveSettings`，不要改 `index.html` 的 LLM 字段（主控在改）；`app.js` 只改上面列出的函数。
- 不要把任何 key、邮箱写进代码、测试或日志。

## 验收标准
- [ ] `NODE_OPTIONS="--preserve-symlinks --preserve-symlinks-main" node --test tests/` 全部通过（含新测试与 `tests/i18n.test.mjs`：新界面文字都要在 `public/i18n/ja.js` 有日文）。
- [ ] `node --check` 通过所有改动的 JS。
- [ ] 回执 notes：每个来源的实测（用 3 个真实 DOI 试跑并写结果：一个 arXiv 论文、一个 PLOS/MDPI 等 OA 期刊、一个 PMC 文章），以及偏离本单之处与理由。

## 相关文件
`scholar.mjs`、`server.mjs`（`fetchPdf`、路由表约 268 行、`httpsUrl`）、`public/core/scholar.js`、`public/app.js`（`addWorkToShelf` 约 5304 行、URL 导入约 725 行、`openSettings` 约 5573 行）、`public/index.html`（约 282 行 fieldset）、`tests/scholar.test.mjs`、`tests/server.test.mjs`。
