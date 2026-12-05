# 派活单：论文结构分析器 parse.js

类型：复杂

## 背景
Marginalia 是本地网页版论文阅读器（原生 ES modules，无构建）。PDF 由 pdf.js 读成「文本项」后，要自动把论文拆成标题、作者、摘要、大纲、正文段落、图表标题、参考文献，供三栏界面显示（左栏大纲，中栏正文）。

## 要做什么
- 新建 `public/core/parse.js`，导出纯函数 `parsePaper(pages)`（不依赖 DOM、不依赖 pdf.js，浏览器和 Node 都能 import）。
- 新建 `tests/parse.test.mjs`（`node:test` + `node:assert`），用手写的合成文本项做夹具，覆盖下面每条规则。
- 规则：
  1. **行合成**：同一页、y 相差 < 0.5×字号且 x 相邻的项合成一行；项之间按间距补空格。
  2. **双栏**：每页统计行起点 x 的分布；若存在明显两栏（左栏右边界 < 页宽 55%，右栏起点 > 页宽 45%，且两栏行数都 ≥ 5），先读完左栏再读右栏。跨栏的标题/摘要（行宽 > 页宽 60%）按 y 放在两栏之前。
  3. **页眉页脚**：在 ≥ 50% 页面的同一位置（y 在页顶/页底 8% 内）重复出现的行（数字归一化后比较）、纯页码行，去掉。
  4. **段落**：行距明显大于本段常规行距（>1.4 倍）、或首行缩进、或上一行以句号结束且明显短于栏宽 → 新段。段内合并换行；去连字符：行末 `word-` 且下一行以小写字母开头 → 拼接（`algo-` + `rithm` → `algorithm`）；行末 `-` 后为大写或数字时保留连字符。
  5. **标题识别**（level 1/2/3）：满足任一且行长 ≤ 120 字符、不以句号结尾：
     - 编号：`^(\d+)(\.\d+){0,2}\.?\s+\S`（`3 Method`、`3.2 Training`、`3.2.1 Loss`；level=点的个数+1），罗马数字 `^[IVX]+\.\s+[A-Z]`（level 1），`^[A-H]\.\s+[A-Z]`（紧跟在罗马数字章之后时为 level 2）；`Appendix A`、`A.1 Proofs`。
     - 字号 ≥ 正文中位字号 × 1.15 或 粗体（`bold:true`）且整行很短（≤ 12 词）。
     - 常见无编号章名（不区分大小写）：Abstract, Introduction, Background, Related Work, Method(s), Methodology, Approach, Experiments, Results, Discussion, Conclusion(s), Limitations, Acknowledg(e)ments, References, Bibliography, Appendix。
     - 防误判：表格里的数字行（如 `1 0.85 0.92`）、`Figure 1:`、公式编号 `(3)` 不是标题。
  6. **标题/作者**：第 1 页上半部分字号最大的连续行为 `title`；其后到 Abstract 之前的行（去掉邮箱、单位标记的上标数字/符号 `*†‡`）拼为 `authors`（只保留人名行，最多 300 字符）。
  7. **摘要**：`Abstract` 标题（或以 `Abstract—`/`Abstract.`/`Abstract:` 开头的段）之后到第一个正文章节标题之前的文字。摘要不进 `sections`。
  8. **关键词**：`Keywords`/`Index Terms`/`Key words` 开头的段，按 `,;·—` 切分，放 `keywords`，不进正文。
  9. **图表标题**：`^(Figure|Fig\.|Table)\s*\d+[.:]` 开头的段 → `{type:'caption'}`。
  10. **公式**：数学符号占比高（`=∑∫≤≥∈αβγθλ` 等 + 单字母变量占比 > 40%）或行末形如 `(12)` 的短行 → `{type:'equation'}`。
  11. **参考文献**：`References`/`Bibliography` 之后的内容按 `[1]`、`1.`、或「作者, 年份」悬挂缩进切分成条目，放 `references`，不进 `sections`。参考文献之后若出现 `Appendix` 标题，继续作为正文章节。
  12. 第一个标题之前且在摘要之后的正文，放进 `id:'s0'`、`title:'Preamble'` 的章节（若为空则不建）。

## 接口（必须严格遵守）
```js
// 输入：pages —— 数组，每页
// { width: number, height: number,
//   items: [{ str: string, x: number, y: number, w: number, h: number, font: string, bold: boolean }] }
// 坐标：x 向右，y 从页顶向下（已转换好），单位 pt；h ≈ 字号；顺序不保证。
export function parsePaper(pages) -> {
  title: string,
  authors: string,
  abstract: string,
  keywords: string[],
  outline: [{ id: string, level: 1|2|3, number: string, title: string }],   // 与 sections 一一对应、同顺序
  sections: [{ id: string, level: 1|2|3, number: string, title: string,
               blocks: [{ type: 'p'|'caption'|'equation', text: string }] }],
  references: string[],
  stats: { pages: number, words: number }      // words = 正文 blocks 的英文词数
}
// id 用 's1','s2',... 递增；number 为原编号字符串（无编号为 ''）。
export function dehyphenate(a, b) -> string   // 两行合并，供测试
```

## 设计规范
- 不涉及界面。代码风格：ES2022，无依赖，函数短小，关键阈值写成文件顶部常量并注释。

## 不要做
- 只改 `public/core/parse.js` 和 `tests/parse.test.mjs`。别的单在并行改 `public/core/classify.js`、`store.js`、`srs.js`、`server.mjs`、`public/app.js`，不要碰。
- 不要引入 npm 依赖。不要读 PDF 文件（输入已是文本项）。

## 验收标准
- [ ] `node --test tests/parse.test.mjs` 全部通过，至少 14 个测试，覆盖规则 1~12（双栏、页眉页脚、去连字符、三级标题、罗马数字、误判防护、摘要、关键词、图注、公式、参考文献切分、附录）。
- [ ] 提供一个「完整小论文」夹具（2 页双栏，含标题/作者/摘要/3 章/图注/参考文献）的端到端测试，断言 outline 和 references 数量。
- [ ] 空输入 `parsePaper([])` 返回各字段为空的合法对象，不抛错。

## 相关文件
- `plans/2026-12-04-claude.md`（总体方案）
