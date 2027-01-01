/**
 * @file 提供动态角色目录、确认新建、委派解析和受限业务操作入口。
 * @implementation 暴露会话角色管理、授权复核与点名快照，保留认证 HTTP 草稿入口。
 * @updated 2027-01-02T14:00:00+08:00
 */
export { listSubagents } from './registry.js';
export { prepareSubagentBindings, assertSubagentBindings } from './bindings.js';
export { createSubagentCreationService } from './creation/service.js';
export { resolveRunSubagents } from './resolve-run.js';
export { invokeSubagentOperation } from './operations/service.js';
export { previewSubagentDraft } from './draft.js';
export { previewTools } from './tool-preview.js';
export { setAutoSubagentGrant } from './grant-service.js';
export { createTeamRoleService, projectRoleCreation, teamRoleInputSchema } from './team-roles.js';
export type { TeamRoleInput, TeamRoleApproval, TeamRoleOperationResult } from './team-roles.js';
