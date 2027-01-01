# ATELIER-148 · Codex 原生命令和技能

## 范围与依据

在 [本机引擎](2027-01-01-local-engines.md) 的受控 Codex 0.180.0 连接上读取技能、额度，分叉空闲线程，并让用户在发送时选择技能和协作模式。依据 [OpenAI App Server 协议](https://developers.openai.com/codex/app-server/)、[openai/codex 的协议定义](https://github.com/openai/codex/tree/main/codex-rs/app-server-protocol) 及本机 `codex app-server generate-json-schema` 的普通与 `--experimental` 两份产物。普通字段可直接调用，`turn/start.collaborationMode` 需要初始化时声明 experimentalApi。只有会话连接启用这一能力。

## 选择与防护

- 继续使用现有握手、模型与生效配置复核、请求超时、受控进程组和拒绝未授权回调。无须增加 SDK 或启动交互终端。额度仅取已用比例和时间窗，不回传账号标识和付费信息。CLI 不提供额度时明确报告不可用。
- 允许原生插件运行会重新带入外部 MCP 和 hooks。保留受控模式，使用 `config/read` 中已启用插件的单版本缓存目录，仅传其规范化的 skills 目录给 `skills/extraRoots/set`，由原生 `skills/list` 判断技能是否可用。拒绝越界链接和不明确的多个缓存版本。返回前端的只有名称、描述。消息中的技能路径来自本次可信列表。禁用或未知技能不产生原生 skill 输入。
- 发送时把 /plan 或 /default 前缀映射到原生模式，保留 CLI 内置指令。对话不匹配命令时直接按文本发送。分叉前核验线程 ID、工作目录和分页轮次状态，回包再检查源与目标、目录、沙箱和审批策略。宿主负责排除并发运行及持久绑定。
- 失败、超时、中止统一由现有传输回收，禁止自动重试分叉。回退时关闭命令入口并撤回输入映射，无需修改 CLI 配置。

## 验证

用隔离 HOME、禁外网 Linux 命名空间及本机 Responses 回环实测 0.180.0。启用示例插件但关闭插件运行时，技能目录注册前后配置摘要相同，重新启动后目录不会自动生效。回环请求出现指定技能正文与 Codex 内置 Plan Mode，跨进程再次读取线程和轮次后可以 fork。无账号时 rateLimits 请求被拒绝，使用协议替身验证额度正常分支。未调用付费模型。

### 2027-01-01 补充验证

远程安装的插件可能没有本地配置键。受控进程关闭插件时 `plugin/installed` 为空。自动模式另开一个只读目录连接，禁用 hooks、shell、apps 和用户配置的外部 MCP，仅允许 initialize、initialized、account/read 和 plugin/installed，拒绝启动线程或执行请求。按已安装、已启用以及原生 localVersion 筛选缓存，明确禁用优先。执行连接始终保持插件关闭。实测在原项目发现 15 个 Superpowers 技能，发送前解析 `$superpowers:requesting-code-review` 得到对应原生 skill 输入及已安装版本路径，没有向模型发起请求。
