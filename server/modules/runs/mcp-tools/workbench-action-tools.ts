/**
 * @file 注册共享静态工作台动作对应的受控 MCP 工具。
 * @implementation 将 shared/actions 中暴露给 LLM 的动作接入 CustomToolRegistrar，在外部通道、后台调度与规划态自动裁剪 UI 工具，并校验在线状态与风险审批。
 * @updated 2026-12-03T21:27:00+08:00
 */
import {
  allWorkbenchActions,
  uiActionEventPayloadSchema,
  type LlmExposedWorkbenchAction,
} from '#shared/actions/index.js';
import { pluginIdForActionTarget } from '#shared/plugins/index.js';
import type { RunMcpToolHost, ToolRegistration } from './types.js';

export function shouldExposeWorkbenchUiTools(
  host: Pick<RunMcpToolHost, 'run' | 'projectId'>,
): boolean {
  if (!host.projectId) return false;
  if (host.run.purpose === 'plan-proposal') return false;
  if (host.run.channelRouteRevision) return false;
  if (host.run.scheduleMeta) return false;
  if (host.run.retryOf) return false;
  return true;
}

function isLlmAction(
  action: (typeof allWorkbenchActions)[number],
): action is LlmExposedWorkbenchAction {
  return action.llmToolName !== undefined && action.exposure.some((item) => item === 'llm');
}

export function registerWorkbenchActionTools(host: RunMcpToolHost, registration: ToolRegistration) {
  if (!shouldExposeWorkbenchUiTools(host)) return;
  const { custom, mcpTools } = registration;

  for (const action of allWorkbenchActions) {
    if (!isLlmAction(action)) continue;
    if (
      action.pluginId &&
      host.isPluginEnabled &&
      !host.isPluginEnabled(action.pluginId, host.projectId)
    ) {
      continue;
    }
    const shape = action.inputShape ?? {};
    mcpTools.push(
      custom(
        action.llmToolName,
        action.llmDescription,
        shape,
        async (args, toolCallId) => {
          host.verifyCurrent();
          const rawArgs = (args ?? {}) as Record<string, unknown>;
          const target = action.resolveTarget ? action.resolveTarget(rawArgs) : action.target;
          const targetPluginId = pluginIdForActionTarget(target, action.pluginId);
          if (
            targetPluginId &&
            host.isPluginEnabled &&
            !host.isPluginEnabled(targetPluginId, host.projectId)
          ) {
            return {
              executed: false,
              actionId: action.id,
              reason: `Workbench plugin "${targetPluginId}" is currently disabled.`,
            };
          }

          if (action.riskLevel === 'mutate' || action.riskLevel === 'destructive') {
            await host.approve(
              {
                toolCallId,
                kind: 'mcp',
                command: `${action.llmToolName}\n${JSON.stringify(args, null, 2)}`,
                reason: `执行工作台动作「${action.id}」需要确认。`,
                requireManual: action.riskLevel === 'destructive',
              },
              host.toolSignal(),
            );
            host.verifyCurrent();
            if (
              targetPluginId &&
              host.isPluginEnabled &&
              !host.isPluginEnabled(targetPluginId, host.projectId)
            ) {
              return {
                executed: false,
                actionId: action.id,
                reason: `Workbench plugin "${targetPluginId}" is currently disabled.`,
              };
            }
          }

          if (target.kind === 'panel' || target.kind === 'view') {
            if (host.hasActiveUiClient && !host.hasActiveUiClient()) {
              return {
                executed: false,
                actionId: action.id,
                reason:
                  'No active workbench window is currently online to present this UI surface.',
              };
            }
            const payload = uiActionEventPayloadSchema.parse({
              actionId: action.id,
              projectId: host.projectId,
              target,
            });
            host.event('ui.action', payload);
            return {
              executed: true,
              actionId: action.id,
              target: payload.target,
            };
          }

          return {
            executed: false,
            actionId: action.id,
            reason: 'Unsupported workbench action target kind for UI dispatch.',
          };
        },
        action.riskLevel === 'ui' || action.riskLevel === 'read'
          ? { annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false } }
          : undefined,
      ),
    );
  }
}
