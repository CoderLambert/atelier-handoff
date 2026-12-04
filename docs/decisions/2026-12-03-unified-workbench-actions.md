# 工作台统一动作契约、单一意图通道与受控 LLM 面板桥接

## 问题与范围

工作台 V1 快捷入口（`2af8a3d`）跑通了面板入口派生、定时任务动态投影与 Git 模块自发现，但在跨层扩展与交互可靠性上存在以下限制：

1. **双端契约与扫描机制冲突**：V1 依赖前端 Vite 的 `import.meta.glob('../../features/**/quick-actions.ts', { eager: true })` 且直接引用 `lucide-react` 图标组件，Node 运行时（`NodeNext`）无法共享该契约，且缺少静态门禁拦截重型依赖打穿首屏代码分割。
2. **面板子视图分裂与 Git 重挂载缺陷**：Git 子视图定义外挂在 `quick-actions/registry.ts`；同时 `use-workspace-panel.ts` 每次带 `tab` 打开 Git 均重新生成 `selectionId`，导致 `<GitBoard key={selectionId}>` 整棵组件树卸载重挂载，丢失已打开的文件标签和滚动位置。
3. **跨面板意图竞态与状态边界违规**：`window.__atelierPendingPanelAction` + 裸 `CustomEvent` 缺乏项目/会话归属校验，违背 `.claude/rules/state.md` 的单一权威信号通道约定；且 `use-git-quick-commit.ts` 在 `useGitFiles` 尚未返回时若立即消费意图，会将加载态误判为“无待提交变更”。
4. **快捷键双轨、原生视图遮挡与高危脚本防误触**：`quick-action-launcher.tsx` 用裸 `window.addEventListener('keydown')` 监听 `Ctrl/Cmd+Shift+K`，绕过了 `ShortcutHost`（焦点位于 Electron 原生 `WebContentsView` 时失效、IME 组词或停用快捷键时仍触发）；右下角反馈浮窗会被右侧原生网页视图物理遮盖；高危定时脚本（如关机、`rm -rf`）缺少二次确认保护。
5. **LLM 工具扩展边界**：需允许桌面会话内的 Agent 在受控前提下打开右侧工具面板或唤起提交确认，同时不得破坏 Prompt Cache、不得绕过 `atelierTicket` 票据校验，也不得在 SSE 断线重连时重放历史界面动作。

## 查阅来源

- 项目内部规范与既有决策：[右侧工具面板决策](2026-11-27-right-tool-panels.md)、[界面国际化决策](2026-11-22-ui-i18n.md)、[Git 快速提交决策](2026-12-02-git-quick-ai-commit.md)、[本地脚本定时任务决策](2026-12-02-script-scheduled-tasks.md)。
- 成熟开源项目对照：
  - **VS Code**（`microsoft/vscode`，`src/vs/platform/actions/common/actions.ts` 的 `MenuRegistry` / `registerAction2`）：动作声明层仅保存纯可序列化的命令 ID、标题词条键、图标枚举（`ThemeIcon` ID）、排序权重 `order` 与 `when` 上下文表达式，与具体视图实现及快捷键绑定表分层解耦。
  - **Claude Agent SDK & MCP 规范**（`@anthropic-ai/claude-agent-sdk@0.3.332`、`@modelcontextprotocol/sdk@1.32.2`）：工具列表在单次会话内保持静态 Schema 有助于命中前缀 Prompt Cache；动态数据库实体通过固定参数化工具（如已有的 `list_scheduled_tasks` / `trigger_scheduled_task`）寻址，而非按行动态生成工具名。

## 候选对比

| 维度 | 候选方案 A | 候选方案 B（采用） | 取舍理由 |
|---|---|---|---|
| **动作注册与发现** | 保留 `features/**/quick-actions.ts` 的 `import.meta.glob` 并在后端另建一套注册表 | `shared/actions/` 纯元数据静态聚合（`index.ts`）+ `check-architecture.mts` 漏聚合与唯一 ID 门禁 + `check-import-boundaries.mts` 白名单与 ≤120 行限制 | `shared/` 在 `NodeNext` 下无 `import.meta.glob` 且禁止 `node:fs`；静态聚合配合构建期 AST/目录核验兼具双端共享、零首屏体积泄漏与零漏登记风险 |
| **跨面板动作意图** | 独立模块级单例 `PanelIntentBus`（`Map` + 15s 定时器 GC） | Redux `workspace` slice 单一槽位 `panelIntent`（含 `requestId`、`projectId`、`sessionId`）+ 面板就绪后显式 `acknowledgePanelIntent` | 严格遵循 `.claude/rules/state.md`（与 `composerFocus` 一致），无定时器竞态，支持慢懒加载并在切项目/会话时确定性清理 |
| **高危脚本防误触** | 新增 SQLite `v28` 迁移为 `scheduled_tasks` 表加列 | `shared/schedules.ts` 纯函数 `isHighRiskScheduleScript` + 前端按任务 `localStorage` 确认覆盖映射 + `Dialog`（`role="dialog"`）二次确认 | 保持 SQLite `user_version=27` 不变，支持随时无损回退代码而不会触发旧版 `Database schema is newer than this application` 启动阻断；同时 `role="dialog"` 自动联动 `use-native-browser-slot.ts` 隐藏原生网页视图防遮挡 |
| **LLM 动作接入与投递** | 将数据库 `schedules` 逐条展开为独立 Tool，并通过普通 `store.event` 无条件触发前端动作 | `schedules` 继续复用静态 `schedule-tools.ts`；仅将 `shared/actions` 中 `exposure` 含 `'llm'` 的静态动作经 `CustomToolRegistrar` 注册，按运行模式裁剪，并通过 `'sse.client'` 在线探测 + `event.id > initialCursor` 防回放过滤 | 保护 Prompt Cache 命中率、复用 `atelierTicket` 与 `chainDepth` 防环，杜绝 Telegram 会话误暴露 UI 工具及 SSE 断线重连回放历史弹窗 |

## 结论与理由

1. **共享契约层（`shared/actions/`）**：
   - 拆分 `types.ts`（定义 `UiMessageKey`、`ActionIconName`、`QuickActionCondition`、`WorkbenchAction` 与条件类型工厂 `defineAction`）、领域动作文件（`git.ts`、`panels.ts`）与聚合入口 `index.ts`；不修改已达 300 行上限的 `shared/types.ts`。
   - 当 `exposure` 包含 `'llm'` 时，TypeScript 编译期强制要求工具名、`llmDescription`（中英文皆可，须写清动作语义、触发时机与边界）与 `riskLevel`，且带参 `inputShape` 须为每个字段提供 `.describe(...)`。
2. **面板与状态层（`frontend/src/panel-sdk.ts`、`use-workspace-panel.ts`、`store.ts`）**：
   - `PanelManifest` 新增可选 `views`，收回 Git 三子视图定义；`useWorkspacePanel` 在同项目切换 Git `tab` 时复用 `selectionId`/`instanceId` 实现无损切 Tab，并导出统一的 `openPanel` 以精简 `workspace.tsx` 行数。
   - Redux `workspace` slice 管理 `panelIntent`，`useGitQuickCommit` 等待 `statusReady` 后再消费意图，对无变更、冲突或存在未恢复多提交计划的场景给出明确双语提示。
3. **快捷键、键盘流与防遮挡（`shared/shortcuts.ts`、`shortcut-host.tsx`、`quick-action-launcher.tsx`）**：
   - 将 `'quickActions.open'`（默认 `Mod+Shift+KeyK`，导航键 `'Q'`）收编进 `ShortcutHost`，并为 `data-shortcut-surface="quick-actions"` 提供自浮层开合穿透；搜索框补齐上下键选择与 IME 安全的 `Enter` 执行；反馈浮窗移至底部水平居中以避开右侧原生浏览器。
4. **服务端受控 UI 工具桥接（`server/modules/runs/mcp-tools/workbench-action-tools.ts`、`events.ts`）**：
   - 仅在有项目的标准交互会话（排除 `workspaceFree`、`plan-proposal`、`buildPlanEditTools`、`channelRouteRevision`、`scheduleMeta`）中经 `CustomToolRegistrar` 暴露静态工作台动作工具；通过 `store.events` 的 `'sse.client'` 监听计数判断在线工作台连接，前端仅响应连接建立后的实时 `ui.action` 且要求 `viewedSessionId === event.sessionId`。

## 验证与回退条件

- **验证**：
  - 架构与边界门禁：测试 `shared/actions/*.ts` 超行数、违规导入、漏聚合与重复 ID 均能被 `npm run check:architecture` 拦截。
  - 单元与集成测试：覆盖动作派生与确定性排序、高危脚本识别、`useWorkspacePanel` 同仓切 Tab 不换 `selectionId`、Redux `panelIntent` 就绪消费与跨项目隔离、MCP UI 动作在受限模式下的裁剪及离线回执。
  - 全量门禁与构建：`tsx scripts/check-file-headers.mts --files ...`、`npm run check`、`npm test`、`npm run build`、`npm run desktop:build`。
- **回退**：本次变更不修改 SQLite schema 版本（保持 `user_version=27`），回退相关提交即可无损恢复至 `2af8a3d` 基线，无需数据库迁移或备份回滚。
