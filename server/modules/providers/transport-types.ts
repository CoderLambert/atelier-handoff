/**
 * @file 定义单轮 LlmClient 共享传输契约、错误模型与有界 HTTP 读取工具。
 * @implementation 隔离协议无关的请求/响应类型、鉴权头构造与脱敏错误体解析，避免各传输实现间产生循环依赖；LlmRequest 可选携带流式开关与 chunk 活动回调。
 * @updated 2026-12-03T23:10:00+08:00
 */
import { z } from 'zod';
import type { ReasoningEffort } from '../../../shared/types.js';
import { redactSecrets } from '../../infra/tools/secret-redaction.js';
import type { ProviderAuthScheme, ProviderProtocol, ResolvedModelTarget } from './resolver.js';

export type LlmTaskKind = 'utility' | 'reasoning';

export type LlmToolChoice =
  { type: 'auto' } | { type: 'any' } | { type: 'none' } | { type: 'tool'; name: string };

export interface LlmMessage {
  role: 'user' | 'assistant';
  content: string | unknown[];
}

export interface LlmRequest {
  target: ResolvedModelTarget;
  taskKind: LlmTaskKind;
  system?: string;
  messages: LlmMessage[];
  maxTokens: number;
  effort?: ReasoningEffort;
  tools?: unknown[];
  toolChoice?: LlmToolChoice;
  maxResponseBytes?: number;
  maxContentBlocks?: number;
  // 请求上游启用 SSE 流式传输（仅支持流式的协议生效），传输层仍聚合为完整 LlmResponse。
  stream?: boolean;
  // 每收到一个上游响应 chunk 时回调，供调用方实现空闲超时；不得在回调中抛出。
  onActivity?: () => void;
  signal: AbortSignal;
}

export interface LlmContentBlock {
  type: string;
  text?: string;
  thinking?: string;
  id?: string;
  name?: string;
  input?: unknown;
  content?: unknown;
  citations?: unknown;
  [key: string]: unknown;
}

export interface LlmUsage {
  inputTokens: number | null;
  outputTokens: number | null;
  cacheReadTokens: number | null;
  cacheCreationTokens: number | null;
}

export interface LlmResponse {
  stopReason: string | null | undefined;
  content: LlmContentBlock[];
  text: string;
  usage: LlmUsage | null;
}

export type LlmErrorKind =
  | 'invalid-endpoint'
  | 'unsupported-input'
  | 'http'
  | 'network'
  | 'aborted'
  | 'invalid-response'
  | 'response-too-large';

export class LlmError extends Error {
  constructor(
    readonly kind: LlmErrorKind,
    message: string,
    readonly details: {
      httpStatus?: number;
      upstreamType?: string;
      upstreamMessage?: string;
    } = {},
  ) {
    super(message);
    this.name = 'LlmError';
  }
}

export interface LlmTransport {
  readonly protocol: ProviderProtocol;
  send(request: LlmRequest): Promise<LlmResponse>;
}

export const DEFAULT_MAX_RESPONSE_BYTES = 256 * 1024;
const MAX_ERROR_BODY_BYTES = 8 * 1024;

const upstreamErrorSchema = z.object({
  error: z
    .object({
      type: z.string().max(120).optional(),
      code: z.union([z.string().max(120), z.number()]).optional(),
      message: z.string().max(2000).optional(),
    })
    .optional(),
  message: z.string().max(2000).optional(),
});

export function buildProviderAuthHeaders(
  authScheme: ProviderAuthScheme,
  token: string,
): Record<string, string> {
  if (authScheme === 'none' || !token) return {};
  if (authScheme === 'x-api-key') return { 'x-api-key': token };
  return { Authorization: `Bearer ${token}` };
}

export async function readBoundedResponseBytes(
  response: Response,
  maxBytes: number,
  onActivity?: () => void,
): Promise<{ ok: true; text: string } | { ok: false; reason: 'invalid' | 'too-large' }> {
  const reader = response.body?.getReader();
  if (!reader) return { ok: false, reason: 'invalid' };
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      onActivity?.();
      size += value.length;
      if (size > maxBytes) {
        await reader.cancel();
        return { ok: false, reason: 'too-large' };
      }
      chunks.push(value);
    }
    return { ok: true, text: Buffer.concat(chunks, size).toString('utf8') };
  } finally {
    reader.releaseLock();
  }
}

export async function parseUpstreamErrorBody(
  response: Response,
): Promise<{ upstreamType?: string; upstreamMessage?: string }> {
  try {
    const reader = response.body?.getReader();
    if (!reader) return {};
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      while (size < MAX_ERROR_BODY_BYTES) {
        const { done, value } = await reader.read();
        if (done) break;
        const remaining = MAX_ERROR_BODY_BYTES - size;
        if (value.length > remaining) {
          chunks.push(value.subarray(0, remaining));
          size += remaining;
          await reader.cancel();
          break;
        }
        chunks.push(value);
        size += value.length;
      }
    } finally {
      reader.releaseLock();
    }
    const rawText = Buffer.concat(chunks, size).toString('utf8').trim();
    if (!rawText) return {};
    try {
      const parsed = upstreamErrorSchema.safeParse(JSON.parse(rawText));
      if (parsed.success) {
        const rawType = parsed.data.error?.type ?? parsed.data.error?.code;
        const upstreamType = rawType !== undefined ? String(rawType) : undefined;
        const message = parsed.data.error?.message ?? parsed.data.message;
        return {
          ...(upstreamType ? { upstreamType } : {}),
          ...(message
            ? { upstreamMessage: redactSecrets(message, 'diagnostic').slice(0, 600) }
            : {}),
        };
      }
    } catch {
      /* Plain-text upstream error body falls through below. */
    }
    return { upstreamMessage: redactSecrets(rawText, 'diagnostic').slice(0, 400) };
  } catch {
    return {};
  }
}
