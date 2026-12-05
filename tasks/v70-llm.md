# 派活单：LLM 按界面语言输出（日文模式输出日语）

类型：复杂

## 背景
0.7.0 加日文界面。日文模式下，查词释义、段落翻译、论文评注（概览）、标重点的标题和解释都必须是**日语**（英文原词、公式、编号照旧保留）；中文模式保持现状、字节不变（不能让老用户的前缀缓存失效）。设计见 `plans/20261206-0052-gemini.md` 要点 07，主控取舍见 `plans/20261206-v70-spec.md`。

## 要做什么
1. `public/core/llm-prompt.js`：保留 `SYSTEM_PROMPT`（中文，**一个字节都不改**）；新增完整的日文版 `SYSTEM_PROMPT_JA`——不是在中文后加一句「用日语」，而是把整份提示词写成地道的日本学术日语（だ・である体），含【查词】【翻译】【评注】【标重点】四段、同样的 JSON 字段名与结构。术语写法规范为「日本語訳（English term）」；推断标记「（推定）」；`level` 三选一为「汎用学術語 / 専門用語 / 一般語」；评注的 `disciplines` 元素字段改为 `{ "ja": "大分類 · 分野", "en": "Field · Subfield" }`。长度上限照 G 要点 07-2 的日文列（`meaning` 50 文字、`domain.explain` 130、`role` 100、`oneLine` 85、成就/局限标题 24、标重点标题 26、同源原因 260、用途 40）。新增 `export function systemPrompt(lang)`。
2. `public/core/llm.js`：
   - 语言来自 `import { getLang } from './i18n.js'`；各函数可接受 `{ lang }` 选项覆盖，默认 `getLang()`。
   - `paperContext(paper, lang)`：日文版的上下文标签（論文情報 / タイトル / 分野 / 要旨 / キーワード；缺省值用（なし）/ 不明）。学科名取 `d.ja || d.zh || d.en`。
   - `explainWord`、`translateParagraph`、`analyzePaper`、`analyzeHighlights` 的任务消息有日文版；日文模式下 messages[0] 用 `SYSTEM_PROMPT_JA`。
   - 本地缓存键：中文沿用原格式；日文加前缀 `ja|`（如 `ja|w|…`、`ja|t|…`、`ja|analysis|…`）。`paper.wordCache` 复用：条目的 `lang`（缺省视为 `'zh-CN'`）必须等于当前语言才复用。
   - 返回的查词结果、评注对象、标重点结果、译文结果对象（如果是字符串则不变）都带 `lang` 字段（`'zh-CN'` 或 `'ja'`）。新写入 `wordCache` 的条目也带 `lang`。
   - 日文模式下的长度截断按日文上限；maxTokens 日文为 查词 600 / 评注 2000 / 标重点 2200，中文不变（450 / 1600 / 1800）。翻译的 maxTokens 计算日文乘 1.3。
   - 用户可见的报错（`LlmError` 消息）和 `usageSummary()` 文案改为 `t('原中文文案', …)`（`import { t } from './i18n.js'`，带变量的用 `{0}` `{1}` 占位，键就是原中文句子，把变量位置换成 `{n}`）。日文翻译由主控另做，你只要包 `t()`。
3. `public/core/analysis.js`：`analysisMessages(paper, lang)`、`parseAnalysis(raw, paper, { lang })` 支持日文提示与日文长度上限（title 26、why 260、role 40；中文保持 16 / 160 / 24）。
4. 测试：扩展或新建 `tests/llm-lang.test.mjs`（用 `useLang` 切换、用假的 fetch / cache store），覆盖下面的验收项。

## 接口（必须严格遵守）
```js
// llm-prompt.js
export const SYSTEM_PROMPT;      // 中文，原样
export const SYSTEM_PROMPT_JA;   // 日文，字节稳定（不含任何会变的内容）
export function systemPrompt(lang) // 'ja' → SYSTEM_PROMPT_JA，其他 → SYSTEM_PROMPT
export const LIMITS = { 'zh-CN': {...}, ja: {...} } // meaning / explain / role / oneLine / itemTitle / hlTitle / why / use

// llm.js（现有签名不变，只多出可选 lang）
paperContext(paper, lang = getLang())
explainWord({ word, sentence, paper, section }, { signal, force, lang })
translateParagraph(text, { paper, signal, force, lang })
analyzePaper(paper, { signal, lang })
analyzeHighlights(paper, { signal, force, lang })

// analysis.js
analysisMessages(paper, lang = getLang())
parseAnalysis(raw, paper, { lang } = {})

// i18n.js（已存在，只读）：getLang(), useLang(code, table), t(text, ...args)
```

## 设计规范
- 不涉及界面；文案语气照 G 要点 04（说明与报错用です・ます体，提示词用だ・である体）。
- 前缀缓存：日文提示词与中文一样完全冻结；同篇论文的评注与标重点共享 `[SYSTEM_PROMPT_JA, buildDigest(paper)]` 前缀（`buildDigest` 是英文正文，不随语言变）。

## 不要做
- 不要改 `SYSTEM_PROMPT`（中文）的任何字节；现有中文测试必须原样通过。
- 不要改 `public/app.js`、`public/index.html`、`public/core/i18n.js`、任何 CSS、`public/core/reflow-assist.js`（它的提示词是英文结构指令，与界面语言无关）。
- 不要在提示词、测试、回执里写任何真实 API key。

## 验收标准
- [ ] `NODE_OPTIONS="--preserve-symlinks --preserve-symlinks-main" node --test tests/` 全部通过（现有测试零回归）。新测试覆盖：
  - `systemPrompt('zh-CN') === SYSTEM_PROMPT`，`systemPrompt('ja') === SYSTEM_PROMPT_JA`，二者不同，日文版不含简体中文专用字（们这设图译词）且包含【查词】等四段对应的日文小节和全部 JSON 字段名；
  - 日文模式下四个调用的 messages[0] 是 `SYSTEM_PROMPT_JA`，任务消息是日语；中文模式下 messages 与改动前完全相同（可以把改动前的中文任务消息写成测试常量比对）；
  - 同一论文同一词：中文缓存命中后切到日文，不复用中文结果（发出新请求，缓存键带 `ja|`）；`wordCache` 里无 `lang` 的旧条目在中文模式仍可复用、在日文模式不复用；
  - 日文模式 `meaning` 50 字不被截成 30；`parseAnalysis` 日文标题允许 26 字；
  - 结果对象带 `lang`。
- [ ] 回执 notes 写明日文提示词与中文版的结构差异。

## 相关文件
- `public/core/llm-prompt.js`、`public/core/llm.js`、`public/core/analysis.js`
- `tests/llm*.test.mjs`、`tests/analysis.test.mjs`（现有测试，参考写法）
- `plans/20261206-0052-gemini.md`（要点 07）
