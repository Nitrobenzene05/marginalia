# 派活单：重排正文分段修复 + 论文图片截取

类型：复杂

## 背景
用户反馈「重排正文」里不同段落的字挤成一大块、没有条理，尤其中间有图片时。实例是 ACS（JACS）排版的论文：摘要、"■ INTRODUCTION" 标题、正文、图注（"Figure 1. Dearomative…"）、页面杂项（"Received: May 28, 2025 Revised: … Published: …"、"© 2025 American Chemical Society"）全被拼进同一段。用户还希望重排时把论文里的图片截出来排进正文相应位置。

## 要做什么
1. **改 `public/core/parse.js` 的分段与分类**（保持 `parsePaper(pages)` 现有签名与返回结构兼容，只扩展）：
   - 段落切分：结合行距（大于正常行距 × 1.4）、首行缩进、上一行明显短于栏宽且以句末标点结束、字号/字体变化来切段；不要跨栏、跨页眉页脚把两段粘起来（跨页/跨栏的同一段落仍要接上：上一栏末行没有句末标点且下一栏首行小写开头时才接）。
   - 标题：支持 ACS/RSC/Elsevier 常见样式——前缀符号（■ ● ▪ 等）+ 全大写词（"■ INTRODUCTION"、"■ RESULTS AND DISCUSSION"、"■ CONCLUSIONS"、"■ ASSOCIATED CONTENT"、"■ AUTHOR INFORMATION"、"■ ACKNOWLEDGMENTS"、"■ REFERENCES"），全大写独立短行，加粗的独立短行；"ABSTRACT:" 这种行内标签要拆出来作为摘要起点。标题显示时去掉前缀符号，全大写转成首字母大写的 Title Case（"Results and Discussion"）。
   - 图注：以 "Figure N." / "Fig. N" / "Scheme N." / "Table N." / "Chart N." 开头的块单独成 `caption` 块，直到该块结束（行距/字号/栏变化），不能并进正文段落；同时记录 `label`（如 "Figure 1"）。
   - 页面杂项过滤：Received/Revised/Accepted/Published 日期行、"© 20xx …"、版权声明、DOI 行（"https://doi.org/…"）、期刊名页眉页脚（如 "pubs.acs.org/JACS"、"J. Am. Chem. Soc. 2025, 147, …"、"Article"）、"Downloaded via …" 竖排/横排声明、"Cite This:" 信息框、"Read Online"、"ACCESS | Metrics & More | Article Recommendations" 等。
   - 过滤掉落在图片区域内部的文字（图里的标签、坐标轴、化学结构上的原子符号），它们不该进正文。
2. **新建 `public/core/figures.js`**：
   - `export async function findFigures(page, items, pageIndex)`：输入 pdf.js 的 PDFPageProxy、该页已归一化的文字 items（与 extractPages 同格式：x/y 为页面左上原点、单位 PDF pt），用 `page.getOperatorList()` 找出图片绘制（paintImageXObject、paintInlineImageXObject、paintImageMaskXObject 等，跟踪 save/restore/transform 得到 CTM，算出页面坐标 bbox），再把相邻/重叠的图片框合并；再把每个图注（Figure/Scheme/Chart N.）和它上方（或下方）同栏最近的图片区域配对。图注附近没有位图（矢量图/化学结构式）时，取「图注与上一个正文块之间、同栏宽度」的空白区域作为图区。
     返回 `[{ id: 'p{页}-f{序号}', page: pageIndex, bbox: [x, y, w, h], label: 'Figure 1' | null, caption: '…' | null }]`，bbox 单位 PDF pt、左上原点。过滤太小的图（< 页面面积 1.5%）和页眉 logo。
   - `export async function cropFigure(doc, fig, scale = 2)`：浏览器端，用 canvas 渲染该页再裁剪出 bbox（四周留 4pt），返回 `Blob`（image/webp，质量 0.85；不支持时 image/png）。
3. **改 `public/core/pdf.js` 的 `extractPages`**：每页额外返回 `figures`（调用 findFigures；失败时为空数组，不影响文字提取）。
4. **parsePaper 插入图块**：`parsePaper(pages)` 在 sections 的 blocks 里，在对应图注之前插入 `{ type: 'figure', figure: { id, page, bbox, label } }`，图注块带 `figureId`。没有图注的图按位置插在最近的段落之后。
5. 测试：`tests/parse.test.mjs` 增加用例；新建 `tests/figures.test.mjs`，用 `pdfjs-dist/legacy/build/pdf.mjs` 在 Node 里对真实 PDF 做集成测试。请下载 2 篇**开放获取（CC-BY）**的论文作夹具放到 `tests/fixtures/`：一篇 ACS 期刊（JACS 或 ACS Omega 的 CC-BY 文章，双栏，有 Figure/Scheme）、一篇 arXiv 双栏论文（如 1706.03762）。断言：标题识别出 Introduction 等章节、摘要不含 Received/©、正文段落数合理（不是一整块）、图注独立成块、figures 能找到带 label 的图且 bbox 在页面内。

## 接口（必须严格遵守）
```
parsePaper(pages) → 原有字段不变；sections[].blocks[] 新增类型：
  { type: 'p', text }
  { type: 'caption', text, label, figureId? }
  { type: 'equation', text }
  { type: 'figure', figure: { id, page, bbox: [x,y,w,h], label } }
extractPages(doc, onProgress) → pages[i] = { width, height, items, figures }
findFigures(page, items, pageIndex) → Promise<Figure[]>
cropFigure(doc, fig, scale?) → Promise<Blob>
```

## 设计规范
- 不涉及界面（界面由主控接线：重排正文里显示图片、图注排版）。
- 不引入新依赖（pdfjs-dist 已在依赖里，Node 测试用它的 legacy 构建）。

## 不要做
- 只改 `public/core/parse.js`、`public/core/pdf.js`，新建 `public/core/figures.js`、`tests/figures.test.mjs`、`tests/fixtures/*`，可改 `tests/parse.test.mjs`。
- 不要碰 `public/app.js`、`public/core/llm.js`、`server.mjs`（其他单在改）。
- 夹具只用明确是 CC-BY / 开放获取的论文，回执里写明来源 URL 和许可证。

## 验收标准
- [ ] `node --test tests/` 全部通过（现有 + 新测试）。沙箱 realpath 被拒时可加 `NODE_OPTIONS="--preserve-symlinks --preserve-symlinks-main"`。
- [ ] `node --input-type=module --check < public/core/parse.js` 等语法检查通过（pdf.js / figures.js 含浏览器导入路径，可用 node --check 或同等方式）。
- [ ] 回执 notes：分段规则、标题与杂项规则、图片识别方法与已知局限，夹具来源与许可证。

## 相关文件
- `public/core/parse.js`、`public/core/pdf.js`、`tests/parse.test.mjs`
