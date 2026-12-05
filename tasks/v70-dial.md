# 派活单：语言切换遮罩（光棱柱转盘）

类型：复杂

## 背景
0.7.0 加日文界面。顶栏语言按钮点开后，四周变暗，中央是大号发光白字「简体中文」，用户左右拖动，字像刻在透明光棱柱上一样转成「日本語」，过半松手就切换。完整设计见 `plans/20261206-0052-gemini.md` 要点 01–03，主控取舍见 `plans/20261206-v70-spec.md`（切换后由调用方刷新页面，本模块只负责遮罩与选择）。

## 要做什么
- `public/core/lang-dial.js`：遮罩控制器（现在是主控放的临时桩，整个文件替换掉；`public/styles/lang-dial.css` 现在是空文件，直接写入）。app.js 已经按下面的接口接好线：点 `#btn-lang` 调 `openLangDial`，确认后刷新；刷新后启动时调 `showLangVeil` 再 `dismiss()`。
- 新建 `public/styles/lang-dial.css`：遮罩样式。
- 新建 `tests/lang-dial.test.mjs`：纯函数与状态机测试（node:test，不需要浏览器；DOM 部分可以不测或用极简假对象）。

## 接口（必须严格遵守）
```js
// 语言项：来自 public/core/i18n.js 的 LANGS，形如
// { code: 'zh-CN', label: '简体中文', sub: 'SIMPLIFIED CHINESE', short: '中', hint: '左右拖动切换 · …', name: '切换语言' }

/** 槽位：n=2 → 4 槽 90°，交替 [0,1,0,1]；n=3 → 6 槽 60°，[0,1,2,0,1,2]；n≥4 → n 槽 360/n。 */
export function dialSlots(n) // → { step: number /*度*/, slots: number[] /*语言下标*/ }

/** 松手判定。progress = 偏移角 / step（带符号），velocity = px/ms（带符号，与拖动同向为正）。 */
export function decideSnap({ progress, velocity }) // → -1 | 0 | 1  （吸附到左邻 / 弹回 / 右邻）
// 规则：|progress| >= 0.5 → sign(progress)；|progress| >= 0.22 且 velocity 与 progress 同号且 |velocity| >= 0.45 → sign(progress)；否则 0。

/**
 * 打开遮罩。返回 Promise：用户确认了另一种语言 → resolve(code)；取消或确认的仍是当前语言 → resolve(null)。
 * 确认后遮罩不退出、保持全暗并在中央显示目标语言（调用方随后刷新页面）；取消时遮罩按退场动画移除并把焦点还给 trigger。
 */
export function openLangDial({ langs, current, trigger, reduceMotion = false }) // → Promise<string|null>

/**
 * 刷新后的衔接：在 index.html 加载早期调用，立即画出一个已在 `code` 那面正中的遮罩（无入场动画），
 * 返回 { dismiss() }：调用 dismiss() 时按「确认退场」动画淡出并移除。
 */
export function showLangVeil({ langs, code, reduceMotion = false }) // → { dismiss(): Promise<void> }
```

## 设计规范
- 读 `{builtin_skills}` 索引里的 `design` 入口，用 `design-showcase`（氛围层「放」）、`design-motion`、`design-ui`（键盘与焦点）。
- 照 G 要点 01–03：纵轴光棱柱 `rotateY(θ) translateZ(R)`，`R = clamp(240px, 32vw, 420px)`；`STEP_PX = clamp(180, innerWidth*0.22, 280)`；四层 text-shadow + `.lang-bloom` 光斑；离焦 blur/色差由 `--focus` 驱动；过半时中央菱形准星闪一次；overline `LANGUAGE · 01 / 02`；每面副注 `sub`；底部提示用正前面语言的 `hint`。
- 时序照 G 的表：入场 320ms `cubic-bezier(0.22,1,0.36,1)`，吸附 220–340ms，确认后停顿 240ms（此时 resolve），取消退场 200ms。
- 只动 transform / opacity / filter；拖动用一个 rAF 循环写 CSS 变量。
- Pointer Events + setPointerCapture + `touch-action:none`；点邻面字 = 转过去并确认；滚轮步进（280ms 防抖）。
- 键盘：`role="dialog" aria-modal="true"`，焦点锁在遮罩内；←/→（↑/↓）转动预览，Enter/Space 确认，Esc 取消；`aria-live="polite"` 播报当前面的 `label`。
- `reduceMotion` 为真或 `prefers-reduced-motion: reduce`：没有 3D 旋转、离焦与色差；150ms 淡入；所有语言横排静态发光，方向键/点击/Enter 即时完成。
- 遮罩上的字一律用传入的 `langs` 字段，不要写死中文或日文。
- 颜色固定为暗场 + 白色发光字，不随四套主题变化（`lumen/obsidian/pine/walnut` 下都要清楚）。z-index 高于应用里所有弹窗。

## 不要做
- 不要改 `public/app.js`、`public/index.html`、`public/core/i18n.js` 和任何现有 CSS；接线由主控做。
- 不要引入新依赖或字体文件（可用已有的 `--font-title`、`--font-display` 变量）。

## 验收标准
- [ ] `NODE_OPTIONS="--preserve-symlinks --preserve-symlinks-main" node --test tests/lang-dial.test.mjs` 全部通过，覆盖：`dialSlots(2|3|4|5)`；`decideSnap` 的 0.49 低速 → 0、0.51 → 1、-0.55 → -1、0.28 + 速度 0.6 → 1、0.28 + 速度 -0.6 → 0。
- [ ] `node --check public/core/lang-dial.js`
- [ ] 回执 notes 写明：偏离规范之处与理由；拖动时每帧做了哪些写入。

## 相关文件
- `plans/20261206-0052-gemini.md`（要点 01–03）
- `public/core/i18n.js`（LANGS 形状）
- `public/styles/tokens.css`、`public/styles/cosmos.css`（变量与暗场参考，只读）
