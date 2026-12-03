# 火山方舟 Agent Plan 订阅 Provider 预设与模型画像

## 问题与范围

用户当前订阅火山方舟 Agent Plan（Medium 档），希望在 atelier 中把该订阅直接作为模型提供方使用，而不是手动拼装自定义 Provider。手填配置存在三类容易出错的点：

1. Agent Plan 的订阅额度只认专属 Base URL（Anthropic 协议 `https://ark.cn-beijing.volces.com/api/plan`，OpenAI 协议 `https://ark.cn-beijing.volces.com/api/plan/v3`）；误用按量付费的 `https://ark.cn-beijing.volces.com/api/v3` 不会抵扣订阅额度，会产生额外费用。
2. Agent Plan 的专属 API Key 与火山方舟平台 API Key 不同，混用会导致鉴权失败或计费错误。
3. 项目现有 `openai-models` 发现逻辑只对以 `/v1` 结尾的 OpenAI Base URL 正确；方舟的 `/api/plan/v3` 会被拼成 `/api/plan/v3/v1/models`，因此订阅接入必须使用静态模型列表。

本轮范围：在设置页「扩展模型提供方」增加「火山方舟 Agent Plan」快捷预设；为 Agent Plan 文本模型补充模型画像；不新增协议、不改动模型解析与传输层。

## 查阅来源

- 火山方舟 Agent Plan · Claude Code：<https://ark.volcengine.com/region:cn-beijing/docs/agent-plan-personal-claude-code>
  - `ANTHROPIC_BASE_URL` 为 `https://ark.cn-beijing.volces.com/api/plan`，`ANTHROPIC_AUTH_TOKEN` 使用 Agent Plan 专属 API Key，模型可填 `ark-code-latest` 或 Model Name。
  - 部分模型支持 1M 上下文，需在模型名后追加 `[1m]` 后缀（如 `deepseek-v4.1-flash[1m]`），并配置 `CLAUDE_CODE_AUTO_COMPACT_WINDOW`。
- 火山方舟 Agent Plan · 其他工具：<https://ark.volcengine.com/region:cn-beijing/docs/agent-plan-personal-other-tools>
  - Anthropic 兼容地址 `https://ark.cn-beijing.volces.com/api/plan`；OpenAI 兼容地址 `https://ark.cn-beijing.volces.com/api/plan/v3`。
  - 明确说明 Agent Plan 专属 API Key 与方舟平台 API Key 不同。
- 火山方舟 Agent Plan · 套餐概览（2026-12-03 读取）：<https://ark.volcengine.com/region:cn-beijing/docs/agent-plan-personal-plan-overview>
  - 套餐分 Small / Medium / Large / Max；文本模型在 Small 及以上均可用（`kimi-k3` 仅 Medium 及以上）。
  - 文本模型的上下文窗口、最大输出与输入模态表；其中 `glm-5.4`、`glm-5.3`、`glm-5.3-flash`、`deepseek-v4.1-flash`、`deepseek-v4.1-flash-economy`、`deepseek-v4-flash`、`deepseek-v4-pro`、`kimi-k3.1-pro`、`kimi-k3`、`kimi-k2.8-preview` 支持 1M 上下文。
- 火山方舟 Coding Plan（对照）：<https://ark.volcengine.com/region:cn-beijing/docs/coding-plan-enterprise-ai-other-tools>
  - Coding Plan 使用 `/api/coding` 与 `/api/coding/v3`，同样提示不要使用 `/api/v3`。本轮不为其增加预设。
- 项目既有实现：`shared/providers.ts`（ProviderEndpoint 契约）、`server/modules/providers/resolver.ts`（地址归一化）、`server/modules/runs/run-environment.ts`（`ANTHROPIC_BASE_URL` 注入）、`shared/model-profiles.ts`（模型画像与 `[1m]` 后缀解析）。

## 候选对比

### 接入方式

1. 只保留手工自定义 Provider：改动最小，但用户仍会踩 `/api/v3` 计费陷阱与发现方式错误，无法体现「专门支持订阅」。
2. 增加一次性快捷预设（选择）：预设固定协议、Base URL、鉴权方式、环境变量名与 Medium 可用模型清单，用户只需粘贴专属 Key。复用现有 Provider 契约与路由，无新增运行时分支。
3. 新增内置「托管订阅」类型，做 OAuth/订阅态查询与自动模型发现：方舟未公开模型目录 API，需要额外鉴权与配额查询，超出当前需求，且与既有「自定义 Provider」架构重复。

选择 2。

### 协议选择

Agent Plan 同时提供 Anthropic 与 OpenAI 兼容协议。

- Anthropic Messages：主对话零中转直连（`RunEnvironment` 把 Provider Base URL 作为 `ANTHROPIC_BASE_URL`），单轮任务经 `resolveMessagesEndpoint` 得到 `/api/plan/v1/messages`，与官方 Claude Code 接入路径一致（选择）。
- OpenAI Responses：方舟支持 Responses API，主对话经内置桥接可用；但多一层回环桥、单轮与主对话路径不同，且订阅场景没有明显收益。
- OpenAI Chat Completions：主对话经桥可用，但单轮 `OpenAIChatTransport` 的地址拼接会对 `/api/plan/v3` 追加 `/v1/chat/completions`，导致 Git 提交建议、提示词增强等 404。不作为预设协议。

### 上下文窗口

官方要求追加 `[1m]` 后缀才启用 1M 上下文。项目画像已支持 `[1m]`/`[200k]` 后缀解析与自动压缩窗口推导，因此：

- 基础模型画像不声明 1M 上下文，避免用户在未加后缀时获得过大的自动压缩阈值。
- 用户需要 1M 时按官方写法在模型 ID 后追加 `[1m]`，画像自动生效。

## 结论与理由

- 新增预设 `ark-plan`：Anthropic Messages、`https://ark.cn-beijing.volces.com/api/plan`、`Authorization: Bearer`、`ARK_API_KEY`、静态模型列表。静态列表覆盖 Agent Plan Small/Medium 可用文本模型，默认首选 `ark-code-latest`。
- 设置弹窗在选中该预设时展示订阅专属提示：使用 Agent Plan 专属 Key，不要改用 `/api/v3`。
- `shared/model-profiles.ts` 增加方舟原生模型族的保守画像：
  - `ark-code-latest`、`doubao-seed-*`：`vendor: 'volcengine'`。
  - `kimi-*`：`vendor: 'moonshot'`。
  - `deepseek-v4.1-flash*`：沿用 `deepseek` 厂商语义。
  - 仅录入套餐表明确给出的最大输出与输入模态，不猜测推理/思考能力。
  - 既有 `glm-*`、`deepseek-v4-flash`、`deepseek-v4-pro` 继续沿用现有厂商画像，不被本次套餐表覆盖，避免影响其他 Provider 的同名模型。
- 预设与表单映射抽到纯模块 `provider-presets.ts`，便于独立单测；设置卡片只负责渲染与提交。

## 订阅内置联网搜索路由修正（同日追加）

### 问题与范围

用户希望关闭自建 SearXNG，改用 Agent Plan 内置的豆包搜索。核对真实 AppConfig（`.data/atelier.sqlite` 的 settings）发现两个阻断点：

1. `webSearch.provider` 当前为 `searxng`（`http://localhost:8888`），该模式只会调用 SearXNG，永远不会落到模型托管搜索。
2. 即便把模式切到 `model`，`gateway-search.ts` 的 `resolveSearchTarget` 也不会选方舟：
   - 非 Anthropic 画像模型经 `anthropic-messages` 提供时会先触发 `isProxiedNonAnthropic` 分支，优先借道已启用且有可用凭据的 `google-gemini` Provider（用户本地确有该 Provider 与密钥）。
   - `glm-*`（zhipu）、`deepseek-*`（deepseek）命中 `NO_HOSTED_SEARCH_VENDORS` 拒绝名单；该名单针对的是智谱/DeepSeek 官方直连端点，不应作用于方舟订阅端点。

### 查阅来源

- Agent Plan 豆包搜索：<https://ark.volcengine.com/region:cn-beijing/docs/agent-plan-personal-search>。Agent Plan 专属 API Key 调用，套餐内 AFP 抵扣；需先在控制台 Harness 开启豆包搜索抵扣。
- Agent Plan / Coding Plan 的 Claude Code 文档均说明：通过 Messages API 接入可原生使用 Web Search，豆包搜索承接并额外发起模型总结请求。
- 项目实现：`server/gateway-search.ts` 的 `searchGateway`（auto/model 模式）、`resolveSearchTarget`、`supportsDirectHostedSearch`。

### 结论与理由

- 新增端点白名单 `HOSTED_SEARCH_ENDPOINTS`：仅 `ark.cn-beijing.volces.com` 的 `/api/plan`、`/api/coding` 路径视为「自身实现服务端网页搜索」的 Anthropic 兼容端点；按量计费的 `/api/v3` 不在其中。
- `supportsDirectHostedSearch` 对该白名单端点直接放行，不受模型厂商画像与 `NO_HOSTED_SEARCH_VENDORS` 影响；`resolveSearchTarget` 对该端点跳过 Gemini/OpenAI 借道分支，保证搜索请求落在订阅额度内。
- 用户侧配置改为 `webSearch.provider = 'model'`（界面文案「仅使用模型托管搜索」），此时 SearXNG 地址、Tavily/Brave 密钥均不参与路由；确认稳定后再停掉本地 SearXNG 进程。

### 验证和回退

- 单测 `tests/gateway-search.test.ts` 新增用例：方舟订阅端点在 glm/doubao 模型下均优先返回 `agent-plan`，且 `/api/v3` 不享受白名单；该文件 17/17 通过。
- 用用户真实 AppConfig（只读 SQLite）调用 `resolveSearchTarget`，四个模型（`doubao-seed-2.1-lite`、`glm-5.4`、`deepseek-v4-pro`、`ark-code-latest`）均解析到 `https://ark.cn-beijing.volces.com/api/plan`，未发起网络请求。
- 真实端点验收仍需用户确认控制台已开启豆包搜索抵扣后，发一次带联网的对话。
- 回退：移除白名单与两处判断即恢复原借道/拒绝逻辑；设置页切回 `searxng` 模式即恢复独立后端。

## 验证和回退

- 单元测试：
  - `provider-presets.test.ts` 校验预设字段、Base URL 不含 `/api/v3`、静态模型清单包含 `ark-code-latest` 与 `deepseek-v4.1-flash`。
  - `provider-llm-client.test.ts` 校验新增模型画像、`[1m]` 后缀上下文，以及 `resolveMessagesEndpoint('https://ark.cn-beijing.volces.com/api/plan')` 得到 `/api/plan/v1/messages`。
- 全量门禁：`npm run check`、`npm run check:headers`、`npm test`、`npm run build`。
- 真实端点验收需用户提供 Agent Plan 专属 API Key：添加预设后在模型选择器选择 `ark-plan:ark-code-latest`，跑一轮主对话与一次 Git AI 提交建议，确认不触发 `/api/v3` 计费。
- 回退：删除该预设 Provider 即回到主网关/Magpie 路线；删除新增模型画像规则不影响既有厂商画像。
