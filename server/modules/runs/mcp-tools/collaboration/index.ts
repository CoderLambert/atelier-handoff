/**
 * @file 按可信宿主提供的角色投影协作工具。
 * @implementation 两个引擎共用严格输入与一次性调用记录，处理器不读取模型声明的主体或权限。
 * @updated 2027-01-01T03:22:44+08:00
 */
import { collaborationInputs } from '#server/modules/runs/collaboration/types.js';
import { denied } from '#server/modules/runs/capabilities/authorization/check.js';
import type { RunMcpToolHost, ToolRegistration } from '../types.js';
import { actions, access, descriptions } from './policy.js';

export function registerCollaborationTools(
  host: RunMcpToolHost,
  { custom, mcpTools }: ToolRegistration,
) {
  const { collaboration, projectId, run } = host;
  if (!collaboration || !projectId || !host.allowed('read')) return;
  for (const action of actions) {
    if (!collaboration.can(action)) continue;
    const name = 'agent_' + action;
    mcpTools.push(
      custom(
        name,
        descriptions[action],
        collaborationInputs[action].shape,
        async (args, id, _prompt, context) => {
          const verify = () => {
            host.verifyCurrent();
            const tool = host.getTool(id);
            if (
              !host.allowed('read') ||
              tool.id !== id ||
              tool.name !== 'mcp__atelier__' + name ||
              tool.runId !== run.id ||
              tool.sessionId !== run.sessionId ||
              tool.subagentId !== undefined ||
              tool.endedAt ||
              (tool.status !== 'running' && tool.status !== 'awaiting_permission')
            )
              denied();
          };
          return collaboration.invoke(action, args, {
            id,
            verify,
            signal: host.toolSignal(),
            context,
          });
        },
        { alwaysLoad: true, annotations: { readOnlyHint: access(action) === 'read' } },
      ),
    );
  }
}
