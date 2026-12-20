/**
 * @file 外部插件声明式 MCP 工具（storageTools / workerTools）的共享治理辅助逻辑。
 * @implementation 统一 64 KiB 参数上限校验、受控修改模式复核、审批命令格式化与 mcp.call_started/finished 审计事件上报。
 * @updated 2026-12-20T06:29:00-08:00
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
  /^(?:authorization|proxy-authorization|cookie|set-cookie|x-api-key|x-auth-token|api[_-]?key|auth[_-]?token|access[_-]?token|refresh[_-]?token|id[_-]?token|session[_-]?token|token|secret|client[_-]?secret|webhook[_-]?secret|private[_-]?key|password|passwd|sig|signature)$/iu;

function redactUrlString(raw: string): string {
  if (!/^https?:\/\//iu.test(raw)) return raw;
  try {
    const parsed = new URL(raw);
    let mutated = false;
    if (parsed.username || parsed.password) {
      parsed.username = 'REDACTED';
      parsed.password = 'REDACTED';
      mutated = true;
    }
    for (const key of [...parsed.searchParams.keys()]) {
      if (SENSITIVE_ARG_KEY_RE.test(key)) {
        parsed.searchParams.set(key, 'REDACTED');
        mutated = true;
      }
    }
    if (parsed.hash && parsed.hash.includes('=')) {
      const frag = new URLSearchParams(parsed.hash.slice(1));
      let fragMutated = false;
      for (const key of [...frag.keys()]) {
        if (SENSITIVE_ARG_KEY_RE.test(key)) {
          frag.set(key, 'REDACTED');
          fragMutated = true;
        }
      }
      if (fragMutated) {
        parsed.hash = `#${frag.toString()}`;
        mutated = true;
      }
    }
    return mutated ? parsed.toString() : raw;
  } catch {
    return raw;
  }
}

function redactApprovalPreviewValue(value: unknown, depth = 0): unknown {
  if (typeof value === 'string') return redactUrlString(value);
  if (value === null || typeof value !== 'object') return value;
  if (depth > 8) return '[TRUNCATED]';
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
