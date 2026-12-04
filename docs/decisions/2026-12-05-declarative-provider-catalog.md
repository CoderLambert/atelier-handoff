# 声明式主流模型提供商注册表与火山方舟独立抽离

## 问题与范围

在完成「零硬编码动态上下文窗口 + `models.dev` 目录水合」后，主流模型提供商的接入信息仍分散在三个位置：

1. **前端设置预设**（`frontend/src/features/inspector/provider-presets.ts`、`settings/provider-dialog.tsx`）：硬编码了 8 个预设的 `protocol`、`baseUrl`、`authScheme`、`apiKeyEnv`、`discovery` 与 `ARK_PLAN_MODELS` 静态模型名单，服务端无法复用。
2. **`models.dev` 匹配表**（`server/modules/providers/models-dev-index.ts`）：重复维护了一套 `HOST_TO_PROVIDER_CANDIDATES` 与 `ark-plan`/`agent-plan`/`zhipu`/`gemini` 等提供方 ID 别名映射。
3. **版本化 OpenAI 兼容路径与本地 Ollama 窗口缺口**：
   - `resolveChatCompletionsEndpoint` 与 `resolveDiscoveryEndpoint` 此前只识别末尾 `/v1`，遇到火山方舟标准版 `https://ark.cn-beijing.volces.com/api/v3` 或智谱 `https://open.bigmodel.cn/api/paas/v4` 会错误拼成 `/api/v3/v1/models` 和 `/api/v3/v1/chat/completions`。
   - Ollama 的 OpenAI 兼容端点 `/v1/models` 不返回上下文窗口，需要像 OpenClaw 一样补充探测本机 `/api/show` 的 `model_info["*.context_length"]` / `num_ctx`。

本轮目标：
- 在 `shared/providers/catalog/` 建立前后端共享的**单一真源声明式提供商注册表**；
- 将**火山方舟**彻底抽成独立提供商定义模块（`ark-plan` 订阅版 + `volcengine` 标准 API），保持对既有 `ark-plan` / `agent-plan` 本地配置的 100% 兼容；
- 首批纳入并验证用户指定的重点主流厂商：**火山方舟（标准版 / Agent Plan）、Ollama、阿里云百炼（DashScope）、智谱 GLM、DeepSeek**，并统一收口既有 **Google Gemini、OpenAI、OpenRouter、LiteLLM、Anthropic** 预设。

## 查阅来源

- **`openclaw/openclaw`（`dd45d2b47bed364aba752c1a232c16d6140fa399`）**：
  - `extensions/volcengine/`（`index.ts`、`models.ts`、`openclaw.plugin.json`）：将标准 API（`volcengine` -> `/api/v3`）与订阅套餐（`volcengine-plan`）拆分为同一厂商模块下的两个接入面，并通过 `modelsDev` 声明映射 `volcengine` 与 `volcengine-coding-plan`。
  - `extensions/ollama/src/setup-model-selection.ts`：通过 `/api/show` 补齐本地 Ollama 模型的真实上下文长度，不依赖手写表。
- **`https://models.dev/api.json` 实测（2026-12-05）**：
  - `volcengine` (`https://ark.cn-beijing.volces.com/api/v3`, 19 模型)
  - `volcengine-coding-plan` (`https://ark.cn-beijing.volces.com/api/coding/v3`, 14 模型)
  - `alibaba-cn` (`https://dashscope.aliyuncs.com/compatible-mode/v1`, 58 模型) / `alibaba` (`https://dashscope-intl.aliyuncs.com/compatible-mode/v1`, 47 模型) / `alibaba-coding-plan-cn` (`https://coding.dashscope.aliyuncs.com/v1`, 6 模型)
  - `zhipuai-coding-plan` (`https://open.bigmodel.cn/api/coding/paas/v4`, 3 模型) / `zhipuai` (`https://open.bigmodel.cn/api/paas/v4`, 19 模型)
  - `deepseek` (`https://api.deepseek.com`, 4 模型)
  - `ollama-cloud` (`https://ollama.com/v1`, 30 模型)

## 候选对比

| 议题 | 候选方案 | 取舍结论 |
|---|---|---|
| 提供商声明归属 | ① 留在 `frontend/provider-presets.ts`，服务端另维护映射表 vs ② 在 `shared/providers/catalog/` 建立前后端共享的纯声明式注册表，按厂商/分组拆分文件 | 选 ②。消除前后端配置漂移，新增提供商只需加一份声明即可同步获得设置页预设、路由解析与 `models.dev` 水合。 |
| 火山方舟接入形态 | ① 仅保留 Agent Plan 预设 vs ② 独立模块 `shared/providers/catalog/volcengine.ts` 同时提供 `ark-plan`（Agent Plan 订阅，保留 `agent-plan` / `volcengine-plan` 别名）与 `volcengine`（标准 `/api/v3` OpenAI 兼容接口） | 选 ②。订阅版与按量标准版端点和鉴权/模型发现机制不同，分开声明既防误用按量端点，又支持用户按需选标准 API。 |
| 非 `/v1` 版本路径（`/v3`、`/v4`） | ① 给每个厂商写特例分支 vs ② 在 `resolver.ts` 通用识别尾部 `/v\d+` 版本段，已有版本段时直接拼 `/models` 与 `/chat/completions` | 选 ②。一次修通火山方舟 `/api/v3`、智谱 `/api/paas/v4`、百炼 `/compatible-mode/v1` 及其他版本化网关，零厂商特判。 |
| 本地 Ollama 上下文窗口 | ① 仅依赖 `/v1/models`（无窗口字段）或 `models.dev` vs ② 对本机回环 Ollama 端点在 `/v1/models` 缺窗口时并发探测 `/api/show` 提取真实 `model_info["*.context_length"]` 与 `num_ctx` | 选 ②。本地量化/微调模型名不一定在 `models.dev` 中，`/api/show` 是 Ollama 官方真源，失败静默降级不影响非 Ollama 端点。 |

## 结论与理由

1. **建立 `shared/providers/catalog/` 单一真源**：
   - `types.ts`：`ProviderCatalogEntry` 契约（含 `id`、`aliases`、`category`、`protocol`、`baseUrl`、`authScheme`、`apiKeyEnv`、`discovery`、`fallbackModels`、`modelsDevIds`、`hostPatterns`、`planPathPattern`）。
   - `volcengine.ts`：独立抽离火山方舟（`ark-plan` Agent Plan + `volcengine` 标准版）。
   - `china.ts`：阿里云百炼（`dashscope`）、智谱 GLM（`zhipu`）、DeepSeek（`deepseek`）。
   - `local.ts`：Ollama（`ollama`）、LiteLLM（`litellm`）。
   - `global.ts`：Google Gemini（`gemini`）、OpenAI（`openai`）、OpenRouter（`openrouter`）、Anthropic（`anthropic`）。
   - `index.ts`：静态聚合 `PROVIDER_CATALOG` 与 `findProviderCatalogEntry` / `resolveCatalogModelsDevIds`。
2. **前后端统一消费**：
   - 服务端 `models-dev-index.ts` 直接基于 `PROVIDER_CATALOG` 解析 `modelsDevIds` 与主机规则，去除重复的硬编码判断。
   - 服务端 `resolver.ts` 兼容 `/v\d+` 版本后缀路径；`discovery.ts` 为本机 Ollama 补充 `/api/show` 上下文窗口读取。
   - 前端 `provider-presets.ts` 与 `provider-dialog.tsx` 直接由 `PROVIDER_CATALOG` 生成分组预设按钮（国内与套餐 / 本地推理 / 国际主流），补齐中英文 i18n。

## 验证与回退条件

- **验证**：
  - 单元测试覆盖：`shared/providers/catalog/` 注册表完整性、火山方舟标准版 `/api/v3` 与阿里云百炼 `/compatible-mode/v1` 路径解析、Ollama `/api/show` 动态上下文窗口提取、`models.dev` 通过目录自动匹配 `volcengine`/`volcengine-coding-plan`/`alibaba-cn`/`zhipuai-coding-plan`/`deepseek`、前端 `provider-presets.test.ts` 与设置页测试。
  - 全量门禁：`npm run check`、`npm run check:headers`、`npm run build`、`npm run build:desktop`、`npm test`。
- **回退**：纯声明式目录与发现增强，无 SQLite 变更，兼容所有既有 `ProviderEndpoint` 与本地密钥文件，可直接按提交回退。
