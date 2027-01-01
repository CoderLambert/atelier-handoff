# 多智能体接入与能力共享的并行任务卡

M08 · [ATELIER-88](http://127.0.0.1:8091/atelier/browse/ATELIER-88/) · [技术方案](agent-interop.md) · [注册审计](agent-interop-audit.md) · [可导入草稿](agent-interop-waves.json)

## 认领和合并

- 先认领 Plane，记录最新 origin/main 的实际 Base、SHA、工作树和已有冲突。仅在前置已合入并验收后人工启动。
- 严格 TDD，先复红再最小实现。成熟方案优先，遵守 AGENTS.md、领域规则、路径别名、零循环依赖、400 行软护栏和文件维护头。禁止 any、非空断言、越界编辑与更改原生权限语义。
- 涉及 UI 遵守 DESIGN.md、组件、前端与 shadcn 规则，验证双语、键盘、无头 Chromium 明暗主题及适用的真实 Electron 流程。
- 定向单测和格式、静态检查优先。跨层与权限改动和 Wave 收尾依仓库规则跑 npm run check、npm run check:headers -- --base origin/main 和相关测试，复用有效证据。
- 提交前独立审查，协调者按序合并 sharedAppendPaths。仅获授权后提交并推送到目标分支，回填 PR、SHA、证据与回退。禁止自行付费、发布或启动其他分支。

Plane 为进度来源。W1（PR #290～293）、W2（#298～300、#302）、W3（#303～305、#307）、W4（#309～311）与 W5（#312、#314、#315）已合入 main。W6 的[安装件验收](evidence/agent-interop/acceptance/runtime.md)、[使用说明](guides/agent-interop.md)和[故障恢复](guides/agent-interop-recovery.md)供交付核对。导入草稿保留完整历史分工，续接时跳过已合入任务。完成一个前置后核对所有后继，仅当前置全部通过时人工转 Todo。波次是建议并行窗口，直接前置见下表。每卡都可独立验证，未接完整链路的代码默认不可从产品启动。

工作台导入器只接受波次内的 dependsOnTaskIds。本批没有波内依赖，跨波前置保存在 Plane 的 blocked_by 关系和每张卡的 promptText。导入后仅生成草稿，不会替你校验跨波完成情况。分支遵守项目当前四段规则，按 IA 编号识别任务。不要把 Plane 编号当成本地工单 UUID。

公共入口仅由协调者合并，卡主交补丁和契约测试。IA17 和 IA18 的 shared/i18n/index.ts 按编号依次追加。需要新路径时先回写边界并重新检查同波冲突。单测命令中的 tests/interop/*.test.ts 是各卡首个红测交付物。

| 波次 | 任务          | Plane                                                            | 直接前置                     | 交付                                   |
| ---- | ------------- | ---------------------------------------------------------------- | ---------------------------- | -------------------------------------- |
| W1   | [IA01](#ia01) | [ATELIER-89](http://127.0.0.1:8091/atelier/browse/ATELIER-89/)   | 无                           | 统一工具身份、参数、来源和可见性契约   |
| W1   | [IA02](#ia02) | [ATELIER-90](http://127.0.0.1:8091/atelier/browse/ATELIER-90/)   | 无                           | 定义会话引擎与跨引擎事件协议           |
| W1   | [IA03](#ia03) | [ATELIER-91](http://127.0.0.1:8091/atelier/browse/ATELIER-91/)   | 无                           | 消除插件工具重名静默丢失               |
| W1   | [IA04](#ia04) | [ATELIER-92](http://127.0.0.1:8091/atelier/browse/ATELIER-92/)   | 无                           | 建立声明到执行的能力对账与回归门禁     |
| W2   | [IA05](#ia05) | [ATELIER-93](http://127.0.0.1:8091/atelier/browse/ATELIER-93/)   | IA01、IA03、IA04             | 按来源装配工具目录并保持 Claude 兼容   |
| W2   | [IA06](#ia06) | [ATELIER-94](http://127.0.0.1:8091/atelier/browse/ATELIER-94/)   | IA01、IA02                   | 统一工具调用授权、票据、取消和回执     |
| W2   | [IA07](#ia07) | [ATELIER-95](http://127.0.0.1:8091/atelier/browse/ATELIER-95/)   | IA02                         | 持久化原生会话绑定与委派记录           |
| W2   | [IA08](#ia08) | [ATELIER-96](http://127.0.0.1:8091/atelier/browse/ATELIER-96/)   | IA02                         | 实现 Codex App Server 会话驱动         |
| W3   | [IA09](#ia09) | [ATELIER-97](http://127.0.0.1:8091/atelier/browse/ATELIER-97/)   | IA05、IA06                   | 用标准 MCP 提供单会话受控工具          |
| W3   | [IA10](#ia10) | [ATELIER-98](http://127.0.0.1:8091/atelier/browse/ATELIER-98/)   | IA02、IA05、IA06、IA07、IA08 | 在 Claude 专属装配前选择执行引擎       |
| W3   | [IA11](#ia11) | [ATELIER-99](http://127.0.0.1:8091/atelier/browse/ATELIER-99/)   | IA01、IA05                   | 补齐悬停、文档符号与诊断版本反馈       |
| W3   | [IA12](#ia12) | [ATELIER-100](http://127.0.0.1:8091/atelier/browse/ATELIER-100/) | IA05、IA06                   | 将现有共享终端保护扩展到外部引擎       |
| W4   | [IA13](#ia13) | [ATELIER-101](http://127.0.0.1:8091/atelier/browse/ATELIER-101/) | IA09、IA10、IA11、IA12       | 接通 Codex、MCP 和安装态进程生命周期   |
| W4   | [IA14](#ia14) | [ATELIER-102](http://127.0.0.1:8091/atelier/browse/ATELIER-102/) | IA02、IA09、IA10             | 接入一个可协商能力的 ACP 引擎          |
| W4   | [IA15](#ia15) | [ATELIER-103](http://127.0.0.1:8091/atelier/browse/ATELIER-103/) | IA02、IA06、IA07、IA10       | 实现同项目任务委派、回信和取消         |
| W5   | [IA16](#ia16) | [ATELIER-104](http://127.0.0.1:8091/atelier/browse/ATELIER-104/) | IA13、IA14、IA15             | 组合多引擎入口与受控协作工具           |
| W5   | [IA17](#ia17) | [ATELIER-105](http://127.0.0.1:8091/atelier/browse/ATELIER-105/) | IA07、IA10、IA13、IA14、IA15 | 新建会话选择引擎并展示权限与工具状态   |
| W5   | [IA18](#ia18) | [ATELIER-106](http://127.0.0.1:8091/atelier/browse/ATELIER-106/) | IA02、IA11、IA13             | 把编辑器诊断精确投递到目标会话         |
| W6   | [IA19](#ia19) | [ATELIER-107](http://127.0.0.1:8091/atelier/browse/ATELIER-107/) | IA16、IA17、IA18             | 验证 Linux 安装态跨引擎完整用户流程    |
| W6   | [IA20](#ia20) | [ATELIER-108](http://127.0.0.1:8091/atelier/browse/ATELIER-108/) | IA16、IA17、IA18             | 验证能力缺口、权限隔离、故障清理与回退 |

## W1 · 契约与能力查漏

### IA01

**统一工具身份、参数、来源和可见性契约** · [ATELIER-89](http://127.0.0.1:8091/atelier/browse/ATELIER-89/) · 前置 无

分支 `interop/agent-bridge/feat/tool-contract` · `[atelier:interop-agent-bridge-tool-contract]`

从 CustomToolRegistrar、ToolInvocationGate 和两类插件反推最小 Zod 契约。分离可序列化描述、服务端 handler 和授权上下文，明确身份、短名、隐藏原因与版本。交内置、插件、UI 三个合法样本和消费接口。

- 独占 `shared/tools/interop/**`、`server/modules/runs/capabilities/contract/**`、`tests/interop/tool-contract.test.ts`
- 协调追加 无
- 验收要求　描述可往返且不含 handler、票据或凭据。来源变更生成不同身份，拒绝未知字段和伪造执行上下文。旧名映射不依赖遍历顺序。

```sh
node --import tsx --test tests/interop/tool-contract.test.ts
npm run check:architecture
npx tsc --noEmit
```

### IA02

**定义会话引擎与跨引擎事件协议** · [ATELIER-90](http://127.0.0.1:8091/atelier/browse/ATELIER-90/) · 前置 无

分支 `interop/agent-bridge/feat/engine-contract` · `[atelier:interop-agent-bridge-engine-contract]`

定义 engine、原生会话绑定、能力协商、输入与事件、审批和委派信封。预先发布可取消的假引擎与事件夹具。模型路由与执行引擎分开，禁止把 Claude Query 作为公共返回类型。

- 独占 `shared/sessions/interop/**`、`server/modules/runs/engines/contract/**`、`tests/interop/engine-contract.test.ts`
- 协调追加 无
- 验收要求　旧记录缺字段时沿用 Claude，未知显式引擎报不可用。交错回放两个同名 turn，按会话和运行代次归属，重复结束不反转。

```sh
node --import tsx --test tests/interop/engine-contract.test.ts tests/agent-runtime-adapter.test.ts
npm run check:architecture
npx tsc --noEmit
```

### IA03

**消除插件工具重名静默丢失** · [ATELIER-91](http://127.0.0.1:8091/atelier/browse/ATELIER-91/) · 前置 无

分支 `interop/agent-bridge/fix/name-conflicts` · `[atelier:interop-agent-bridge-name-conflicts]`

用调研的两个冲突样本先复红。新安装包检查同类、跨类及保留名称，存量包可加载并提供冲突诊断。交只读冲突分析器供 IA05 消费，不重写原包或抢占内置名。

- 独占 `shared/plugins/external-manifest.ts`、`server/modules/plugins/external/package-validator.ts`、`server/modules/plugins/external/tool-conflicts/**`、`tests/interop/name-conflicts.test.ts`
- 协调追加 `server/modules/plugins/index.ts`
- 验收要求　同包跨类型、跨插件和内置碰撞各有用例。调换安装顺序，冲突集合不变。无冲突旧包名称和行为保持，权限不足不泄露其他插件。

```sh
node --import tsx --test tests/interop/name-conflicts.test.ts tests/workbench-plugins-t10.test.ts tests/workbench-plugins-external-mcp-permissions.test.ts
npm run check:architecture
npx tsc --noEmit
```

### IA04

**建立声明到执行的能力对账与回归门禁** · [ATELIER-92](http://127.0.0.1:8091/atelier/browse/ATELIER-92/) · 前置 无

分支 `interop/agent-bridge/test/reachability` · `[atelier:interop-agent-bridge-reachability]`

以审计快照建可执行清单。读取真实 manifest、工作台动作、SDK 矩阵及注册函数，区分已声明、已注册、授权过滤、未接桥、仅 UI、冲突和未验证。输出按来源可复核的差异，不拿固定总数当门禁。

- 独占 `scripts/checks/agent-interop/**`、`tests/interop/fixtures/inventory/**`、`tests/interop/reachability.test.ts`
- 协调追加 `scripts/checks/knip-ratchet.json`（仅收紧插件入口的未使用类型基线）
- 验收要求　删除一个应注册 handler 或制造同名即失败。只读、停用、UI 专属和未安装不误报。首轮锁定已知重名样本，IA05 修复后收紧；复用 #63，不另造搜索目录。

```sh
node --import tsx --test tests/interop/reachability.test.ts tests/workbench-actions-mcp.test.ts tests/lsp-mcp-tools.test.ts
npm run check:architecture
```

## W2 · 工具、授权、存储和原生驱动

### IA05

**按来源装配工具目录并保持 Claude 兼容** · [ATELIER-93](http://127.0.0.1:8091/atelier/browse/ATELIER-93/) · 前置 IA01、IA03、IA04

分支 `interop/agent-bridge/refactor/catalog` · `[atelier:interop-agent-bridge-catalog]`

以 LSP 作样板，再接入终端、工作台、插件和其余既有注册族。一次声明生成按运行过滤的描述及 handler，并保留 Claude SDK 投影。接入 IA03 诊断，允许有唯一身份的跨插件长名消歧，停止静默跳过。

- 独占 `server/modules/runs/capabilities/catalog/**`、`server/modules/runs/mcp-tools/index.ts`、`server/modules/runs/mcp-tools/types.ts`、`server/modules/plugins/external/worker-mcp-tools.ts`、`server/modules/plugins/external/storage-mcp-tools.ts`、`tests/interop/catalog.test.ts`、`scripts/checks/agent-interop/**`、`server/modules/runs/capabilities/claude/**`
- 协调追加 无
- 验收要求　IA04 对账通过。25 个样本与只读差集逐名一致；冲突长名稳定、旧名歧义拒绝。compact、计划、侧聊、无项目、撤权与延期发现无扩大。和 #63 协调注册入口。

```sh
node --import tsx --test tests/interop/catalog.test.ts tests/run-mcp-tools.test.ts tests/mcp-deferred-disclosure.test.ts tests/workbench-plugins-t10.test.ts
npm run check:architecture
npx tsc --noEmit
```

### IA06

**统一工具调用授权、票据、取消和回执** · [ATELIER-94](http://127.0.0.1:8091/atelier/browse/ATELIER-94/) · 前置 IA01、IA02

分支 `interop/agent-bridge/feat/dispatch` · `[atelier:interop-agent-bridge-dispatch]`

复用 PermissionService 和现有票据门禁。由可信连接解析调用方和运行代次，校验参数、授权、审批后基线、一次性执行、输出脱敏分页与审计。为 Claude hooks 和标准 MCP 提供同一窄接口。

- 独占 `server/modules/runs/capabilities/dispatch/**`、`server/modules/runs/tools/invocation-gate.ts`、`server/modules/runs/tools/call-recorder.ts`、`tests/interop/dispatch.test.ts`、`server/modules/runs/capabilities/authorization/**`
- 协调追加 无
- 验收要求　调换参数、伪造 actor、撤权、插件升级、超时、断线、取消竞态、重复请求均不能多执行。拒绝后工具零副作用，允许后只落一次终态。

```sh
node --import tsx --test tests/interop/dispatch.test.ts tests/controlled-write-bash-approval.test.ts tests/permission-tiers-phase3.test.ts
npm run check:architecture
npx tsc --noEmit
```

### IA07

**持久化原生会话绑定与委派记录** · [ATELIER-95](http://127.0.0.1:8091/atelier/browse/ATELIER-95/) · 前置 IA02

分支 `interop/agent-bridge/feat/binding` · `[atelier:interop-agent-bridge-binding]`

按最新迁移序号新增绑定、委派和消息去重记录，运行时单写。保存引擎、作用域、原生 ID 和非敏感配置引用；提供原子认领、删除、恢复及旧库读取接口，和 #87 核对序号。

- 独占 `server/db/schema/interop/**`、`server/db/repositories/interop/**`、`server/db/migrations/*interop*`、`server/modules/sessions/interop/**`、`tests/interop/binding.test.ts`、`server/db/mappers/interop/**`
- 协调追加 `server/db/connection.ts`、`server/store.ts`
- 验收要求　旧库升级、备份恢复、重复导入、同一原生会话冲突、过期代次、删除和崩溃重开均有隔离 SQLite 测试。未知状态不重派，库和日志无令牌。

```sh
node --import tsx --test tests/interop/binding.test.ts tests/session-evidence-resume.test.ts
npm run check:architecture
npx tsc --noEmit
```

### IA08

**实现 Codex App Server 会话驱动** · [ATELIER-96](http://127.0.0.1:8091/atelier/browse/ATELIER-96/) · 前置 IA02

分支 `interop/agent-bridge/feat/codex` · `[atelier:interop-agent-bridge-codex]`

复用现有模型目录握手经验。实现长连接、分帧校验、恢复分页、增量、插话、原生审批、MCP 交互、取消及退出。隔离测试只用临时 HOME 和模拟 Responses。

- 独占 `server/modules/runs/engines/codex/**`、`server/modules/gateway/codex-model-catalog.ts`、`server/infra/agent/codex/**`、`tests/interop/codex.test.ts`
- 协调追加 无
- 验收要求　在已测 CLI 0.180.0 上恢复同一线程、交错通知、审批拒绝、截断帧、断线、进程回收和 interrupted 终态均可复现。缺失 CLI 和不支持版本有明确降级。

```sh
node --import tsx --test tests/interop/codex.test.ts tests/gateway-models.test.ts
npm run check:architecture
npx tsc --noEmit
```

## W3 · 受控传输、运行调度与原子能力

### IA09

**用标准 MCP 提供单会话受控工具** · [ATELIER-97](http://127.0.0.1:8091/atelier/browse/ATELIER-97/) · 前置 IA05、IA06

分支 `interop/agent-bridge/feat/mcp-stdio` · `[atelier:interop-agent-bridge-mcp-stdio]`

用现有 SDK 实现 stdio 子进程代理与 Linux 私有本地通道。服务端持有唯一工具实例，按连接绑定运行，支持 tools/list、tools/call、取消、输出上限和撤销。仅开放已验收能力。

- 独占 `server/modules/runs/capabilities/stdio/**`、`server/infra/agent/interop-channel/**`、`tests/interop/mcp-stdio.test.ts`
- 协调追加 无
- 验收要求　标准 MCP 客户端可列、调、取消。过期、重放、其他会话、重连旧连接和未识别委派者不能写入。拒绝请求无副作用，断开后无锁、孤儿进程或明文凭据。

```sh
node --import tsx --test tests/interop/mcp-stdio.test.ts tests/workbench-plugins-external-mcp-permissions.test.ts
npm run check:architecture
npx tsc --noEmit
```

### IA10

**在 Claude 专属装配前选择执行引擎** · [ATELIER-98](http://127.0.0.1:8091/atelier/browse/ATELIER-98/) · 前置 IA02、IA05、IA06、IA07、IA08

分支 `interop/agent-bridge/refactor/runner` · `[atelier:interop-agent-bridge-runner]`

将引擎选择放在 resume、原生子代理和 Bash 特有逻辑之前，保留 Claude 原路径。将事件映射到已有轨迹和取消处理，提供会话级工厂，不在 Runner 持有共享活动连接。与 #1、#64、#87 核对交界。

- 独占 `server/modules/runs/runner/**`、`server/modules/runs/engines/claude/**`、`server/modules/runs/sdk/runtime-adapter.ts`、`server/modules/runs/tools/hooks.ts`、`server/modules/runs/engines/router/**`、`tests/interop/runner.test.ts`
- 协调追加 无
- 验收要求　同项目 Claude/Codex 并行无串流或抢占审批；切换模型不改引擎。重启、取消、计费未知、旧分叉及不支持操作各有断言。未接完整权限时生产入口保持关闭。

```sh
node --import tsx --test tests/interop/runner.test.ts tests/agent-runtime-adapter.test.ts tests/run-mcp-tools.test.ts
npm run check:architecture
npx tsc --noEmit
```

### IA11

**补齐悬停、文档符号与诊断版本反馈** · [ATELIER-99](http://127.0.0.1:8091/atelier/browse/ATELIER-99/) · 前置 IA01、IA05

分支 `interop/agent-bridge/feat/lsp` · `[atelier:interop-agent-bridge-lsp]`

将已有 getHover 和 getDocumentSymbols 显式声明为受控只读工具。给诊断附带来源、新鲜度和可核对版本；缓存不等价于全项目。沿用 LspManager、工作区解析和取消。

- 独占 `server/modules/runs/mcp-tools/lsp-tools.ts`、`server/modules/runs/mcp-tools/lsp/**`、`server/modules/lsp/manager/interop/**`、`tests/interop/lsp.test.ts`、`tests/interop/fixtures/lsp/**`
- 协调追加 `server/modules/runs/mcp-tools/disclosure-policy.ts`
- 验收要求　真实临时 TS 项目返回 TS2322，修复后刷新。悬停和符号可达，空、超时、缓存、工作树错配、越界路径和过期文档可区分，Markdown 不作指令执行。

```sh
node --import tsx --test tests/interop/lsp.test.ts tests/lsp-mcp-tools.test.ts tests/lsp-navigation-and-highlights.test.ts
npm run check:architecture
npx tsc --noEmit
```

### IA12

**将现有共享终端保护扩展到外部引擎** · [ATELIER-100](http://127.0.0.1:8091/atelier/browse/ATELIER-100/) · 前置 IA05、IA06

分支 `interop/agent-bridge/fix/terminal` · `[atelier:interop-agent-bridge-terminal]`

把终端快照和输入绑定会话与终端代次，明确子代理和来源不明时拒写。保留插件开关、忙碌、密码、人工接管与审批后复核。不要把 runInTab 当任意 shell 接口。

- 独占 `server/modules/runs/mcp-tools/terminal/**`、`server/modules/runs/mcp-tools/terminal-tools.ts`、`server/modules/terminal/agent/**`、`tests/interop/terminal.test.ts`
- 协调追加 无
- 验收要求　隔离真实 PTY 完成附着、固定算术命令、快照和多终端等待。未附着、错会话、重试、只读、子代理、审批后切换和密码提示都零写入；终止等待不杀用户终端。

```sh
node --import tsx --test tests/interop/terminal.test.ts tests/terminal-agent-input.test.ts tests/terminal-agent-observer.test.ts
npm run check:architecture
npx tsc --noEmit
```

## W4 · 原生接入与跨引擎协作

### IA13

**接通 Codex、MCP 和安装态进程生命周期** · [ATELIER-101](http://127.0.0.1:8091/atelier/browse/ATELIER-101/) · 前置 IA09、IA10、IA11、IA12

分支 `interop/agent-bridge/feat/codex-host` · `[atelier:interop-agent-bridge-codex-host]`

把受控代理注入当次 Codex，复用宿主数据锁和进程监督，提供受控新会话与能力查询 API。显式区分 Codex 原生工具和共享工具的实际审批覆盖，验证通过前限制开放档位。禁止写全局配置。 以 IA02 的完整路由契约给 IA17/18 提供测试夹具；稳定后交 IA16 串行接线。

- 独占 `server/runtime/interop/**`、`server/modules/runs/engines/codex/**`、`server/runtime/core-services.ts`、`server/modules/runs/engines/router/**`、`desktop/host/lifecycle/interop/**`、`scripts/linux/interop/**`、`tests/interop/codex-host.test.ts`、`server/http/interop/**`、`scripts/desktop/interop/**`
- 协调追加 `server/app.ts`、`server/http/runtime-routes.ts`、`desktop/host/lifecycle/runtime.mts`
- 验收要求　无用户凭据临时根完成 CLI 建连、一次只读工具、拒绝及受控 PTY、断线和重启。同名 MCP 配置拒绝覆盖，缺二进制不阻塞旧会话。安装件定位代理且退出无孤儿进程。

```sh
node --import tsx --test tests/interop/codex-host.test.ts tests/controlled-readonly-native.test.ts
npm run check:architecture
npx tsc --noEmit
```

### IA14

**接入一个可协商能力的 ACP 引擎** · [ATELIER-102](http://127.0.0.1:8091/atelier/browse/ATELIER-102/) · 前置 IA02、IA09、IA10

分支 `interop/agent-bridge/feat/acp` · `[atelier:interop-agent-bridge-acp]`

选定并锁定官方 TypeScript SDK 与一个明确版本的真实 CLI 样本。初始化协商后传入受控 MCP，处理 prompt、update、权限、取消、加载和缺失能力。默认不另开文件或终端旁路。

- 独占 `server/modules/runs/engines/acp/**`、`server/infra/agent/acp/**`、`tests/interop/acp.test.ts`
- 协调追加 `package.json`、`package-lock.json`
- 验收要求　协议替身覆盖有无恢复、MCP 拒绝、未知请求、取消和权限撤销；记录真实 CLI 握手与工具可见性。无对应能力时界面能解释，不声称所有品牌兼容。

```sh
node --import tsx --test tests/interop/acp.test.ts
npm run check:architecture
npx tsc --noEmit
```

### IA15

**实现同项目任务委派、回信和取消** · [ATELIER-103](http://127.0.0.1:8091/atelier/browse/ATELIER-103/) · 前置 IA02、IA06、IA07、IA10

分支 `interop/agent-bridge/feat/collaboration` · `[atelier:interop-agent-bridge-collaboration]`

基于 IA07 原子认领，复用队列和执行槽。实现可授权的列表、派发、发送、等待、结果、状态、取消，区分接收与完成。仅分享显式摘要、文件引用和成果，独立处理子任务授权。

- 独占 `server/modules/runs/collaboration/**`、`server/modules/message-queue/interop/**`、`tests/interop/collaboration.test.ts`
- 协调追加 无
- 验收要求　双向回信不重复执行。循环委派、跨项目、超预算、父取消、子失败、收件人忙、目录占用、重复消息和重启未知副作用都有确定结果。

```sh
node --import tsx --test tests/interop/collaboration.test.ts tests/session-evidence-resume.test.ts
npm run check:architecture
npx tsc --noEmit
```

## W5 · 组合与交互

### IA16

**组合多引擎入口与受控协作工具** · [ATELIER-104](http://127.0.0.1:8091/atelier/browse/ATELIER-104/) · 前置 IA13、IA14、IA15

分支 `interop/agent-bridge/feat/composition` · `[atelier:interop-agent-bridge-composition]`

协调接入 ACP、会话目标、诊断信封及协作服务。委派工具逐项注册和校验，不允许递归扩权。提供按范围过滤后的可见性与不可用原因，接通能力对账门禁。

- 独占 `server/runtime/interop/**`、`server/runtime/core-services.ts`、`server/modules/runs/mcp-tools/collaboration/**`、`server/modules/runs/mcp-tools/index.ts`、`server/modules/runs/engines/router/**`、`server/modules/runs/capabilities/catalog/**`、`server/http/interop/**`、`tests/interop/composition.test.ts`、`server/modules/message-queue/interop/**`
- 协调追加 `server/http/runtime-routes.ts`、`scripts/checks/architecture.mts`
- 验收要求　Claude 与 Codex 双向交接并回传结果；ACP 不支持项不暴露。关闭各开关后恢复既有行为，授权主体不明则拒绝敏感入口。原生子代理和跨引擎任务没有互相冒用。

```sh
node --import tsx --test tests/interop/composition.test.ts tests/mcp-discovery.test.ts tests/run-mcp-tools.test.ts
npm run check:architecture
npx tsc --noEmit
```

### IA17

**新建会话选择引擎并展示权限与工具状态** · [ATELIER-105](http://127.0.0.1:8091/atelier/browse/ATELIER-105/) · 前置 IA07、IA10、IA13、IA14、IA15

分支 `interop/agent-bridge/feat/selector` · `[atelier:interop-agent-bridge-selector]`

按 IA02 API 样例开发引擎选择、模型联动、能力状态、审批来源、任务进度和取消。对已有会话提供带审阅摘要的新会话入口。复用 #80 会话归属，未集成时只依赖目标 ID。 提供经授权的新建/选择协作目标、发送、结果回看及不可用原因，消费 IA13 夹具，实际联调等 IA16。

- 独占 `frontend/src/features/chat/interop/**`、`frontend/src/use-query/interop/**`、`frontend/src/api/interop/**`、`frontend/src/features/chat/composer/engine-picker/**`、`shared/i18n/catalogs/interop/**`、`tests/interop/selector.test.ts`
- 协调追加 `frontend/src/features/chat/composer/toolbar.tsx`、`shared/i18n/index.ts`
- 验收要求　隔离双会话草稿、流式、审批与取消。键盘和明暗双主题中英文下验证不可用、登录缺失、只读及隐藏能力。UI 不显示其他会话的工具或隐私数据。

```sh
node --import tsx --test tests/interop/selector.test.ts
npm run check:architecture
npx tsc -p frontend/tsconfig.json
npm run check:ui
npm run check:i18n
```

### IA18

**把编辑器诊断精确投递到目标会话** · [ATELIER-106](http://127.0.0.1:8091/atelier/browse/ATELIER-106/) · 前置 IA02、IA11、IA13

分支 `interop/agent-bridge/feat/editor-handoff` · `[atelier:interop-agent-bridge-editor-handoff]`

从现有直接发给 AI 路径捕获目标会话、工作树、模型版本和选中诊断。提供当前或新会话目标、预览和过期提示；只带批准片段。适配空闲、运行中与需排队三种状态。 与 IA17 只共享 IA02 的目标类型，禁止依赖其未合并代码。

- 独占 `frontend/src/components/code/monaco-lsp/commands.ts`、`frontend/src/components/code/monaco-lsp/handoff/**`、`frontend/src/components/code/monaco-lsp/__tests__/handoff.test.ts`、`frontend/src/app/plugins/host-sdk/diagnostic-handoff/**`、`shared/i18n/catalogs/diagnostic-handoff/**`、`tests/interop/editor-handoff.test.ts`
- 协调追加 `shared/i18n/index.ts`
- 验收要求　切换焦点、目标删除、未保存内容、旧版本、重复点击和非 LSP marker 不串发、不抹草稿。成功后可按路径重新查询并区分陈旧缓存。双语双主题验证。

```sh
node --import tsx --test tests/interop/editor-handoff.test.ts frontend/src/components/code/monaco-lsp/__tests__/ai-fix-prompt.test.ts
npm run check:architecture
npx tsc -p frontend/tsconfig.json
npm run check:ui
npm run check:i18n
```

## W6 · 桌面与故障验收

### IA19

**验证 Linux 安装态跨引擎完整用户流程** · [ATELIER-107](http://127.0.0.1:8091/atelier/browse/ATELIER-107/) · 前置 IA16、IA17、IA18

分支 `interop/agent-bridge/test/acceptance` · `[atelier:interop-agent-bridge-acceptance]`

真实 Electron 窗口验证引擎选择、编辑器报错、授权终端、插件工具、跨引擎协作、撤权及重启。记录进程、延迟、内存和输入负载。复用有效门禁，协调 Wave 收尾。只提交测试和证据，缺陷退回归属卡。

- 独占 `tests/e2e/interop/**`、`scripts/e2e/interop/**`、`docs/evidence/agent-interop/acceptance/**`、`tests/interop/acceptance.test.ts`
- 协调追加 无
- 验收要求　分别标注模拟传输、真实 CLI、实际模型、安装件。错误→修复→复查，拒绝或停止后无二次执行。全链路零错投、零越权、零孤儿；未获授权的真实模型验证列为未验。

```sh
node --import tsx --test tests/interop/acceptance.test.ts
npm run check:architecture
npm run check
npm test
npm run desktop:build
npm run check:bundle
```

### IA20

**验证能力缺口、权限隔离、故障清理与回退** · [ATELIER-108](http://127.0.0.1:8091/atelier/browse/ATELIER-108/) · 前置 IA16、IA17、IA18

分支 `interop/agent-bridge/test/resilience` · `[atelier:interop-agent-bridge-resilience]`

独立审查权限和取消，注入连接断开、迟到回执、插件更新、权限降低、磁盘恢复和工具碰撞。复核目录差异及受影响项目；演练按引擎停用和备份恢复。

- 独占 `tests/interop/faults/**`、`docs/evidence/agent-interop/resilience/**`、`docs/guides/agent-interop-recovery.md`、`tests/interop/resilience.test.ts`
- 协调追加 无
- 验收要求　同命令换参数、跨会话复用、审批后撤权、未知执行结果、无响应进程和版本不匹配全部可复现。旧 Claude 会话可继续，未确认副作用无自动重放；保留原始日志和处置手册。

```sh
node --import tsx --test tests/interop/resilience.test.ts tests/workbench-plugins-external-mcp-permissions.test.ts tests/terminal-agent-input.test.ts
npm run check:architecture
```
