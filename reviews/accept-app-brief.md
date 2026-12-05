# 验收说明：Marginalia 桌面 app + Google 账号（交互和文案）

请你作为副指挥做验收，侧重交互流程和中文文案。只读，不要改任何文件。

## 要看的文件
- `public/index.html`（首页 #empty、顶栏同步标记 #btn-sync、导入弹窗三个页签、API 设置里的 Google 分组）
- `public/app.js` 末尾的「desk (home)」「Google account」「cloud sync」「Google Drive import」几节，以及 openPaper / trackProgress / fetchMissingPdf
- `public/styles/app.css` 末尾「desk (home)」一节
- `electron/main.mjs`（窗口、菜单文案、外链处理）
- `google.mjs` 的 callbackPage（登录回调页）
- 对照你的文案方案 `plans/20261205-app-copy-gemini.md`，以及设计验收清单（skills 索引里 design/review-checklist.md 的 C、D、G 三节）。

## 已知的有意偏离
- app 打开时停在书桌（首页），不再自动打开上一篇论文；上一篇在「继续阅读」第一张卡。
- 「已读 %」取阅读位置的最大值；重新打开论文时回到上次的滚动位置（位置只存在本机）。
- 登录过期后仍显示该账号的书架（标记「登录过期」），而不是切回访客书架；账号卡多了「切换为访客」。
- 导入弹窗的「开始导入」只在「arXiv / 链接」页签显示。

## 输出
一份 markdown：逐条列出问题（✗）和建议改法，按严重程度排序；每条写清文件和位置。最后给一个结论：通过 / 小改后通过 / 需要返工。
