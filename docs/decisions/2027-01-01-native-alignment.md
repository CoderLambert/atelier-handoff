# ATELIER-157 · Codex 原生会话选项

[原生 app-server](https://developers.openai.com/codex/app-server/) 的 thread/start、thread/resume、turn/start 和 model/list 是本轮基准。已核对本机 Orca 的三档映射和仓库现有外部引擎、队列、Zod、SQLite JSON 记录。复用既有会话驱动，避免另建 CLI 和凭据通道。自动档是 workspace-write 与 auto_review。完全访问是 danger-full-access 与 never，必须主动选择。原生 Shell 会获得所选沙箱权限，完全访问可影响工作区外文件。宿主 MCP 仍独立授权。

原有 edit 只代表工作台审批，不能自动升级到原生写入。使用独立可选字段保存明确选择，旧会话不推断提权。模型与推理强度以实际目录为准，提交时快照，后续调整不追溯已提交消息。原生 steer 不含这些参数。权限不通过全局网关配置传递，跨引擎请求拒绝。沿用队列意图和运行 JSON，无需更改 SQLite 版本。进程取消和超时继续由受监督传输负责。

验收包括切换和恢复、只读与写入边界、旧记录、模型目录、真实隔离 CLI 回环、组件和全量检查。未合并前仅本地使用隔离数据。回退到原驱动将忽略新字段并恢复只读，不自动重放队列。
