/**
 * @file 共享人工终端 MCP 工具薄门面：统一校验权限与插件开关并装配只读观测与交互式输入工具。
 * @implementation 每个运行目录独立复用附着检查，装配列表、快照、多终端等待与受控输入，提供审批目标基线。
 * @updated 2027-01-01T02:43:47+08:00
 */
import { AppError } from '#shared/errors.js';
import type { ToolRegistration } from './types.js';
import { createTerminalAccess } from './terminal/access.js';
import { registerTerminalInputTool } from './terminal/input-tool.js';
import { registerTerminalReadTools } from './terminal/read-tools.js';
import { registerTerminalWaitAnyTool } from './terminal/wait-any-tool.js';
import type { TerminalToolHost } from './terminal/schemas.js';

export type { TerminalToolHost };
export { terminalTargetBaseline } from './terminal/access.js';

export function registerTerminalTools(
  host: TerminalToolHost,
  registration: ToolRegistration,
): void {
  const { terminals, run, projectId, allowed, isPluginEnabled, verifyCurrent, toolSignal } = host;
  if (!terminals || !projectId) return;
  if (!allowed('read') && !allowed('command')) return;
  if (isPluginEnabled && !isPluginEnabled('atelier.terminal', projectId)) return;

  const { custom, mcpTools } = registration;
  const sessionId = run.sessionId;

  const assertTerminalPluginEnabled = () => {
    verifyCurrent();
    if (isPluginEnabled && !isPluginEnabled('atelier.terminal', projectId)) {
      throw new AppError('PLUGIN_DISABLED', '内置终端插件已停用。', 403);
    }
  };

  const access = createTerminalAccess(host);
  const readCtx = {
    access,
    terminals,
    sessionId,
    toolSignal,
    custom,
    mcpTools,
    assertTerminalPluginEnabled,
  };
  registerTerminalReadTools(readCtx);
  registerTerminalWaitAnyTool(readCtx);

  if (run.mode !== 'edit' || !allowed('command') || run.retryOf) {
    return;
  }

  registerTerminalInputTool({
    access,
    host,
    terminals,
    sessionId,
    custom,
    mcpTools,
    assertTerminalPluginEnabled,
  });
}
