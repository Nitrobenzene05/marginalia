# 派活单：按 Gemini 第五轮验收意见修复

类型：复杂

## 背景
Gemini 验收 `reviews/2026-12-05-v5-gemini.md` 结论「小改后通过」，列了 10 条。全部照文中「建议改法」修，下面是主控的裁定和补充。

## 要做什么
1. **#1 REFERENCES 不再匹配单独的 Notes**：照建议改正则；`BODY_HEADING` 补 `cited literature`。加合成测试：`Notes` → `Acknowledgments` → `References` 的结构里，Notes 与致谢正文不进参考文献。
2. **#2 试读记录不得遮蔽云端正式论文**：照建议改 `applySyncState` / `savePaperFromSync` / `mergeFromDatabase`（云端正式论文到来时本地试读转正，保留本地 pdf 与解析结果；云端墓碑不删本地试读）。在 `tests/store-trial.test.mjs` / `tests/sync.test.mjs` 加对应测试。
3. **#3 主按钮层级**：检索结果与推荐卡片里「打开阅读」改为 `btn sm` + 强调色描边/文字的次级强调样式（新类 `.btn.accent-outline`，写在 app.css 末尾），「加入书架」保持 `btn ghost sm`；试读横幅显示时顶栏 `#btn-import` 临时降为 ghost，退出试读恢复。
4. **#4 返回检索结果的焦点**：照建议改。
5. **#5 点读**：`rangeKey` 用去掉首尾空白/标点后的范围计算；`showSavedCard` 从正文点击进入时记录 `rangeKey`；定时器回调开头检查弹窗/复习；`switchTab`、`openReview`、打开任何 dialog 时 `clearTimeout(clickLookupTimer)`。单击延时保持 260ms。
6. **#6 findGutter**：照建议加整页体量约束；加合成测试：单栏页中间夹一个 6 行双列表格，正文行序不被拆成左右两栏。
7. **#7 excludeAffiliations**：横线取最近一条；无横线时限制在同一栏内并收窄行内间距；首页顶部排除作者行。加合成测试：双栏页底部右栏有一条含邮箱的参考文献时，左栏同行正文不被删。
8. **#8 proseBarrier**：照建议放宽（冒号结尾、含小写字母的词、编号/全大写短标题行视为屏障）。
9. **#9 缩放细节**：译文随缩放且不超过 `--measure`；横幅与缩放条之间去掉双线（PDF 模式下横幅只留底边）；「＋」改半角「+」，两个视图的缩放条一致；缩小时标题、作者与正文同一轴线居中。
10. **#10 文案与边角**：词卡空状态文案、设置项 `<small>` 说明、`wasTrial` 提示照文中给出的文案；符号映射加 `!/^\p{Ll}/u.test(after)` 一类保护并清理残留 `\x02`；试读论文写进度时不触发 `scheduleSync()`。

## 接口（必须严格遵守）
```
不改 parsePaper / extractPages / findFigures / cropFigure 的签名与返回结构；paper.trial 语义不变。
PARSE_VERSION 保持 5（主控已改）。
```

## 设计规范
- `design-ui`（一屏一个主按钮、焦点、24px 点击区）、`design-copywriting`。变量取自 `public/styles/tokens.css`，样式写在 app.css 末尾新开 `/* v0.4 review */`。

## 不要做
- 不要改 `public/core/letterflight.js`、`public/core/llm.js`。
- 不要读或复制 `tests/private/` 以外的用户文件；`tests/private/*.pdf` 只原地读取。

## 验收标准
- [ ] `node --check public/app.js`；`NODE_OPTIONS="--preserve-symlinks --preserve-symlinks-main" node --test tests/` 全部通过（现有 140 项 + 新增）。
- [ ] 三篇私人 PDF 的 `tests/private-papers.test.mjs` 断言继续通过。
- [ ] 回执 notes：逐条写做法。

## 相关文件
- `reviews/2026-12-05-v5-gemini.md`、`public/core/parse.js`、`public/core/figures.js`、`public/core/store.js`、`public/core/sync.js`、`public/app.js`、`public/index.html`、`public/styles/app.css`
