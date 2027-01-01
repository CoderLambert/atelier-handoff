/**
 * @file 核验仅向主会话开放的 MCP 工具调用者。
 * @implementation 拒绝其他 SDK 会话和子任务申请票据，团队工具须已随本轮实际注册。
 * @updated 2027-01-02T14:00:00+08:00
 */
import type { PreToolUseHookInput } from '@anthropic-ai/claude-agent-sdk';
import { AppError } from '#shared/errors.js';
import { collaborationNames } from '../mcp-tools/collaboration/policy.js';
import { isTeamTool } from '../mcp-tools/team-types.js';
import type { ParseMcpInput } from '../mcp-tools/types.js';

export function verifyMainMcpCaller(
  event: PreToolUseHookInput,
  sdkSessionId: string,
  registered: ReadonlyMap<string, ParseMcpInput>,
) {
  const primary = event.agent_id === undefined && event.session_id === sdkSessionId;
  const teamTool = isTeamTool(event.tool_name);
  if (teamTool && (!primary || !registered.has(event.tool_name)))
    throw new AppError('TEAM_TOOL_DENIED', '团队工具仅允许当前主会话使用。', 403);
  if (!primary && collaborationNames.some((name) => event.tool_name === 'mcp__atelier__' + name))
    throw new AppError('COLLABORATION_DENIED', '协作工具仅允许当前主会话使用。', 403);
  return teamTool;
}
