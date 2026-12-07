# 验收：Mac 版的交互和文案（Gemini）

规范：`plans/20261207-v80-spec.md`；你的原方案：`plans/20261207-2122-gemini.md`。
请对照你的方案和规范，只读代码，验收下面几项，每项给「通过 / 有问题（引用文件和行号）」：

1. `electron/menu.mjs`：Mac 六栏菜单的中日文案是否符合 macOS 系统用语；Windows 三栏是否与 0.7.2 一致。
2. `public/styles/app.css`、`public/styles/cosmos.css`：红绿灯让位、拖动区、no-drag、复习 HUD 下移是否和方案几何一致；有没有可能挡住按钮。
3. `README.md`、`README.ja.md` 的 macOS 安装一节：步骤是否适用于 macOS 15；中日文是否通顺；有没有不准确的说法。
4. `build/dmg-bg@2x.png`、`build/icon-mac.png`：看图，评价是否符合你方案 §6 和 §4.2。
5. 截图 `logs/mac-page-topbar.png`、`logs/mac-page-review-hud.png`。

只写结论和具体问题，不要改任何文件。
