/**
 * @file 共享人工终端 MCP 工具薄门面：统一校验权限与插件开关并装配只读观测与交互式输入工具。
 * @implementation 委托给 terminal/read-tools.ts 与 terminal/input-tool.ts，保持对 mcp-tools/index.ts 及测试的 100% 导出兼容。
 * @updated 2026-12-26T07:52:00-06:00
 */
import { AppError } from '#shared/errors.js';
import type { ToolRegistration } from './types.js';
import { registerTerminalInputTool } from './terminal/input-tool.js';
import { registerTerminalReadTools } from './terminal/read-tools.js';
import { registerTerminalWaitAnyTool } from './terminal/wait-any-tool.js';
import type { TerminalToolHost } from './terminal/schemas.js';

export type { TerminalToolHost };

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

  const readCtx = {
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
    host,
    terminals,
    sessionId,
    custom,
    mcpTools,
    assertTerminalPluginEnabled,
  });
}
