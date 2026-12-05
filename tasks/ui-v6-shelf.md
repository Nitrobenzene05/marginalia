# 派活单：0.5 界面第二步——真正的书架与「打开书」淡入动画

类型：复杂

## 背景
第一张单（`tasks/ui-v6-theme.md`，回执 `receipts/ui-v6-theme.json`）已经换好墨绿主题、字体、背景和 `public/core/motion.js`。本单做设计规范 **`plans/20261205-v6-spec.md` §5 全部**（书库首页的案头 + 书架 + 推荐的位置关系、书脊、藏书签、键盘、打开书分镜、返回书库、空书架）。先读 spec §5 和 §6 里与书架有关的行。

## 要做什么
1. **`public/core/bookshelf.js`（新，纯函数，可 Node 测试）**：
   - `hash32(str)`（FNV-1a）
   - `spineMetrics(paper)` → `{ width, height, color, textColor, band: 'double'|'waist'|'none', family }`：厚度 `clamp(34, 26 + sqrt(pages)*5.2, 68)`（pages = `paper.stats?.pages`，缺省 12）、高度 222–254（按 id 哈希）、颜色按学科色族（spec §5.2 映射表，学科 id 见 `public/core/classify.js` 的 vocabulary：cs-ai, cs-systems, math, statistics, physics, astronomy, chemistry, materials, biology, medicine, neuroscience, psychology, economics, finance, electrical, mechanical, civil-environment, earth-science, social-political, linguistics, education），未分类按哈希取色，同族明度 ±4%。
   - `spineTitle(title)`：去掉冒号/破折号后的副标题，压空白；`spineFoot(paper)`：第一作者姓氏前 6 字母大写或学科首字；`spineYear(paper)`：两位年份或 ''。
   - `groupShelves(papers, { filter, folders, sort, query })` → `[{ key, label, roman, papers }]`：「全部」且有文件夹时按文件夹分组（论文只进第一个所属文件夹组，未归档最后），否则一组；sort: `recent|added|discipline|thickness`。
   - `packRows(widths, rowWidth, gap)` → 每层的下标数组（贪心排满）。
   - `toRoman(n)`。
   - `nearestInRow(rows, rowIndex, x)`：↑/↓ 换层时取水平最近的书。
2. **书库首页**（`renderHome` 重写，`index.html` 的 `#empty` 结构按需调整）：页头（第一张单已做）+ 右上「案头」封面卡（最近打开的 1 本，spec §5.2 末段）+ 书架区 `#bookshelf`（工具行：文件夹标签 / 新建 / 重命名 / 删除——**把现有 `paintShelf` 的文件夹逻辑与文案迁移过来**；筛选书脊输入框；排序选择）+ 层板 + 书 + 「为你推荐」在书架下方。顶栏「书库」按钮 = 回首页并平滑滚到书架。删除 `#dlg-shelf` 抽屉及其 CSS/JS，原来打开书架的所有入口（快捷键、试读横幅、空状态按钮等）改到书库。`refreshShelfCount` 等计数照旧。
3. **书脊与藏书签**：照 spec §5.2（DOM ≤ 4 节点、竖排标题、天头地脚、丝带、高光金菱形、当前书抽出、stub 磨砂、悬停/聚焦上抬 + 玻璃藏书签卡：完整标题、作者、学科·来源·页数、进度条、收藏词数、文件夹 chip、「打开」「文件夹」「移除」）。「文件夹」复用 `folderPopover`，「移除」复用原 `shelfItem` 里的删除确认逻辑与文案。藏书签只有一个实例，跟随当前书定位并避开视口边缘。
4. **键盘**：`role="grid"`、roving tabindex，←/→/↑/↓/Home/End/Enter/Space/F/Delete/`/`，照 spec。方向键连按时立即中断上一段动画。
5. **布局**：ResizeObserver（节流）按容器宽 `packRows`；层板、书立、`content-visibility`；文件夹切换/筛选/排序的过渡照 §6（旧书沉下、新书立起、共有的书 FLIP）。
6. **打开书**：新函数 `openBook(paper, bookEl)`：t=0 立即开始准备阅读视图（把 `openPaper` 拆出「准备」与「显示」两步，或给 `openPaper` 加 `{ reveal }` 选项，使阅读视图可以在隐藏状态下排好版），同时播 spec §5.3 的四段分镜（`.book-proxy` 3D 替身：书脊面、封面面、umbra 衬纸、扉页），900ms 交棒；未就绪停在扉页显示「正在翻开…」；点击/Esc/Space 跳过；reduced 时 180ms 交叉淡入。案头封面卡打开 = 只播翻封面 + 化纸。找论文结果、推荐、试读的「打开阅读」用简版（≈520ms 纸张展开）。返回书库动画（340ms，刚读的书落回原位 + 丝带更新）。所有动画只动 transform/opacity/filter/clip-path，用 `motion.js` 的 `animate`。
7. **空书架**：spec §5.4（幽灵书、拖入 PDF 时描边变墨绿实线）。

## 接口（必须严格遵守）
```
public/core/bookshelf.js 导出：hash32, spineMetrics, spineTitle, spineFoot, spineYear, groupShelves, packRows, toRoman, nearestInRow
不改 paper 记录结构、store / sync / parse / llm / letterflight 接口；试读语义不变（试读论文不上书架）。
文件夹的增删改与计数行为、确认文案保持现有。
```

## 设计规范
- `design-showcase`、`design-ui`（焦点环、24px、对比度）、`design-motion`、`design-copywriting`。样式写在新文件 `public/styles/shelf.css`（index.html 引入）。偏离 spec 在回执写理由。

## 不要做
- 不要改 `public/core/letterflight.js`、`parse.js`、`pdf.js`、`figures.js`、`store.js`、`sync.js`、`llm.js`、`classify.js`。
- 不要引入 npm 运行时依赖或 CDN。
- 不要读或复制 `tests/private/` 以外的用户文件。

## 验收标准
- [ ] `node --check public/app.js`；新文件都能 `node --check`
- [ ] `NODE_OPTIONS="--preserve-symlinks --preserve-symlinks-main" node --test tests/` 全部通过，新增 `tests/bookshelf.test.mjs`：厚度/高度边界与确定性、学科色族映射、未分类哈希稳定、`spineTitle` 去副标题、`groupShelves` 多文件夹只进第一组且未归档最后、各种 sort、`packRows` 贪心与单本超宽、`toRoman`、`nearestInRow`。
- [ ] 回执 notes：改动函数列表；打开书的时间线与跳过/未就绪处理；键盘映射；被删除的抽屉入口都改到了哪里。
