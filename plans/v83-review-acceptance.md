# 验收说明：0.8.3（银杏主题 · 去掉瀑布流 · 更新说明）

规范：`plans/20261208-v83-spec.md`；设计来源：`plans/20261208-1110-gemini.md`。
请对照 design skills 的验收清单，只读不改，给出「通过 / 必须改 / 建议」三类意见，每条写清位置。

看这些：
1. 截图 `logs/v83-ginkgo-home.png`、`-reduced.png`、`-mobile.png`、`-reader.png`、`-theme-pop.png`、`-settings.png`、`-theme-pop-ja.png`、`logs/v83-flowmodes.png`：
   - 美感：金叶 + 蓝字是否唯美、克制。
   - 可读性：叶子是否挡住内容。
   - 叶形：是否自然，是否像任何大学徽章（两片对称交叠）。
   - 375px 下是否拥挤。
2. 代码：`public/styles/ginkgo.css`、`public/core/ginkgo.js`、`public/styles/themes.css` 的 ginkgo 块、`public/index.html` 的改动。看动效只动 transform/opacity、减弱动态降级、暂停机制。
3. 文案：`public/i18n/ja.js` 新增条目，以及 `release-notes/v0.8.3.md` 中日两节（是否通顺、准确、没有夸大）。
4. `public/core/updater-ui.js` 升级后对话框：`from` 为空时的显示，以及「在 GitHub 上查看本次变化」。
