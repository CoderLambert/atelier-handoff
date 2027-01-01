# ATELIER-157 · Codex 原生权限、命令与推理强度

## 现状与依据

承接 [Codex 原生命令和技能](2027-01-01-codex-commands.md)。此前受控会话禁用了 shell，固定只读，仅识别工作台 MCP 审批。依据 [OpenAI app-server](https://developers.openai.com/codex/app-server/)、[Codex 沙箱](https://developers.openai.com/codex/agent-approvals-security/)、[openai/codex 协议源码](https://github.com/openai/codex/tree/main/codex-rs/app-server-protocol)，核对本机 0.180.0 的 `app-server generate-json-schema --experimental`、Orca 安装件的权限映射以及真实 CLI 回环请求。

## 决策与权限边界

| 显式选择    | sandbox            | approvalPolicy | approvalsReviewer |
| ----------- | ------------------ | -------------- | ----------------- |
| read-only   | read-only          | on-request     | user              |
| auto        | workspace-write    | on-request     | auto_review       |
| full-access | danger-full-access | never          | user（无需审批）  |

- 不从工作台编辑权限推断原生访问级别。无原生档位的历史排队请求保持 Shell 关闭。升级后的输入栏在新旧会话首次提交时均默认发送原生只读档，可以逐条请求人工授权。自动模式允许 Codex 原生工作区写入，CLI 自行审核升级请求。完全访问可写入工作区以外和使用网络。
- 仅携带原生权限字段的会话执行进程打开原生 Shell，目录探测、技能元数据和分叉保持关闭。继续隔离个人 MCP、插件和 hooks。使用 CLI 原生沙箱，避免另写 shell 执行器。原生单次命令和文件变更须经驱动识别、运行归属校验、手工审批，不接受会话范围授权或附加权限。宿主 MCP 仍需主线程工具记录和逐次批准，自动审核或完全访问不能替代宿主批准。完全访问下 Shell 本身拥有用户权限，工具门禁不能作为系统沙箱。
- 每轮独立启动并在 thread/start 或 thread/resume 明确传入设置。核验实际沙箱、工作目录、网络、可写根和审批配置，发现偏差即关闭，禁止静默提权。使用同一 app-server 重复加载已经活动的线程会得到旧权限，故不复用进程。启动与终态沿用既有超时、取消、进程组及代理回收逻辑。
- 从 model/list 读取模型声明的推理档位及默认值。显式强度必须属于本轮模型，普通请求传 effort，计划模式与默认模式同时指定 settings.reasoning_effort，以免模式覆盖。未选择时沿用原生配置。

## 验证与回退

Linux 隔离 HOME、独立工作目录和仅回环网络，真实 Codex 0.180.0 连接本地 Responses 替身。实测只读提权请求被拒，切换工作区写入与完全访问后分别通过 exec_command 写入临时文件，回环请求记录 high。测试还需核对错误配置、旧会话、恢复降权、取消和宿主 MCP。没有调用付费模型。回退可移除显式参数并恢复原生 Shell 禁用，保持绑定不变。回退无法撤销已执行的文件修改或外部操作。
