# 派活单：银杏主题（ginkgo）

类型：复杂
档位：重 —— 视觉要一次做对：完整调色、三种手绘 SVG 叶、分层飘落动效和降级，横跨 CSS / HTML / JS 多个文件。

## 背景
新增第五套主题「银杏」：暖白纸面、蓝色文字、金色银杏叶。规范：`plans/20261208-v83-spec.md` §2（取舍表 + 落地约束），视觉细节和全部色值：`plans/20261208-1110-gemini.md` 要点 1–7（色值表在要点 2，原样使用）。

做之前先读 design skills 的 `design` 入口，以及 `design-ui`、`design-motion`。

## 要做的
- `public/styles/themes.css`：`:root[data-theme="ginkgo"]` 完整变量块（Gemini 要点 2 的表，包括 `--ginkgo-*`）；样张颜色和 `.theme-paper::after` 迷你金叶；第 5 张样张跨两列（6A）；dialog 金色顶线。
- `public/core/theme.js`：`THEMES` 加 ginkgo，每项带 `dark`；`setTheme` 的 `dark` 取自 `THEMES`。
- `public/index.html`：防闪烁白名单、`#theme-pop` 样张、`#dlg-settings` 单选、`ginkgo.css` 引入、叶子 `<symbol>` 和容器。
- 新文件 `public/styles/ginkgo.css`（必要时 `public/core/ginkgo.js`，在 `app.js` 里只加一行导入）：书库首页飘落叶 + 书架檐角静叶 + 阅读页 ≥1280px 桌面余白静叶；隐藏 `.scene-shards` 和 `.star-chart`；暂停和减弱动态降级。
- `public/i18n/ja.js`：`"银杏": "銀杏"`、`"暖白纸面、蓝字金叶": "和紙に藍文字、金葉"`。

## 叶子的质量要求
- 三种单片叶，形状都要自然、不对称：扇形叶片，上缘有缺刻或浅凹，叶脉从基部放射并呈二叉分枝，叶柄细长微弯，用多段金色渐变。照 Gemini 要点 5 画。
- **禁止**两片叶对称交叠的徽章形，不写任何大学名称。
- 在 1440px 下截图看效果：要像秋天阳光下的落叶，不像剪贴画。不满意就调路径再截。

## 不要做
- 不碰 `electron/`、`public/core/updater-ui.js`、`public/core/flow-modes.js`、`public/styles/flowmodes.css`、`package.json`、`.github/`（别的单在改，或已经改完）。
- 不改其他四套主题的任何值。
- 不新增字体文件，不加外部图片请求。

## 验收标准
- [ ] `tests/themes.test.mjs` 全部通过；`npm test` 除 `updater.test.mjs`（别的单负责）外全部通过（本机 Node 的 navigator 是日文时，设 `NODE_OPTIONS=--no-experimental-global-navigator`）。
- [ ] 截图放在 `logs/v83-ginkgo-*.png`，共 7 张：
  - 1440px 书库首页，正常动效一张，开启「减少动画」后一张；
  - 375px 书库首页；
  - 1440px 重排阅读页；
  - 主题弹出层；
  - 设置里的主题选项；
  - 日文界面的主题弹出层。
- [ ] 回执说明：减少动画用的是哪个判断；阅读和失焦时怎样暂停；叶子 SVG 一共多少字节。
