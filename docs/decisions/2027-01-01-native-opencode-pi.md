# ATELIER-163 · OpenCode 与 Pi 的原生文本会话

延续 [OpenCode ACP](2027-01-01-opencode-acp.md) 和 [Pi RPC](2027-01-01-pi-rpc.md) 的授权范围。对照 [OpenCode ACP](https://opencode.ai/docs/cli/acp/)、本仓 @agentclientprotocol/sdk 2.16.1 的 session/prompt 结果及 [Pi RpcClient](https://github.com/earendil-works/pi/blob/main/packages/coding-agent/src/modes/rpc/rpc-client.ts) 与本机 1.11.0 的 rpc.md。继续使用原有受监督子进程和事件存储，不新增数据库、SDK 或常驻服务。

| 操作     | OpenCode 2.6.7                                         | Pi 1.11.0                                            |
| -------- | ------------------------------------------------------ | ---------------------------------------------------- |
| 选择模型 | 按 ACP model 配置选项校验，恢复后核对选中值            | get_available_models 与 set_model 按提供方和 ID 确认 |
| 追问     | session/resume，忽略历史重放                           | 私有会话文件和 get_state 确认，缺失拒绝              |
| 停止     | session/cancel 后等 cancelled                          | abort 后等 agent_settled.aborted                     |
| 用量     | 只认本轮 prompt 的明确计数，缺失留空，不以窗口占用推算 | assistant message_end 用量，结算单独判断             |
| 能力降级 | 保留拒绝工具的独立 ACP 配置，无项目 MCP                | 无工具、扩展和项目配置的 RPC                         |

原生终端支持的斜杠命令、工具、权限切换与扩展不在已授权文本通道内。新建及当前会话均明确提示边界。模型目录不代表已登录，变更不改写已提交轮次。终态或选模未确认时不能显示成功，不自动重放、不切换提供方。仅在断网命名空间内使用临时 HOME 和回环替身验证两轮、停止和异常结果。回退本次变更即可恢复旧提示和事件处理，保留原生会话。

## 验收证据

Linux x64，空 HOME、独立数据目录，网络命名空间仅启用回环。ATELIER_TEST_OPENCODE=1 和 ATELIER_TEST_PI=1 下执行 tests/interop/opencode.test.ts、pi.test.ts 和 native-usage.test.ts。两个真实客户端均从 loopback/fixture 切换到 loopback/next，第二轮本地请求含第一轮历史，第三轮收到文本后中止。未使用个人凭据、在线推理或菜单安装件。

- ACP v1 的稳定 PromptResponse 只要求 stopReason。额外计数由协议替身验证，输入剔除缓存后分别存储，若总数不符则忽略。未推断账户余额。
- Pi 无上游用量时会填全零，实测不再将其记录为完整计量。用替身验证多条消息合计、缺失结束标记、重试不完整、溢出和缓存字段。只有确认终态才写入。
- Chromium 在中文浅色和英文深色下检查引擎边界，使用 HTTP 替身验证编辑器切换、命令与引用输入提示和草稿恢复。内置选择器不启用原生终端命令。原生历史无法复核时提示新建会话。
