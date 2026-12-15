# 运行中权限档位即时切换：现状问题、重构方案与实施计划

> 状态：**已实施（待桌面真机验收）**  
> 日期：2026-12-15  
> 关联决策：[统一原生执行与审批](2026-12-06-unified-native-execution-and-approval.md)、[桌面本机执行](2026-11-22-native-harness.md)  
> 目标：让用户在会话运行过程中切换「受控修改 / 自动改代码 / 全工具自动化」时，后续工具调用立即按新策略裁决，而不是等下一条消息创建新 Run。

---

## 一、结论摘要

1. **可行，且不需要重构审批架构。** 当前 `PermissionService.request()` 在**每次工具调用**时都会重新读取最新的 `Run` 记录（`server/infra/agent/permissions.ts:62-119`），只要新增一条“运行中更新权限档位”的服务端通道，后续工具调用就会立即按新策略裁决。
2. **可即时的范围仅限审批档位：** `受控修改 ↔ 自动改代码 ↔ 全工具自动化`（对应 `Run.approvalMode` 在 `undefined` / `'auto_edits'` / `'automatic'` 间切换）。
3. **不可即时、必须下一轮的范围：** `只读 → 编辑`（Write/Edit/Bash 在 Run 启动时固定注册）、`本机信任 ↔ 项目执行器`（SDK 执行器与权限模式在启动时固定）、规划/压缩运行（`livePlan` / `plan-proposal` / `compact`）、重试运行（设计上强制受控）。
4. **默认语义：** 切换只影响**之后发起**的工具调用；已经挂起的审批保持手动处理，不因切换而静默放行。
5. **改动规模：** 新增 1 个服务端领域模块、通过 `RunControls` 挂接 1 条 HTTP 路由、新增 1 个前端 mutation hook，加 Composer 联动与测试；**无数据库迁移**（`Run.approvalMode` 与 `Run.maxSearchChargeFen` 字段已存在）。

---

## 二、当前现状与问题

### 2.1 四档逻辑模型与五种运行模式

`shared/run/permission-tier.ts` 定义了统一对外暴露的四档逻辑权限模型 `PermissionTier`（`readonly` / `approval` / `auto_edits` / `trusted`），而运行时与 Composer 选择器（`frontend/src/features/chat/mode-selector.tsx`、`run/mode.ts`）保留了对 `automatic` 的细粒度区分，共 5 种运行模式：

| Composer 模式 / 档位        | `PermissionTier` 归一化 | 组合字段                                             | 实际裁决行为                                     |
| --------------------------- | ----------------------- | ---------------------------------------------------- | ------------------------------------------------ |
| `readonly`（只读）          | `readonly`              | `mode=readonly`、`project-v1`、无 `approvalMode`     | 不注册写入与命令工具                             |
| `edit`（受控修改）          | `approval`              | `mode=edit`、`project-v1`、无 `approvalMode`         | 所有 Write/Edit/Bash/delete 逐次审批             |
| `auto_edits`（自动改代码）  | `auto_edits`            | `mode=edit`、`project-v1`、`approvalMode=auto_edits` | Write/Edit 自动放行；Bash 与删除仍逐次审批       |
| `automatic`（全工具自动化） | 兼容折叠至 `auto_edits` | `mode=edit`、`project-v1`、`approvalMode=automatic`  | 所有非 `requireManual` 工具自动放行（含 Bash）   |
| `native`（本机信任）        | `trusted`               | `mode=edit`、`native-v1`、无 `approvalMode`          | 直接按本机用户权限执行，不挂 `canUseTool` 审批链 |

`Run.approvalMode`（`'auto_edits' | 'automatic' | undefined`）仅作用于 `project-v1` + `mode=edit` 的受控链路，控制「受控修改 / 自动改代码 / 全工具自动化」三者之间的自动化程度；`Run.mode` 与 `Run.executor` 决定是否允许写/命令及走哪条执行器。

### 2.2 权限策略的生命周期

**策略写入：发消息时固化。**

- 发送草稿时，`submitDraft` 读取草稿中的 `approvalMode` 并写入请求体（`frontend/src/app/drafts.ts:302-356`）；规划态（`plan?.planning`）会显式清空 `approvalMode`。
- 服务端 `create-run` 校验后把 `approvalMode` 写入本轮 `Run` 记录（`server/modules/runs/create-run.ts:609`）。
- 权限档位也支持 `permissionTier` 显式入参，在创建 Run 时通过 `permissionTierToExecutionFields` 覆盖写入对应字段（`create-run.ts:202-204`）。

**策略裁决：运行时是“活”的。**

- `PermissionService.request()` 在每次请求审批前执行 `const current = this.store.get('runs', run.id)`，并用 `current.approvalMode` 判断是否自动放行（`server/infra/agent/permissions.ts:62-119`）。
- 原生工具的前置守卫同样每次读取最新 Run：`isEditMode: () => this.store.get('runs', run.id).mode === 'edit'`（`server/infra/agent/agent.ts:564`）、PreToolUse 中 `currentRun.mode !== 'edit'` 检查（`server/modules/runs/tools/hooks.ts:235-243`）。

也就是说，**裁决点本身已经支持即时切换**；缺口在于没有任何代码会在运行中修改 `Run` 的权限字段。

**配置固化：工具集与执行器在 Run 启动时固定。**

- `buildRunSdkToolOptions` 根据 `run.mode === 'edit'` 决定是否注册 `Write`/`Edit`/`Bash`（`server/infra/agent/agent.ts:573-579`）。以只读开始的 Run 不会注册这些工具，运行中无法补回。
- 本机信任使用 `nativeSdkOptions`（`permissionMode: 'default'`，`server/infra/agent/native-harness.ts:39-61`），且不挂 `canUseTool`（`agent.ts:549-567`）；与项目执行器不可中途互换。

### 2.3 用户侧的实际表现

1. **Composer 允许在运行中切换模式，但切换不生效。**
   - `changeMode` 只调用 `updateDraft` 写入会话草稿（`frontend/src/app/session/chat.tsx:229-240`）；
   - 模式选择器在 `archived || submitting || planningNext` 时禁用，并在只读顾问接管（`advisoryLocked`）时锁定（`frontend/src/features/chat/composer/composer.tsx:617-628`），普通运行中仍可点击；
   - 用户看到胶囊变化，但本轮后续 Bash 仍逐条弹审批。
2. **已经挂起的审批不会随切换变化。**
   - 审批记录在切换前创建，`PermissionService.decide()` 不再校验 `approvalMode`（`permissions.ts:196-253`）；切换到全工具自动化后，旧卡片仍需手动处理，直到批准/拒绝或 120 秒过期（`server/modules/runs/execution-policy.ts:9`）。
3. **排队消息携带旧策略。**
   - 排队时 `intent` 由当时的请求整体序列化保存（`server/modules/runs/message-queue.ts:109-128`、`message-input.ts:39-51`）；消费时优先使用 `intent?.request`（`create-run.ts:201-204`）。切换模式后，已排队消息仍按排队时的 `approvalMode`（以及可能存在的 `permissionTier`）执行。
4. **重试运行强制回到受控修改。**
   - `create-run.ts:336` 会直接拒绝携带 `approvalMode` 的重试请求（`AUTOMATION_MODE_INVALID`），`create-run.ts:396-401` 在只读回退时清除 `approvalMode`，`permissions.ts:93` 也把 `retryOf` 排除在自动放行之外。
5. **只读/本机信任无法中途放宽。**
   - 由 2.2 的工具集与执行器固化决定；强行支持会扩大攻击面，收益不成比例。
6. **没有运行级权限更新接口。**
   - `server/http/runs/routes.ts:16-100` 只提供停止、重试、Bash 控制与子代理停止，且所有写控制均委托给 `RunControls`（`server/modules/runs/controls.ts`）。
7. **SSE 事件通道已就绪。**
   - 前端对任意 `run.*` 事件都会刷新会话快照、运行轨迹与会话/运行列表（`frontend/src/app/events.ts:150-163`），因此新增运行级权限事件不需要改事件适配层。

### 2.4 外部基准

| Agent                           | 运行中切换方式                                                                                                                                                                                                                                                                                                                                                         | 即时性                                       |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| Claude Code CLI / IDE / Desktop | 会话中按 `Shift+Tab` 循环权限模式；在 Bash 权限提示上可直接选择 **“Yes, and switch to auto mode”**，批准当前命令并切换会话到 auto（`code.claude.com/docs/en/permission-modes`，2026-12-15 获取，v2.1.247+）                                                                                                                                                            | 对后续权限裁决立即生效，并能显式处理当前提示 |
| Codex CLI                       | `/permissions` 命令（“choose what Codex is allowed to do”），支持 `--approval-policy`（`untrusted` / `on-request` / `never`）与 `--reviewer`（`user` / `auto_review`）；执行时生成带 `approval_policy` 的 `OverrideTurnContext`（`openai/codex` 提交 `65b5a943ef93`，2026-12-14：`slash_command.rs:154`、`slash_command_settings.rs:19-35`、`app_command.rs:297-301`） | 会话级覆盖，在会话内修改审批策略             |
| Gemini CLI（对照）              | 官方配置仅提供 `general.defaultApprovalMode`（`default` / `auto_edit` / `plan`），YOLO 仅命令行参数（`geminicli.com/docs/reference/configuration/`，2026-12-08）                                                                                                                                                                                                       | 偏启动/默认值，运行中未见切换入口            |

结论：主流 agent 都把权限模式当作**会话状态**而非“每条消息快照”。我们的缺口是运行记录不被 UI 更新，而不是审批判定无法实时。

---

## 三、目标与非目标

### 3.1 目标

1. 运行中切换审批档位后，**下一次及之后的工具调用立即按新策略裁决**。
2. 运行中的切换有明确、不误导的反馈：哪些档位“立即生效”，哪些“下一轮生效”。
3. 不静默放行已经挂起的人工审批；不改变审批记录的可追溯性。
4. 排队消息与会话当前权限保持一致（或明确提示并记录差异）。
5. 复用现有 `Run`/SSE/`PermissionService` 链路，不引入数据库迁移或新的权限体系。

### 3.2 非目标

1. 运行中把只读放宽为编辑（需要重新注册工具）。
2. 运行中切换 `native-v1` 与 `project-v1` 执行器。
3. 让重试运行、规划运行或压缩运行自动放行（保留现有安全语义）。
4. 自动批准切换前已挂起的审批。
5. 改造 Claude Agent SDK 的 `permissionMode` 字段；受控链路继续走 `canUseTool` + `PermissionService`。

---

## 四、方案对比

| 方案                                              | 做法                                                                                                                                 | 即时性           | 成本                                    | 风险/问题                                                            |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | ---------------- | --------------------------------------- | -------------------------------------------------------------------- |
| **A. 运行级即时更新（推荐）**                     | 新增运行级权限变更接口，更新 `Run.approvalMode`；裁决点继续逐次读取最新 Run                                                          | 后续调用即时生效 | 低：1 个领域模块 + 1 条路由 + 前端 hook | 需要定义挂起审批与排队消息语义；存在毫秒级竞态                       |
| B. 延后到下一轮（沿用 plan mode 的 pending 模式） | 类似 `changeSessionPlanMode` 在活动运行/队列存在时记录 `pending`，本轮结束后应用（`server/modules/runs/plan/session-mode.ts:69-76`） | 否               | 低                                      | 与用户“切完就该生效”的预期不符；默认行为就是现状，无法解决痛点       |
| C. 停止并重启 SDK turn                            | 用新权限重启一轮执行                                                                                                                 | 是               | 高                                      | 丢失在途工具状态、已挂起审批、上下文恢复复杂；与“切换模式”语义不匹配 |

选择 **A**：裁决点已经是每次调用实时读取 Run，A 只补齐缺失的写入口；与 Claude Code / Codex 的会话级切换一致。B 无法解决问题；C 代价过大。

---

## 五、详细设计

### 5.1 切换矩阵

| 用户选择                             | 活动 Run 状态                                                                                                             | 行为                                                                                     |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| 受控修改 / 自动改代码 / 全工具自动化 | `project-v1`、`mode=edit`、非重试、非规划/压缩、非侧聊、非无项目会话、状态为 `queued` / `running` / `awaiting_permission` | **即时更新 Run**，同时保存会话草稿作为下一轮默认值                                       |
| 只读                                 | 同上                                                                                                                      | **仅保存草稿**，提示“下一轮生效”；不修改当前 Run                                         |
| 本机信任                             | 同上                                                                                                                      | **仅保存草稿**，提示“下一轮生效”；不修改当前 Run                                         |
| 任意                                 | 无活动 Run，但存在待执行桌面队列项                                                                                        | 保存草稿；审批档位另经会话级队列接口同步队列 intent                                      |
| 任意                                 | 无活动 Run 且无待执行队列项                                                                                               | 只保存草稿（保持现状）                                                                   |
| 任意                                 | 只读 Run / 本机信任 Run / 重试 Run / 规划或压缩 Run / 讨论侧聊 / 无项目会话 / `stopping`                                  | 仅保存草稿；有待执行队列项时另同步队列审批档位；服务端若收到运行级即时切换请求，明确拒绝 |

> 说明：
>
> - 允许对 `queued`（尚未开始执行）的活动 Run 即时更新 `approvalMode`，与服务端 `activeStatuses`（排除 `stopping`）保持前后端一致。
> - 当前 Run 不可即时切换（只读/本机信任/重试/规划等）但存在待执行队列项时，审批档位通过会话级队列接口同步；当前 Run 本身不改，提示“下一轮生效”。
> - 运行中把编辑收紧为只读在技术上可通过 `isEditMode()` 拦截新调用，但已挂起审批不会被重新校验、系统提示仍按旧口径，因此本方案不开放这条路径；需要收紧时请停止本轮或发下一条消息。

### 5.2 服务端领域操作

新增 `server/modules/runs/permissions/mode.ts`，并通过 `server/modules/runs/controls.ts`（`createRunControls`）向 HTTP 层暴露 `changePermissionMode(run, input)`，保持 `routes.ts` 的只读 `store` 边界不变：

```ts
export interface RunPermissionModeInput {
  /** null 表示回到受控修改；仅允许审批档位之间切换 */
  approvalMode: 'auto_edits' | 'automatic' | null;
  maxSearchChargeFen?: number;
}

export function changeRunPermissionMode(
  store: Pick<Store, 'get' | 'put' | 'event' | 'transaction' | 'repos' | 'sideChats'>,
  runId: string,
  input: RunPermissionModeInput,
): Run;
```

#### 校验规则

| 条件                                                                                 | 错误码 / 状态                         |
| ------------------------------------------------------------------------------------ | ------------------------------------- |
| Run 不存在                                                                           | `NOT_FOUND` 404                       |
| 不在 `activeStatuses`（`queued`/`running`/`awaiting_permission`）或为 `stopping`     | `RUN_NOT_ACTIVE` 409                  |
| `run.mode !== 'edit'`                                                                | `RUN_PERMISSION_MODE_UNSUPPORTED` 403 |
| `run.executor === 'native-v1'`                                                       | `RUN_PERMISSION_MODE_UNSUPPORTED` 403 |
| `run.retryOf !== null`                                                               | `RUN_PERMISSION_MODE_UNSUPPORTED` 403 |
| `run.projectId === null`（无项目会话）                                               | `RUN_PERMISSION_MODE_UNSUPPORTED` 403 |
| `run.livePlan?.phase === 'planning'` 或 `run.purpose` 为 `plan-proposal` / `compact` | `RUN_PERMISSION_MODE_UNSUPPORTED` 403 |
| 会话是侧聊（`store.sideChats.get(sessionId)`）                                       | `RUN_PERMISSION_MODE_UNSUPPORTED` 403 |
| 会话非 `active` 或正在删除                                                           | `SESSION_ARCHIVED` 409 / 现有删除守卫 |
| `approvalMode !== 'automatic'` 且携带 `maxSearchChargeFen`                           | `AUTOMATION_BUDGET_INVALID` 400       |
| `maxSearchChargeFen` 非 0–100000 整数                                                | `AUTOMATION_BUDGET_INVALID` 400       |

> 校验顺序与 `create-run.ts:325-346` 保持一致（特别是 `maxSearchChargeFen` 仅在 `approvalMode === 'automatic'` 时允许携带），避免“接口可绕过创建时限制”。

#### 事务步骤

```text
transaction:
  1. 重新读取 Run（防止与停止/结束竞态）并复核上述校验
  2. 构造新 Run 记录（显式剔除清除的 approvalMode / maxSearchChargeFen 键，
     避免内存对象保留 undefined 属性）：
     - approvalMode = input.approvalMode ?? undefined
     - maxSearchChargeFen = approvalMode === 'automatic' ? input.maxSearchChargeFen : undefined
     通过 store.put('runs', nextRun) 落库
  3. 同步待发送队列中符合条件的桌面来源 intent（见 5.5）
  4. store.event(runId, sessionId, 'run.permission_mode_changed', {
       previous, approvalMode, maxSearchChargeFen, updatedQueued,
     })
  5. 返回更新后的 Run
```

#### 竞态修复（必须一起做）

`PermissionService.request()` 当前在进入函数时读取一次 `current.approvalMode`，随后还会 `await` 文件基线检查（`fileBaselineIssue`）。如果在自动放行落库前用户刚好切回受控修改，或从 `auto_edits` 切换到 `automatic`，仍可能按旧策略裁决或写入错误审计文案。修复方式：

- 在 `permissions.ts:90-115` 的自动放行分支中，等待文件基线检查完成后**重新读取最新 Run**，用 `latest.approvalMode` 重新计算 `autoAllowed`；
- 若此时已不再满足自动放行条件，则跳出自动放行分支，改为创建 pending 审批并把 Run 置为 `awaiting_permission`；
- 若仍满足自动放行，**`resolutionReason` 也必须基于 `latest.approvalMode` 计算**（而非旧的 `current.approvalMode`）；
- 保留现有 `latest.status === 'stopping'` 检查，确保停止优先。

### 5.3 HTTP API

在 `server/http/runs/routes.ts` 中新增（委托 `controls.changePermissionMode(run, input)`）：

```http
POST /api/runs/:id/permission-mode
Content-Type: application/json

{ "approvalMode": "auto_edits" | "automatic" | null, "maxSearchChargeFen": 0 }
```

- 请求体用共享 Zod schema 校验（放在 `shared/run/permission-tier.ts`，与 `approvalModeSchema` 同域，内置 `approvalMode !== 'automatic'` 禁止携带 `maxSearchChargeFen` 的 `superRefine` 规则）。
- 响应：`{ run: Run }`，沿用现有 `runSchema`（`z.looseObject`，前端不会因新增字段失败）。
- 幂等性：该操作本身是幂等的（相同目标值重复提交无副作用），不需要 `idempotencyKey`；若两个客户端并发切换，按最后写入生效，并在事件中记录 `previous`，便于追踪。
- 路由鉴权沿用现有本地 HTTP + CSRF 链路；领域层再核对 Run/会话归属。

**无活动 Run 或 Run 不可即时切换时**，Composer 改用会话级队列同步接口（`server/http/sessions/message-routes.ts`）：

```http
POST /api/sessions/:id/message-queue/permission-mode
Content-Type: application/json

{ "approvalMode": "auto_edits" | "automatic" | null, "maxSearchChargeFen": 0 }
```

- 仅同步该会话中尚未执行、无 channel/schedule 来源的桌面受控编辑队列项，不修改任何 Run。
- 响应 `{ updatedQueued }`；校验会话为 `active`、有项目、非未转正侧聊，预算规则与运行级接口一致。
- 队列更新与审计事件在同一 `store.transaction` 内完成，见 5.5 与 5.8。

### 5.4 挂起审批语义

**推荐默认：切换不自动处理已有审批。**

- 切换前已创建的 pending 审批保持原样，用户可批准、拒绝，或在 120 秒后过期。
- 切换后发起的调用按新策略执行。
- UI 在权限卡片/模式切换提示中说明：“本轮已切换为全工具自动化；此前的审批仍按原策略手动处理。”
- 后续可选增强（本方案不实施）：在权限卡片上提供“批准本次并切换到全工具自动化”，对齐 Claude Code 的 “Yes, and switch to auto mode”。它需要审批决定与权限变更在同一事务里完成，属于独立的 UX 项。

理由：静默放行已经展示给用户、但尚未人工确认的操作，等于绕过一次显式授权；保持手动更符合 atelier 现有“逐次审批”的安全语义。

### 5.5 排队消息

当前队列项把整个请求（含 `approvalMode`、`permissionTier`、`mode`、`purpose`）序列化在 `data.intent` 中（`server/modules/runs/message-queue.ts:109-128`），消费时使用 `intent.request` 且**若存在 `permissionTier` 会用 `permissionTierToExecutionFields(rawInput.permissionTier)` 覆盖 `approvalMode`**（`create-run.ts:201-204`）。

**推荐：切换时同步更新该会话中尚未开始执行的桌面受控编辑队列项。**

- **筛选条件**：仅更新 `delivery === null`（尚未进入消费）、无 `channelRoute`、无 `scheduleDispatch`、`intent.executor !== 'native-v1'`、`intent.request.executionPreference !== 'native-v1'`、`intent.request.mode === 'edit'`、无 `intent.request.purpose`（非规划/压缩）的队列项。
- **更新字段**：
  - 更新 `intent.request.approvalMode`（`null` 时删除该键）与 `maxSearchChargeFen`（仅 `automatic` 保留，否则删除）；
  - **同时删除 `intent.request.permissionTier`**，防止出队时被 `create-run.ts:202-204` 覆写回旧档位或丢失 `automatic`；
  - 不改变正文、附件、扩展选择与幂等键。
- 给 `MessageQueue`/队列仓储补一个窄方法 `updatePendingApprovalMode(sessionId, approvalMode, maxSearchChargeFen)`，复用同一筛选规则并删除 `permissionTier`。
- **运行级切换**：由 `permissions/mode.ts` 在同一事务内调用队列同步；成功后发出 `run.permission_mode_changed`，payload 记录 `updatedQueued`。
- **会话级队列同步**：无活动 Run 或 Run 不可即时切换时，由 `server/modules/message-queue/actions.ts` 的 `syncPermissionMode` 在 `store.transaction` 内完成队列更新与 `session.queue_permission_mode_changed` 审计事件（仅 `updatedQueued > 0` 时写入）。
- 退路（不采用）：保留排队时的策略，并在队列 UI 标注“按排队时权限执行”。本方案选择“跟随会话最新审批档位”。

### 5.6 搜索费用上限

- 切到 `automatic` 时，请求可携带 `maxSearchChargeFen`（0–100000 的整数，0 表示不限额），与 `create-run.ts:338` 的校验一致。
- 从 `automatic` 切回 `auto_edits` 或受控修改（`null`）时，服务端清除该字段；请求体若在非 `automatic` 下携带该字段则直接 400 拒绝。
- 前端复用 `parseSearchChargeLimit`（`frontend/src/features/chat/run/mode.ts:31-38`），默认取 Redux 中 `workspace.searchChargeLimits[id]`，与发送消息时的取值路径一致（`drafts.ts:354-356`）；若本地解析失败直接报错提示，不发无效请求。

### 5.7 前端改造

**新增 mutation hook** `frontend/src/use-query/runs/use-change-run-permission-mode.ts`：

- `POST /api/runs/:id/permission-mode`，响应 `{ run }`；
- `onSuccess` 精准失效 `sessionKeys.snapshot(run.sessionId)` 与 `runKeys.trace(run.id)`；
- 服务端 `run.permission_mode_changed` 事件也会触发同一刷新（`events.ts:150-163`），两者不冲突。

**新增队列级 hook** `frontend/src/use-query/sessions/use-sync-queue-permission-mode.ts`：

- `POST /api/sessions/:id/message-queue/permission-mode`，响应 `{ updatedQueued }`；
- `onSuccess` 在 `updatedQueued > 0` 时失效会话快照；
- 以 `scope: { id: \`session-queue-permission-mode:\${sessionId}\` }` 串行化同会话切换。

**`keys.ts`** 增加 `permissionMode: () => ['runs', 'permission-mode'] as const`，运行级 mutation 同时使用 `scope: { id: 'run-permission-mode' }`，避免快速连续切换乱序提交。

**Composer 联动**（`frontend/src/app/session/chat.tsx`）：

```text
changeMode(mode):
  1. 保留现有前置守卫（submitting / readonlyProfile / workspaceFree / sideChatMode / nativeAvailable）
  2. 记录 previousDraft 与 previousSearchChargeLimit，乐观执行 updateDraft(withComposerMode(previous, mode))
  3. 取 activeRun（状态为 queued / running / awaiting_permission，且 sessionId 匹配）
  4. 判断 activeRun 是否可即时切换：
     mode ∈ {'edit', 'auto_edits', 'automatic'}
     && activeRun.executor !== 'native-v1'
     && activeRun.mode === 'edit'
     && !activeRun.retryOf
     && !activeRun.purpose
     && activeRun.livePlan?.phase !== 'planning'
     && activeRun.projectId !== null
  5. 若可即时切换：
       调用 changeRunPermissionMode({
         runId: activeRun.id,
         approvalMode: mode === 'automatic' ? 'automatic'
                    : mode === 'auto_edits' ? 'auto_edits' : null,
         maxSearchChargeFen: mode === 'automatic'
           ? parseSearchChargeLimit(searchChargeLimit ?? '0') : undefined,
       })
  6. 若 mode 是 readonly/native 或 activeRun 不可即时切换：
       不发运行级请求；若存在待执行队列项且 mode 属于审批档位，
       调用 syncQueuePermissionModeAsync（会话级队列同步）；
       当前 Run 不改变，显示“下一轮生效”提示
  7. 请求失败或额度解析失败：
       只恢复草稿的 mode/approvalMode/executionPreference 与 searchChargeLimit，
       保留正文、附件与其它编辑；显示错误，不保留“已切换”的假象
```

**UI 文案与提示**（`frontend/src/features/chat/mode-selector.tsx` 与 `composer.tsx`）：

- 模式选择器在存在可即时切换的活动 Run 时，对三个审批档位标注“立即生效”，对“只读/本机信任”标注“下一轮生效”；若处于 `advisoryLocked` 或 `readonlyProfile`，保持现有锁定态不变。
- 切换成功后，若存在待审批卡片，提示“之前的审批仍需要手动处理”。
- 新增中英文词条（`shared/i18n/catalogs/chat.ts`）：
  - `composer.modeLive`
  - `composer.modeNextRun`
  - `composer.modePendingUnaffected`
  - `composer.modeSwitchFailed`
- 这些提示属于状态说明，优先在模式选择器下方以小字持续展示，不做一次性 toast。

### 5.8 SSE、审计与轨迹

- **运行级切换**：`run.permission_mode_changed`，payload 包含 `previous`、`approvalMode`、`maxSearchChargeFen`、`updatedQueued`；由 `permissions/mode.ts` 在事务内更新 Run 并同步队列后发出。
- **队列级切换**：`session.queue_permission_mode_changed`，payload 包含 `approvalMode`、`maxSearchChargeFen`、`updatedQueued`；由 `message-queue/actions.ts` 的 `syncPermissionMode` 在 `store.transaction` 内写入，仅 `updatedQueued > 0` 时产生。
- 前端现有事件分发已覆盖 `run.*` 与 `session.*`，两者都会刷新会话快照，无需新增订阅分支。
- 建议在运行轨迹（`server/diagnostics`/inspector）中展示上述事件，便于回答“这条命令/这条排队消息为什么自动批准或重新弹审批”。
- `Permission` 记录的 `decisionSource` 仍为 `automatic`，`resolutionReason` 继续使用现有文案（`permissions.ts:109-112`），但须基于 `latest.approvalMode` 计算。

### 5.9 系统提示与工具集

- 只在审批档位之间切换时，`run.mode` 保持 `edit`，工具集不变化，系统提示无需重建。
- `systemPromptForRun` 在审批说明末尾追加「运行中途用户可能切换审批档位，后续工具调用始终以应用最新的实时审批裁决为准」（`run-execution-scope.ts:52-63`）；即使开头仍描述启动时档位，模型也被告知以实时裁决为准，无需重写系统提示。
- 若未来要支持运行中收紧为只读，需要另外设计：取消 pending、重写系统提示、并接受工具仍可见但被 `isEditMode()` 拒绝的中间态；本方案不包含。

---

## 六、关键时序

```text
受控修改 → 全工具自动化（运行中）
1. 用户改 Composer 胶囊
2. POST /api/runs/:id/permission-mode { approvalMode: "automatic", maxSearchChargeFen }
3. 服务端校验 → 更新 Run → 同步符合条件的桌面队列项 → 发出 run.permission_mode_changed
4. SSE 刷新快照；草稿同步为新档位
5. 下一次 Bash：
   canUseTool → PermissionService.request()
   → 读取最新 Run（automatic）
   → 基线检查后重读 latest Run 复核 autoAllowed 与 resolutionReason
   → 自动放行，Permission 记录 decisionSource=automatic
6. 切换前已挂起的 Bash 审批：仍等待人工决定 / 120 秒过期
```

```text
全工具自动化 → 受控修改
1. 同上更新 Run（清除 approvalMode 与 maxSearchChargeFen）
2. 下一次 Bash 进入 pending，Run 状态变为 awaiting_permission
3. 用户批准后执行；此时再切回自动，后续调用继续自动放行
```

---

## 七、文件清单

### 新增

| 文件                                                                | 职责                                     |
| ------------------------------------------------------------------- | ---------------------------------------- |
| `docs/decisions/2026-12-15-run-level-permission-mode-switch.md`     | 本决策与实施计划                         |
| `server/modules/runs/permissions/mode.ts`                           | 运行级权限切换领域操作、校验、事务、事件 |
| `frontend/src/use-query/runs/use-change-run-permission-mode.ts`     | 运行级 mutation 与缓存失效               |
| `frontend/src/use-query/sessions/use-sync-queue-permission-mode.ts` | 会话级队列同步 mutation 与缓存失效       |
| `tests/run-permission-mode-switch.test.ts`                          | 领域/HTTP/队列/竞态/预算单测与集成测试   |

### 修改

| 文件                                                                                                | 改动                                                                            |
| --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `shared/run/permission-tier.ts`                                                                     | 新增运行中切换请求的共享 schema/类型（`approvalMode` + `maxSearchChargeFen`）   |
| `server/modules/runs/controls.ts`                                                                   | 在 `createRunControls` 中暴露 `changePermissionMode`                            |
| `server/modules/runs/index.ts`                                                                      | 导出 `changeRunPermissionMode` 与类型                                           |
| `server/http/runs/routes.ts`                                                                        | 新增 `POST /api/runs/:id/permission-mode`，委托 `controls.changePermissionMode` |
| `server/http/sessions/message-routes.ts`                                                            | 新增 `POST /api/sessions/:id/message-queue/permission-mode` 队列级同步入口      |
| `server/modules/message-queue/actions.ts`                                                           | 队列级同步事务、筛选与 `session.queue_permission_mode_changed` 审计事件         |
| `server/modules/runs/run-execution-scope.ts`                                                        | 系统提示追加“以最新实时审批裁决为准”的说明                                      |
| `server/infra/agent/agent.ts`                                                                       | `automaticApproval` 改为运行期 getter，并提供 `getCurrentRun`                   |
| `server/modules/runs/mcp-tools/extension-tools.ts` 等                                               | 搜索报价按最新 Run 的 `maxSearchChargeFen` 动态钳制                             |
| `server/infra/agent/permissions.ts`                                                                 | 自动放行落库前按 `latest.approvalMode` 重算 `autoAllowed` 与 `resolutionReason` |
| `server/modules/runs/message-queue.ts`（及队列仓储）                                                | 更新待执行桌面受控编辑队列项的审批档位并清除 `permissionTier`                   |
| `frontend/src/use-query/runs/keys.ts`                                                               | 新增 `permissionMode` mutation key（带 `as const`）                             |
| `frontend/src/app/session/chat.tsx`                                                                 | `changeMode` 联动运行级 mutation、失败回滚（含 `searchChargeLimit`）与提示      |
| `frontend/src/features/chat/composer/composer.tsx` & `frontend/src/features/chat/mode-selector.tsx` | “立即生效/下一轮生效”标注与提示                                                 |
| `shared/i18n/catalogs/chat.ts`                                                                      | 中英文提示词条                                                                  |
| `tests/controlled-write-bash-approval.test.ts`                                                      | 复用真实 SDK fixture，补“切换后下一条自动批准”场景（或新增文件）                |

---

## 八、测试与验收

### 8.1 自动化测试

1. **领域单测**
   - 受控运行：挂起一条 Bash → 切到 `automatic` → 第二条 Bash 自动放行（Permission `decisionSource=automatic`）；
   - 再切回受控 → 第三条 Bash 重新进入 pending；
   - 切到 `auto_edits` → Write/Edit 自动放行、Bash 仍 pending；
   - `queued` 态 Run 允许切换，开始执行后即按新策略生效；
   - 校验拒绝：只读 Run、`native-v1`、重试 Run、规划/压缩 Run、无项目、侧聊、归档/停止中、`auto_edits` 或 `null` 携带 `maxSearchChargeFen`、非法费用上限；
   - 竞态：在 `request()` 等待文件基线期间切回受控，断言最终不自动放行；在等待期间于 `auto_edits` 与 `automatic` 间切换，断言 `resolutionReason` 与最终档位一致。
2. **HTTP 集成**
   - 路由成功返回更新后的 Run；错误码与状态码符合 5.2；
   - `run.permission_mode_changed` 事件写入会话历史，SSE 客户端可收到。
3. **真实 SDK fixture**
   - controlled fixture：第一条 Bash 由人工批准，切换后第二条 Bash 自动批准，第三条在切回后再次待审批；
   - 断言工具轨迹与 Permission 记录来源正确。
4. **队列**
   - 切换后待执行桌面编辑队列项的 `approvalMode` 更新且 `permissionTier` 被清除（出队不被覆盖）；
   - `channelRoute`、`scheduleDispatch`、只读、`native-v1`、规划/压缩及已进入 `delivery` 的队列项不受影响。
5. **前端**
   - 运行中切换审批档位会调用 mutation；失败时草稿与 `searchChargeLimit` 均回滚并出现错误提示；
   - 选择只读/本机信任时只写草稿并显示“下一轮生效”；
   - 无活动 Run 或不可即时切换的 Run 时不发请求。

### 8.2 真实窗口验收（Linux x64）

在隔离项目与独立 `ATELIER_DATA_DIR` 中：

1. 受控修改会话发一条会触发 Bash 的任务；在第一条审批卡片出现时，把 Composer 切到“全工具自动化”。
2. 预期：旧卡片仍在；批准后，后续 Bash 不再弹卡片，轨迹显示“自动批准”。
3. 切回“受控修改”，下一条 Bash 重新弹审批。
4. 在队列中存在一条待发送消息时切换模式，检查该消息执行时的审批行为；再单独验证「无活动 Run、队列暂停」时切换，确认队列消息按新档位执行，并在轨迹/审计中看到 `session.queue_permission_mode_changed`。
5. 只读会话或规划态中尝试切“全工具自动化”：提示仅下一轮生效，当前运行不改变。
6. 中英文切换检查提示与错误文案。

---

## 九、回退方案

- 本方案不新增数据库字段或迁移，回退只需撤回代码；历史 Run 记录与审批记录不受影响。
- 若运行级切换出现不可控问题：
  1. 前端停止调用 mutation（保留草稿逻辑），即刻回到“下一轮生效”行为；
  2. 服务端路由保留但返回 409/403 关闭入口，或直接回滚提交；
  3. `run.permission_mode_changed` 事件对旧前端无副作用（未知事件只触发一次无害的会话刷新）。
- 队列 intent 更新若单独出问题，可只回退队列同步逻辑，保留运行级切换。

---

## 十、风险与待评审项

1. **挂起审批语义（已给默认建议）：** 保持手动；若产品希望“切换即放行旧审批”，需要明确这是一次显式授权，并给出 UI 确认，不建议默认开启。
2. **排队消息语义：** 建议同步更新桌面编辑队列项并清除 `permissionTier`；若要保留排队时策略，必须在 UI 明示，否则用户会认为切换未生效。
3. **权限收紧的边界：** 运行中切回受控修改会立即影响后续调用，但不会取消已挂起的审批；这属于预期，需要在验收中覆盖。
4. **并发切换：** 多端（桌面 + Telegram 控制面板）同时切换时按最后写入生效；事件记录 `previous` 便于排查。若需要强一致，可增加 `expectedApprovalMode` 乐观锁，本期不做。
5. **只读放宽不做：** 不注册新工具是硬限制，若未来必须支持，需要单独决策“始终注册工具 + 运行中能力门禁”，风险更高。

---

## 十一、实施阶段与工作量

| 阶段    | 内容                                                 | 预估                                          |
| ------- | ---------------------------------------------------- | --------------------------------------------- |
| Phase 0 | 本决策文档 + 共享 schema + 测试桩                    | 0.5 天                                        |
| Phase 1 | 服务端领域操作、`RunControls`、路由、事件、竞态修复  | 0.5–1 天                                      |
| Phase 2 | 前端 mutation、Composer 联动、提示文案               | 0.5–1 天                                      |
| Phase 3 | 队列同步（若采用推荐语义）、自动化测试、真实窗口验收 | 1 天                                          |
| 合计    |                                                      | **约 2.5–3.5 个开发日**（不含评审与回归门禁） |

验收门禁：`npm run check`、`npm test`、`npm run build`，以及 Linux Electron 真实窗口的手工验收。

---

## 附录：证据索引

- 四档模型与审批枚举：`shared/run/permission-tier.ts:9-53`
- 五种 Composer 模式与选择器：`frontend/src/features/chat/run/mode.ts:9-38`、`frontend/src/features/chat/mode-selector.tsx:18-44`
- 创建时固化与 `permissionTier` 覆盖：`server/modules/runs/create-run.ts:201-204, 336-338, 609`
- 运行时读取最新 Run 与自动放行条件：`server/infra/agent/permissions.ts:62-119`
- 重试拒绝自动与只读回退清除：`server/modules/runs/create-run.ts:336, 396-401`、`permissions.ts:93`
- 实时 mode 守卫：`server/infra/agent/agent.ts:564`、`server/modules/runs/tools/hooks.ts:235-243`
- 工具集固化：`server/infra/agent/agent.ts:573-579`
- 本机信任不挂 `canUseTool`：`server/infra/agent/agent.ts:549-567`、`native-harness.ts:39-61`
- UI 只写草稿：`frontend/src/app/session/chat.tsx:229-240`、`frontend/src/app/drafts.ts:302-356`
- 选择器启用与锁定条件：`frontend/src/features/chat/composer/composer.tsx:617-628`
- 挂起审批不重校验模式：`server/infra/agent/permissions.ts:196-253`
- 审批 TTL：`server/modules/runs/execution-policy.ts:9`
- 队列 intent 捕获：`server/modules/runs/message-queue.ts:109-128`、`message-input.ts:39-51`
- 运行级路由与控制接口：`server/http/runs/routes.ts:16-100`、`server/modules/runs/controls.ts:12-55`
- SSE 刷新：`frontend/src/app/events.ts:150-163`
- 外部基准：Claude Code `https://code.claude.com/docs/en/permission-modes`（2026-12-15）；Codex `openai/codex@65b5a943ef93`（2026-12-14）；Gemini CLI `https://geminicli.com/docs/reference/configuration/`（2026-12-08）
