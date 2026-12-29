/**
 * @file runs 领域模块根出口。
 * @implementation 统一向其他服务端领域模块暴露公共契约与用例入口。
 * @updated 2026-12-26T12:20:00-06:00
 */
export {
  commandSandboxCapabilities,
  commandsAvailable,
  runCommand,
} from '#server/infra/tools/commands.js';
export {
  activeSessionScopeProviders,
  listHiddenSessionIds,
  projectSessionRefsScopeProvider,
  registerSessionScopeProvider,
  requireConsumerWorkspace,
  resolveAuthorizedMemberships,
  resolveConsumerRunScope,
  sideChatScopeProvider,
  type ConsumerScopeStore,
  type SessionScopeProvider,
  type WorkspaceRunScope,
} from '#server/infra/store/consumer-scope.js';
export { createRunControls, type RunControls } from './controls.js';
export { createRunStarter, type StartRun } from './create-run.js';
export {
  assertNativeExecution,
  CONTROLLED_APPROVAL_TTL_MS,
  CONTROLLED_COMMAND_TIMEOUT_MS,
  CONTROLLED_MCP_TOOL_TIMEOUT_MS,
} from './execution-policy.js';
export {
  executorSchema,
  queuedIntent,
  scheduleDispatchSchema,
  sessionMessageInput,
  type Executor,
  type ScheduleDispatch,
  type SessionMessageInput,
} from './message-input.js';
export {
  hasQueueScopeError,
  MessageQueue,
  queueExtensionResend,
  queueScopeChanged,
  type PendingSessionMessage,
} from './message-queue.js';
export {
  activateLivePlan,
  awaitLivePlanReview,
  decideLivePlan,
  endLivePlan,
  livePlanReviewTimeoutMs,
  livePlanRevision,
  livePlanTitle,
  stalePlan,
} from './plan/live-review.js';
export { changeRunPermissionMode, type PermissionModeStore } from './permissions/mode.js';
export {
  changeSessionPlanMode,
  planChanged,
  planVersionConflict,
  requireSessionPlan,
  storePlanMode,
  supportsSessionPlan,
} from './plan/session-mode.js';
export { createExecutionSlots } from './execution-slots.js';
export type { BranchOrchestrationToolService, TicketToolService } from './mcp-tools/types.js';
export {
  assertSideChatInput,
  prepareSideChatPolicy,
  stopSideChatsOnRouteChange,
  verifiedSideChatInput,
  withSideChatSeed,
} from './side-chat/policy.js';
export {
  AgentRunner,
  type AttachmentImages,
  type LiveInput,
  type Runner,
} from './runner/agent-runner.js';
export { createRunQueries, type RunQueries, type RunQueriesStore } from './queries/run-queries.js';
