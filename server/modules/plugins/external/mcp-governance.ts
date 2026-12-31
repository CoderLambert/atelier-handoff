/**
 * @file 外部插件声明式 MCP 工具（storageTools / workerTools）的共享治理辅助逻辑。
 * @implementation 统一 64 KiB 参数上限校验、64 KiB 返回值有界截断、只读注解透传、受控修改模式复核、审批命令脱敏格式化与 mcp.call_started/finished 审计事件上报。
 * @updated 2026-12-30T21:46:00-08:00
 */
import { AppError } from '#shared/errors.js';

export const MAX_EXTERNAL_PLUGIN_MCP_ARG_BYTES = 64 * 1024;
export const MAX_EXTERNAL_PLUGIN_MCP_OUTPUT_BYTES = 64 * 1024;

export interface ExternalPluginMcpToolAnnotations {
  readonly readOnlyHint?: boolean;
  readonly idempotentHint?: boolean;
  readonly openWorldHint?: boolean;
}

export interface ExternalPluginMcpToolExtras {
  readonly searchHint?: string;
  readonly annotations?: ExternalPluginMcpToolAnnotations;
}

export const READ_ONLY_PLUGIN_MCP_TOOL_EXTRAS: ExternalPluginMcpToolExtras = {
  annotations: {
    readOnlyHint: true,
    idempotentHint: true,
    openWorldHint: false,
  },
};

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

export interface TruncatedPluginMcpOutput {
  readonly truncated: true;
  readonly originalBytes: number;
  readonly maxBytes: number;
  readonly preview: string;
}

export interface BoundedPluginMcpOutputResult {
  readonly value: unknown;
  readonly truncated: boolean;
  readonly originalBytes: number;
}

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

function adjustSurrogateBoundary(text: string, end: number): number {
  if (end <= 0 || end >= text.length) return end;
  const code = text.charCodeAt(end - 1);
  // Avoid splitting a UTF-16 high surrogate from its low surrogate.
  if (code >= 0xd800 && code <= 0xdbff) {
    return end - 1;
  }
  return end;
}

export function boundPluginMcpOutput(
  value: unknown,
  maxBytes: number = MAX_EXTERNAL_PLUGIN_MCP_OUTPUT_BYTES,
): BoundedPluginMcpOutputResult {
  let normalized: unknown = value === undefined ? null : value;
  let serialized: string;
  try {
    const rawSerialized = JSON.stringify(normalized);
    if (typeof rawSerialized !== 'string') {
      normalized = null;
      serialized = 'null';
    } else {
      serialized = rawSerialized;
    }
  } catch {
    let fallbackPreview = '[Unserializable]';
    try {
      fallbackPreview = String(value);
    } catch {
      fallbackPreview = '[Unserializable]';
    }
    serialized = JSON.stringify({
      error: 'Unserializable plugin output',
      preview: fallbackPreview,
    });
  }
  const originalBytes = Buffer.byteLength(serialized, 'utf8');
  if (originalBytes <= maxBytes) {
    return { value: normalized, truncated: false, originalBytes };
  }

  let lo = 0;
  let hi = serialized.length;
  let bestPreview = '';
  while (lo <= hi) {
    const mid = Math.floor((lo + hi) / 2);
    const safeEnd = adjustSurrogateBoundary(serialized, mid);
    const candidatePreview = serialized.slice(0, safeEnd);
    const candidateEnvelope: TruncatedPluginMcpOutput = {
      truncated: true,
      originalBytes,
      maxBytes,
      preview: candidatePreview,
    };
    const candidateBytes = Buffer.byteLength(JSON.stringify(candidateEnvelope), 'utf8');
    if (candidateBytes <= maxBytes) {
      bestPreview = candidatePreview;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }

  const envelope: TruncatedPluginMcpOutput = {
    truncated: true,
    originalBytes,
    maxBytes,
    preview: bestPreview,
  };
  return { value: envelope, truncated: true, originalBytes };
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
}): Promise<unknown> {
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
    const rawResult = await execute();
    host.toolSignal().throwIfAborted();
    const bounded = boundPluginMcpOutput(rawResult);
    host.event('mcp.call_finished', {
      ...identity,
      status: 'succeeded',
      ...(bounded.truncated
        ? { outputTruncated: true, outputOriginalBytes: bounded.originalBytes }
        : {}),
    });
    return bounded.value;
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
