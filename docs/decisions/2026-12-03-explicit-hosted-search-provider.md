# 联网搜索显式托管提供商选择

## 问题与范围

模型托管搜索的承接方此前完全由 `resolveSearchTarget()` 隐式决定：主模型 Provider 自身支持则用它，否则按 `google-gemini → openai-responses → anthropic-messages` 借道其他已启用 Provider，最后回退主网关。用户在设置界面看不到也无法指定「模型托管搜索到底由谁执行」，硬编码的厂商能力判断与隐式借道混在一起，难以理解和排查。

本轮在不改变默认行为的前提下，增加用户可显式固定托管搜索承接 Provider 的配置。独立搜索后端（SearXNG/Tavily/Brave）不在本次范围。

## 候选对比

1. 在 UI 复制一份厂商能力判断过滤 Provider：规则会与 `supportsDirectHostedSearch`、`NO_HOSTED_SEARCH_*`、方舟端点白名单重复，必然漂移。否决。
2. 新增独立「搜索 Provider」实体与密钥：与现有 Provider 配置重复建设，用户需要维护两套端点。否决。
3. 复用现有 `ProviderEndpoint`，服务端导出可用清单、UI 只做选择（选择）：能力事实仍只有服务端一份，配置落在已有 `webSearch` 契约上，默认空值保持全部历史行为。

## 结论与理由

### 契约

- `shared/providers.ts`：`webSearchConfigSchema` 增加可选 `hostedProviderId`（复用 `providerEndpointIdSchema`，并把该 schema 声明上移到 webSearch schema 之前避免 TDZ）。旧配置无该字段，零迁移。

### 服务端（`server/gateway-search.ts`）

- 新增 `listHostedSearchProviders(config)`：唯一的可用清单来源，过滤条件为已启用、鉴权可用（`providerHasUsableAuth`）且 `supportsDirectHostedSearch` 通过；硬编码能力规则（拒绝名单、方舟 `/api/plan`、`/api/coding` 白名单）继续只存在于本文件。
- `resolveSearchTarget()` 最前面增加显式分支：`hostedProviderId` 有值时只在指定 Provider 上解析，找不到/已停用/无密钥/不支持托管搜索均抛 `GATEWAY_SEARCH_UNAVAILABLE`，**不静默回退**；`webSearch.model` 覆盖对所有协议生效（此前仅 Gemini/OpenAI 候选函数消费它，Anthropic 路径忽略，属于顺带修正的不一致）。
- 未设置该字段时，既有分支顺序与行为完全不变。

### 配置链路

- `GatewayService.configInfo()` 下发 `hostedSearchProviders`；`update()` 持久化前校验 ID 必须命中启用中的 Provider，否则 `INVALID_WEB_SEARCH`；`testWebSearch()` 草稿归一化透传同一字段。
- `frontend/src/api/types.ts` 的 `ConfigInfo` 增加对应可选字段。

### 前端

- 联网搜索卡片在 auto/model 模式下展示「托管搜索提供商」Select，首项为「自动（跟随当前模型与默认回退）」，选项由纯函数 `hosted-search-options.ts` 的 `buildHostedSearchOptions()` 构建；独立后端模式下隐藏（该模式托管搜索不参与路由）。
- 选择随表单保存；选回自动即省略字段，等价清空。新增 3 个中英双语 i18n 词条。

## 验证和回退

- `tests/gateway-search.test.ts` 新增两组用例：显式固定压过主模型自身路由、四类非法选择报错、model 覆盖对 Anthropic 协议生效、`listHostedSearchProviders` 过滤结果、无字段时隐式路由不变；`GatewayService.update` 拒绝未知 ID 且可正常持久化/清空。该文件 19/19 通过。
- `frontend/src/features/inspector/hosted-search-options.test.ts` 2/2 通过；`check:i18n`、`check:architecture`、`check:ui`、`check:headers`、`check:query`、frontend `tsc`、`npm run build` 均通过。
- 真实端点验收仍需用户的 Agent Plan Key 与控制台豆包搜索抵扣开关。
- 回退：删除 `hostedProviderId` 字段与 `resolveSearchTarget` 显式分支即恢复纯隐式路由；历史数据无该字段，天然兼容。

## 关联

- 同日前置改动：[2026-12-03-volcengine-agent-plan-provider.md](./2026-12-03-volcengine-agent-plan-provider.md)（方舟订阅端点白名单与预设）。
