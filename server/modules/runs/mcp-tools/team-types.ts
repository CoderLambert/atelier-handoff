/**
 * @file 定义主会话团队工具的宿主端口和工具名称。
 * @implementation 只接收已解析任务参数，宿主保留队列、版本映射和执行所有权。
 * @updated 2027-01-02T14:00:00+08:00
 */
import { z } from 'zod';
import { subagentSlugSchema } from '#shared/subagents/schema.js';
import {
  teamRoleInputSchema,
  type TeamRoleApproval,
  type TeamRoleOperationResult,
} from '#server/modules/subagents/index.js';
import type { TeamMessage, TeamSpawn, TeamTask } from '../team/scheduler-types.js';

export interface TeamToolHost {
  spawn(input: TeamSpawn, roleSlug?: string): Promise<TeamTask>;
  list(): TeamTask[];
  wait(ids?: readonly string[], signal?: AbortSignal): Promise<TeamTask[]>;
  send(id: string, message: TeamMessage): TeamTask;
  stop(id: string): TeamTask;
  resume(id: string): TeamTask;
  closeAgent(id: string): TeamTask;
  mutateRole(
    input: TeamRoleToolInput,
    approve: (operation: TeamRoleApproval) => Promise<boolean>,
  ): Promise<TeamRoleOperationResult>;
}

const names = new Set([
  'mcp__atelier__spawn_agent',
  'mcp__atelier__list_agents',
  'mcp__atelier__wait_agent',
  'mcp__atelier__send_message',
  'mcp__atelier__interrupt_agent',
  'mcp__atelier__resume_agent',
  'mcp__atelier__close_agent',
  'mcp__atelier__manage_agent',
]);

export const isTeamTool = (name: string) => names.has(name);
export const teamRoleToolInputSchema = z.union([
  teamRoleInputSchema,
  z.strictObject({ action: z.enum(['enable', 'revoke']), roleSlug: subagentSlugSchema }),
]);
type TeamRoleToolInput = z.infer<typeof teamRoleToolInputSchema>;
