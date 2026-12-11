# 工作台动作开发与 AI 实现规范

本规范面向人工开发者与代码 Agent，规定在 `atelier-handoff` 中新增工作台快捷入口、跨面板动作与大模型可调用工作台工具的标准实现方式。相关背景与边界决策见[统一动作架构决策](decisions/2026-12-03-unified-workbench-actions.md)与[工作台面板接入](panel-development.md)。

## 1. 接入路径选择

新增功能入口时，按动作所有者选择唯一对应路径：

| 场景 | 唯一接入位置 | 自动派生结果 |
| :--- | :--- | :--- |
| **新增右侧工具面板或面板子视图（Tab）** | [frontend/src/app/panels/registry.ts](../frontend/src/app/panels/registry.ts) 的 `manifest.views` 与 `useWorkspacePanel.openPanel` | 自动进入快捷入口搜索浮层（`Ctrl/Cmd+Shift+K`）并支持顶栏钉选 |
| **新增领域快捷动作 / LLM 可调用工作台动作** | `shared/actions/<domain>.ts` + [shared/actions/index.ts](../shared/actions/index.ts) 静态聚合 | 前端自动派生 UI 入口；`exposure` 含 `'llm'` 时后端自动注册为受控 MCP 工具 |
| **定时或按需自动化脚本 / AI 任务** | 用户或 Agent 通过定时任务页面 / `schedule-tools.ts` 创建 | 前端自动投影到「自动化任务」分组；LLM 侧继续复用 `list_scheduled_tasks` / `trigger_scheduled_task` |

- **严禁**新建 `frontend/src/features/**/quick-actions.ts`（[import-boundaries.mts](../scripts/checks/import-boundaries.mts) 会直接报错拦截）。
- **严禁**修改满额的 `shared/types.ts` 来重导出动作类型，统一从 `@shared/actions` 或 `../shared/actions/index.js` 导入。

## 2. 纯声明文件硬约束（`shared/actions/*.ts`）

1. **行数上限**：除 `types.ts` 外，每个领域动作文件及 `index.ts` 不得超过 **120 行**。
2. **导入白名单**：只允许导入 `'zod'` 或 `shared/` 内的相对路径 `.js`（例如 `./types.js`）。禁止导入 React、`lucide-react`、`node:*`、Electron 或任何应用实现，禁止子文件反向导入同目录 `./index.js`。
3. **强制聚合与唯一性**：新建 `shared/actions/<domain>.ts` 后，必须在 `shared/actions/index.ts` 中解构并入 `allWorkbenchActions`。动作 `id` 须为点分命名（如 `git.aiCommit`），`llmToolName` 须匹配 `/^[a-z][a-z0-9_]{1,63}$/`，二者全局唯一。
4. **类型化标题与图标**：`titleKey` 及 `confirm.*Key` 必须是 `UiMessageKey`（同时具备中英文词条）；`icon` 必须是 `ActionIconName`，新增图标名需同步补齐 `shared/actions/types.ts` 与 `frontend/src/app/quick-actions/registry.ts` 的 `ACTION_ICONS`。

## 3. 面向 LLM 的工具描述与参数规范（中英文皆可）

为确保大模型准确识别调用时机、避免误判副作用或漏传参数，凡 `exposure` 包含 `'llm'` 的动作**必须**遵守以下要求：

1. **语言放开，语义必须完整**：
   - `llmDescription` 支持**中文、英文或中英混合**技术描述（≥ 20 字符），**不限制语种**；
   - 必须写清四要素：
     1. **核心动作（What）**：该工具会打开/执行什么具体操作；
     2. **适用场景（When）**：用户在什么意图下应当调用（以及明显**不要**调用的场景，例如“用户明确要求你在命令行直接执行 git commit 时不要调用此 UI 弹窗工具”）；
     3. **前置与参数说明（Preconditions & Params）**：依赖当前项目/会话或无变更/冲突时的提示行为；
     4. **副作用与非副作用边界（Side Effects）**：明确说明“不会做什么”（例如“仅打开确认弹窗，不会在未经用户确认前自动暂存或创建提交”）。
2. **带参动作强制提供 `.describe(...)`**：
   - 只要定义 `inputShape`，其中**每一个字段**都必须通过 Zod `.describe('...')` 写出清晰的参数用途及各枚举值的含义（`scripts/checks/architecture.mts` 会对 `z.toJSONSchema(z.strictObject(inputShape))` 的 `properties` 逐字段校验 `description`）。
   - 对于可选字段（`.optional()` / `.default(...)`），请把 `.describe(...)` 链在**最外层**，以确保 JSON Schema 导出时顶层属性稳定携带 `description`。
3. **风险分级（`riskLevel`）与审批映射**：
   - `'ui'` / `'read'`：免审批，自动附带 MCP 只读幂等提示（`readOnlyHint: true`）；UI 类动作仅在存在活跃桌面 SSE 连接时派发 `ui.action`，离线时直接向模型返回 `{ executed: false, reason }`。
   - `'mutate'`：进入运行审批流（受会话自动/手动审批策略控制）。
   - `'destructive'`：强制走人工确认（`requireManual: true`）。
4. **运行态自动裁剪**：`workbench-action-tools.ts` 会在 `workspaceFree`、规划提案（`plan-proposal`）、获批规划编辑工具（`buildPlanEditTools`）、外部通道（Telegram 等 `channelRouteRevision`）、后台定时任务（`scheduleMeta`）及重试（`retryOf`）中自动隐藏 UI 动作，确保外部消息不会尝试操作桌面端窗口。

## 4. 面板工具栏 Command-First 与跨面板子动作（`panelAction`）

右侧工作区面板（Git、终端、浏览器及后续面板）中面向用户的高频工具栏按钮，统一采用 **Command-First** 接入，避免工具栏与快捷入口脱节：

1. **先注册动作契约**：在 `shared/actions/types.ts` 的 `PanelActionMap` 注册 `panelId -> panelAction` 联合类型，并在 `shared/actions/<domain>.ts` 声明纯元数据动作（如 `git.pull`、`git.push`、`git.aiCommit`、`git.refresh`），由 `frontend/src/app/quick-actions/registry.ts` 自动按 `git` / `tools` / `automation` 三分组派生到快捷入口；
2. **统一绑定与触发**：禁止使用 `window` 全局字段、裸 `CustomEvent` 或在工具栏组件内写绕过动作系统的裸 `onClick` 逻辑。面板组件通过 `usePanelActionHandlers(panelId, { projectId, ready, handlers })`（`frontend/src/app/quick-actions/panel-action-runtime.ts`）集中注册执行器，工具栏按钮统一调用返回的 `run('<action>')`，远程/快捷入口/LLM 则经 Redux `workspace.panelIntent` 自动路由到同一处理器；
3. **就绪门控与早返回兜底**：
   - `ready` **必须等待必要数据就绪**（例如桌面桥接可用时须等待 `cwd` 与 `repoStatus !== null` 且未处于同步中；无桌面桥接时应立即放行以便弹出明确不可用提示）；
   - 当父面板存在早返回错误或空态（如 `GitBoard` 的 `GIT_NOT_REPOSITORY`）导致子组件未挂载时，父面板**必须**为对应 `panelAction` 注册兜底处理器显式消费意图并给出双语提示，防止 `panelIntent` 滞留 Redux 并在切换项目后误触发。

## 5. AI Agent 动作实现任务模板与验收

向 AI Agent 委派新增动作时，建议附带以下规格输入：

```text
动作 ID / 所属领域文件：shared/actions/<domain>.ts
曝光范围：['ui'] | ['llm'] | ['ui', 'llm']
标题词条键与图标：titleKey / ActionIconName
可用条件（when）与排序（order）：
是否需要 UI 二次确认（confirm）：
若暴露给 LLM：
  - llmToolName 与 riskLevel：
  - llmDescription（覆盖 What / When / Preconditions / Non-side-effects）：
  - inputShape（每个字段均附 .describe(...)）：
目标（panel + tab + panelAction / view）与消费端就绪处理：
```

实施完成后必须运行并验证通过：

```bash
npm run check:headers
npm run check
npm test
npm run build && npm run desktop:build
```
