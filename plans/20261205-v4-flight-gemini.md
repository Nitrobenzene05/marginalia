# Marginalia 查词动效方案（v4）：字母飘散重组 + 物理残影

> 视觉与代码基准：[tokens.css](file:///C:/Users/zhang/AppData/Local/Claude-Data/claude_pzs8sxrjxfjjc/scratch-workspaces/fdfb622b-0f54-48eb-9ffb-0e1ae840d9bf/4c70e619-e476-4485-bf4a-a38ee6e15815/scratch-2026-12-04-bd493c/marginalia/public/styles/tokens.css)、[motion.css](file:///C:/Users/zhang/AppData/Local/Claude-Data/claude_pzs8sxrjxfjjc/scratch-workspaces/fdfb622b-0f54-48eb-9ffb-0e1ae840d9bf/4c70e619-e476-4485-bf4a-a38ee6e15815/scratch-2026-12-04-bd493c/marginalia/public/styles/motion.css)、[app.js](file:///C:/Users/zhang/AppData/Local/Claude-Data/claude_pzs8sxrjxfjjc/scratch-workspaces/fdfb622b-0f54-48eb-9ffb-0e1ae840d9bf/4c70e619-e476-4485-bf4a-a38ee6e15815/scratch-2026-12-04-bd493c/marginalia/public/app.js#L1124-L1290)  
> 规范依据：`design`、`design-foundations`、`design-motion`、`design-film`

---

## 0. 核心意象与规范偏离说明

### 0.1 核心视觉意象：「活字揭纸 · 墨尘余烬」

本动效是全应用**唯一一处「放」的时刻**（`design-foundations` §2 氛围层、`design-film` §2 高潮占比原则）。它必须明显比 v0.2 的整词平移更有戏剧张力，但材质与克制感仍完全生长自 Marginalia 的纸墨世界：

- **它解释了什么**（`design-motion` §0）：用户从正文里挑出的词并非凭空复制，而是「活字逐枚揭离纸面 → 在纸面之上短暂舒展散开、飘落细碎墨影 → 精准飞向页边词卡重新咬合排齐 → 随即在下方展开释义」。
- **收与放的边界**：只有**正文框选触发的新查词**播放此动画；回看已收藏词（点正文朱色虚线或收藏列表）、切换标签、按钮交互、弹窗均严格守「收」（`0ms` 或 `≤ 200ms`），保住高潮的稀缺度（`design-film` §5「間」）。

### 0.2 受控规范偏离（按 `design` 入口要求显式登记）

1. **偏离 `design-motion` §2（桌面工具动画默认 `< 300ms`）**：单次字母飘散重组的总时长为 `580ms–900ms`（含归位 settle 封顶 `≤ 950ms`，飘落残影余韵可独立多延 `≤ 280ms` 且不阻塞任何点击或阅读）。理由：本动效承担全产品唯一「放」的叙事反馈，且与 LLM 网络请求并行执行，随时可被新选词或 `Esc` 即时打断。
2. **偏离 `design-motion` §4（仅用 CSS `transform` / `opacity` 动画 DOM）**：改用单张全屏 2D `<canvas>`（`pointer-events: none`）绘制主字母与物理残影。理由：20+ 字母短语叠加物理残影会产生上百个独立运动实体，DOM 方案会造成合成层暴涨与布局抖动，而单 `<canvas>` 可将每帧绘制稳定控制在 `< 2ms`；同时完整保留时间驱动与 `prefers-reduced-motion: reduce` 的 CSS 淡入降级。

---

## 1. 时间轴（Timeline & Pacing）

所有阶段均由 `elapsed = performance.now() - t0`（毫秒）直接驱动，不依赖帧计数。

### 1.1 字符预处理与上限规则

- **空格处理**：短语中的空格不创建飞行粒子，但在 stagger 序号上折算为 `0.5` 个字位间隔（自然形成词与词之间的微小呼吸「間」）。
- **主字母粒子硬上限**：`N_max = 32` 个可见字符（与现版 36 字符截断相近）。超过 `32` 个可见字符的短语，前 `31` 个可见字符逐字飞散，第 `32` 枚用 `…` 粒子收尾；最终交接给真实 DOM `.card-word` 时完整呈现原短语。

### 1.2 各阶段精确参数

| 阶段 | 参数 / 公式 | 数值范围 | 说明 |
|---|---|---|---|
| **触发帧（`0ms`）** | 原文底痕 + 词卡壳淡入 + LLM 请求同步发起 | `≤ 16ms` 内起绘 | 词卡仅纯 `opacity` 淡入（`180ms` `--ease-out`），**不位移**以锁死 `.card-word` 落点坐标；真实 `.card-word` 置 `visibility: hidden` 精确占位 |
| **单字母浮起（`t_lift`）** | 固定 `110ms` | `110ms` | 动画「预备动作」法则；比旧版整块 `140ms` 略收紧，避免叠加 stagger 后起势偏慢 |
| **逐字错开总跨度（`T_stagger_span`）** | `min(260, (N_eff - 1) × 34) ms` | `0ms`（单字）~ `260ms`（上限） | `N_eff` 为可见字符数 + `0.5 × 空格数`。每枚字母出发时刻 `t_start(i) = T_stagger_span × (s_i / S)^0.92`，略微前松后紧：前 2–3 字清晰逐个剥离，后段聚势成群 |
| **单字母飞行时长（`T_fly,i`）** | 基准 `T_fly_base = clamp(360, 260 + dist × 0.24, 500) ms`<br>单字母微扰 `δt_i ∈ [-25, +25] ms`（确定性伪随机，末字 `δt = 0`） | `335ms–525ms` | `dist` 为选区中心到词头中心的欧氏距离（px）。允许相邻字母微幅速差（制造有机群体感），但不打乱整体先后队列 |
| **全词触达上限（`T_all_land`）** | 计算值 `max_i(t_start(i) + t_lift + T_fly,i)`；**硬封顶 `T_cap = 900ms`** | `560ms–900ms` | 若计算值 `> 900ms`，等比缩放 `T_stagger_span` 与 `T_fly_base` 使末字精确在 `900ms` 触达终点 |
| **单字母归位吸附（`t_settle`）** | 每个字母触达终点后执行 `90ms` 微压回正（仍在 Canvas 内） | `90ms` | 垂直 `0 → +1.5px → 0px` 轻压入纸，缩放 `1.0 → 1.03 → 1.0`，倾角严格归 `0°`，最后 `35ms` 色值锁回 `--text` |
| **DOM 词头交接（`T_handoff`）** | `min(T_all_land + 90ms, 950ms)` 同一渲染帧交接 | `650ms–950ms` | 同帧将真实 `.card-word` 设为 `visibility: visible` 并停止绘制 Canvas 主字母；**不清空 Canvas**，允许空中余留残影继续独立飘落淡出 `≤ 280ms`（L-cut 余韵） |

### 1.3 典型字长总时长验算

| 场景 | 可见字符数 `N` | 典型距离 `dist` | `T_stagger_span`（等效人均间隔） | `T_fly_base` | 全词触达 `T_all_land` | DOM 交接 `T_handoff` | 残影最晚清空 |
|---|---|---|---|---|---|---|---|
| **3 字母短词**（如 `ion`） | `3` | `500px` | `68ms`（`34ms`/字） | `380ms` | `~558ms` | `~648ms` | `~880ms` |
| **8 字母常用词**（如 `marginal`） | `8` | `600px` | `238ms`（`34ms`/字） | `404ms` | `~752ms` | `~842ms` | `~1060ms` |
| **12 字母长词**（如 `architecture`） | `12` | `650px` | `260ms`（`23.6ms`/字） | `416ms` | `~786ms` | `~876ms` | `~1090ms` |
| **20+ 字母短语**（如 `self-supervised learning`） | `23`（含1空格） | `950px` | `260ms`（`11.6ms`/字） | `488ms` | `858ms`（远距封顶 `900ms`） | `948ms`（封顶 `950ms`） | `~1160ms` |

### 1.4 与解释逐字显现（`typeReveal`）的衔接

- **策略：轻度重叠启动（不抢飞行高潮，也不空等残影落尽）**。
- **音标/词性副行 `.card-sub`**：在 `T_all_land`（最后一枚字母触达词头、进入 `90ms` settle 的瞬间）延迟 `0ms` 开始 `120ms` 纯 `opacity` 淡入。
- **解释逐字显现 `typeReveal`**：当词卡数据已就绪（本地缓存命中或 LLM 已返回）时，在 **`T_all_land + 40ms`** 触发（此时整词已全部到位、正处于 settle 后半段，比等完全收尾提前 `50ms`，且不等待空中剩余残影落完）。
  - **为什么不等残影落完，也不在飞到一半就提前开打？** 若字母尚在空中飘散，下方正文就开始逐字跳动，会违反 `design-motion` §5「舞台调度」（同屏只留一个主焦点），把读者的视线一分为二；而在末字落位后留出 `40ms` 微顿（「間」）立刻承接 `typeReveal`，视线自然沿「左下方原文 → 弧线飞升 → 右上重组定格 → 向下阅读释义」一气呵成。
- **LLM 未就绪时**：`T_all_land + 40ms` 仍维持现有 `2400ms` 慢呼吸骨架（`opacity: 0.35 ↔ 0.75`），数据到达瞬间直接开始 `typeReveal`。

---

## 2. 曲线与空间运动学（Curves, Arcs, Rotation, Scale）

### 2.1 缓动曲线

| 阶段 | 局部时间 `u ∈ [0, 1]` | 曲线函数 | 物理意图 |
|---|---|---|---|
| **浮起（Lift）** | `u = (t - t_start) / 110` | `e_lift(u) = 1 - (1 - u)^3`<br>（对应 `cubic-bezier(0.22, 1, 0.36, 1)`） | 轻快揭离纸面，顶端微停蓄势 |
| **弧线飞行（Flight）** | `u = (t - t_start - 110) / T_fly,i` | `cubic-bezier(0.20, 0.78, 0.16, 1.0)`<br>（建议启动时预采样 64 格 LUT 线性插值；近似解析式 `e(u) = 1 - (1 - u)^2.85`） | 承接浮起初速果断拉升（高速弧顶段自然拖出漂亮残影），后 `35%` 长减速产生「磁吸归位」质感 |
| **归位吸附（Settle）** | `u = (t - t_land) / 90` | 阻尼半波 `sin(π · u) · (1 - u)` 驱动压纸与微缩回正 | 极克制的 `1.5px` / `3%` 活字落槽手感，无橡皮糖弹跳 |

- **瞬时速度矢量（供残影继承，严禁用帧间差分）**：直接由二次贝塞尔一阶导数与缓动时间导数解析求得：
  $$\mathbf{v}_i(t) = \Big(2(1-e)(P_{c,i} - P_{0,i}) + 2e(P_{1,i} - P_{c,i})\Big) \cdot \frac{e'(u)}{T_{\text{fly},i} / 1000} \quad (\text{px/s})$$
  彻底免疫刷新率差异（60Hz / 120Hz / 144Hz）与偶发掉帧导致的残影初速突变。

### 2.2 二次贝塞尔弧线与控制点扩散

设第 `i` 枚字母起飞点 $P_{0,i} = (x_{0,i}, y_{0,i} - 5)$，终点 $P_{1,i} = (x_{1,i}, y_{1,i})$，整词中心位移 $\mathbf{D} = \bar{P}_1 - \bar{P}_0$，欧氏距离 $L = \|\mathbf{D}\|$。

1. **主弧线脊骨（决定整体走向）**：
   - 沿弦比例基准：`α_base = 0.42`（弧顶略偏起点侧，先轻扬再滑入页边词头）；
   - 基准拱高：`H_base = clamp(44, L × 0.18, 128) px`（较旧版 `28–72px` 抬高约 1.6 倍，为字母群散开与下方下坠残影腾出视觉舞台）。
2. **逐字母控制点偏移（有序扇面 + 有机随机）**：
   - 令归一化字序 $p_i = \frac{i}{\max(1, N - 1)} - 0.5 \in [-0.5, +0.5]$，短距衰减系数 $k_L = \min(1, L / 320)$：
     - **扇面有序展开**：沿弦偏移 `Δα_i = p_i × 0.14`，使首尾字母在弧顶自然展开成舒展的飞燕扇形，避免叠成黑块；
     - **随机散开偏移**（以 `(wordHash, i)` 确定性伪随机，保证重播稳定）：
       - 横向偏移 `δx_i ∈ [-36, +36] × k_L px`
       - 纵向偏移 `δy_i ∈ [-44, +26] × k_L px`（向上散开幅度大于向下，避免压住用户视线停留的正文行）
   - 最终控制点：
     $$c_{x,i} = x_{0,i} + (x_{1,i} - x_{0,i})(\alpha_{\text{base}} + \Delta\alpha_i) + \delta x_i$$
     $$c_{y,i} = \max\!\Big(\text{topbarBottom} + 18,\ \min(y_{0,i} - 5, y_{1,i}) - H_{\text{base}} + \delta y_i\Big)$$
   - **安全夹逼**：控制点坐标同时约束在 `[16, innerWidth - 16]` × `[topbarBottom + 18, innerHeight - 24]`，绝不冲进顶栏遮挡操作按钮或飞出视口。

### 2.3 旋转与缩放范围

| 属性 | 浮起阶段（`0 → 110ms`） | 飞行阶段（`u ∈ [0, 1]`） | 落定阶段（`90ms`） |
|---|---|---|---|
| **旋转 `θ`** | `0° → θ_lift`，其中 `θ_lift ∈ [-3°, +3°]`（按奇偶字序微偏，模拟活字离槽松动） | `θ(u) = θ_lift·(1 - u) + θ_peak,i · sin(π · u^0.85)`<br>单字峰值 `|θ_peak,i| ∈ [8°, 22°]`，**硬上限 `≤ 24°`**，符号带微弱随机（约 65% 顺弧线切向微倾、35% 轻逆摆） | 精确保持 `0°` |
| **缩放 `s`**（以目标字号 `fs_dst` 为 `1.0` 基准） | `s0 → s0 × 1.06`（`s0 = fs_src / fs_dst`，正文 `18px → 24px` 时为 `0.75 → 0.795`） | `s(u) = lerp(s0 × 1.06, 1.0, e(u)) + 0.08 · sin(π · u)`<br>中段叠加 `+8%` 景深轻浮放大，临近着陆贴回 `1.0` | `1.0 → 1.03 → 1.0` 轻压回正 |

- **渲染精度约定**：Canvas 始终以目标字号 `fs_dst`（通常 `24px`）设置 `ctx.font`，全程仅通过 `ctx.scale(s, s)` 控制大小，避免每帧变更字号引发字体栅格缓存抖动，且终点 `s = 1.0` 时与真实 DOM 词头像素级对齐。

---

## 3. 物理残影与墨屑参数（Physical Afterimages & Embers）

### 3.1 生成机制与容量上限（距离驱动，无关帧率）

| 参数 | 推荐值 | 说明 |
|---|---|---|
| **有效发射窗口** | `u ∈ [0.06, 0.88]` | 刚离纸 `6%` 内与即将咬合词头前 `12%` 停发残影，确保原文出处与词头着陆区干干净净 |
| **生成频率（空间步长 + 最小间隔）** | 沿轨迹累计弧长每移动 `Δs` **且** 距上次发射 `≥ 24ms` 生成 1 枚：<br>• 短词（`N ≤ 5`）：`Δs = 20px`<br>• 中词（`6 ≤ N ≤ 15`）：`Δs = 26px`<br>• 长短语（`N ≥ 16`）：`Δs = 34px` | **严禁按「每 N 帧」生成**，否则 144Hz 屏残影密度是 60Hz 的 2.4 倍；距离驱动保证全刷新率视觉密度一致 |
| **单字母同时存活上限** | • `N ≤ 6`：`10` 枚 / 字母<br>• `7 ≤ N ≤ 14`：`7` 枚 / 字母<br>• `N ≥ 15`：`4` 枚 / 字母 | 按词长自动收束密度，短词饱满、长短语不糊屏 |
| **全局同时存活残影上限** | **`160` 枚**（固定长度环形对象池，零每帧 GC） | 满池时优先覆盖 `dying` 槽位，其次覆盖最老（`age / life` 最大）槽位。连同最多 `32` 枚主字母，全屏同帧绘制永远 `≤ 192` 次 |

### 3.2 残影构成：原字母为主 + 极少量印刷标点墨屑

- **82% 主尾迹（原字母幽灵副本）**：渲染该字母本身（同 `--font-serif`，继承当前缩放与旋转角），清晰体现「字符随漂浮方向剥离、慢慢下坠」的核心诉求。
- **18% 标点墨屑（纸墨微尘）**：在生成点旁偏移 `±4px` 替换/伴生一枚传统铅字微标点，字符集严格限定为 **`['·', '˙', '′', '¸', '‚']`**（中圆点、上点、角分符、软音符、下引号），初始缩放为主字母的 `0.55–0.72×`。它们质量更轻、下落更慢，给字母残影衬出一层纸屑余烬的细腻纵深，绝不出现星形、方块等违和几何粒子。

### 3.3 物理运动学与生命周期（半隐式欧拉积分，`dt ≤ 0.033s`）

| 物理参数 | 原字母残影（82%） | 标点墨屑（18%） | 设计理由 |
|---|---|---|---|
| **初速度继承比例 `k_v`** | `0.22 × v_letter` + 随机微扰 `vx ±18 px/s, vy ∈ [-12, +10] px/s` | `0.16 × v_letter` + 随机微扰 `vx ±26 px/s, vy ∈ [-18, +12] px/s` | 主字母峰值速度达 `1200–2200 px/s`；继承 `22%` 恰好顺飞行方向轻滑 `15–25px` 后迅速转入缓缓下坠，不会乱甩飞出词卡 |
| **空气指数阻尼 `drag`** | `2.6 s⁻¹`（每步 `v *= exp(-drag × dt)`） | `3.2 s⁻¹` | 约 `0.25s` 内柔和吃掉水平初冲，赋予轻盈纸片感而非重物抛射 |
| **重力加速度 `g`** | `210 ± 35 px/s²`（终端速度 `v_term ≈ 80 px/s`） | `140 ± 25 px/s²`（终端速度 `v_term ≈ 44 px/s`） | 寿命内实际温柔下坠 `28–45px`，恰是「慢慢下坠」的视觉节奏 |
| **横向微漂移（正弦气流）** | `vx_drift = A · sin(ω · age + φ)`<br>`A ∈ [8, 16] px/s`，`ω ∈ [3.2, 4.8] rad/s` | `A ∈ [12, 22] px/s`，`ω ∈ [4.0, 5.8] rad/s` | 轻微摇曳打破死板垂直下落，幅度克制不显乱 |
| **下坠旋转角速度 `ω_rot`** | 初角 = 生成时字母倾角；附加 `ω_rot ∈ [-1.1, +1.1] rad/s`，角阻尼 `1.8 s⁻¹` | 初角随机 `[-0.5, +0.5] rad`；附加 `ω_rot ∈ [-1.6, +1.6] rad/s`，角阻尼 `1.6 s⁻¹` | 全程最多再偏转 `±25°–30°`，优雅飘落绝不高速自转 |
| **寿命 `life`** | `340–480ms`（长短语 `N ≥ 16` 压至 `280–400ms`） | `420–600ms`（比字母残影多留 `80–120ms` 淡尾韵） | 控制在半秒内自然消融，不长久滞留污染正文阅读 |
| **字号 / 缩放变化** | 生成时缩放 `s_init` → 寿命末线性缩至 `0.72 × s_init` | `s_init` → 线性缩至 `0.55 × s_init` | 模拟墨影淡散远去变轻 |
| **透明度曲线 `α(a)`**<br>（`a = age / life ∈ [0, 1]`） | 峰值 `α_peak = 0.42`（`N ≥ 16` 时乘 `0.82` 降至 `0.34`）<br>• `a < 0.12`：`α_peak × (a / 0.12)`（约 `45ms` 柔显分离）<br>• `a ≥ 0.12`：`α_peak × (1 - (a - 0.12)/0.88)^1.85` | 峰值 `α_peak = 0.50`（朱砂点缀粒压低至 `0.34`）；同左淡入淡出曲线 | 短淡入避免在字母背后生硬蹦出硬黑块，二次幂长淡出令尾巴如烟收净 |

---

## 4. 颜色、质感与可读性（Color, Materiality, Contrast）

全动效严格守住 `≤ 3` 色原则（`design-foundations` §1.3、`design-film` §8）：炭墨、铁胆蓝墨、暖褐纸尘（外加极微量朱砂微点呼应收藏印）。所有色值建议在 [tokens.css](file:///C:/Users/zhang/AppData/Local/Claude-Data/claude_pzs8sxrjxfjjc/scratch-workspaces/fdfb622b-0f54-48eb-9ffb-0e1ae840d9bf/4c70e619-e476-4485-bf4a-a38ee6e15815/scratch-2026-12-04-bd493c/marginalia/public/styles/tokens.css) 中定义成语义变量，由 Canvas 启动时一次性读取。

### 4.1 亮色暖纸主题（Marginalia 默认）与未来暗色主题色表

| 元素 | 亮色暖纸主题（`tokens.css` 变量 / Hex / OKLCH） | 暗色主题预留（对齐全局 `tokens.css` `#0D0F14` 底 / OKLCH） |
|---|---|---|
| **主字母（起飞 & 落定）** | `var(--text)` `#231F1A` · `oklch(0.242 0.011 66)` | `var(--text)` `#E8E6E1` · `oklch(0.925 0.008 85)` |
| **主字母（飞行中段混色）** | `u ∈ [0.15, 0.80]` 混入 `35%` `var(--accent)` `#1F3A5F` → 约 `oklch(0.281 0.032 250)`；`0.80 → 1.0` 褪回 `--text` | 混入 `35%` 柔和月白蓝 `oklch(0.760 0.095 252)` → 约 `oklch(0.867 0.038 248)`；末段褪回 `--text` |
| **主字母护底描边（抗深图/密字）** | `var(--card)` 象牙纸色 `rgb(251 248 240 / .86)` · `oklch(0.980 0.011 86 / 0.86)`，线宽 `2.6px` | 深底护边 `oklch(0.160 0.012 260 / 0.80)`，线宽 `2.6px` |
| **原字母残影（出生 → 消逝）** | `var(--accent)` `#1F3A5F` `oklch(0.352 0.072 252)` → 随寿命线性过渡至 `var(--faint)` `#827868` `oklch(0.578 0.022 76)` | `oklch(0.720 0.110 252)`（柔天青）→ 过渡至 `oklch(0.550 0.035 76)`（暖灰褐） |
| **标点墨屑（75% 纸尘）** | 暖赭墨 `oklch(0.620 0.085 78)`（呼应 `--selection-bg` 鹅黄底痕的深一档） | 暖金纸尘 `oklch(0.820 0.095 82)` |
| **标点墨屑（25% 朱砂微烬，单词 ≤ 3 粒）** | `var(--stamp)` `#A63429` · `oklch(0.478 0.148 28)`（峰值 `α ≤ 0.34`） | 柔朱红 `oklch(0.680 0.140 32)`（峰值 `α ≤ 0.34`） |

> **铁胆墨氧化配色意图**：铁胆墨水（iron-gall ink）书写时偏冷蓝灰、风干后转为暖褐。让残影从 `--accent`（冷蓝墨）渐变为 `--faint`（暖纸褐）再随 `α → 0` 融进 `--card`/`--bg` 纸底，既在起飞弧顶与暖纸拉开明快色温对比（`design-film` §6 阴影换色相），又在消逝时干净无脏灰。

### 4.2 质感、模糊与发光取舍

- **严禁使用 `ctx.filter = 'blur(...)'`**：Canvas 2D 的 `ctx.filter` 在 Electron / Windows 与 Safari 上极易退回 CPU 软件滤波，导致明显掉帧。
- **不加外发光（No Glow）、不开启 `lighter` 加法混合**：发光在暖纸浅底上会显得廉价发脏，在暗底上叠加则会爆白成霓虹灯。全程使用默认 `globalCompositeOperation = 'source-over'`。
- **主字母极轻纸面投影（可选，仅飞行中段）**：若设备帧率稳定（60fps），可给主字母加 `shadowColor = 'rgba(46, 34, 20, 0.14)'`、`shadowBlur = 3`、`shadowOffsetY = 3.5 × sin(π · u)`（着陆前 `20%` 归零）；残影**绝对不设阴影**，避免逐粒子开启 shadowBlur 吃光 GPU。

### 4.3 亮暗复杂背景下的可读性保障（含深色 PDF 插图与密集段落）

- **问题**：论文正文常包含密集黑色文字，原版 PDF 更有黑底热力图、深色散点图或深灰表格。若主字母无底隔离，飞越黑图时会瞬间消失。
- **解法——同纸色无感护底描边（Halo Stroke）**：
  - 绘制每枚主字母时，先以 `ctx.strokeStyle = haloColor`、`ctx.lineWidth = 2.6`（`lineJoin = 'round'`、`miterLimit = 2`）执行 `strokeText()`，再 `fillText()`；
  - 飞行在象牙纸面或空白处时，描边与纸色融为一体、肉眼完全看不出方框（比旧版 `.fly-word::before` 矩形衬底干净得多）；
  - 飞越密集正文或深色论文插图时，这圈 `2.6px` 暖纸描边立刻将字母锐利剥离，最差帧对比度仍保持 **`≥ 7:1`**；
  - 在 `u ∈ [0.82, 1.0]` 将描边透明度平滑降至 `0`，落地交接无任何发粗或发虚。
- **残影不加护底描边**：残影属于退层氛围元素，不抢正文可读性。

---

## 5. 选区原地处理（Source Text Treatment）

Marginalia 同时存在**重排正文（DOM 文本）**与**原版 PDF（底层 `<canvas>` + 顶层透明 `.textLayer`）**两种模式，必须零 DOM 破坏、两模式皆自然。

### 5.1 推荐策略：常驻淡鹅黄底痕 + 重排正文轻量「揭墨柔纱」（不把原文抠成白洞）

1. **通用层（重排正文 + 原版 PDF 均生效）**：
   - 保留现有 `#ink` SVG 层的淡鹅黄底痕 `.wash`（`rgb(232 198 92 / .30)`，`100ms` `--ease-out` 淡入），标记查词出处，直到下次查词或点击空白清除；
   - 保持现有 [app.css](file:///C:/Users/zhang/AppData/Local/Claude-Data/claude_pzs8sxrjxfjjc/scratch-workspaces/fdfb622b-0f54-48eb-9ffb-0e1ae840d9bf/4c70e619-e476-4485-bf4a-a38ee6e15815/scratch-2026-12-04-bd493c/marginalia/public/styles/app.css#L13) 对 `::selection` 使用 `--selection-bg` 的设定，**不强行清空选区**，以免用户查完词立刻按 `Ctrl+C` 复制失败。
2. **进阶揭纸微效（仅重排正文 `.manuscript` 启用，在 Canvas 上绘制，零 DOM 修改）**：
   - 当第 `i` 枚字母进入浮起阶段（`t_start(i) → t_start(i) + 110ms`），在该字母原文的 `srcRect` 上叠加一块圆角 `1px` 的半透明纸色柔纱 `rgb(251 248 240 / 0.56)`（随浮起进度从 `0 → 0.56` 渐显），使被揭走的字母在原位瞬时「退淡为约 44% 浓度的浅压墨印」——既明确传达「墨字被揭起来了」，又绝不形成缺字漏印的白窟窿；
   - 在所有字母落定后（`T_all_land → T_all_land + 260ms`），该柔纱从 `0.56 → 0` 平滑淡出，原文无感恢复 `100%` 炭墨浓度。
3. **原版 PDF 显式跳过纸色柔纱**：PDF 页面背景可能是灰底表格、高亮批注或彩色插图，盖纸色矩形会像涂改液露馅；PDF 模式仅保留 `.wash` 淡鹅黄底痕 + 字母从透明 `.textLayer` 实测坐标起飞，干净无穿帮。

---

## 6. 性能、工程边界与降级（Performance, Interruptibility & Degradation）

### 6.1 Canvas 配置、内存与渲染预算

| 项目 | 参数 / 策略 | 说明 |
|---|---|---|
| **层级与穿透** | `position: fixed; inset: 0; pointer-events: none; z-index: 15;` | 位于正文（`1`）、顶栏（`3`）、`.wash`（`5`）、复习层（`10`）之上，位于 `.drop-hint`（`20`）、`.toasts`（`30`）、`.folder-pop`（`40`）与模态框之下 |
| **DPR 上限** | `dpr = Math.min(window.devicePixelRatio || 1, 2)` | 3x 屏封顶 2x，显存减少 `56%`，动态衬线字形肉眼零劣化 |
| **空闲休眠与显存回收** | `activeLetters === 0 && activeTrails === 0` 时立刻 `cancelAnimationFrame` + `clearRect`；连续闲置 `10s` 将 `canvas.width = canvas.height = 0` 释放 GPU 后备缓冲 | 静态阅读时 `0%` CPU/GPU 占用，Electron 长时间开多篇论文不吃显存 |
| **测量批处理与基线校准** | 仅在 `0ms` 触发瞬间批量用单个复用 `Range` 读取所有起/终点 `DOMRect` 与 `TextMetrics.fontBoundingBoxAscent`，`rAF` 循环内**零 DOM 读取** | 杜绝 layout thrashing；用实测 `ascent` 校准 Canvas `textBaseline = 'alphabetic'`，消除交接瞬间 `1–3px` 垂直跳动 |
| **分层绘制顺序** | 每帧先遍历绘制所有标点墨屑 → 再绘制所有原字母残影 → 最后绘制主字母（含护底描边） | 主字母永远压在残影之上，且最小化 `ctx.font` / `ctx.lineWidth` 状态切换 |
| **低帧率自适应降载** | 连续 `3` 帧 `dt > 34ms`（`< 30fps`）时，本次飞行残影步长 `Δs` 自动 `× 2` 并关闭主字母 `shadowBlur` | 优先保住主字母轨迹流畅与按时交接 |
| **后台节流硬保底** | 单步积分 `dt = Math.min((now - last) / 1000, 0.033)`；并设 `setTimeout(..., T_handoff + 250)` 保底交接 | 即使标签页切后台导致 `rAF` 暂停，最晚 `T_handoff + 250ms` 仍必定恢复 `.card-word` 可见并 resolve `whenLanded()` |

### 6.2 连续快速查词与异常打断策略

1. **连续快速查词（前一次未结束就框选新词）**：
   - **旧主字母（`0ms` 立即截断）**：递增 `flightId`，旧主字母立刻从渲染队列移除，取消旧 `whenLanded` 后续的旧 `typeReveal`；
   - **旧残影（`120ms` 温柔冲刷，不硬闪消失）**：将场上残留的旧残影标记为 `dying`，剩余寿命钳位至 `min(remainingLife, 120ms)` 且重力临时 `× 1.4` 加速收落；新词主字母与残影于 `0ms` 立即在同一块 Canvas 上启动，总池仍受 `160` 限制（新残影优先复用 `dying` 槽位）。
2. **窗口缩放（`resize`）**：词卡目标坐标已变化，立刻 `cancelFlight()` 直接交接真实 DOM 词头并清屏，避免字母飞向错位坐标。
3. **正文滚动（`scroll`）**：字母已经离纸飞在空中，不随滚动条改道，正常飞向右侧固定词卡即可；仅停止继续绘制重排正文的原位揭墨柔纱。
4. **键盘跳过**：飞行中按 `Esc` 立刻完成词头交接并清空残影；`typeReveal` 期间点击词卡或按 `Space` / `Enter` 立即全显（沿用现有交互）。

### 6.3 移动端 / 窄屏 / 减弱动效降级

| 条件 | 处理方式 | 原因 |
|---|---|---|
| **窄屏或词头不在视口内**<br>`matchMedia('(max-width: 900px)').matches`（即现有 `mobileReader()`）或 `.card-word` 不可见 | **关闭 Canvas 字母飞散与残影**；退化为选区底痕 `100ms` 淡入 + 词卡与真实词头原地 `160ms` `--ease-out` 淡入 | 窄屏缺乏水平/斜向飞行舞台，强飞易飞出视口或在移动 GPU 上掉帧 |
| **宽屏触控设备（如平板横屏）**<br>`> 900px` 且 `matchMedia('(pointer: coarse)').matches` | 保留飞散动效，但全局残影上限减半至 **`80` 枚**，关闭主字母 `shadowBlur` | 兼顾视觉爽感与移动 GPU 功耗 |
| **系统减弱动态效果**<br>`matchMedia('(prefers-reduced-motion: reduce)').matches` | **完全跳过 Canvas 飞散、残影与逐字显现**；保留 `120ms` 线性淡入的选区底痕 `--selection-bg`，词卡、词头及到达后的释义各栏统一以 `150ms` 线性 `opacity: 0 → 1` 淡入（离场 `120ms`） | 严格遵守 `design-motion` §1：去掉位移与粒子，但保留清晰的状态切换反馈 |

---

## 7. 三条「不要做」的反例（避免廉价感）

1. **不要加霓虹发光、加法混合（`lighter`）或多色烟花粒子**
   - **反例**：给飞行字母套大半径蓝色/金色 `shadowBlur: 12px` 外发光，用 `globalCompositeOperation = 'lighter'` 叠加残影，或喷射五颜六色/星形火花粒子。
   - **后果**：在暖纸底色上发光与加法混合会烧出脏白光斑与塑料感，瞬间从「书桌活字」跌落为「页游抽卡特效」，同时破坏 `design-foundations` §1.3 的色数约束与 `design-film` §6 的环境受光统一性。
   - **底线**：死守纸墨 3 色系（炭墨、铁胆蓝、纸褐/微量朱砂），靠锐利字形、同纸色护底细边和氧化退色出质感。

2. **不要让残影高速乱甩、字母像陀螺翻滚，或在着陆前继续喷残影**
   - **反例**：残影继承 `70%–100%` 主字母速度导致满屏斜甩；主字母旋转超过 `45°–180°`；一直到 `u = 1.0` 还在生成残影把刚拼好的词头糊成一团脏雾。
   - **后果**：字母丧失辨识度，视觉意图从「飘散重组」变成「屏幕炸裂」，违背 `design-motion` §0（必须清楚交代「从哪来到哪去」）。
   - **底线**：主字母倾角峰值死守 `≤ 22°` 且钟形归零，残影初速仅继承 `22%` 靠阻尼温柔拐弯下坠，`u > 0.88` 立即停发残影，保住词头着陆区的洁净度。

3. **不要放任长短语无限拉长、飞行未完就开打释义，或在高频回看时重复播放**
   - **反例**：固定每字 `45ms` stagger 不封顶（25 字母短语飞上 `1.7s`）；或者字母还在半空散飞，下方释义已开始疯狂打字抢戏；或者点击正文已收藏词回看也次次放粒子秀。
   - **后果**：超过 `1s` 的飞行会把「炫」拖成「卡顿」；双焦点打架违反 `design-motion` §5「舞台调度」与 `design-film` §5「間」；高频回看滥用高潮则会迅速榨干新鲜感，让克制的阅读器变得吵闹。
   - **底线**：全词触达死守 `≤ 900ms`（交接 `≤ 950ms`），末字触达后再留 `40ms` 微顿启动 `typeReveal`，已收藏词回看永远保持 `150ms` 安静淡入。

---

## 8. 参数速查表（供实现直接抄用）

```js
export const FLIGHT_CONFIG = {
  // 字符与容量
  maxChars: 32,                 // 超长短语前 31 字符 + '…'
  spaceStaggerWeight: 0.5,      // 空格折算步长（不生成粒子）
  maxDpr: 2,
  maxTrails: 160,               // 触控宽屏（pointer: coarse）减半至 80
  idleReleaseMs: 10_000,

  // 时间轴（ms）
  liftMs: 110,
  staggerPerCharMs: 34,
  staggerSpanCapMs: 260,
  staggerExponent: 0.92,
  flyMinMs: 360,
  flyBaseMs: 260,
  flyDistFactor: 0.24,          // ms / px
  flyMaxMs: 500,
  flyJitterMs: 25,
  totalLandCapMs: 900,          // 末字触达硬上限
  settleMs: 90,                 // 单字压纸归位
  handoffCapMs: 950,            // DOM 交接硬上限
  revealOverlapDelayMs: 40,     // T_all_land + 40ms 启动 typeReveal
  interruptFlushMs: 120,        // 打断时旧残影加速冲刷时间
  bgGuardPaddingMs: 250,        // 后台节流保底交接冗余

  // 空间曲线与姿态
  liftY: -5,
  liftScaleBoost: 1.06,
  liftRotMaxDeg: 3,
  arcAlphaBase: 0.42,
  arcFanAlpha: 0.14,
  arcHeightMin: 44,
  arcHeightDistFactor: 0.18,
  arcHeightMax: 128,
  arcJitterX: 36,
  arcJitterYUp: 44,
  arcJitterYDown: 26,
  flightRotMinDeg: 8,
  flightRotMaxDeg: 22,
  flightScaleBreath: 0.08,
  settlePressY: 1.5,
  settleScaleBounce: 0.03,
  haloStrokeWidth: 2.6,

  // 物理残影
  trailWindow: [0.06, 0.88],
  trailMinIntervalMs: 24,
  trailStepPx: { short: 20, medium: 26, long: 34 },      // N<=5 / 6..15 / >=16
  trailPerCharCap: { short: 10, medium: 7, long: 4 },    // N<=6 / 7..14 / >=15
  moteRatio: 0.18,
  moteGlyphs: ['·', '˙', '′', '¸', '‚'],
  cinnabarMoteCap: 3,           // 单次查词朱砂微烬最多 3 粒
  glyphTrail: {
    velInherit: 0.22,
    drag: 2.6,
    gravity: 210,
    gravityJitter: 35,
    driftAmp: [8, 16],
    driftOmega: [3.2, 4.8],
    rotVelMax: 1.1,
    rotDrag: 1.8,
    lifeMs: [340, 480],
    lifeLongMs: [280, 400],
    alphaPeak: 0.42,
    alphaLongScale: 0.82,
    endScaleRatio: 0.72,
  },
  moteTrail: {
    velInherit: 0.16,
    drag: 3.2,
    gravity: 140,
    gravityJitter: 25,
    driftAmp: [12, 22],
    driftOmega: [4.0, 5.8],
    rotVelMax: 1.6,
    rotDrag: 1.6,
    lifeMs: [420, 600],
    alphaPeak: 0.50,
    cinnabarAlphaPeak: 0.34,
    scaleInitRatio: [0.55, 0.72],
    endScaleRatio: 0.55,
  },
  fadeInFrac: 0.12,
  fadeOutExp: 1.85,

  // 重排正文原位揭墨柔纱
  sourceVeilAlpha: 0.56,
  sourceVeilRecoverMs: 260,
};
```
 260,
};
```
