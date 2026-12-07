/**
 * @file 导出项目工单领域服务、插件与状态同步入口。
 * @implementation 收口模块对外边界，供 HTTP 路由、运行时与测试统一引入。
 * @updated 2026-12-07T06:59:00-06:00
 */
export { buildStagePrompt } from './prompts.js';
export { syncTicketFromRun, type TicketRunSyncInput } from './run-sync.js';
export { createTicketDeletionParticipant, ticketScopeProvider } from './scope-plugin.js';
export {
  createTicketService,
  type DispatchStageRunInput,
  type ProvisionTicketWorkspaceResult,
  type TicketService,
  type TicketServiceDependencies,
} from './service.js';
