# 验收：LLM 辅助重排 + 首页装饰

审查两张单：`tasks/reflow-llm.md`（回执 `receipts/reflow-llm.json`）与 `tasks/home-art.md`（回执 `receipts/home-art.json`）。主控已做的改动：把 `mountHomeArt` 接进 `public/app.js`（boot、refreshShelfCount、showPage、setReviewOpen、returnBook、visibilitychange 的 `syncHomeArt`）；修了 `#reflow-assist` 的 `hidden` 未定义运行时错误和状态条多出「null」文字；打开已有论文时若未校对就后台校对一次（`finishOpeningPaper`）；把飘字透明度提到 .16–.30、字号 15–26px，题签带加宽到 150px。主控已在浏览器用模拟接口测通「正在校对排版… → 已校对排版 · 撤销」。

重点看：
1. `public/core/reflow-assist.js`：骨架是否真省 token 又给足判断信息；`buildPrompt` 提示词是否清楚（能让 deepseek-flash 这类便宜模型稳定输出合法 JSON、只下指令不写正文）；`applyOps` 的健壮性（链式 merge、move 成环、drop 标题、同一块多条指令、表格碎片归并）；会不会丢正文。请直接给出提示词的改进版本（如有）。
2. `public/app.js` 里 `assistReflow` 的并发与缓存：切换论文/账号、重解析与校对同时进行、撤销后再同步、`paper.assist` 与同步/冲突合并；查词定位用的是否为显示版。
3. 首页装饰：可读性（飘字会不会干扰「为你推荐」和书架文字）、性能（暂停是否覆盖所有离开首页的路径）、窄屏、减弱动效；视觉上题签带是否唯美而不杂乱。
4. 文案。

输出：结论（通过 / 小改后通过 / 不通过），按严重程度列问题，每条写位置、现象、建议改法。
