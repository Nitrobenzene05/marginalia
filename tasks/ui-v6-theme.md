# 派活单：0.5 界面第一步——墨绿主题、离线字体、唯美背景、全局动效

类型：复杂

## 背景
用户要求全面升级界面审美（名大墨绿标题、Arcaea 式唯美字体与背景、几乎所有交互先动画再反应、真正的书架）。主控与 Gemini 已定稿设计规范 **`plans/20261205-v6-spec.md`（必须通读）**。本单做 §1 配色、§2 字体、§3 背景、§4 排版（书架区除外）、§6 全局动效、复习的 umbra 转折点。书架与开书动画（§5）是下一张单，本单**不要做**，但要给它留好地基（`motion.js` 的通用函数）。

## 要做什么
1. **tokens**：按 §1 改 `public/styles/tokens.css` 颜色段并新增 `--title` `--glow` `--sky-*` `--wood-*` `--font-display` `--font-title`，以及 showcase 曲线变量（`--sc-ease-reveal: cubic-bezier(.22,1,.36,1)`、`--sc-ease-snap: cubic-bezier(.08,.99,.33,1)`、`--sc-ease-scene: cubic-bezier(.785,.135,.15,.86)`、`--ease-out-expo: cubic-bezier(.16,1,.3,1)`）。全站扫一遍 `app.css`：所有标题类（h1/h2/h3、`.m-title`、`.dlg-head h2`、`.home-head h1`、`.pane-empty h3`、`.notes-title`、复习标题等）颜色改 `var(--title)`；原来用 `--accent` 表示「墨蓝」的地方随新 accent 变墨绿即可，确认没有绿字正文。
2. **字体**：新建 `public/styles/fonts.css`（@font-face，文件已在 `public/fonts/`，unicode-range 与字重照 spec §2），`index.html` 引入并 preload 两个文件；按 §2 把各处 `font-family` 换到新变量（论文正文 `--font-serif` 用 Source Serif 4；界面 `--font-ui` Kazesawa；数字/计数/百分比/页码用 `--font-display` + tabular-nums；中文大标题 `--font-title`）。`server.mjs` 已支持 woff2。在 `README.md` 末尾加一节「字体许可」列出三款字体与 OFL。
3. **背景**：新建 `public/styles/scene.css` 与 `index.html` 里一个 `<div id="scene" aria-hidden="true">`（天空、两个星图 SVG、6 片玻璃碎片、光晕、颗粒），照 §3；`app.js` 在进入/离开阅读页、复习时切换 body 类（已有 `at-home` / `at-search`，新增 `reading`），`visibilitychange` 时暂停。
4. **排版**：照 §4 改顶栏（导航文字按钮 + 滑动游标条；「书架」按钮改名「书库」，行为暂时 = 回首页并滚到首页的书架/继续阅读区，下一张单换成真书架）、首页页头（overline、巨字「书库」、`in the margins`、统计行 `[n] 册 · [n] 词收藏 · [n] 词待复习`）、账号卡改为页头右上胶囊 + 弹层、「为你推荐」改原型 C 编号列表、找论文页头与「纸条」搜索框与编号结果列表、阅读页标题与目录激活竖条、弹窗样式。首页「继续阅读」列表暂时保留（下一张单换成案头 + 书架），但套上新样式。
5. **`public/core/motion.js`（新文件，纯 ES module，可在 Node 里 import 测试纯函数部分）**，至少导出：
   - `reduced()`：`prefers-reduced-motion` 或 `<html data-reduce-motion>` 时为真。
   - `animate(el, keyframes, opts)` → Promise（包 WAAPI；reduced 时把时长压到 ≤ 180ms 并去掉位移/模糊，只留 opacity；元素不支持时立即 resolve）。同一元素新动画开始时取消旧的（可打断）。
   - `openDialog(dlg, { from })` / `closeDialog(dlg)`：带进出动画的 `showModal` / `close`；`from` 是触发元素，用于 transform-origin。拦截 `cancel` 事件让 Esc 也走退场。把 `app.js` 里所有 `showModal()` / `.close()`（包括 `showDialog`、`data-close` 按钮、确认框 `confirmDlg`、导入/设置/进度/Google 向导）统一改走这两个函数；`dialog.close()` 后依赖 `close` 事件的现有逻辑要保持正确。
   - `swapPanels(fromEl, toEl, { kind })`：标签/视图/页面切换的交叉过渡（`kind: 'tab' | 'view' | 'page'`，参数照 §6 表）。
   - `staggerIn(elements, { step = 28, max = 8 })`：列表入场。
   - `slideIndicator(container, activeEl)`：游标条/分段滑块 FLIP。
   - `splitChars(el)`：大标题逐字包 span（保留可访问名称：外层 `aria-label`，内层 `aria-hidden`）。
   - `ripple(button, event)`。
   - 纯函数 `dialogOrigin(triggerRect, dialogRect)` → `'x% y%'`、`staggerDelays(n, step, max)` → 数组，供测试。
6. **全局动效接线**：照 §6 表逐项接到 `app.js`：按钮（CSS :hover/:active + 主按钮涟漪）、分段控制器、页边标签、顶栏导航、弹窗、抽屉、气泡（`folderPopover`、实体联想）的进出、toast、页面切换（书库 ↔ 找论文 ↔ 阅读，用 `swapPanels(...,'page')` + 大标题 `splitChars`）、重排 ↔ PDF、列表入场（继续阅读、推荐、检索结果、收藏词、评注条目）、段落翻译展开收起、收藏印章加强、复习（进入 umbra、真 3D 翻卡、打分飞出、新卡浮起）、拖放提示、冷启动序列。**必须即时**的清单照 §6，不要给它们加前置动画。
7. **复习 umbra**：`#review` 进入时 `data-world="umbra"`，颜色照 §1，星图换冷青。
8. **减少动效设置**：「API 设置」表单加勾选「减少界面动效」+ 说明文案（§7），存 `localStorage marginalia.reduceMotion`，启动和保存时设置 `<html data-reduce-motion>`；CSS 里 `[data-reduce-motion]` 与 `@media (prefers-reduced-motion: reduce)` 同样处理（背景静止、动画 ≤ 180ms 淡入）。

## 接口（必须严格遵守）
```
public/core/motion.js 导出：reduced, animate, openDialog, closeDialog, swapPanels, staggerIn, slideIndicator, splitChars, ripple, dialogOrigin, staggerDelays
localStorage: marginalia.reduceMotion（'1' 开）；<html data-reduce-motion> 
body 类：at-home、at-search（已有）、reading（新）；#review[data-world="umbra"]
不改数据结构、store/sync/parse/llm/letterflight 的任何接口。
```

## 设计规范
- `design-showcase`（氛围层：曲线、背景、两档字号、lumen/umbra）、`design-ui`、`design-typography`、`design-motion`（工作层时长、焦点环、对比度 ≥ 4.5:1、24px 点击区）、`design-copywriting`。规范路径见 orch 附的 skills 索引；design-showcase 在 `C:/Users/zhang/.claude/skills/design-showcase/`。
- 新样式分文件：`fonts.css`、`scene.css`，其余改动写在 `app.css`（可以重写旧段落，删掉不再用的牛皮纸样式）和 `motion.css`。偏离 spec 的地方在回执 notes 写理由。

## 不要做
- 不要做书架整页、书脊、开书动画（下一张单）；不要删 `#dlg-shelf`（下一张单删）。
- 不要改 `public/core/letterflight.js`、`parse.js`、`pdf.js`、`figures.js`、`store.js`、`sync.js`、`llm.js`；不要改 `measureGlyphs / flyWord / launch`。
- 不要引入任何 npm 运行时依赖或 CDN；不要上 Lenis/GSAP。
- 不要读或复制 `tests/private/` 以外的用户文件。

## 验收标准
- [ ] `node --check public/app.js`；`node --check public/core/motion.js`
- [ ] `NODE_OPTIONS="--preserve-symlinks --preserve-symlinks-main" node --test tests/` 全部通过（现有 148 项 + 新增 `tests/motion.test.mjs`：`dialogOrigin`、`staggerDelays`、`reduced()` 在无 window 环境下返回 true 或不抛错）。
- [ ] 回执 notes：改了哪些文件/函数；§6 表每一项的落实位置；哪些地方保持即时；偏离与理由。
