# 验收：Marginalia 第三轮（找论文、文件夹、为你推荐、Google 登录、飘字查词、重排正文图片）

只读，不要改任何文件。对照你的设计稿 `plans/20261205-v3-design-gemini.md`、设计 skills 的验收清单（design 入口里的 review-checklist），检查实现：

- `public/index.html`：顶栏「找论文」、`#search`、首页 `.home-col` / `#home-recs`、导入弹窗 `#import-folders`、设置里的「研究兴趣」「OpenAlex 检索」分组、`#dlg-gsetup` 向导。
- `public/app.js`：搜索 `openSearch / paintSearch / runSearch / workCard / workActions / addWorkToShelf`；文件夹 `folderList / folderPopover / paintShelf / shelfItem / renderImportFolders`；推荐 `shelfProfile / loadRecs / renderRecs / recReason / renderInterestsField`；Google `googleButton / openGoogleSetup / bindGoogleSetup / renderAccount`；飘字 `drawInk / flyWord / launch / typeReveal / renderCard`；图片 `figureBlock / hydrateFigures / pumpFigures / upgradeParse`。
- `public/styles/app.css`（文件末尾新增各段）与 `public/styles/motion.css`（v0.2 lookup 一段）。

已知有意的偏离（不用再提，除非你认为确实有问题）：
1. 向导没有做第 1 步的「项目 ID」可选粘贴框；第 4 步改为「拖入下载的 JSON 文件」+ 手动粘贴两栏（JSON 粘进 ID 栏也能自动识别）。
2. 账号卡未配置时的标题用了「当前为访客模式」，并在按钮下加了一行「第一次使用需要约 5 分钟的一次性设置，之后一键登录。」
3. Google 按钮用了 20px 全圆角（Google 新版 pill 样式），不是 4px。
4. 逐字显现用定时器而不是每字 90ms 透明度过渡（每 16ms 一步、每段 ≤650ms、全卡 ≤1.8s、段间停 130ms）；点击词卡或按 Space / Enter 跳过。
5. 回看收藏词时不播飘字与逐字（照你的建议）。
6. 推荐每批 4 篇，理由行三种文案按你的稿子；「换一批」在当天 12 篇里轮换，看完再向服务端要新的一批。

请输出一份 markdown：按严重程度列出问题（每条写：位置、问题、建议的改法或可直接替换的文案），最后给结论「通过 / 小改后通过 / 需要返工」。只列真正影响使用、可读性、可达性或与规范明显冲突的问题，不要罗列已经符合的项。
