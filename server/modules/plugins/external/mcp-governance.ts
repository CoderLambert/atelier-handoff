/**
 * @file 外部插件声明式 MCP 工具（storageTools / workerTools）的共享治理辅助逻辑。
 * @implementation 统一 64 KiB 参数上限校验、受控修改模式复核、审批命令格式化与 mcp.call_started/finished 审计事件上报。
 * @updated 2026-12-20T05:39:00-08:00
 */
import { AppError } from '#shared/errors.js';

export const MAX_EXTERNAL_PLUGIN_MCP_ARG_BYTES = 64 * 1024;

export interface ExternalPluginMcpApprovalRequest {
  readonly toolCallId: string;
  readonly kind: 'mcp';
  readonly command: string;
  readonly reason: string;
}

export interface ExternalPluginMcpHost {
  readonly run: { readonly mode: 'readonly' | 'edit' };
  readonly getCurrentRun?: () => { readonly mode: 'readonly' | 'edit' };
  readonly projectId?: string | null;
  verifyCurrent(): void;
  verifyDispatch(): Promise<void>;
  toolSignal(): AbortSignal;
  approve(operation: ExternalPluginMcpApprovalRequest, signal: AbortSignal): Promise<unknown>;
  event(type: string, payload: Record<string, unknown>): void;
}

export type ExternalPluginMcpSource = 'plugin-storage' | 'plugin-worker';

export function encodeAndCheckPluginMcpArgs(args: unknown): string {
  let encoded: string;
  try {
    encoded = JSON.stringify(args ?? {});
  } catch {
    throw new AppError('INVALID_INPUT', 'MCP 工具参数无法序列化为 JSON。', 400);
  }
  if (Buffer.byteLength(encoded) > MAX_EXTERNAL_PLUGIN_MCP_ARG_BYTES) {
    throw new AppError('MCP_ARGUMENTS_TOO_LARGE', 'MCP 工具参数过大。', 413);
  }
  return encoded;
}

export function resolveCurrentRunMode(host: ExternalPluginMcpHost): 'readonly' | 'edit' {
  return (host.getCurrentRun?.() ?? host.run).mode;
}

export function assertEditModeForPluginMcp(host: ExternalPluginMcpHost): void {
  if (resolveCurrentRunMode(host) !== 'edit') {
    throw new AppError('MCP_TOOL_NOT_ALLOWED', '此工具需要受控修改模式。', 403);
  }
}

const SENSITIVE_ARG_KEY_RE =
  /^(?:authorization|proxy-authorization|cookie|set-cookie|x-api-key|api[_-]?key|access[_-]?token|refresh[_-]?token|id[_-]?token|token|secret|client[_-]?secret|password|passwd)$/iu;

function redactApprovalPreviewValue(value: unknown, depth = 0): unknown {
  if (depth > 8 || value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    return value.map((item) => redactApprovalPreviewValue(item, depth + 1));
  }
  const out: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(value)) {
    out[key] = SENSITIVE_ARG_KEY_RE.test(key)
      ? '[REDACTED]'
      : redactApprovalPreviewValue(val, depth + 1);
  }
  return out;
}

export function formatPluginMcpCommand(pluginId: string, toolName: string, args: unknown): string {
  const safeArgs = redactApprovalPreviewValue(args ?? {});
  return `${pluginId}/${toolName}\n${JSON.stringify(safeArgs, null, 2)}`;
}

export async function runWithPluginMcpAudit<T>(options: {
  host: ExternalPluginMcpHost;
  pluginId: string;
  source: ExternalPluginMcpSource;
  toolName: string;
  toolCallId: string;
  execute: () => Promise<T>;
}): Promise<T> {
  const { host, pluginId, source, toolName, toolCallId, execute } = options;
  const identity = {
    server: pluginId,
    pluginId,
    source,
    tool: toolName,
    toolCallId,
  };
  host.event('mcp.call_started', identity);
  try {
    const result = await execute();
    host.toolSignal().throwIfAborted();
    host.event('mcp.call_finished', { ...identity, status: 'succeeded' });
    return result;
  } catch (error) {
    const canceled =
      host.toolSignal().aborted || (error instanceof AppError && error.code === 'RUN_STOPPED');
    const code =
      error instanceof AppError ? error.code : canceled ? 'RUN_STOPPED' : 'PLUGIN_TOOL_FAILED';
    host.event('mcp.call_finished', {
      ...identity,
      status: canceled ? 'canceled' : 'failed',
      code,
    });
    throw error;
  }
}
