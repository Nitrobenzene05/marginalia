# 验收：Marginalia 第五轮（重排正文缩放、点读查词、检索结果试读、排版共性修复）

只读，不要改任何文件。对照设计 skills 验收清单（design 入口的 review-checklist），检查：

1. 重排正文缩放：`public/app.js` 中 `createZoomBar / updateZoomBar / stepReadingZoom / setReadingZoom / flowReadingAnchor / onReadingZoomShortcut`，`public/styles/app.css` 末尾 `/* v0.4 */`。
2. 点读查词：`public/app.js` 中 `onReaderMouseDown / onReaderMouseUp / clickedWordRange / lookupRange / savedEntryAt`，`public/core/word-boundary.js`；设置里的「点击单词即查词（点读）」勾选。单击判定延时已由主控改为 260ms（双击会走原生选词，选中同一个词时不会重复查）。
3. 检索结果试读：`workCard / workActions / renderTrialBanner / pruneTrials / promoteTrialPaper`（app.js、`public/core/store.js`），试读横幅文案「试读中 · 尚未加入书架」「加入书架」「返回检索结果」「回到书桌」。
4. 排版共性修复：`public/core/parse.js`、`public/core/pdf.js`、`public/core/figures.js` 的规则（栏内子块与中缝、符号字体映射、页脚单位块、结构式标签、参考文献标题变体）。看规则的通用性与误伤风险，不需要读私人 PDF。

输出 markdown：按严重程度列问题（位置、问题、建议改法或可替换文案），最后给结论「通过 / 小改后通过 / 需要返工」。只列真正影响使用、可读性、可达性、数据安全或与规范明显冲突的问题。
