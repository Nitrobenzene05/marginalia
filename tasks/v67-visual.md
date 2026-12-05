# 派活单：0.6.7 视觉层——四套主题、宇宙复习场景、瀑布流与翻书视图、高亮样式

类型：复杂

## 背景
用户要求：默认亮色之外加三种暗色主题（黑底白字；墨绿纸面黄白字；棕色纸面白字）；复习单词界面改成深色宇宙（参考 jesperlandberg.com 的原则：黑色空间、透视线框地网、漂浮曲面面板、中心铬金属彩虹环；只借原则，不借素材和布局）；阅读视图增加瀑布流和真实横向翻书。
**先读** `plans/20261205-v67-spec.md`（主控取舍），细节照 `plans/20261205-2129-gemini.md` 的要点 02、04.2（高亮配色）、05、06、08。
本单和 `tasks/v67-core.md` 并行；`app.js` 的接线由后续 T3 做，所以本单交付的是**可被调用的模块 + 样式 + index.html 骨架**。

## 要做什么
1. **主题**：新文件 `public/styles/themes.css`，`:root[data-theme="obsidian|pine|walnut"]` 覆盖 G 2.1 表里的全部变量（`lumen` 的两处微调直接改 `tokens.css`）。把 `app.css`、`scene.css`、`shelf.css`、`homeart.css`、`motion.css` 里写死的浅色 `rgb(...)`/`#fff...`（顶栏玻璃、书柜背板、藏书签、纸边、翻书扉页、对话框、首页天空碎片、星图等）抽成 G 表里的语义变量，保证三种暗色主题下没有残留白块。暗色主题下重排插图不用 `multiply`（照 G 2.3），原版 PDF 页 `filter: brightness(.9)`。
   - `index.html` `<head>` 加内联防闪脚本：读 `localStorage['marginalia.theme']`（`lumen|obsidian|pine|walnut|auto`，缺省 `lumen`；`auto` 跟随 `prefers-color-scheme`，暗色→`obsidian`），在首帧前设 `<html data-theme>`。加 `themes.css`、`cosmos.css`、`flowmodes.css`、`/vendor/katex/katex.min.css` 的 link（katex 文件由另一张单放入，链接先写上）。
   - `index.html` 加主题入口的静态骨架：顶栏「API 设置」左侧 32px 圆钮 `#btn-theme`（aria-label「切换主题」）+ 浮层 `#theme-pop`（4 张迷你纸样卡，按钮 `data-theme-value`）；设置弹窗里加「外观主题」单选组（name=`theme`，5 个值含「跟随系统」）。只写 DOM 和样式，点击逻辑由 T3 写。
   - 导出一个小模块 `public/core/theme.js`：`THEMES`（id、中文名、副说明）、`applyTheme(id)`（设 data-theme、存 localStorage、处理 auto 的媒体查询监听）、`currentTheme()`。
2. **宇宙复习场景**：`public/core/cosmos.js` + `public/styles/cosmos.css`，照 G 要点 06：
   ```
   mountCosmos(container, { reduced:boolean }) -> { pulse(kind:'flip'|'again'|'good'), step(), setPaused(bool), setReduced(bool), destroy() }
   ```
   - L0 星空 + L1 Canvas 2D 透视地网 + L2 WebGL2 彩虹铬环（失败时 CSS `conic-gradient` 静态环）；只有一个 rAF 循环；`document.hidden`、`setPaused(true)`、`destroy()` 时停帧并释放 WebGL 上下文；帧率守卫照 G 风险 4。
   - `cosmos.css` 写好复习卡在宇宙里的样式：`#review[data-world="cosmos"]` 下的主卡玻璃面、左右邻卡曲面（`.rv-peek-prev/.rv-peek-next`）、640ms 3D 翻面（类名 `.is-flipped`）、打分滑出动画类（`.rv-out-again`、`.rv-out-good`）、四角 HUD（`.rv-hud-tl/tr/bl/br`）。先读 `public/app.js` 里复习相关的 DOM（搜 `#review`、`review-stage`、`rv.`）弄清现有类名，样式要能直接套在现有结构上，需要新增的 DOM 在回执里列清楚给 T3。
   - 所有可读文字 ≥ 12px；减少动效（`[data-reduce-motion]` 或 prefers-reduced-motion）下全部降级为 150ms 淡入，场景静帧。
3. **阅读视图**：`public/core/flow-modes.js` + `public/styles/flowmodes.css`，照 G 要点 05：
   ```
   setFlowMode(flowEl, mode:'continuous'|'masonry'|'book', { anchor?:Element, onPageChange?(info) }) -> controller
   controller: { mode, next(), prev(), goTo(page), pageInfo() -> { page, pages, spread:boolean }, relayout(), destroy() }
   masonryGroups(blocks) -> [[block,...], ...]   // 纯函数：题录卡、章节段组（2~3 段或一个子节）、图、独立公式、参考文献卡
   ```
   - 瀑布流：卡片流 1/2/3 列（阅读区宽 <980 / 980–1439 / ≥1440），最短列分配 + ResizeObserver。
   - 翻书：CSS 多栏分页 + 整页 translateX；宽 ≥820 双页对开，否则单页；页眉页脚、叠页厚度边、点击两侧 12% 热区、← → PageUp PageDown；520ms 3D 折叶翻页分镜照 G 5.3（连按压缩到 180ms；减少动效改 150ms 淡入）。拖拽翻页可以不做。
   - 切换时保持 `anchor` 段落在视野内。点读查词依赖段落里的文本节点，不要把段落文字拆进别的元素。
4. **高亮样式**：在 `flowmodes.css`（或单独 `analysis.css`，记得加到 index.html）写 `::highlight(hl-metric)`、`::highlight(hl-claim)`、`::highlight(hl-s1)`…`hl-s4`（第 5 组起循环）、聚光灯降淡 `.hl-dimmed`、段落侧标 `.hl-badge`、页边「标重点」卡片 `.an-card`（同源卡片三段结构照 G 4.3）、工具条胶囊 `.an-pill` 与过滤浮层 `.an-filter`。四套主题各自的颜色写成变量（照 G 4.2 表）。

## 接口（必须严格遵守）
上面列出的导出名、函数签名、类名和 DOM id。T3 会按这些名字接线。

## 设计规范
- `design`、`design-ui`、`design-motion`、`design-showcase`（复习页属于氛围层），变量取自 `tokens.css`。
- 字体沿用 Exo 2 / Kazesawa / Source Serif 4 / 游明朝；不得使用 Jesper 站、Arcaea、MV 的任何素材、Logo、字体文件或可辨认布局。
- 偏离规范写进回执 notes。

## 不要做
- 不要改 `public/app.js`（只读它弄清类名）；不要碰另一张单的文件：`public/core/math.js`、`analysis.js`、`llm.js`、`reflow-assist.js`、`parse.js`、`pdf.js`、`bookshelf.js`、`public/vendor/`。
- 不引入 npm 依赖、不引入 three.js。

## 验收标准
- [ ] `NODE_OPTIONS="--preserve-symlinks --preserve-symlinks-main" node --test tests/` 全部通过，原有测试不减少。
- [ ] 新增 `tests/themes.test.mjs`：解析 tokens.css + themes.css，四套主题 `--text/--muted/--faint/--title` 对 `--card` 和 `--bg` ≥ 4.5:1，`--line-interactive` 对 `--card` ≥ 3:1，`--title` 对 `--wood-1` ≥ 4.5:1，高亮底晕叠加后正文 ≥ 4.5:1。
- [ ] 新增 `tests/flow-modes.test.mjs`（`masonryGroups` 等纯函数）、`tests/cosmos.test.mjs`（不依赖真实 WebGL 的部分：WebGL 不可用时 mount 不抛错、destroy 后不再请求帧，可用假的 window/canvas）。
- [ ] 可以写不入库的演示页 `public/_demo-v67.html` 自测，完成后删除。
- [ ] 回执列清：T3 需要接的调用点、需要新增或改动的 DOM、需要在 app.js 里删掉的旧样式类。

## 相关文件
- `public/styles/*.css`、`public/index.html`、`public/app.js`（只读）
