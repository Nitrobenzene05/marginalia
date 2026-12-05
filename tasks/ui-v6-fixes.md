# 派活单：0.5 界面验收修复

类型：复杂

## 背景
两张单（`tasks/ui-v6-theme.md`、`tasks/ui-v6-shelf.md`）已完成。Gemini 验收 `reviews/2026-12-05-v6-gemini.md` 结论「不通过」，列了 14 条；主控浏览器实测另有下列问题。**全部修**，Gemini 各条照文中「建议改法」做（与下面主控条目冲突时听主控）。规范仍是 `plans/20261205-v6-spec.md`。

## 主控实测问题（必须修）
1. **首屏书架看不见**：1280×800 下页头太高、「案头」封面卡太大，书架几乎全在首屏下。改：页头纵向留白减半（巨字「书库」上下合计 ≤ 220px 高），案头封面卡缩到约 170×230、放在页头右侧与巨字同一行；目标：1280×800 首屏至少露出书架第一层书的上半部分（书脊 ≥ 120px 可见）。
2. **「Google 账号」胶囊位置**：现在浮在页头中间。挪到顶栏右侧（同步胶囊左边）或并入同步胶囊的弹层；首页页头里不再单独放。
3. **开书第 4 段**：翻开的深色封面在扉页化纸时仍停在左侧遮住目录。改：封面与衬纸在 640–780ms 随扉页扩展同步淡出（opacity → 0，并跟随左移缩小），扉页化纸期间画面里只剩扉页；同时修 Gemini #2 的结束即 cancel 竞态。
4. **阅读页 → 找论文**：会先显示书库约 2 秒再切到找论文。从阅读页去任何页（找论文、复习、书库）都要直接从阅读页过渡到目标页，不经过书库；只有点「书库」才播返回书库动画。检查 `openSearch` / `resetReader` / `returnBook` / `showPage` 的调用顺序。
5. **返回书库后的藏书签**：程序设置焦点时不要弹出藏书签；只有键盘聚焦（`:focus-visible` 语义，或最近一次输入是键盘）和悬停时弹出。
6. **书柜感**：现在只有一块漂浮的层板。改成一个浅色木书柜：两侧 14px 侧板（`--wood-1/2` + 内侧阴影）、背板（很淡的暖白 `rgb(255 252 245 / .55)` + 轻微 `backdrop-filter: blur(4px)`，让天空透过来一点）、顶板；每层层板加厚到 16px，层板之间是背板；分组标牌贴在每层层板前缘。书立保留。保持 lumen 的轻盈，不要做成深色木。
7. **复习页**：空状态卡片左侧的白条去掉；空卡片高度按内容（不要大块空白）；「返回到论文」按来源显示（从书库/找论文进入时叫「返回」并回到原页）。

## 接口
不改数据结构与 store/sync/parse/llm/letterflight；`motion.js`、`bookshelf.js` 已有导出保持（可新增）。

## 设计规范
`design-showcase`、`design-ui`、`design-motion`、`design-copywriting`。偏离在回执写理由。

## 不要做
- 不要改 `public/core/letterflight.js`、`parse.js`、`pdf.js`、`figures.js`、`store.js`、`sync.js`、`llm.js`、`classify.js`。
- 不要读或复制 `tests/private/` 以外的用户文件。

## 验收标准
- [ ] `node --check public/app.js`；`NODE_OPTIONS="--preserve-symlinks --preserve-symlinks-main" node --test tests/` 全部通过（现有 159 + 必要新增，例如 reduce-motion 选择器、开书交棒不闪回的纯逻辑部分）。
- [ ] 回执 notes：主控 7 条 + Gemini 14 条逐条写做法（未改的写理由）。
