# 验收：Marginalia 0.7.2（只读，不改代码）

请读代码和截图，按「问题 → 位置 → 建议」列出必须修的问题（P1）和可选改进（P2），中文回复，控制在 60 行内。

1. 复习空间（规范：plans/20261206-v72-gemini.md）
   - 代码：public/core/cosmos.js、public/styles/cosmos.css、public/app.js 中 showReviewCard / flipReview / grade / reviewKey
   - 截图：C:/Users/zhang/AppData/Local/Temp/marginalia-v72-2cM6WG/*.png（注意：截图之后主控已把立方体的光源前倾、中间面调亮，让立方体被照成白色）
   - 看：和规范的偏差、可打断性、减弱动效、焦点环、评分动效是否 4 种可区分。
2. API 设置：public/core/llm.js 的 PROVIDERS / providerFor，app.js 的 renderProviderInfo / applyProvider / fetchModelList，index.html 设置对话框，server.mjs 的 listModels。
   - 看：服务商地址是否正确、选「自定义」是否清空、本机 Ollama/LM Studio 免 key 逻辑、文案。
3. PDF 解析链：pdf-resolve.mjs、public/core/pdf-resolve.js。看是否有绕过付费墙或泄露邮箱/key 的风险。
4. public/i18n/ja.js 本次新增条目的日文是否自然。
