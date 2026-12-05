# 派活单：LLM 低成本辅助重排（排版校对）

类型：复杂

## 背景
规则解析（`public/core/parse.js`）遇到版式没见过的论文就会出错。用户又导入两篇出错的论文：
- `tests/private/veratridine-cpb.pdf`（Chem. Pharm. Bull. 2025）：摘要为空，摘要正文和作者单位、通讯邮箱留在 Preamble；Experimental 里大量段落在分栏或分页处被拦腰切断（下一段以小写字母、数字或「CV, 2–23%…」开头）；Chart 2 的试剂说明被拆成几段；Results 里一段（「Overhauser effect spectroscopy…」）和它前半句被图隔开。
- `tests/private/dental-bombyx.pdf`（Dental Journal 2025）：标题识别成期刊名「Dental Journal」，真标题被拆开，并被当成作者行和正文；作者行成了 h2；摘要为空（摘要是带小标题的结构式摘要）；表格里的单元格（「HC4」「Low」「0.212」…）成了几十个碎段落和一个假标题「Agsgaafgagagagagsgag」。
这两篇都是用户的私人副本，**只用于本地测试，不要复制到别处、不要贴长原文**。查看：`NODE_OPTIONS="--preserve-symlinks --preserve-symlinks-main" node tests/private/dump.mjs <pdf> [截断字数]`，页面图可用 Python `pymupdf` 渲染对照。

用户要求：**让 LLM 介入一次，用较少的 token 辅助重排**，这样版式不同的论文也不容易出错。

## 设计（主控定稿，照做）
**原则：LLM 只做「判断」，不写正文。** 它只能对规则解析产出的块下指令（合并、删除、改类型、改标题级别、指定标题/摘要/作者、移动），所有文字仍来自 PDF，杜绝幻觉和漏字。指令非法就忽略那一条。

1. **新模块 `public/core/reflow-assist.js`（纯函数，Node 可测）**
   - `skeleton(paper, { budget = 6000 })` → `{ text, ids }`：把解析结果压成一行一块的紧凑骨架，例如
     `b17|p|pg3|c2|9.5|b0|"CV, 2–23% 7 CV, 23% 3.6 CV) to … as a yellow oil."`
     字段：块 id、类型（t 标题 / au 作者 / ab 摘要 / h1 h2 h3 / p / cap 图注 / fig / eq / ref）、页、栏、字号、是否粗体、正文**开头约 8 个词 + 结尾约 5 个词**（中间用 …）。图块只给 label。参考文献整段只给一行摘要（条数 + 首末条开头）。
   - 省 token：先给所有标题、首页所有块、图注和图前后各一块；正文块里只放「可疑块」及其前后邻居。可疑 = 以小写/数字/右括号/标点开头、前一块结尾没有句末标点、很短（≤ 6 词）、全大写或像表格单元格（多数 token 是数字/短代码）、字号与正文不同、处在页首页尾或栏首栏尾、位于 Preamble。其余正常段落合并成一行 `…(b20–b31 正常段落 12 块)…`。按估算 token（字符数 / 3.5）截到 `budget`，超了就优先保留首页和可疑块。
   - `buildPrompt(skel)` → `messages`：系统提示说明块格式、可用指令和「不要输出正文」；要求只回 JSON。中文写提示也可以，但字段名固定。
   - 指令 JSON（接口，必须遵守）：
     ```
     {
       "title": ["b2","b3"] | null,          // 组成标题的块，按顺序拼接
       "authors": ["b4"] | null,
       "abstract": ["b9","b10"] | null,      // 组成摘要的块
       "drop": ["b5","b6"],                  // 页眉页脚、期刊名、DOI、作者单位、通讯信息、版权、表格单元格碎片等
       "merge": [["b40","b41"], ...],        // 后一块接在前一块后面（被分栏/分页/图打断的同一段），可链式
       "retype": [["b55","cap"], ["b60","p"], ["b61","table"], ...],   // table = 归入上一张表/图，不进正文
       "heading": [["b12", 1], ["b30", 2], ["b31", 0]],                // 0 = 不是标题，降为正文
       "move": [["b70","b52"]]               // 把 b70 移到 b52 之后
     }
     ```
   - `applyOps(paper, ops)` → 新 paper（不改入参）：校验每个 id 存在；同一块被 drop 又被 merge 时以 drop 为准；merge 时用一个空格连接，去掉行尾连字符；`table` 类型块并入最近的上一个 figure/table 块（不显示为正文）；标题/摘要/作者覆盖原字段；结束后重建 outline。返回 `{ paper, applied, skipped }`。
   - `assistKey(paper)`：用于缓存（pdf hash + PARSE_VERSION + ASSIST_VERSION）。
   - 解析块要有稳定 id：如果现在的块没有 id，在 reflow-assist 里按「章节序号 + 块序号」生成并写回（`b0, b1…` 全文连续编号），`applyOps` 依赖它。不要改 `parsePaper` 的签名与返回结构；如需在 `parse.js` 里给块加 `id`/`page`/`col`/`fs`/`bold` 字段（只加字段，不改已有字段），可以改，并补测试。
2. **调用（`public/app.js`）**
   - 用现有 `llm.chat(messages, { json: true, maxTokens: 1200 })`（不改 `llm.js`；如果 `chat` 不够用，在 reflow-assist 里包一层）。模型用用户当前设置的模型。
   - 时机：导入解析完成后（`ingest`）、PARSE_VERSION 升级重解析后（`upgradeParse`），且有 API Key 且设置「LLM 辅助重排」开着（默认开）。在后台进行，不阻塞打开阅读：先显示规则解析结果，阅读区顶部工具条右侧显示一个小状态「正在校对排版…」（细进度线），完成后**保持当前阅读位置**重绘，状态变为「已校对排版 · 撤销」，3 秒后淡出成一个小图标按钮（悬停提示「已由 LLM 校对排版，点击查看原始解析」）。
   - 结果存进 paper：`paper.assist = { key, ops, applied, skipped, model, at, tokens }`；同 key 不重复请求。原始解析也保留（`paper.sections` 存原始，渲染时 `applyOps` 后显示；或另存 `paper.assisted`，选侵入最小的做法，但同步和词卡定位要用显示的版本——查词定位 `locateInPaper` 等要基于显示文本）。
   - 「撤销 / 重新校对」：工具条上的小菜单：「查看原始解析」「重新校对排版」。失败（网络、JSON 不合法、超时 40s）时静默回退到规则结果，状态显示「排版校对失败 · 重试」。
   - 统计：把这次调用的输入/输出 token 记进现有用量统计（`llm.getUsage` 那套已有的话会自动记）。在回执里写两篇私人 PDF 的骨架 token 估算。
   - 设置：「API 设置」加勾选「LLM 辅助重排（导入时校对一次排版，约 2–6 千 token）」，`localStorage marginalia.reflowAssist`（'0' 关）。
3. **规则层顺带修**（通用，不针对这两篇写特判）：
   - 首页里作者行与「1xxx Department…」「Correspondence:」「*Correspondence:」这类单位/通讯行归入作者信息，不进正文（parse-v5 已有 `excludeAffiliations`，扩展它覆盖页首和通栏情况）。
   - 正文段落跨栏/跨页续接：前一块结尾无句末标点、后一块以小写字母/数字/右括号开头、字号相同 → 合并（`CONTINUATION` 已有，检查为什么这两篇没合上）。
   - 不要为了这两篇破坏 `tests/private-papers.test.mjs` 里已有三篇私人 PDF 和公开夹具的断言。

## 接口（必须严格遵守）
```
public/core/reflow-assist.js 导出：skeleton, buildPrompt, parseOps, applyOps, assistKey, ASSIST_VERSION
指令 JSON 结构如上；paper.assist 字段如上；localStorage marginalia.reflowAssist
不改 parsePaper / extractPages / findFigures / cropFigure 的签名与返回结构（只允许给块加字段）。
不改 public/core/llm.js、letterflight.js、store.js、sync.js。
```

## 设计规范
- `design-ui`、`design-copywriting`（状态文案就用上面给的）、`design-motion`（状态条淡入淡出 200ms）。
- 样式写在 `public/styles/app.css` 末尾新开 `/* v0.6 reflow assist */`。

## 不要做
- 不要碰 `public/core/homeart.js`、`public/styles/homeart.css`、`tests/homeart.test.mjs`（另一张单在做）；`public/app.js` 里不要改 `renderHome`、`paintDesk` 及书库相关函数。
- 不要把 API key 写进任何文件或日志；不要在测试里真的调用网络。
- 不要读或复制 `tests/private/` 以外的用户文件。

## 验收标准
- [ ] `node --check public/app.js`；`NODE_OPTIONS="--preserve-symlinks --preserve-symlinks-main" node --test tests/` 全部通过（现有 162 项 + 新增 `tests/reflow-assist.test.mjs`：骨架格式与预算截断、可疑块筛选、`parseOps` 容错（围栏代码块、多余文字、非法 id）、`applyOps` 各指令、drop 优先于 merge、merge 去连字符、table 并入、outline 重建、不改入参）。
- [ ] `tests/private-papers.test.mjs` 增加：对两篇新 PDF，用**手写的一份模拟 ops**（模拟 LLM 应给的正确答案）跑 `applyOps`，断言标题、摘要开头、正文不含单位/邮箱行；以及规则层本身的改进断言（veratridine：Preamble 里不含「Correspondence」；碎段落数下降）。文件缺失时跳过。
- [ ] 回执 notes：骨架示例（截短）、两篇论文的骨架 token 估算、指令应用流程、失败回退、撤销做法、改了哪些函数。
