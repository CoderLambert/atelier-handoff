# 多 Provider 模型路由、传输兼容与密钥存储

## 问题与范围

工作台原先把模型解析散落在 Shunt 与 Magpie 的前缀判断中，只能走 Anthropic Messages 协议。本轮把模型选择统一为 `<providerId>:<modelId>`、`magpie:<modelId>` 与主网关模型三种路线，并支持自定义 OpenAI Chat Completions 兼容端点、模型发现、独立 API Key 与跨厂商模型画像。

范围包括：`shared/model-profiles.ts`、`shared/providers.ts`、`server/modules/providers/*`、运行环境与 Git/文本增强等单轮请求调用点。不改变主对话只走 Anthropic Messages 协议的边界；OpenAI Chat 仅用于轻量单轮任务。

## 查阅来源

- OpenAI Chat Completions API：[docs](https://developers.openai.com/api/reference/resources/chat)。文档明确 `max_tokens` 已废弃且不兼容 o 系列模型，应使用 `max_completion_tokens`；o1 及更新模型用 `developer` 消息替代 `system`；未提供 `thinking` 请求参数。
- DeepSeek Chat Completions：[API](https://api-docs.deepseek.com/api/create-chat-completion/)、[思考模式](https://api-docs.deepseek.com/guides/thinking_mode/)。`max_tokens` 支持 1–393,216；`thinking: { type: "enabled" | "disabled" }` 优先于 `reasoning_effort`；`reasoning_effort` 接受 `none/low/high/max`，`medium` 与 `xhigh` 映射到 `high`；未文档化 `max_completion_tokens`。
- 本项目既有实现：`shared/model-profiles.ts` 承担厂商画像；`server/modules/providers/resolver.ts` 是唯一路线解析入口；`server/modules/providers/secret-store.ts` 已是 0600 独立文件。

## 候选对比

### 输出长度字段

1. 每个 Provider 增加显式 `maxTokensField` 配置：最灵活，但要求用户理解厂商差异，且设置页与校验面扩大。
2. 按 `ModelProfile.vendor` 自动选择：OpenAI 厂商使用 `max_completion_tokens`，其他（DeepSeek、LiteLLM 代理的未知模型）保留 `max_tokens`。模型名已能可靠推导厂商，未知模型走兼容性更好的旧字段。
3. 一律使用 `max_completion_tokens`：OpenAI 正确，但 DeepSeek 文档未支持，可能直接 400。

选择 2。厂商判断来自已有画像，不新增用户配置；未知厂商保持 `max_tokens`，失败时可通过 Provider 模型名修正画像。

### 思考与推理强度

DeepSeek 文档确认 `thinking` 字段；OpenAI 未提供该字段。因此 OpenAI Chat 仅在 DeepSeek 画像下发送 `thinking: { type: "disabled" }`。OpenAI 厂商的 `reasoning_effort` 将 `xhigh`/`max` 收敛为 `high`，避免发送未文档化档位；DeepSeek 保留原值（其文档已定义映射）。o1 及更新模型使用 `developer` 角色承载系统提示，其余 OpenAI 模型继续使用 `system`。

### 密钥存储

1. 系统钥匙串（项目已依赖 `@napi-rs/keyring`）：不落明文，但 Linux 无桌面密钥环或 headless 环境不可用，且需要处理解锁失败。
2. 数据目录内独立 `provider-secrets.json`，0600 原子写入：与现有单写者数据根一致，可离线读取，失败面小；代价是明文静态存储。

选择 2，并补两道保护：损坏或不可读的文件先改名为 `.corrupt-<timestamp>` 保留证据，再允许写入新文件；改名失败则进入只读模式，拒绝覆盖。该选择可在后续增加钥匙串后端时替换，文件格式带 `formatVersion`。

### 路线解析一致性

`resolveEffectiveModelRoute` 负责可用性（关闭/未配置返回结构化错误）；`resolveModelTarget` 只负责把已确定的路线映射为协议、地址、认证与画像。后者按全部 Provider 解析引用，避免“Provider 已关闭时把 `provider:model` 发给主网关”的静默回退。调用方必须先经过前者。

## 结论与理由

- 厂商差异由 `ModelProfile` 承担，传输层不读取用户配置开关。
- OpenAI Chat 只接受可验证转换的文本与图片内容块、Anthropic 形状的工具定义；其他内容块在发送前抛 `unsupported-input`，不把无效载荷交给上游。
- Git 提交草稿不继承全局对话 effort，只使用请求显式传入的值；统一解析器保留 runs/侧聊的继承语义。
- Provider 配置与密钥写入按“先密钥、后配置”执行；配置落盘失败时回滚本次密钥变更，避免半更新。

## 验证和回退

- 单元测试覆盖：OpenAI 与 DeepSeek 的输出长度字段、reasoning effort 收敛、developer 角色、非法内容块拒绝、已关闭 Provider 的显式路线、损坏密钥文件隔离与配置失败回滚。
- 全量门禁：`npm run check`、`npm test`、`npm run build`。
- 仍待真实端点验收：OpenAI 官方、DeepSeek Chat、LiteLLM 各一次轻量请求，确认字段被接受。未完成前，OpenAI Chat 直连只视为协议级验证，不宣称实际模型可用。
- 回退：删除 Provider 配置即回到主网关/Magpie 路线；密钥文件可删除，应用会在下次写入时重建。若传输兼容出现上游拒绝，可先切回 Anthropic Messages 兼容端点。
