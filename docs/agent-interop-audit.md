# 已实现能力从声明到调用的审计

2027-01-01 · [方案](agent-interop.md) · [补强任务](agent-interop-tasks.md) · [逐项注册快照](evidence/agent-interop/registration.json)

## W1 验收补充

在仓库根运行 `node --import tsx scripts/checks/agent-interop/reachability.mts` 输出对账报告。运行 `node --import tsx --test tests/interop/reachability.test.ts` 另查已审计工具、SDK 和动作基线及重名反例。合入时 25 项编辑态、17 项只读态可见，撤权和未安装均为 0。报告中的注册结果不代表已调用插件方法。

新安装校验现已拒绝同包重名和保留名。下文是开工时的缺口快照。IA05 已补齐运行时目录的重名处理，IA11 已注册悬停和文档符号。Codex 通过受控 MCP 调用获准的工具，插件只读工具须另行启用。参见[用户指南](guides/agent-interop.md)和[安装件验收](evidence/agent-interop/acceptance/runtime.md)。

## 结论与证据范围

在 `origin/main@35d04dc57b3c77c871eba73706fce12b9745cce2` 导出源码，读取八个示例清单、工作台动作聚合和插件权限矩阵。调用真实 Zod 清单解析器和两类注册函数，模拟安装记录、项目启用、授权、Worker 和存储存在，以捕获器替代 SDK 工具构造。未启动用户插件、读取私人数据或调用真实模型。独立只读审查复核了运行时路径。此处的“注册”只说明处理器进入列表，不能推出 Worker 可运行、模型已发现或调用成功。

| 插件              |                  声明 | 编辑模式注册 | 只读注册 | 只读时隐藏       |
| ----------------- | --------------------: | -----------: | -------: | ---------------- |
| Agent Guard       |              Worker 2 |            2 |        2 | 无               |
| API Studio        |              Worker 7 |            7 |        5 | 发请求、运行集合 |
| Code Explorer IDE |              Worker 2 |            2 |        2 | 无               |
| Git Release Pilot |              Worker 3 |            3 |        2 | 写变更日志       |
| Notify Hub        |            无工具声明 |            0 |        0 | 不推断为遗漏     |
| Project Memory    |              Worker 4 |            4 |        2 | 记忆写入、删除   |
| Task Runner       |              Worker 3 |            3 |        2 | 运行脚本         |
| Todo Kanban       |             Storage 4 |            4 |        2 | 保存、删除       |
| 合计              | 21 Worker + 4 Storage |           25 |       17 | 8 项按策略隐藏   |

全部停用后为 0。这里采用注册器的编辑与非编辑分支，并非四个权限档全部端到端通过。八个示例包没有互相重名。现有声明可见性基线应按工具身份及原因比较，避免新增一个工具恰好掩盖另一个丢失。

## 已复现的缺口

### 同名声明会静默消失 · IA03、IA04、IA05

1. [清单解析](../shared/plugins/external-manifest.ts)校验各自的命名格式，[包验证](../server/modules/plugins/external/package-validator.ts)要求对应权限。[运行装配](../server/modules/runs/mcp-tools/index.ts)先注册内置工具，再注册 Storage、Worker。
2. [Storage](../server/modules/plugins/external/storage-mcp-tools.ts#L163) 和 [Worker](../server/modules/plugins/external/worker-mcp-tools.ts#L136) 都用裸名去重。碰撞直接跳过，用户不知道为什么工具不在。已有 [T10](../tests/workbench-plugins-t10.test.ts#L379) 要求插件不能覆盖内置工具，必须保留。
3. 同包样本取 Project Memory，在 contributes.storageTools 加 Todo Kanban 的首个只读声明并改名为 memory_remember。Schema 通过，编辑态 5 条只注册 4 条，同名的 Storage 先占位。跨包样本复制 Project Memory、改 ID 和描述，声明 8 条只注册 4 条。反转列表后，首个处理器的描述随之改变。快照 fixtures 保存两种结果。样本未安装，未执行写入。
4. 建议同包新声明报错、旧包仍可加载且冲突项隔离，跨包以来源身份区分，保留无冲突旧别名。歧义旧调用返回冲突并要求重选，不能凭顺序决定执行者。管理员查看冲突详情，模型只看到自己获准的能力。

### 底层可用但尚未作为工具提供 · IA11

[宿主诊断 API](../shared/plugins/host-sdk/workbench.ts#L140) 和 [语言服务调度](../server/modules/lsp/manager/navigation-dispatch.ts#L253) 均支持 getHover、getDocumentSymbols。[现有 Agent 注册](../server/modules/runs/mcp-tools/lsp-tools.ts)仅包含诊断、定义和引用。建议新增 lsp_hover、lsp_document_symbols，只读、项目相对路径、限定返回体、复用工作树解析并响应取消。语言服务器不支持时返回明确原因。符号树需限制层级和节点数。暂不开放任意文档同步、关闭文档或清空全项目诊断。

### 原生引擎没有通用入口 · IA01、IA05、IA06、IA09

[工具类型](../server/modules/runs/mcp-tools/types.ts#L179)依赖 Claude SDK，[注册出口](../server/modules/runs/mcp-tools/index.ts#L50)返回进程内服务。外部智能体不能直接使用该对象。[PreToolUse](../server/modules/runs/tools/hooks.ts#L184)清除不可信票据并在授权后签发，[调用门禁](../server/modules/runs/tools/invocation-gate.ts)核销。新的桥接若直接调用 handler，会漏掉这段前置验证。标准 MCP 与 Claude 入口必须共用权威授权与调用记录。

## 不能按缺失工具处理的项目

- [14 项插件权限描述](../shared/plugins/capabilities.ts)控制插件访问宿主。[工作台 SDK](../frontend/src/app/plugins/host-sdk/workbench-sdk-guard.ts)把一部分编辑器扩展方法合并守卫。诊断桥另有项目和生命周期处理。既有 [LSP 决策](decisions/2026-12-20-phase2b2-lsp-manager-monaco-editor-and-bridge.md#L118)和运行时授权是否一致需要 IA04 用缺权、切项目和停用测试核实。这里没有证明所有方法都通过独立权限检查。
- [16 个静态动作](../shared/actions/index.ts)中 3 个声明给 LLM，分别是 open_git_ai_commit、open_workbench_panel、open_snippet_studio。[工作台注册器](../server/modules/runs/mcp-tools/workbench-action-tools.ts)按开启状态和上下文过滤。另 13 个是 UI 动作，含 Git 推送、拉取、新建终端和更新全部插件，不能因具备处理器就自动开放。插件 slots、Worker 内部 RPC、快捷键和编辑器事件同理。
- [终端注册](../server/modules/runs/mcp-tools/terminal-tools.ts)已有列表、快照、多终端等待和输入。输入需编辑模式、命令权限、非重试；[执行期](../server/modules/runs/mcp-tools/terminal/input-tool.ts#L137)拒绝子代理写人工终端。窗口尚未附着、终端忙、人工输入密码是运行条件，不是漏注册。
- [mcp_discover](../server/modules/runs/mcp-tools/discovery/catalog.ts)只索引已挂载且获准的外部服务，工具还可能由 [ToolSearch 延迟披露](../server/modules/runs/mcp-tools/disclosure-policy.ts)。单一搜索结果不能用作全部能力清单。ATELIER-2 衡量召回，ATELIER-63 管外部目录，本模块不重复实现。

## 如何持续查漏

IA04 的基准测试按以下规则重建快照。使用 Node 24+ 和锁定依赖，按文件名排序后读 examples/plugins/*/atelier-plugin.json，用 externalPluginManifestSchema.parse 解析。将 id、manifest、grantedPermissions 取自清单，listInstalled 返回这组记录，isEnabled 分别返回 true 和 false。向空工具数组依次运行 registerExternalPluginStorageTools 与 registerExternalPluginWorkerTools，custom 捕获 name 和 description。分别比较 edit、非 edit、全部停用，再加入上述两组变体。动作按 allWorkbenchActions 的 exposure 与 llmToolName 核对。对照真实权限和包摘要另跑集成样本。

下一步对每个候选保留来源、稳定身份、声明、处理器、公开名、有效档位、不可用原因、实际调用证据和负责卡。区分未声明、缺 handler、未装配、授权隐藏、延迟披露、引擎不支持、生命周期失效、调用失败和仅 UI。用删除 handler、重复名、撤权和未安装做反向测试。当前没有逐一执行全部第三方插件、外部 MCP 服务和所有 UI 回调，未知项保持未验证。
