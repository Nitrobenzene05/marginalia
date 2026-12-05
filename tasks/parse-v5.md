# 派活单：重排正文第五轮——按共性修：栏内子块、符号字体、页脚单位、结构式标签

类型：复杂

## 背景
用户又导入一篇排版出错的论文：`tests/private/chemlett-2005-454.pdf`（Chemistry Letters 2005 综述，用户私人副本，**只用于本地测试，不要复制到别处、不要贴长原文**）。用户要求「分析共性问题然后统一修复」，不要只对这一篇打补丁。另两篇回归样本：`tests/private/urabe-jacs.pdf`、`tests/private/tachibana.pdf`，再加上 `tests/fixtures/` 里的两篇公开夹具。

查看解析：`NODE_OPTIONS="--preserve-symlinks --preserve-symlinks-main" node tests/private/dump.mjs <pdf> [截断字数]`。页面图可以用 Python `fitz`（PyMuPDF，已安装）渲染出来对照。

## 已诊断的四类共性问题（请逐类做通用修复）
1. **栏内子块导致左右栏行被拼接**。chemlett 第 1 页：左栏顶部是字号较小的 Abstract 框，右栏同一高度是正文。现在左栏摘要行和右栏正文行被当成同一行拼起来（"triggers a" + "imine, have been reported…"），摘要也取错了（ABSTRACT 变成了右栏的 "and sea urchins…"）。
   通用做法：按页面中缝（垂直方向连续的空白带，宽度 ≥ 字号 × 1.0、贯穿大部分正文高度）切栏；**同一 y 的两个 item 之间横跨中缝时永远不拼成一行**，无论字号是否一致。通栏块（标题、作者、通栏图注、通栏摘要）在中缝检测时要排除。摘要框只占左栏时，摘要 = 左栏 "Abstract" 标题下到第一个章节标题之前、字号与正文不同的那一块。
2. **符号字体的字形映射错误**。
   - 章节标题前的装饰符号（chemlett 的 "♦" 被提取成私用区字符 U+E000–U+F8FF，显示为方框；ACS 的 "■" 被映射成 "-"）：行首的私用区字符、Dingbat、几何符号（■□◆◇♦●○▪▸►）要去掉，并把它视为「这是一行标题」的强信号（配合粗体/斜体/大于正文字号）。chemlett 的 "♦ Introduction"、"♦ Macrocyclic Iminium Shellfish Poisons (Pinnatoxins)"（两行标题要合并）、"♦ Other Macrocyclic Iminium Toxins Related to Pinnatoxins" 都要成为一级标题。
   - 数学/符号字体的错位映射（MT Extra、Universal、AdvP、MathPi 一类，Elsevier/ACS/日本化学会/Nature 常见）："þ"→"+"、"¼"→"="、"ð"→"("、"Þ"→")"、"À"→"−"、"Â"→"·"、"Ã"→"×"、"Ä"→"÷"（请查资料核对这一组映射）。只在**该 item 的字体名像符号/数学字体**、或该字符紧邻数字/上下标（"Ca2þ"、"¼ 10"、"ð NR"）时替换，正文里真正的 þ/ð（冰岛语等）不要动。chemlett 的 "Ca2þ" 要变成 "Ca2+"；tachibana 的 "(KaOH ¼ 1015:4; KaNH ¼ 104:6 ð NR 2 ¼ NH2Þ …" 里的 ¼/ð/Þ 也要修好。
3. **页面底部的作者单位/通讯信息混入正文**。chemlett 第 1 页底部横线下的 "Dr. Masaki Kita / Research Center for Materials Science… / E-mail: …" 被插进了正文中间（还和正文句子拼在一起："E-mail: uemura@… (5), which was obtained…"）。
   通用做法：页面底部（或顶部）被一条横线隔开、含 E-mail / @ / University / Department / Graduate School / Research Center / Institute / 邮编电话 等的块，或首页脚注区的作者单位块，归为单位信息：不进正文（可放到 `authorsNote` 之类的字段，接口不强制）。DOI / "Published on the web" / Copyright 行已有过滤，保持。
4. **矢量绘制的化学结构式里的原子标签被当成正文**。chemlett 第 2 页 Figure 1（多个结构式）只截到了下半部分，上半部分的 "41Me"、"HN"、"COO –"、"OH O 28 OH" 等几十个碎片变成了正文段落。
   通用做法：在图注上方（或下方）找图区时，**跳过「标签式」文字**——短 token（多数 ≤ 4 个字符）、多为元素符号/数字/上下标/单个字母、行很短、分布散、字号常小于正文——一直扩展到真正的正文行（长行、正文字号、多数是小写英文词）为止；图区内的文字全部不进正文。没有图注的结构式群（大量标签式文字聚成一团）同样作为 `{type:'figure'}`，label 为 null。

## 其他
- 第 4 条修完后，tachibana 的公式碎片、urabe 的 "θC8 / −N−N‑C8′" 两个 equation 行顺带检查一下：能合并成一个 equation 块就合并。
- Nature Communications 这类**没有 "Abstract" 字样**的论文（tachibana）：作者行之后、第一个正文段之前、字体（粗体或更大）与正文不同的独立一段，作为摘要。

## 接口（必须严格遵守）
```
parsePaper(pages) / extractPages(doc, onProgress) / findFigures / cropFigure：签名与返回结构不变。
block 类型不新增（figure 仍是 { type: 'figure', figure: { id, page, bbox, label } }）。
public/app.js 里 PARSE_VERSION 由主控改为 5（你不要改 app.js）。
```

## 设计规范
- 不涉及界面。

## 不要做
- 只改 `public/core/parse.js`、`public/core/pdf.js`、`public/core/figures.js`、`tests/parse.test.mjs`、`tests/figures.test.mjs`、`tests/private-papers.test.mjs`。
- 不要碰 `public/app.js`、`public/index.html`、`public/styles/*`、`public/core/llm.js`、`public/core/sync.js`、`public/core/store.js`（另一张单在改）。
- 不要针对某一篇论文写特判（不要匹配具体期刊名或具体词）；规则要能推广。

## 验收标准
- [ ] `NODE_OPTIONS="--preserve-symlinks --preserve-symlinks-main" node --test tests/` 全部通过（现有 128 项 + 新增）。
- [ ] `tests/private-papers.test.mjs`（文件缺失时跳过）新增 chemlett 断言：摘要以 "The discovery of new natural products" 开头、包含 "antiosteoporotic drugs"、不含 "imine, have been"；大纲包含 Introduction、"Macrocyclic Iminium Shellfish Poisons (Pinnatoxins)"、"Other Macrocyclic Iminium Toxins Related to Pinnatoxins"；全文不含私用区字符、不含 "Ca2þ"；正文段落不含 "E-mail" 和 "Research Center for Materials Science"；单词数 ≤ 3 的 p 块不超过 5 个。tachibana：摘要以 "Fluorogenic probes are essential tools" 开头；equation 里不含 "¼"。原有 urabe / tachibana 断言继续通过。
- [ ] tests/parse.test.mjs 为四类问题各加一个合成用例。
- [ ] 回执 notes：每类的做法、阈值和已知局限。

## 相关文件
- `public/core/parse.js`、`public/core/pdf.js`、`public/core/figures.js`、`tests/private/dump.mjs`
