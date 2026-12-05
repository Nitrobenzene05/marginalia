# 派活单：0.6.7 验收修复

类型：复杂

## 背景
Gemini 验收 `reviews/2026-12-05-v67-gemini.md` 结论「小改后通过」。请逐条修：**「必须修」1–6 全部**、**「建议修」1–6 全部**、**「可以不修」1 和 4**。每条的位置、问题、改法都在验收报告里，照做；有更好的改法可以，但要在回执里写明。

## 主控补充
- 必须修 4：主控之前加的「翻书模式下三段切换钮上的 ← → 改成翻页」确实把键盘用户困住了。**删掉那段方向键劫持**（`app.js` 里 `if (flowMode === 'book' && event.key.startsWith('Arrow'))` 的整个分支），保留鼠标点击「翻书」后失焦的处理，并把焦点移到 `#flow`（必要时给它 `tabindex="-1"`），让鼠标用户点完能直接用 ← → 翻页。键盘用户用 ←/→ 切到「翻书」后按 Tab 离开再翻页即可，这符合 WAI-ARIA tablist。
- 必须修 2：翻书时点击正文文字一律交给点读查词；只有点在页边空白（`.book-viewport` 之外或不在文字字符盒上）才翻页。外侧仍要有明显可点的翻页区（可以是书页外侧的窄条 + 悬停箭头）。
- 必须修 3：除了 Gemini 的改法，再加一条：整块公式替换（2 元组）只允许落在 `eq` 块，或「像公式」的 mathHint 块（长度 ≤ 180 且 ≥ 3 个字母的英文词 < 4 个）。写测试：一段普通英文长段落即使 mathHint 为真，2 元组也被拒。
- 建议修 2：货币判定改完后，`tests/math.test.mjs` 和 `tests/texplain.test.mjs` 里加上 Gemini 列的例子（`spin-$1/2$`、`$0 < p < 1$`、`$1$-Lipschitz`、`$3$-manifold` 要渲染；`costs $5 and $10`、`$-5 and $+10` 不渲染）。`splitTex` 现在放在 `public/core/texplain.js`（主控刚移过去，`math.js` 再导出），只改那一处。
- 建议修 3：翻面落定后去掉 3D 变换，保证背面文字清晰；`rv-float` 起止帧为 0。

## 不要做
- 不要改各模块的导出接口。
- 不要把 API key 写进任何文件；不要留下 `public/_demo*`；`public/_tmp/` 是主控放的测试 PDF，不要删也不要入库。

## 验收标准
- [ ] `node --check public/app.js` 通过，`NODE_OPTIONS="--preserve-symlinks --preserve-symlinks-main" node --test tests/` 全部通过（现有 219 项不能少）。
- [ ] 真实浏览器打开 `http://127.0.0.1:5178` 控制台无报错（主控的预览服务可能已占用 5178，用 `PORT=5180 node server.mjs` 另起）。
- [ ] 回执逐条列出每个编号的处理结果。

## 相关文件
- 见验收报告各条的位置。
