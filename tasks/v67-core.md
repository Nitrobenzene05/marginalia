# 派活单：0.6.7 逻辑核心——公式复现、论文分析、token 优化、书脊学科词

类型：复杂

## 背景
用户要求：LLM 重排时把公式符号也复现；新增「论文分析」（高亮关键数据、结论、跨段落的同一数据来源并解释）；进一步降低 token、提高缓存命中；书脊底部改成学科英文词。
**先读** `plans/20261205-v67-spec.md`（主控取舍），细节照 `plans/20261205-2129-gemini.md` 的要点 01、03、04（4.2 之外的逻辑部分）、07。
本单和 `tasks/v67-visual.md` 并行，界面接线由后续的 T3 做。

## 要做什么
1. **KaTeX 入库**：`npm i katex`（MIT，当前 0.19.x，放进 dependencies）后把 `katex.mjs`（或 `katex.min.mjs`，要能在浏览器以 ES module 直接 import）、`katex.min.css`、`fonts/*.woff2`（只要 woff2）复制到 `public/vendor/katex/`，带上 LICENSE。css 里的字体 url 要能在 `/vendor/katex/fonts/` 找到。`package.json` 的 `build.files` 已含 `public/**`，不用改。
2. **`public/core/math.js`**（纯函数，Node 可测；KaTeX 通过参数注入或动态 import，Node 测试里能 import `public/vendor/katex/katex.mjs`）：
   ```
   splitTex(text) -> [{ type:'text', value } | { type:'math', tex, display:boolean, raw }]
       // 识别 $...$、$$...$$、\(...\)、\[...\]；不把货币「$5 and $10」当公式（$ 后紧跟数字且无反斜杠/上下标/字母命令时视为货币）；转义 \$ 视为普通字符。
   renderTex(tex, { display }) -> { ok:true, html } | { ok:false }
       // katex.renderToString，throwOnError:true，trust:false，strict:'ignore'，maxSize:10，maxExpand:200
   validateMathPatch(blockText, raw, tex) -> boolean
       // raw 在 blockText 里唯一出现（允许空白规范化）、长度 2~120、不含连续 ≥4 个 ≥3 字母的普通英文词、tex 能渲染
   applyMathPatches(blockText, patches) -> [{ type:'text', value } | { type:'math', tex, raw, display:false }]
       // patches: [[raw, tex], ...]，按原文位置切分；冲突或重叠的丢弃
   mathToPlain(segments) -> string   // math 段序列化为 $tex$，给查词/翻译用
   ```
3. **mathHint**：`pdf.js` 抽字时记录字体名；`parse.js` 给块加 `mathHint: true`（块内命中数学字体 `/CMMI|CMSY|CMEX|MTEX|Math|Symbol|MSAM|MSBM|STIX|CambriaMath/i` 的字符占比 ≥ 15%，或含 PUA 字符 / 孤立运算符密集）。旧论文没有这个字段时按 false 处理。若需要，`PARSE_VERSION` 的提升留给 T3（在回执里写清楚该提到几）。
4. **`reflow-assist.js` v2**（`ASSIST_VERSION = 2`）：
   - 骨架：`eq` 块和 `mathHint` 块发完整文字（≤ 280 字符），其余照旧；连续普通段落的合并再收紧，目标同篇论文骨架比 v1 少 ≥ 15% 字符（测试里用 `tests/fixtures` 的论文量一下，写进回执）。
   - prompt 增加 `math` 指令：`["b42", "<LaTeX>"]`（整块，只能是 eq/mathHint 块）和 `["b19", "<原文逐字子串>", "<LaTeX>"]`（行内，每篇最多 40 条）；明确「损坏严重无法确定就跳过，禁止猜」。
   - `applyOps` 把结果挂在块上：`block.mathLatex`（整块）或 `block.mathPatches`（行内），`block.text` 不变。校验用 `validateMathPatch`，不合格的计入 skipped。
   - `assistKey` 要随 `ASSIST_VERSION` 变，让旧论文在下次打开时重新校对一次。
   - 回复 `max_tokens` 建议值改为 900（导出常量 `ASSIST_MAX_TOKENS`）。
5. **`public/core/analysis.js`**（纯函数）：
   ```
   ANALYSIS_VERSION = 1
   buildDigest(paper, { maxChars = 32000 }) -> string
       // 冻结的全文快照：每段前缀 `b{n}:`（与 reflow-assist 的块号同一套规则，或自己一套但必须对同一篇论文稳定）；
       // 去掉 Acknowledgements/Funding/Ethics/Conflict of interest/Author contributions/References；按 摘要/引言/结果/结论/方法/讨论 → 其他 → 附录 的优先级截断。
       // 只依赖解析结果本身，不依赖 disciplinesLLM、assist、时间、设置。
   blockIndex(paper) -> Map<blockId, { text, sectionId, sectionTitle }>
   analysisMessages(paper) -> messages   // [system 固定, user digest, user 任务]
   parseAnalysis(raw, paper) -> { metrics:[{id, blockId, quote, title}], claims:[...], sources:[{id:'S1', name, why, refs:[{blockId, quote, role}]}], dropped:n }
       // quote 必须在对应块里逐字找到（先精确，再忽略多余空白和软连字符）；找不到丢弃并计数；
       // source 组有效的不同块 < 2 就丢弃；条数上限：metric 12、claim 8、source 6、每组 refs 6；title ≤ 16 字，why ≤ 160 字，role ≤ 24 字。
   locateQuote(text, quote) -> { start, end } | null   // 给 T3 在 DOM 文本里建 Range 用
   ```
   输出格式要紧凑（数组优于长键名都行，但 parseAnalysis 返回上面的对象）。
6. **`llm.js`**：
   - `paperContext(paper)` 冻结：只用解析时就有的标题、初始学科（`paper.disciplines`，不用 `disciplinesLLM`）、摘要摘录、关键词；写测试保证改 `disciplinesLLM`/`assist` 后字节不变。
   - 概览分析 `analyzePaper` 和新的 `analyzeHighlights(paper, {signal, force})` 都用 `[SYSTEM_PROMPT, digest消息, 任务消息]` 结构，前两条逐字节一致（digest 用 `analysis.buildDigest`）。`analyzeHighlights` 走 `cachedRequest`，key 含 `ANALYSIS_VERSION` 和 digest 的 hash；`maxTokens` 1800；返回 `parseAnalysis` 的结果。
   - `SYSTEM_PROMPT` 里新增一段【标重点】任务说明（短），放在末尾，其余内容不改写。
   - 同篇同词复用：`explainWord` 先查 `w-lemma|{paperId}|{小写词或简单词形}`，命中直接返回 `{ ...result, reusedFromPaper:true }` 并记 `localHits`；`force:true` 才请求。词形规则：小写、去所有格、简单复数（-s/-es/-ies）。
   - `usageSummary(u)` 纯函数返回 G 要点 08 的用量行文案：`今日 {n} 次请求 · 缓存省下 {pct}% 输入（前缀命中 {hit} / 本地命中 {local} 次）`。
7. **`bookshelf.js`**：`spineFoot(paper, width)` → `{ text, size, tracking, lines }`，规则照 G 要点 03（21 学科词表、宽窄两档、LLM 自定义学科取核心实词、绝不截断半个词、字号 ≥ 8.5、兜底 `PAPER`）。学科 id 以 `public/core/classify.js` 里实际有的为准，词表要覆盖全部 id。

## 接口（必须严格遵守）
上面列出的导出名和返回结构。T3 会按这些名字接线。

## 设计规范
- 不涉及界面。文案照 G 要点 08。

## 不要做
- 不要改 `public/app.js`、`public/index.html`、`public/styles/*`、`public/core/cosmos.js`、`public/core/flow-modes.js`（另一张单的文件）。
- 不要改写 SYSTEM_PROMPT 已有内容；不要实现「干净 PDF 跳过校对」；不要把查词 maxTokens 改小。
- 不要把 API key 写进任何文件。
- `tests/private/` 里的 PDF 只能本地读，不要复制到别处、不要入库。

## 验收标准
- [ ] `NODE_OPTIONS="--preserve-symlinks --preserve-symlinks-main" node --test tests/` 全部通过，原有测试不减少。
- [ ] 新增 `tests/math.test.mjs`、`tests/analysis.test.mjs`，扩展 llm / reflow-assist / bookshelf 的测试，覆盖 G 第 5 节 1、3、4、6 条里属于本单的断言（含：`$|V_{cb}|$` 与 `$\bar{B} \to D^{(*)} \ell \bar\nu$` 渲染成 `.katex`；货币不误判；幻觉引文丢弃；单段伪同源组丢弃；前缀逐字节一致；同词复用不发请求）。
- [ ] 回执写清：骨架字符数 v1→v2 的对比、`PARSE_VERSION` 是否需要提升、T3 要接的所有调用点。

## 相关文件
- `public/core/reflow-assist.js`、`public/core/llm.js`、`public/core/parse.js`、`public/core/pdf.js`、`public/core/bookshelf.js`、`public/core/classify.js`
