# 验收：Marginalia 第四轮（字母飘散动效、PDF 缩放、API Key 随账号同步、Google 403 引导）

只读，不要改任何文件。对照你的动效方案 `plans/20261205-v4-flight-gemini.md` 与设计 skills 的验收清单（design 入口的 review-checklist），检查：

1. `public/core/letterflight.js`（新）：时间轴、弧线、姿态、残影物理、颜色、护底描边、原文柔纱、打断与后台保底。已知有意偏离：残影寿命加长到 620–920ms（墨屑 760–1100ms）、重力 240，因为用户明确要「慢慢下坠」并嫌上一版不够炫；交接后残影继续飘落，不阻塞阅读。
2. `public/app.js` 中 `measureGlyphs / flyWord / launch / cancelFlight`：逐字测量起点和词头终点、字母配对、交接。
3. PDF 缩放（Codex 实现）：`public/app.js` 中 `createPdfZoomBar / setPdfZoom / onPdfZoomShortcut / layoutPdfView` 与 `public/styles/app.css` 末尾 `/* pdf zoom */`。
4. 设置里新增勾选「随 Google 账号同步 API Key」（`public/index.html` 设置表单）与 `accountSettings / applyAccountSettings`（app.js）、`public/core/sync.js` 的 settings 记录。
5. Google 向导第 3 步（`public/index.html` 的 `.gstep[data-step="3"]`）和访客账号卡里的「登录时看到『禁止访问…』？」折叠帮助（app.js `renderAccount`）。用户实际遇到了「禁止访问：Marginalia 尚未完成 Google 验证流程，错误 403 access_denied」。
6. 重排正文 `public/styles/app.css` 末尾 `/* v0.3 */`：正文两端对齐 + 英文断字（`#flow` 设了 `lang="en"`）。

输出 markdown：按严重程度列问题（位置、问题、建议改法或可替换文案），最后给结论「通过 / 小改后通过 / 需要返工」。只列真正影响使用、可读性、可达性或与规范明显冲突的问题。
