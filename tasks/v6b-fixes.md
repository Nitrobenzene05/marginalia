# 派活单：LLM 辅助重排与首页装饰的验收修复

类型：复杂

## 背景
Gemini 验收 `reviews/2026-12-05-v6b-gemini.md` 列了 13 条。**全部照文中「建议改法」修**；提示词如果文中给了改进版本，采用并保留 JSON 字段接口不变。下面是主控的裁定和补充。

## 主控裁定
- **#2 飘字可读性**：保留用户要的「看得见的半透明飘字」，不要退回到几乎看不见。做法：飘字在内容区（页头文字、书架、推荐列表）后方的透明度乘 .45，在两侧空白和书架上方天空区保持 .16–.30；375px 以下窄屏飘字整体乘 .5 并减到 4 列。
- **#1 题签带**：不要非等比压扁（去掉 scaleX），重排各列的位置，保证任何高度下都不重叠；短窗口时缩小字号而不是压扁。
- **#3 / #6 / #7 撤销与同步**：「查看原始解析」状态按论文持久化（`paper.assist.showOriginal`），并随同步；重新校对失败时保留原来的成功结果；`paper.assist` 和 `reflowOriginal` 走现有同步与冲突合并（`store.js`、`sync.js` 允许为此最小改动，补测试）。
- **#4 元数据**：校对只能在 LLM 明确给出 `title`/`authors` 时覆盖，且来自 arXiv / OpenAlex 的可信元数据优先，不被覆盖。
- **#8**：开书/归架转场不要在 `#empty` 本身加 filter（会让 fixed 子元素跳位），改到内部内容容器。
- 其余各条照建议。

## 接口
`reflow-assist.js` 导出与指令 JSON 结构不变（可以新增导出）；`mountHomeArt` 接口不变。

## 不要做
- 不要改 `letterflight.js`、`parse.js`、`pdf.js`、`figures.js`、`llm.js`。
- 不要读或复制 `tests/private/` 以外的用户文件；测试里不要真的调用网络。

## 验收标准
- [ ] `node --check public/app.js`；`NODE_OPTIONS="--preserve-symlinks --preserve-symlinks-main" node --test tests/` 全部通过（现有 178 + 新增：applyOps 边界、撤销持久化、assist 同步合并、骨架截断）。
- [ ] 回执 notes：13 条逐条写做法。
