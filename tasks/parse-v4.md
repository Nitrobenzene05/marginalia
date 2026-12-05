# 派活单：重排正文第四轮——双栏摘要框、标题误判、断段、连字与表格

类型：复杂

## 背景
用户用真实论文测「重排正文」，还有几类错误。两篇用户本机的论文已复制到 `tests/private/`（**用户私人副本，有版权，只用于本地测试，不要复制到 tests/fixtures、不要贴大段原文进回执**）：
- `tests/private/urabe-jacs.pdf`：JACS 2025, 147, 34556（ACS 双栏；首页摘要框左边是文字、右边是 TOC 图）。
- `tests/private/tachibana.pdf`：Nature Communications 2020（双栏，带表格和公式）。

查看当前解析结果：`NODE_OPTIONS="--preserve-symlinks --preserve-symlinks-main" node tests/private/dump.mjs tests/private/urabe-jacs.pdf [每块截断字数]`。

## 要做什么（按 dump 里看到的现象逐条修，`public/core/parse.js`、`public/core/pdf.js`、`public/core/figures.js`）
1. **摘要框左文右图**（urabe）：摘要现在只得到第一行 "Predicting the reactivity of complex molecules and"，其余进了 "Preamble"。摘要应是完整的一段（直到 "...from a known tetrahydropyridazine."）。原因可能是带粗体 "ABSTRACT:" 的首行与后续行被当成不同块，或右侧 TOC 图干扰了栏判断。摘要框里的图（p0-f1）要作为摘要后的图块（或不插入正文），不能把摘要切断。
2. **ACS 前缀符号标题**：`- INTRODUCTION` 被当成正文段落（"■" 被字体映射成 "-" 或其他字符）。"■/-/▪/●" + 全大写词的独立短行要识别为一级标题（显示为 "Introduction"），Introduction 不能落在 Preamble 里。
3. **粗体化合物编号被当成章节号**：ACS 正文里行首的粗体数字（化合物编号 "10"、"11"、"12"）让 "Following oxidative cleavage of the double bond of 10 by"、"with stannylated imidazole 12 provided the cycloaddition" 变成了标题。编号标题必须：标题文字不以小写开头、不以介词/冠词/连词结尾（by/of/the/and/to/with/in/for/a/an…）、整行不是正文段落中间的一行（上一行没有句末标点时，下一行不可能是标题）。
4. **段落被拦腰截断**：上一块不以句末标点（. ? ! : 以及 ." 等）结束、下一块以小写字母或 "(" 等续写字符开头时，两块应合并成一段（跨栏、跨页、跨图也要接上）。典型：urabe 的 "Rational Design of Cycloaddition Substrates. To" + "achieve the dimerization…"（ACS 的行内粗体小标题，应保持一段，开头的 "Rational Design of Cycloaddition Substrates." 可保留为段首文字）、"Automated Evaluation of … from a Simple Reaction Scheme" + "as Input. Understanding…"；tachibana 的 "Calculation of intramolecular spirocyclization. We first exam-" 后面被打碎成 "values and parameters that ined the correlation between pK" 等（双栏行交错，说明栏切分错了，请查）。另有一篇用户没有提供 PDF 的日本期刊论文（"1,2)" 式引用）出现过："...depolarization of the cell" / "membrane, causing several secondary effects including" / "Ca2+pump activity.3,4) ..." 被拆成三段——同样适用这条合并规则。
5. **图注续行**：urabe 的 "Information). Logo created by the author, reproduced with permission." 和 "created by the author, reproduced with permission." 是 Figure 2 / Figure 3 图注的最后一行，应并入对应 caption，不能成为正文段落。tachibana 的 "fluorescence intensity of HMTMR." 同理并入 Fig. 1 图注。
6. **段落末行丢空格、多出前导连字符**：urabe 段末出现 "the-totalsynthesisofageliferin."、"-completedthetotalsynthesisofageliferin."、"complex-moleculesynthesis."。查明原因（可能是末行未两端对齐、pdf.js 给出逐字 item 而拼接时没按间距补空格，或某个符号字形被当成 "-"），正确恢复词间空格、去掉误插的 "-"。
7. **连字（ligature）损坏**：ACS 字体把 "ff" 映射成 "D"、"ffi" 映射成 "ff"：出现 "eDect"、"diDerence"、"aDects"、"aDording"、"scaDold"、"effciently"。在提取层（`pdf.js` 的 items 或 parse 拼接后）修复：只在小写词内部 `[a-z]D[a-z]` 且该文档里这种模式出现 ≥2 次时把 D 换成 ff；"ff" 后直接接辅音且在文档中能找到对应 "ffi" 词形（或属于常见词表 efficient/sufficient/difficult/office/official/coefficient/affinity/traffic…）时补回 i。不要误伤 McDonald、LeDoux、cDNA、pDNA、iPhone 等。
8. **复合词连字符**：行末 "-" 断词合并时，"six-" + "membered" 变成 "sixmembered"、"ACCeL-" + "based" 变成 "ACCeLbased"、"calculation-" + "based" 变成 "calculationbased"、"real-time" 变成 "real-timeimaging"（这一处是丢空格）。规则：前半段以大写字母/数字结尾、或后半段是 based/membered/like/free/type/fold/derived/mediated/induced/dependent/selective/specific 等常见后缀词、或文档别处出现过带连字符的同一词形时，保留连字符。
9. **表格不要拆成一行一段**：tachibana 的 Table 1（"X / Y / Z / R1 / HMRG / O / O / H …"）被拆成几十个单字段落，还产生了伪标题 "Amtmr"。识别表格区域（"Table N" 标题下方、大量短单元格、多列对齐）后：要么整体当成一个 figure 块（裁图显示，推荐，复用 findFigures 的区域与 `{type:'figure'}`，label 用 "Table 1"），要么完全不进正文；不能产生伪标题。公式碎片（"¼ 1015:4; K"、"aOH"、"aNH"、单独的 "A"/"B" 下标行）应合并到同一个 equation 块或附在所在段落，不能各自成段。
10. 图插入位置：图块应插在它所属图注之前；没有图注的图（如 urabe 摘要框里的 TOC 图）不要插在摘要和正文之间把正文切开——放到摘要块之后、第一个章节之前，或忽略。

## 接口（必须严格遵守）
```
parsePaper(pages) / extractPages(doc, onProgress) / findFigures / cropFigure：签名与返回结构不变（同上一轮）。
新增 block 类型可以，但只允许：{ type: 'figure', figure: { id, page, bbox, label } }（表格也用它，label 'Table N'）。
public/app.js 里 PARSE_VERSION 由主控改为 4（你不要改 app.js）。
```

## 设计规范
- 不涉及界面。

## 不要做
- 只改 `public/core/parse.js`、`public/core/pdf.js`、`public/core/figures.js`、`tests/parse.test.mjs`、`tests/figures.test.mjs`，可新建 `tests/private-papers.test.mjs`。
- 不要碰 `public/app.js`、`public/index.html`、`public/styles/*`、`public/core/sync.js`、`public/core/llm.js`（另一张单和主控在改）。
- 不要把 `tests/private/` 里的 PDF 复制到别处，不要提交原文长段落；`tests/private-papers.test.mjs` 在文件不存在时用 `test.skip` 跳过。
- 现有 ACS Omega 与 arXiv 夹具的测试必须继续通过。

## 验收标准
- [ ] `NODE_OPTIONS="--preserve-symlinks --preserve-symlinks-main" node --test tests/` 全部通过。
- [ ] 新建 `tests/private-papers.test.mjs`（文件缺失时跳过），断言：urabe 摘要以 "Predicting the reactivity" 开头、包含 "tetrahydropyridazine"；大纲含 Introduction、Results and Discussion、Conclusions；没有以小写开头或以 by/of 结尾的标题；全文不含 "eDect"、"diDerence"、"scaDold"、"effciently"、"synthesisofageliferin"；"Logo created by the author" 只出现在 caption 里；tachibana 没有 "Amtmr" 标题、单词数 ≤2 的 p 块不超过 5 个、"We first exam" 和 "ined the correlation" 在同一段里拼成 "examined the correlation"。
- [ ] tests/parse.test.mjs 为第 2、3、4、7、8 条各加一个合成用例（不依赖私有 PDF）。
- [ ] 回执 notes：每条的做法与已知局限。

## 相关文件
- `public/core/parse.js`、`public/core/pdf.js`、`public/core/figures.js`、`tests/private/dump.mjs`
