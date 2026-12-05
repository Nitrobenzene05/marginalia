# 派活单：书库首页装饰——左侧竖排大字与文字花纹、论文标题飘字背景

类型：复杂

## 背景
用户觉得首页（书库）还是太空：「把软件名做得大一点，搞一些唯美的文字花纹纵向排在左边界面；主页做一个半透明的飘字背景，背景里找书架里保存的论文的标题从上往下或从下往上纵向漂浮」。现有主题见 `plans/20261205-v6-spec.md`（lumen 天空、名大墨绿 #2E654B、字体 Exo 2 / Kazesawa / Source Serif 4 / 游明朝）。

## 设计（主控定稿）
1. **左侧竖排题签带**（`.home-margin-band`，固定在首页左边，宽约 120px，只在书库页显示；找论文、阅读、复习页隐藏）：
   - 主体：软件名 `MARGINALIA` 竖排（`writing-mode: vertical-rl`，字头朝右，自上而下读），Exo 2 200–300，字号 `clamp(64px, 11vh, 128px)`，字距 .28em，墨绿，带极淡的高光金描边光晕（`text-shadow` 很轻）。旁边一列游明朝竖排「页 边」（`text-orientation: upright`，36px，墨绿 .7）。
   - 花纹：与大字平行的两列装饰：
     a) 一列「自造文字」：12–16 个用 SVG 画的几何符号（细线：圆、弧、短竖、菱形、三角、交叉的组合，每个 14×14，1px 墨绿描边 .45），排成竖列，像不可读的铭文（不要用任何现成游戏字体或符号表）；
     b) 一列小号大写铭文：`LIBRARY · IN THE MARGINS · READ · ANNOTATE · REMEMBER · MMXXVI ·`（Kazesawa 10px，字距 .4em，墨绿 .55，竖排），以及一根贯通的 1px 细竖线，线上每隔 48px 一个刻度，刻度旁是罗马数字 I–XII（Exo 2 9px）。
   - 动效：首页进入时大字逐字淡入上移（错 40ms，总 ≤ 900ms），装饰列的 stroke-dashoffset 描画（≤ 1.2s）；之后静止，只有铭文列极慢地向上滚动循环（120s 一圈，`translateY`）。
   - 首页主内容整体右移让出题签带（窄屏 < 900px 时题签带收成 56px 只留竖排小号软件名，< 640px 隐藏）。
2. **标题飘字背景**（`.home-drift`，在天空 `#scene` 之上、首页内容之下，`pointer-events: none`）：
   - 取书架里论文的标题（去掉副标题，最长 80 字符），排成 8–14 根竖列（列数按宽度：每 110–160px 一列，避开左侧题签带），竖排 `writing-mode: vertical-rl`，Source Serif 4 斜体，字号随机在 13–22px 之间（按标题哈希确定，不要每次刷新都变），颜色在墨绿与薰衣草墨 `#5B4F8F` 之间，透明度 .06–.14；列与列之间漂移方向交替（上→下或下→上），速度 45–110s 走完一屏，开始时间随机分布，标题用完循环；上下用 `mask-image` 渐隐。
   - 书架为空时，用一组固定的通用词（Abstract · Introduction · Methods · Results · Discussion · Conclusion · References · Supplementary · Figure 1 · Table 2 …）。
   - 性能：每列一个元素，只动 `transform`；同时最多 14 列、每列最多 3 个标题节点；书库页不可见（切到其他页、`document.hidden`）时 `animation-play-state: paused`；`prefers-reduced-motion` 或 `<html data-reduce-motion>` 时不漂移、只静止显示（透明度再降一半）。
   - 不影响可读性：主内容区（页头文字、书架、推荐）下方的飘字透明度自动再降一半（可以用一层径向渐变遮罩，或按列与内容的重叠计算）。
3. **实现方式（为了和另一张并行的单不冲突）**：
   - 新文件 `public/core/homeart.js`：导出
     - `mountHomeArt(homeRoot, { titles })`：在 `homeRoot`（即 `#empty`）里插入题签带和飘字层（自己创建 DOM，自己插入 `<link rel="stylesheet" href="/styles/homeart.css">` 如果还没有），返回 `{ update(titles), setActive(bool), destroy() }`；
     - 纯函数 `driftColumns(titles, width, { seed })` → 每列 `{ x, dir, duration, delay, items:[{text, size, color, opacity}] }`（确定性，Node 可测）；`cleanTitle(t)`；`glyphPaths(seed)` → 自造文字的 SVG path 列表（确定性）。
   - 新文件 `public/styles/homeart.css`（颜色/字体取 tokens.css 变量）。
   - **不要改** `public/app.js`、`public/index.html` 和其它已有样式文件：主控会在你完成后加一行调用（`mountHomeArt($('#empty'), { titles })`，书架变化时 `update`，切页时 `setActive`）。你在回执里写清楚需要主控接的调用点和主内容需要右移的 CSS（如果需要主控改 app.css，写出具体规则）。为了能自测，可以写一个 `tests/homeart.test.mjs` 测纯函数，以及一个不入库的临时演示页（放在 `public/_demo-homeart.html`，完成后删除）。

## 接口（必须严格遵守）
```
public/core/homeart.js 导出：mountHomeArt, driftColumns, cleanTitle, glyphPaths
mountHomeArt(homeRoot, { titles }) → { update(titles), setActive(active), destroy() }
```

## 设计规范
- `design-showcase`（氛围层、自造文字 §4.6、lumen、减弱动效）、`design-ui`（对比度：装饰不承载信息，主内容文字对比度不受影响）、`design-motion`。偏离写理由。

## 不要做
- 不要改 `public/app.js`、`public/index.html`、`public/styles/app.css|tokens.css|motion.css|scene.css|shelf.css|fonts.css`、`public/core/` 下除 homeart.js 以外的文件（另一张单在改）。
- 不要用 Arcaea 或任何游戏/MV 的素材、Logo、字体文件。
- 不要读或复制 `tests/private/` 以外的用户文件。

## 验收标准
- [ ] `node --check public/core/homeart.js`；`NODE_OPTIONS="--preserve-symlinks --preserve-symlinks-main" node --test tests/homeart.test.mjs` 通过（`driftColumns` 确定性、列数随宽度、方向交替、空标题回退通用词、`cleanTitle` 去副标题与截断、`glyphPaths` 确定性）。
- [ ] `public/_demo-homeart.html` 已删除。
- [ ] 回执 notes：主控需要接的调用点（函数名与时机）、需要的 CSS 右移规则、性能与减弱动效处理。
