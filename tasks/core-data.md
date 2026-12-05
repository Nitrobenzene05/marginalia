# 派活单：学科分类 + 本地存储 + 复习算法

类型：简单

## 背景
Marginalia 是本地网页版论文阅读器（原生 ES modules，无构建，浏览器运行）。需要三个独立小模块：离线学科分类、IndexedDB 存储、单词复习的间隔重复算法。

## 要做什么
1. `public/core/classify.js`：离线学科分类。
   - 内置约 20 个学科的英文关键词词库（每个 25~50 个词或短语，带权重 1~3），学科至少包括：计算机科学·人工智能、计算机科学·系统与网络、数学、统计学、物理学、天文学、化学、材料科学、生物学、医学、神经科学、心理学、经济学、金融、电子与电气工程、机械与航空航天、土木与环境工程、地球科学、社会学与政治学、语言学、教育学。
   - 打分：标题命中 ×3，关键词 ×3，摘要 ×2，正文前 6000 词 ×1；短语按整词边界、不区分大小写匹配；最后归一化为百分比（总和 100）。
   - arXiv 分类映射：`cs.AI cs.LG cs.CL cs.CV stat.ML math.* physics.* astro-ph.* q-bio.* q-fin.* econ.* eess.* cond-mat.* quant-ph hep-* gr-qc nlin.*` 等映射到上面学科 id。
2. `public/core/srs.js`：SM-2 变体，纯函数。
3. `public/core/store.js`：IndexedDB 封装，数据库名 `marginalia`，版本 1，两个 object store：`papers`（keyPath `id`）、`vocab`（keyPath `word`，word 统一小写）。
4. 测试 `tests/classify.test.mjs`、`tests/srs.test.mjs`（`node:test`）。store.js 依赖浏览器，不写测试，但必须能被 import 而不报错（顶层不要直接访问 `indexedDB`）。

## 接口（必须严格遵守）
```js
// classify.js
export const DISCIPLINES  // [{ id:'cs-ai', zh:'计算机科学 · 人工智能', en:'Computer Science · AI' }, ...]
export function classify({ title='', abstract='', keywords=[], text='' })
  -> [{ id, zh, en, score }]   // 按 score 降序，最多 3 个，score 为 0~100 的整数；无命中返回 []
export function fromArxiv(categories /* string[] 如 ['cs.CL','cs.LG'] */)
  -> [{ id, zh, en, score }]   // 第一个分类 60，其余平分 40；未知分类忽略

// srs.js —— grade: 0=忘了 1=模糊 2=想起 3=很熟
export function newCard(now = Date.now()) -> { ease: 2.5, interval: 0, reps: 0, lapses: 0, due: now }
export function review(card, grade, now = Date.now()) -> 新 card（不修改原对象）
//   grade 0：reps=0, lapses+1, interval=0, due=now+10分钟, ease=max(1.3, ease-0.2)
//   grade 1：interval=max(1, round(interval*1.2)) 天, ease=max(1.3, ease-0.15)
//   grade 2：reps=0→1天, reps=1→3天, 否则 round(interval*ease) 天
//   grade 3：同 grade 2 再 ×1.3 并 ease+0.15
//   grade≥1 时 reps+1；due = now + interval 天
export function isDue(card, now = Date.now()) -> boolean
export function sortForReview(cards, now) -> 到期的在前（due 早的在前），未到期的不返回

// store.js —— 全部返回 Promise
export async function savePaper(paper)        // paper 至少有 id；自动写 updatedAt
export async function getPaper(id)
export async function listPapers()            // 按 updatedAt 降序，不含大字段 pdf（返回时去掉 paper.pdf）
export async function deletePaper(id)
export async function saveWord(entry)         // entry.word 转小写；若已存在则合并字段，保留原 srs 与 createdAt
export async function getWord(word)
export async function listWords()             // 按 createdAt 降序
export async function deleteWord(word)
export async function exportAll() -> { papers: [...不含 pdf], vocab: [...] }
export async function importVocab(list)       // 批量 saveWord
```
`vocab` 条目结构（store 不校验，只存）：`{ word, lemma, phonetic, meaning, domain, role, context, paperId, paperTitle, srs, createdAt }`。

## 设计规范
- 不涉及界面。ES2022，无依赖。学科中文名用「大类 · 方向」格式，中点前后各一个空格。

## 不要做
- 只建上面 5 个文件。别的单在并行改 `public/core/parse.js`、`server.mjs`、`public/app.js`，不要碰。
- 不要引入 npm 依赖。

## 验收标准
- [ ] `node --test tests/classify.test.mjs tests/srs.test.mjs` 全部通过。
- [ ] classify 测试：一段 Transformer/语言模型摘要 → 第一名是 cs-ai；一段蛋白质折叠/基因表达摘要 → 生物学；一段 DSGE/货币政策摘要 → 经济学；空输入 → []。
- [ ] srs 测试覆盖 4 个 grade、ease 下限 1.3、不修改原对象、sortForReview 过滤与排序。
- [ ] `node -e "import('./public/core/store.js').then(()=>console.log('ok'))"` 输出 ok。

## 相关文件
- `plans/2026-12-04-claude.md`
