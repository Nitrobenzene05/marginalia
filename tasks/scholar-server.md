# 派活单：论文搜索与推荐（本地服务端）

类型：复杂

## 背景
用户要在 app 里搜索可免费获取全文的论文并加入书架：可按关键词、大学、企业、研究所、教授（作者）搜索；首页还要按专业和兴趣推荐论文。数据源用 OpenAlex（主）+ arXiv（补充），都走本地服务转发，前端只调本地接口。界面由主控做。

## 要做什么
1. 新建 `scholar.mjs`：OpenAlex / arXiv 查询、结果归一化、内存缓存、配额用完时降级到 arXiv。
2. 改 `server.mjs`：`createServer(options)` 新增 `options.scholarEndpoints`（测试覆盖用，默认 `{ openalex: 'https://api.openalex.org', arxiv: 'https://export.arxiv.org/api/query' }`），挂载下面的路由。
3. 新建 `tests/scholar.test.mjs`：用假的 OpenAlex / arXiv HTTP 服务测试（不要连真实服务；写测试前可以手动调一两次真实 API 看字段，注意 OpenAlex 无 key 时全网 IP 共享每日很小的免费额度，别批量调用）。

## 接口（必须严格遵守）
```
/api/scholar/* 一律要求请求头 x-marginalia: 1（否则 403），返回 JSON，错误 {error:"中文说明"}。

GET  /api/scholar/config          → { hasKey: boolean }
POST /api/scholar/config          body { openalexKey: string }（空字符串表示清除）→ { ok: true }
     存在 dataDir/scholar-config.json；有 options.secretStore 时加密存（和 google.mjs 同样方式）。key 永不返回、不写日志。
     有 key 时给 OpenAlex 请求加 api_key=<key>。不要加 mailto 或任何用户邮箱。

GET  /api/scholar/entities?type=institution|author&q=<文本>
     → { results: [{ id, name, kind, country, hint }] }  最多 8 条
     institution：OpenAlex /institutions?search=；kind 映射 education→"university"，company→"company"，
                  facility/government/nonprofit/healthcare/archive→"institute"，其他→"other"；hint 如 "日本 · 12,345 篇"
     author：OpenAlex /authors?search=；kind="author"；hint = 最近所属机构名 + " · " + 作品数
     id 用 OpenAlex 短 id（如 I60134161、A5023888391）

GET  /api/scholar/search?q=&institution=<I…>&author=<A…>&kind=university|company|institute&sort=relevance|recent|cited&page=1&oaOnly=1
     → { total, page, perPage: 20, results: [Work], notice: string | null }
     规则：q 可选（但 q、institution、author、kind 至少有一个）；institution → filter authorships.institutions.id；
           author → filter authorships.author.id；kind（没有指定具体机构时）→ filter authorships.institutions.type（university→education 等，institute→facility|government|nonprofit）；
           oaOnly=1（默认）→ filter is_oa:true；sort：relevance（默认，有 q 时）/ publication_date:desc / cited_by_count:desc。
           OpenAlex 返回 429 或额度错误时：有 q 就降级用 arXiv 搜 q，notice="OpenAlex 今日免费额度已用完，以下为 arXiv 结果。可在「API 设置」填写免费的 OpenAlex API Key。"；没有 q 就 503 {error: 同样的中文说明}。
Work = {
  id,                // OpenAlex W… 或 "arxiv:<id>"
  title, year, date, // date = YYYY-MM-DD
  authors: [{ name, id }],          // 最多 8 位，id 可为 null
  institutions: [string],           // 去重，最多 4 个
  venue,                            // 期刊/会议名，可空
  doi,                              // 不带 https://doi.org/ 前缀，可空
  abstract,                         // 由 abstract_inverted_index 还原，截断 1200 字符；arXiv 用 summary
  topics: [{ name, field }],        // OpenAlex primary_topic/topics 的 display_name 和 field.display_name，最多 3 个
  citedBy,
  oa: { isOa, status, pdfUrl, landingUrl },  // pdfUrl 取 best_oa_location.pdf_url → open_access.oa_url（仅当以 .pdf 结尾或来自 arxiv.org/pdf）；http:// 一律改 https://
  arxivId,                          // 能从 locations / ids 里识别出 arXiv 时填，否则 null（有 arxivId 时 pdfUrl 用 https://arxiv.org/pdf/<id>）
  source: 'openalex' | 'arxiv'
}

GET  /api/scholar/recommend?fields=<逗号分隔，最多 5 个学科/方向英文名>&keywords=<逗号分隔，最多 8 个>&exclude=<逗号分隔 doi 或 arxivId，最多 50>
     → { results: [Work] }  最多 12 条
     OpenAlex：search = keywords 与 fields 拼成的 OR 查询，filter is_oa:true + from_publication_date:<今天-3年>，
     sort relevance，取 30 条后按 0.7*相关度名次 + 0.3*引用数名次 重新排序，去掉 exclude，取 12 条；同一 first author 最多 2 篇。
     OpenAlex 失败时降级 arXiv（按 keywords 搜最近的），仍失败则 502。

缓存：所有上游 GET 结果在内存 LRU 缓存（200 条，10 分钟），key 为完整上游 URL（不含 api_key）。
超时：上游 15 秒。
```

## 设计规范
- 纯后端，不涉及界面。错误文案遵守 `design-copywriting`（说清原因和下一步）。
- 不引入 npm 依赖，只用 Node 内置模块与全局 fetch。arXiv Atom 解析可复用 server.mjs 里现有的 xmlText/xmlAttribute 思路（可以抽到 scholar.mjs 并让 server.mjs 引用）。

## 不要做
- 只改 `server.mjs`，新建 `scholar.mjs`、`tests/scholar.test.mjs`；可小改 `tests/server.test.mjs`。
- 不要碰 `public/` 与 `google.mjs`（其他单在改）。
- 不打印、不返回 OpenAlex key；不向任何上游发送用户邮箱或个人信息。

## 验收标准
- [ ] `node --test tests/` 全部通过（现有 85 个 + 新测试）。沙箱里 realpath 被拒时可加 `NODE_OPTIONS="--preserve-symlinks --preserve-symlinks-main"`。
- [ ] 新测试覆盖：缺 x-marginalia → 403；entities 两种 type 的映射；search 的 filter 组合（institution/author/kind/oaOnly/sort）拼对；abstract 还原；pdfUrl 选择与 http→https；arXiv 识别；429 降级到 arXiv 并带 notice；无 q 时 429 → 503；recommend 的 exclude 与同作者限制；缓存命中不再请求上游；有 key 时带 api_key、key 不出现在任何响应里。
- [ ] 回执 notes 写清字段来源和降级逻辑。

## 相关文件
- `server.mjs`（参考 fetchArxiv 的 XML 解析）、`google.mjs`（参考 secretStore 与配置文件写法）
