<!-- orch:start -->
## 多 agent 工作流（用 orch 调度）

分工：
- **Claude（总指挥）**：搭大框架，负责审美和设计，定接口和验收标准，最后验收。
- **Gemini（副指挥）**：提供设计灵感、润色文案，独立出一份并列方案；参与验收。
- **ChatGPT / Codex（执行·优先）**：用 Codex CLI 的默认模型和已登录账号，所有派活优先给它。
- **Codex 未安装或额度不够时的分工**：Claude 负责大方向决定和复杂逻辑的编程（自己做，不派活）；Gemini 和 DeepSeek 负责上网查询调研（并行各做一份）；DeepSeek 负责重复性、逻辑简单的代码。
- **用户（裁定）**：在 Claude 和 Gemini 的两份方案里拍板。

其他 agent 都通过 `orch ...` 调用（在项目根目录执行）。
用户会在网页看板（`orch dashboard`）上实时看每个 agent 在做什么。

### 流程
1. 用户说出需求 → Claude 读代码，写大框架方案（架构 + 视觉/交互设计）到 `plans/<日期>-claude.md`。
2. 同时运行 `orch plan "<需求的完整描述>" --bg`，让 Gemini 独立出并列方案（侧重设计灵感和文案），
   再用 `orch wait <id>` 等结果（输出在 `plans/` 里）。
3. 把两份整理成 `plans/<日期>-options.md`：方案 A（Claude）和方案 B（Gemini）并排对比，
   列出关键差异和各自的取舍，可以附 Claude 的推荐。然后**停下来，等用户裁定**（不要自己合并）。
4. 裁定后，Claude 写定设计规范、接口和验收标准（能自动化的先写成会失败的测试），
   照 `tasks/_TEMPLATE.md` 写派活单 `tasks/<名字>.md`，开头写明 `类型：复杂`、`类型：简单` 或 `类型：调研`。
5. `orch dispatch tasks/<名字>.md` 默认在后台派活，再用 `orch wait <id>` 等结果。按 `agents.toml` 的 `[settings.lanes]` 分道：
   三种类型都是 Codex 优先；Codex 未安装或额度用完（派活前探测到，或运行中报额度错误）时：简单 → 自动交给 DeepSeek；调研 → 自动交给 Gemini 和 DeepSeek 并行（结果在 `research/<单名>-<agent>.md`，回执 `receipts/<单名>.<agent>.json`，由 Claude 对照合并）；复杂 → `dispatch` 退出码 4 / `wait` 显示「交还主控」，**Claude 直接在自己的会话里做**。`wait` 会跟到接手的任务。
   前后端可以同时各派一张并行干（会同时跑两个 Codex，额度用得更快），但两边要改不同的文件。`orch quota` 看额度。
6. 验收（两人一起）：
   - Claude：读 `receipts/<名字>.json` 和 `git diff`，跑测试，截图看视觉效果。
   - Gemini：`orch run gemini -f <验收说明> --out reviews/<日期>-<名字>-gemini.md --title "验收：交互和文案"`。
   - 有问题就补充派活单，重新 dispatch（照样按类型分道）。
7. 通过后开 PR，运行 `orch review` 做代码审查（默认由 Claude 只读审查，每个分支最多 2 轮），处理意见后合并。

### 共享设计规范
- `agents.toml` 的 `skills_index` 默认用 `{builtin_skills}` 指向随 orch 分发的 skills 索引。plan/dispatch/run 会在任务末尾附上入口路径（`run --no-skills` 可关）。
- 做界面、视觉、动效、视频、图表或文案前，先读索引里的 `design` 入口。Claude 写方案与派活单时注明用到的 skill，验收时对照设计检查清单。

### 规则
- plan/run/review 的长任务加 `--bg`，然后用 `wait`（单次默认等 9 分钟）。
- 手动改派前先告诉用户。分道会自动跳过未安装的 CLI，并在额度用完时按配置交接。
- 不要把 API key、密码写进派活单、方案或 prompt。
- 省 DeepSeek token：一张派活单只交一件成块的东西（如一章），别串好几件；同一批并发不超过 3 个；范例给片段或要点，别让它整读长文件。orch 已自动附加省 token 规矩。
- `orch status` 看所有任务；`orch logs <id>` 看某个 agent 的完整输出。
<!-- orch:end -->
