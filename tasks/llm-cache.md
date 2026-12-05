# 派活单：LLM 调用的 token 消耗与缓存命中率优化

类型：复杂

## 背景
Marginalia 的查词、段落翻译、论文评注都调 OpenAI 兼容接口（默认 DeepSeek）。DeepSeek 等服务有「前缀缓存」：请求开头与之前请求相同的部分（按 64 token 为单位）按缓存命中计费，便宜很多。现在的提示词每类任务各一份、可变内容和固定内容交错，命中率低；本地也没有翻译缓存和用量统计。

## 要做什么（只改 `public/core/llm.js`，新建 `tests/llm.test.mjs`）
1. **统一的固定前缀**：所有任务共用同一条 system 消息 `SYSTEM_PROMPT`（固定不变的长文本：角色、通用规则、三类任务的输出格式说明都写在里面，至少约 1200 token，保证能形成可缓存前缀；内容逐字固定，不含时间、随机数、论文信息）。
2. **按「越稳定越靠前」排消息**：
   - 第二条为 user 消息「论文上下文」：`paperContext(paper)` 生成的固定块（标题、学科、摘要前 600 字符、关键词），同一篇论文的所有请求逐字相同；
   - 最后一条 user 消息才放任务指令与可变内容（被选中的词与所在句子 / 要翻译的段落 / 评注用的正文摘录）。
   - 评注（analyzePaper）同理：system + 论文上下文 + 「请评注」+ 正文摘录。
3. **少花输出 token**：查词 JSON 精简——`senses` 最多 2 条、`collocations` 最多 2 条、`domain.explain` ≤ 80 字、`role` ≤ 60 字；`max_tokens`：查词 450、翻译按原文长度动态（原文字符数 × 0.9，夹在 200~1200）、评注 1600。返回字段名与现在完全一致（app.js 依赖它们）。
4. **本地缓存与去重**：
   - 内存 LRU（300 条）+ 可注入的持久缓存 `setCacheStore({ get(key) → Promise<value|undefined>, set(key, value) → Promise })`（主控会接 IndexedDB；没注入时只用内存）。
   - key：查词 = `w|${paperId}|${lower(word)}|${hash(sentence)}`；翻译 = `t|${hash(text)}`（跨论文共享）；评注不缓存在这里（app 已存在论文记录里）。hash 用简单稳定的字符串哈希（如 FNV-1a 32 位转 16 进制）。
   - 相同 key 的并发请求只发一次（in-flight 去重）。
   - 导出 `explainWord(args, { signal, force })`、`translateParagraph(text, { paper, signal, force })`：force=true 时跳过缓存（「重新解析」用）。签名在现有基础上只新增可选参数，旧调用方式仍可用。
5. **用量统计**：解析响应里的 `usage`（`prompt_tokens`、`completion_tokens`、DeepSeek 的 `prompt_cache_hit_tokens`、`prompt_cache_miss_tokens`；OpenAI 的 `prompt_tokens_details.cached_tokens` 也兼容），按天累计到 localStorage `marginalia.usage`（只保留最近 30 天）；本地缓存命中次数也记。导出 `getUsage()` → `{ today: { requests, promptTokens, completionTokens, cacheHitTokens, cacheMissTokens, localHits }, last30: {同上} }` 和 `resetUsage()`。
6. 测试 `tests/llm.test.mjs`：在 Node 里 mock `fetch` 与 `localStorage`（globalThis 上），断言：同一论文两次查不同词时，发出的 messages 前两条逐字相同、且与翻译请求的第一条相同；SYSTEM_PROMPT 长度足够；缓存命中不再发请求；并发同 key 只发一次；force 跳过缓存；usage 累计正确（含 DeepSeek 与 OpenAI 两种字段）；max_tokens 规则；返回字段名不变。

## 接口（必须严格遵守）
```
保留现有导出及行为：PRESETS, loadSettings, saveSettings, hasKey, LlmError, chat, testConnection,
  explainWord, paperDigest, analyzePaper, translateParagraph
新增：SYSTEM_PROMPT, paperContext(paper), setCacheStore(store), getUsage(), resetUsage()
chat(messages, opts) 内部记录 usage；对外签名不变。
```

## 设计规范
- 不涉及界面。提示词仍用简体中文、术语首次附英文原词；输出内容质量不能明显下降（精简的是字数上限，不是信息）。

## 不要做
- 只改 `public/core/llm.js`，新建 `tests/llm.test.mjs`。不要碰 app.js、server.mjs、parse.js、pdf.js（其他单在改）。
- 不要把 API key 写进日志、测试快照或 usage。

## 验收标准
- [ ] `node --test tests/` 全部通过。沙箱 realpath 被拒时可加 `NODE_OPTIONS="--preserve-symlinks --preserve-symlinks-main"`。
- [ ] 回执 notes：前缀结构示意（哪几段固定）、预估每次查词的输入/输出 token 变化、缓存 key 规则。

## 相关文件
- `public/core/llm.js`
