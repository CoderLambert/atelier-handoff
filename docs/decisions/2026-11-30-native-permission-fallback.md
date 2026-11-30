# 本机信任运行的 SDK 权限回调

## 问题与范围

本机信任运行在 `buildRunSdkToolOptions` 中保留受控模式的无条件 deny 回调。`nativeSdkOptions` 仅覆盖工具允许列表、权限模式和提示，未覆盖回调；编辑 `.git/info/exclude` 时实际收到“请使用工作台提供的受控工具。”。用户于本轮明确确认：SDK 交给宿主裁决的本机信任请求直接允许。

## 查阅来源与候选对比

- 官方权限文档：https://code.claude.com/docs/en/agent-sdk/permissions 。工具允许列表不等于跳过所有检查；宿主使用 `canUseTool` 返回权限决定。
- 项目锁定 `@anthropic-ai/claude-agent-sdk` 0.3.332 的 `sdk.d.ts`（Options / CanUseTool / PermissionResult）：保留 `permissionMode: default`，对宿主收到的请求返回 allow 和原始输入。
- 已读项目 `server/modules/runs/live-plan-sdk.ts` 的允许回调实现及 `server/native-harness.ts` 的原生工具配置。不引入依赖或自建权限引擎；这是已有 SDK 接入的局部修复，无需复用另一套外部权限实现。
- 候选：维持统一 deny（违背已选模式）；全局 bypassPermissions（扩大改动范围）；仅 native 分支直接 allow（采用）。

## 结论与边界

普通运行的回调根据 native 区分：native 返回 allow 与未修改的输入，受控模式维持原 deny。提案回调的提前返回优先级不变。不启用 bypassPermissions，不改变 SDK hooks、显式禁用工具、运行资格校验或工具集合。资格校验仍由既有创建运行流程负责；这是本机信任相对交互式原生 CLI 的明确自动许可语义，用户已授权。

## 验证与回退

单元测试覆盖本机信任、受控、提案优先级；真实锁定 SDK + 回环模型验证普通文件和隔离项目 `.git/info/exclude` 编辑，不调用付费模型。执行 check、test、build；失败保留输出。源码改动不会热替换既有 SDK 连接，安装态切换另需构建及验证。回退为恢复原回调，已有数据格式无变化。
