# 派活单：复习空间重做——暗场顶光白色立方体 + 发光悬浮单词 + 发光评分选项

类型：复杂

## 背景
用户要复习界面更美：暗色背景里一束光把一个漂浮的立方体照成白色，复习的单词发白光悬浮在空间里，下面「忘了 / 模糊 / 记得 / 很熟」几个选项也发光悬浮，选中时有唯美的动效。视觉规范已由 Gemini 写好并经主控审定：**`plans/20261206-v72-gemini.md` 是本单的设计规范，照它做**（数值、颜色、时序、降级都在里面）。

## 要做什么
1. **`public/core/cosmos.js`**：把现在的复习 WebGL2 场景改成规范 §2 的「顶光光室」：暗空大气 + 体积光锥 + 地面光斑（全屏三角形）、程序化微倒角立方体（§2.2 几何、§2.3 材质：亮面暖白、暗面冷靛、底边冷蓝反光、轮廓光、色调映射）、3 道同心光环、微尘与评分粒子（总点数 ≤ 48）。转速、漂浮、指针视差照 §2.5。
2. **单词与原句**（§3）：单词无卡片框悬浮、白光 4 层 `text-shadow`，呼吸只动合成层（伪元素/独立元素的 opacity + transform）。原句遮罩改「暗雾光隙」，遮罩词可点击显隐（保留原有显示/遮住按钮）。
3. **揭示**（§5）：废除 `.review-rotator` 的 rotateY 翻牌和左右 `.rv-peek-*` 侧卡；Space 后单词上移缩小、光丝展开、释义暗雾浮栏垂落、4 个评分项错落亮起。动画进行中按 1–4 立即结束动画并评分。
4. **评分选项**（§4）：4 个「微光晶环」节点，色相 + 明度 + 几何核 + 文字四重区分；hover/焦点/锁定态；按下时 4 种不同动效（碎散沉落 / 横雾轻散 / 沿弧升光 / 归入白光），粒子从被按节点的屏幕坐标发出；评分后切下一个词按 §4.5 重叠衔接，光室常驻不闪断。
5. **减弱动效与暂停**（§6）：系统或应用内「减少界面动效」时只画一帧静帧，翻面/评分用 150ms 淡入淡出；`blur` 只停 rAF 保留最后一帧；`document.hidden` 超 15s 或关闭复习才释放 WebGL 上下文。
6. **降级**（§7）：Tier 2/1/0 三档；不支持 WebGL2 或上下文丢失无法恢复时显示 SVG + CSS 静帧（三面立方体 + 光锥 + 环），功能全部可用。DPR 封顶 1.5，`alpha:false`。
7. 右下提示改为「Space 揭示 · 1–4 评分 · Esc 返回」，新增两条遮罩词 aria-label（§8.2），左上英文标可改 `LIGHT CHAMBER`。

## 接口（必须严格遵守）
```
mountCosmos(container, { reduced }) → controller   // 签名不变
controller.setPaused(bool) / setReduced(bool) / destroy()    // 保留
controller.setRevealed(bool)                       // 新增：uReveal 0↔1，380ms；reduced 时直跳并重绘一帧
controller.hoverGrade(g)                           // 新增：g = 0..3 混入该等级色，-1 恢复
controller.pulse(kind, originPx?)                  // kind: 'reveal' | 'grade-0'..'grade-3'；originPx = { x, y } 屏幕坐标
```
app.js 里现有 `rv.cosmos?.pulse('flip')`、`rv.cosmos?.pulse(result)` 的调用点改成新 kind。现有的 SRS 逻辑、`rv` 状态字段、键盘 1–4 / Space / Esc、`reviewBack(w)` 的多语言释义（`ensureReviewTranslation`）行为都不能变。

## 设计规范
- 设计规范：`plans/20261206-v72-gemini.md`（主），skill：`design-showcase`（原型 B 暗场画廊）、`design-film` §6、`design-motion`、`design-ui`。
- 规范里已声明的三处偏离（单词 text-shadow、氛围动效 340–460ms、去掉卡片框）是认可的；其他偏离写进回执 notes。
- 只借参考视频的光比和构图原则，不用任何素材。

## 不要做
- **只改这些文件**：`public/core/cosmos.js`、`public/styles/cosmos.css`、`public/app.js` 里复习相关函数（`setReviewOpen`、`showReviewCard`、`renderReview`、`reviewFace`、`reviewBack`、`flipReview`、`grade`、`reviewKey` 及它们专用的小工具函数）、`public/index.html` 的 `#review` 区块、`public/i18n/ja.js`、`tests/cosmos.test.mjs`。
- 另一张单（PDF 解析链）同时在改 `server.mjs`、`scholar.mjs`、app.js 的 `addWorkToShelf`/URL 导入/设置里 OpenAlex 那几行、index.html 的 OpenAlex fieldset；主控刚改完 API 设置（`llm.js`、`openSettings`、`formSettings`、`renderProviderInfo`、`applyProvider`、`fetchModelList`）。**这些都不要碰。**
- `ja.js` 新增条目请插在现有复习相关条目（如「解説を表示」附近）旁边，不要追加到文件末尾（末尾另一张单也在加，避免冲突）。
- 不加新依赖、不引入图片/字体文件、不写任何 API key。

## 验收标准
- [ ] 测试命令：`NODE_OPTIONS="--preserve-symlinks --preserve-symlinks-main" node --test tests/`，除 PDF 解析链那张单正在改的 server/pdf 测试外全部通过；`tests/cosmos.test.mjs` 补上新方法（setRevealed / hoverGrade / pulse 的 kind 校验、reduced 静帧不起 rAF）的测试。
- [ ] `tests/i18n.test.mjs` 通过（新字符串都有日文）。
- [ ] 1920×1080 和 1280×800 下正面态、揭示态无重叠、评分栏不被遮；回执里写清你实际怎么验证的（截图路径或说明）。
- [ ] 回执 notes 列出：改了哪些函数、删了哪些旧类名、降级三档的触发条件实现位置。

## 相关文件
- `plans/20261206-v72-gemini.md`（规范全文）
- `public/core/cosmos.js`（现有 WebGL2 场景，411 行）、`public/styles/cosmos.css`
- `public/app.js` 约 5820–6060 行（复习）
- `public/index.html` 369 行起 `#review`
