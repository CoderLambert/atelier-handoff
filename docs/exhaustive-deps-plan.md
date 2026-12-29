# `react-hooks/exhaustive-deps` 86 条告警治理方案与完成记录

## 1. 背景与治理基线

- **基线状态**：仓库在 PR #110 完成 Oxlint 一期降噪（关闭 React Compiler 噪声规则）后，工作区剩余 **86 条** `react-hooks/exhaustive-deps` 告警（分布于 37 个告警文件，0 errors）。
- **核心治理原则**：严禁盲目将不稳定引用（如 `ref.current.*`、未 memo 化的数组/对象、内联函数）塞入依赖数组，避免引发死循环渲染、重复重连 SSE 或破坏只读初始值语义。
- **治理优先级**：提取稳定引用（`useMemo` / `useCallback` / 原始值解构） > 移入 effect 内部或使用 `useEffectEvent` > 补齐真实缺失依赖 > 仅在确有必要时添加带原因说明的 `oxlint-disable-next-line react/exhaustive-deps`。

## 2. 分批执行与 PR 交付总览

| 批次 | 覆盖范围 | 告警数 | 告警文件（改动源文件） | 交付 PR | 校验状态 |
| --- | --- | ---: | ---: | --- | --- |
| Batch 1 | `examples/plugins/code-explorer-ide` | 35 | 7（7） | PR #111（已合并） | `oxlint` 0 warnings、插件构建/校验/131 单测全过 |
| Batch 2 | `frontend/src` 核心目录 | 36 | 22（22） | PR #113（已合并） | `oxlint` 0 warnings、`tsc -p frontend/tsconfig.json` 0 errors、`build:frontend` 与核心单测全过 |
| Batch 3 | 其余插件（`api-studio` / `git-release-pilot` / `notify-hub` / `task-runner`）+ 本文档 | 15 | 8（9，含类型窄化辅助 `spec-drift.ts`） | 当前 PR | 全仓 `npm run check:lint` **0 warnings, 0 errors**、插件构建/校验/131 单测全过 |
| **合计** | **全工作区（2,978 文件）** | **86 → 0** | **37（38）** | **3 个小 PR** | **已清零** |

---

## 3. 按治理策略分类明细（86 条）

### 类别一：低风险直接补全 / 原始值解构与窄化依赖（37 条）

适用于已确认引用稳定（如 `activate(sdk)` 单例对象、`useState` setter、模块级/ref 稳定引用）或只需解构/窄化到原始字段以消除整个对象依赖的场景。

- **Batch 1 — `examples/plugins/code-explorer-ide`（9 条）**
  - `src/client/QuickOpenPalette.tsx`（1）：补齐稳定的 `items` / 回调依赖。
  - `src/client/code-viewer/useEditorNavigation.ts`（2）：解构稳定句柄与原始字段补齐依赖。
  - `src/client/file-tree/useFileTreeContextActions.ts`（6）：补齐已稳定化的动作/上下文依赖。
- **Batch 2 — `frontend/src`（15 条）**
  - `frontend/src/app/plugins/host-sdk/use-trusted-plugin-sync.ts`（1）：补齐 `[preferences, installed, isPluginEnabled, activeProjectId, isStreamingRun]`。
  - `frontend/src/components/code/json-tree-view.tsx`（1）：解构原始值 `expandSeq`、`shouldExpand`。
  - `frontend/src/components/code/monaco/use-view-state.ts`（1）：cleanup 复用捕获的 `editor` 实例。
  - `frontend/src/features/branch-orchestration/branch-wave/use-wave-cloud-actions.ts`（2）：补齐稳定 ref `syncedSessionKeyRef` 与稳定 setter。
  - `frontend/src/features/branch-orchestration/branch-wave/use-wave-lifecycle-actions.ts`（4）：补齐 `cleanupTimerRef` 与稳定 setter；卸载清理直接 `clearTimeout(cleanupTimerRef.current)`。
  - `frontend/src/features/chat/index.tsx`（1）：使用已解构的 `onSend` 替代 `props.onSend`。
  - `frontend/src/features/chat/transcript/use-turn-actions.ts`（1）：**真实闭包陈旧值修复**——补齐缺失的 `canOpenUiPanelAction`、`canCreateTicketDraftAction`。
  - `frontend/src/features/extensions/markdown-extension-form.tsx`（1）：在 cleanup 前捕获 `const seqRef = fileSequence`。
  - `frontend/src/features/inspector/run-trace.tsx`（1）：向 `groupRunWork` 传入窄化后的 `{ session: { id }, subagents, tools, permissions }`。
  - `frontend/src/features/tickets/ticket-drawer.tsx`（2）：解构 `ticketId`、`stageCount` 原始值。
- **Batch 3 — 其余插件（13 条）**
  - `examples/plugins/api-studio/src/client/components/RequestEditor.tsx`（1）：将 `examples/plugins/api-studio/src/shared/spec-drift.ts` 中的 `detectEndpointSpecDrift` 参数窄化为 `Pick<ApiEndpoint, 'params' | 'headers' | 'cookies' | 'docMeta'>`，避免依赖整个 `ep`。
  - `examples/plugins/api-studio/src/client/components/ResponseViewer.tsx`（1）：在 `useMemo` 前解构 `hasActiveTab`、`activeEndpointId`、`activeResolvedUrl`。
  - `examples/plugins/git-release-pilot/src/client/ReleaseStatusSlot.tsx`（1）：`sdk.worker` 在 `sdk-factory.ts` 单例冻结且引用稳定，补齐 `sdk.worker`。
  - `examples/plugins/git-release-pilot/src/client/surface/ReleasePilotSurface.tsx`（6）：`pendingDiffStore`（3 处）与 `sdk.worker`（3 处）均为插件激活期单例，安全补齐依赖。
  - `examples/plugins/notify-hub/src/client/console/NotifyConsoleSurface.tsx`（3）：`configClient` 及其方法（`hydrateConfig`、`broadcastConfig`）与 `sdk.worker` 均为稳定单例，安全补齐依赖。
  - `examples/plugins/task-runner/src/client/components/OutputViewport.tsx`（1）：在 `useEffect` 前解构 `runId`、`runStatus`、`runStartedAt`、`runDurationMs` 原始值。

### 类别二：需 `useCallback` / `useMemo` 稳定引用（41 条）

适用于每次渲染新构造 fallback 数组/对象（如 `query.data ?? []`）或未包裹 `useCallback` 的函数引用，直接填入依赖会导致下游 `useMemo` 失效或 `useEffect` 反复重跑。

- **Batch 1 — `examples/plugins/code-explorer-ide`（26 条）**
  - `src/client/ExtensionsSidebar.tsx`（3）：使用 `useCallback` / `useMemo` 稳定列表与加载回调。
  - `src/client/code-viewer/useEditorNavigation.ts`（2）：稳定导航辅助回调。
  - `src/client/code-viewer/useTabSaveLifecycle.ts`（5）：使用 `useCallback` 稳定保存/脏状态回调，避免编辑器事件监听重复绑定。
  - `src/client/file-tree/useFileTreeClipboard.ts`（7）：使用 `useCallback` 稳定剪贴板读写与粘贴流程。
  - `src/client/file-tree/useFileTreeContextActions.ts`（3）：使用 `useCallback` 稳定右键菜单回调。
  - `src/client/file-tree/useFileTreeCrud.ts`（6）：使用 `useCallback` 稳定新建/重命名/删除等 CRUD 动作。
- **Batch 2 — `frontend/src`（14 条）**
  - `frontend/src/features/branch-orchestration/branch-wave/use-branch-wave-state.ts`（1）：用 `useMemo` 稳定 `waves`，并用 `useCallback(..., [])` 稳定 `setLocalError` 与 `setActionNotice`。
  - `frontend/src/features/branch-orchestration/branch-wave/use-wave-lifecycle-actions.ts`（1）：`cancelPendingCleanup` 基于稳定 ref/setter 用 `useCallback` 稳定化。
  - `frontend/src/features/chat/model-picker/model-picker.tsx`（2）：用 `useMemo` 稳定 `models`。
  - `frontend/src/features/schedules/index.tsx`（2）：用 `useMemo` 稳定 `allTasks`。
  - `frontend/src/features/schedules/panel.tsx`（2）：用 `useMemo` 稳定 `tasks`。
  - `frontend/src/features/terminal/hooks/use-terminal-workspace.ts`（3）：用 `useMemo` 稳定 `profiles` 与 `records`。
  - `frontend/src/features/terminal/index.tsx`（2）：用 `useMemo` 稳定 `activeRecords`。
  - `frontend/src/features/tickets/ticket-diff-view.tsx`（1）：用 `useMemo` 稳定 `files`。
- **Batch 3 — 其余插件（1 条）**
  - `examples/plugins/api-studio/src/client/components/LoadTestModal.tsx`（1）：用 `useCallback` 包裹 `handleClose`（内部通过 `actionsRef.current` 调用取消接口，仅依赖 `[onClose]`），再将 `handleClose` 加入 Escape 键盘监听 `useEffect`，同时修复了按 Escape 关闭弹窗时漏调取消压测的缺陷。

### 类别三：需重构 Effect / 使用 `useEffectEvent` 或 Ref 隔离初始化依赖（5 条）

适用于刻意仅在挂载、连接建立或实体切换时读取一次的高频变动值（如 SSE 初始 `cursor`、正在编辑中的文本字段、首次自动创建/测试逻辑），严禁直接加入依赖数组。

- **Batch 2 — `frontend/src`（4 条）**
  - `frontend/src/app/events.ts`（1）：**高风险 SSE 连接**——使用 React 19 `useEffectEvent(() => cursor ?? 0)`（`readInitialCursor`）仅在建立 `EventSource` 时读取初始游标，彻底避免每次收到事件更新 `cursor` 时断开重连。
  - `frontend/src/features/extensions/mcp/extension-form.tsx`（1）：将初始化连通性测试逻辑封装为 `useEffectEvent`，避免表单输入变化重复触发自动测试。
  - `frontend/src/features/terminal/hooks/use-terminal-auto-create.ts`（2）：使用 `useEffectEvent` 封装 `handleLaunchIntent` 与 `runAutoCreate`，配合 `autoCreateStateRef`、`pendingRef` 与原始值 `defaultProfileId` 消除重复创建终端风险。
- **Batch 3 — 其余插件（1 条）**
  - `examples/plugins/api-studio/src/client/components/DesignView.tsx`（1）：通过 `epDescriptionRef` 读取当前描述，确保仅在切换接口（`ep.id` 变化）时重置 `descEditing` 编辑态，避免用户输入 `ep.description` 时编辑框被反复重置。

### 类别四：需显式豁免并注释原因（3 条）

仅在依赖项用于触发模块级状态/翻译注册表重算、静态分析器无法追踪外部隐式依赖时使用，且全部附带明确说明注释。

- **Batch 2 — `frontend/src`（3 条）**
  - `frontend/src/app/quick-actions/use-quick-actions.ts:214`（1）：`// oxlint-disable-next-line react/exhaustive-deps -- translateUiMessage reads module-level locale; keep locale to recompute labels on language switch`。
  - `frontend/src/components/preview/file.tsx:42,106`（2）：两处 `useMemo` 均添加 `// oxlint-disable-next-line react/exhaustive-deps -- previewRegistry reads active i18n locale via getTranslator; keep locale to rebuild on language switch`。

---

## 4. 风险复核与回归防线

1. **SSE 重连防线**：`useRunEvents` 全部 7 项 SSE reconnect & coalescing 单元测试通过，确认 `events.ts` 引入 `useEffectEvent` 后不触发额外重连。
2. **前端独立类型检查**：`frontend/tsconfig.json` 未被根目录 `tsconfig.json` 覆盖，所有前端改动均经过 `npx tsc --noEmit -p frontend/tsconfig.json` 与 `npm run build:frontend` 双重验证。
3. **全仓门禁**：最终 `npm run check:lint`（Oxlint 覆盖 2,978 个文件）达到 **0 warnings, 0 errors**，且全部 3 个批次均完成独立代码审查（`Independent Code Reviewer`）后合并。
