# Copilot CLI 1.0.129 的 ACP 只读接入

2027-01-01 · [IA14 / ATELIER-102](../agent-interop-tasks.md#ia14) · [宿主与权限边界](2027-01-01-agent-interop.md) · [代理身份](2027-01-01-interop-transport.md)

## 范围与依据

会话路由已有每轮工厂和权限服务，工具目录已有只读诊断，缺少能协商版本、恢复原生会话并安全使用该工具的 ACP 客户端。只支持 Linux x64 下明确指定的专用 CLI 和独立 HOME，不替用户安装、登录或改写全局配置。

- 采用 [agentclientprotocol/typescript-sdk](https://github.com/agentclientprotocol/typescript-sdk) 的 Apache-2.0 npm 包 @agentclientprotocol/sdk 2.16.1，稳定 v1 入口复用既有 Zod。核对 dist/v1/stable/bindings.js 的 ClientApp、ClientContext.request，dist/core/stream.js 的 ndJsonStream 和 dist/core/jsonrpc.js 的 Connection.receive、shutdown。SDK 负责帧、请求关联与未知方法拒绝，部分响应只透传，宿主另校验使用字段、输入预算和回执。按 [会话建立](https://agentclientprotocol.com/protocol/v1/session-setup) 和 [轮次取消](https://agentclientprotocol.com/protocol/v1/prompt-turn) 处理加载与取消。
- [anomalyco/opencode v2.6.7](https://github.com/anomalyco/opencode/tree/v2.6.7/packages/cli/src/acp) 的 service.ts、sessions.ts registerMcp、services/standalone.ts makeEndpoint 经后台服务挂载工具。隔离实测 ACP 协商和 tools/list 成功，代理直接父进程与 CLI 不同。保留 IA09 的内核校验，排除此版本。
- [GitHub Copilot CLI ACP](https://docs.github.com/en/copilot/reference/copilot-cli-reference/acp-server) 及本机 1.0.129 的 help acp、permissions、providers-env 说明 stdio、BYOK 和按启动参数限制工具。该样本只作黑盒验证。独立 HOME 和仅回环网络中，无凭据 session/new 返回 -32000。本地 OpenAI 协议替身实测 CLI 直接启动代理，指定 --available-tools=atelier-lsp_diagnostics 时模型请求只含该项。实际权限请求含工具 ID、参数和单次选项。保留 Claude 与 Codex 入口。

## 结论与预审

单个 EngineFactory 每次创建独立的进程组、ACP 客户端和受监督 MCP 通道。CLI 的工作目录按宿主会话、工作区及路径隔离在专用 HOME 下，避免直接加载项目钩子。LSP 仍由宿主在真实项目内校验和执行。独立配置必须由可信宿主明确指定，运行时不继承调用环境、不开放文件或终端回调，关闭内建服务、遥测、自更新和自定义指令。只允许经过实测的工具名与来源版本，不将选择工具当作授权。

先校验 CLI 和协议，再向 session/new 或经目录核验的 session/load 提供一次性代理。探测只开临时空会话读取模型和权限，不发提示，不提供工作台代理。禁用自动审批和模型自动选择。加载回放不进入当前轮。只对匹配同一轮操作与完整参数的诊断请求允许人工单次审批，应用批准前再核验授权。取消、撤权、消息错投、审批迟到、超限和断线均不得继续授权。运行时负责释放代理、超时、待答请求和进程组。收到取消回执才确认已停止，未确认的结果由路由标为需核对。

## 验证与回退

运行 `node --import tsx --test tests/interop/acp.test.ts`。真实 CLI 场景只在独立 HOME、项目、数据根和仅回环的 Linux 网络命名空间下显式传 ATELIER_TEST_ACP_BIN，使用本地响应替身核验模型请求、工具可见性、恢复和取消。协议替身覆盖能力缺失、代理拒绝、错投、撤权和故障。版本、权限或身份不能确认时停止接入并返回公开原因。移除工厂与可用性入口后，历史会话保留只读，禁止静默换引擎。

## 本机验收

系统 /usr/bin/copilot 1.0.129 和 Node 26.13.1 运行真实代理。仅回环的模型替身先请求未列出的 bash，CLI 返回工具不存在。随后选择一次诊断，审批回复由测试驱动提供，真实工具目录经 MCP 查询临时项目并收到 TS7 的 TS2322。新进程恢复相同会话，没有重放旧文本，新轮收到取消回执。未使用真实模型或付费服务。受控输入限普通文本，拒绝命令前缀和文件引用，专用 HOME 必须属当前用户且不允许组或其他用户写入。

```sh
root=$(mktemp -d)
mkdir "$root/home" "$root/tmp"
env -i PATH=/usr/bin:/bin HOME="$root/home" TMPDIR="$root/tmp" ATELIER_TEST_ACP_BIN=/usr/bin/copilot unshare -Urn sh -c 'ip link set lo up && exec /usr/bin/node --import tsx --test tests/interop/acp.test.ts'
```
