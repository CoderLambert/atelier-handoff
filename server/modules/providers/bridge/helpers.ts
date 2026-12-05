/**
 * @file 提供 Anthropic 协议桥的鉴权、HTTP 读写、脱敏错误格式化与用量转换辅助函数。
 * @implementation 实现常量时间 Token 校验、JSON/SSE 写出、请求体大小限制读取、Token 估算与 Anthropic usage 映射。
 * @updated 2026-12-04T15:05:00+08:00
 */
import { timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { APICallError, type LanguageModelUsage, type ProviderMetadata } from 'ai';
import type { BridgeAdapterSessionState } from '../adapters/types.js';
import { redactTokenAndSecrets } from '../ai-sdk-transports.js';
import { BridgeRequestError, MAX_REQUEST_BODY_BYTES } from './types.js';

export function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function constantTimeTokenEquals(actual: string | undefined, expected: string): boolean {
  if (!actual) return false;
  const a = Buffer.from(actual, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function isAuthorized(incoming: IncomingMessage, token: string): boolean {
  const authHeader = incoming.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    if (constantTimeTokenEquals(authHeader.slice(7), token)) return true;
  }
  const apiKeyHeader = incoming.headers['x-api-key'];
  if (typeof apiKeyHeader === 'string' && constantTimeTokenEquals(apiKeyHeader, token)) {
    return true;
  }
  return false;
}

function mapErrorStatusToAnthropicType(status: number): string {
  if (status === 400) return 'invalid_request_error';
  if (status === 401) return 'authentication_error';
  if (status === 403) return 'permission_error';
  if (status === 404) return 'not_found_error';
  if (status === 413) return 'request_too_large';
  if (status === 429) return 'rate_limit_error';
  if (status === 503 || status === 529) return 'overloaded_error';
  return 'api_error';
}

export function formatSanitizedAnthropicError(
  error: unknown,
  upstreamToken?: string,
): { status: number; body: { type: 'error'; error: { type: string; message: string } } } {
  if (error instanceof BridgeRequestError) {
    return {
      status: error.status,
      body: {
        type: 'error',
        error: {
          type: error.errorType,
          message: redactTokenAndSecrets(error.message, upstreamToken).slice(0, 800),
        },
      },
    };
  }
  if (APICallError.isInstance(error)) {
    const status = error.statusCode && error.statusCode >= 400 ? error.statusCode : 502;
    const rawDetail = error.responseBody || error.message || `Upstream HTTP ${status}`;
    return {
      status,
      body: {
        type: 'error',
        error: {
          type: mapErrorStatusToAnthropicType(status),
          message: redactTokenAndSecrets(rawDetail, upstreamToken).slice(0, 800),
        },
      },
    };
  }
  const rawMessage = error instanceof Error ? error.message : 'Upstream provider request failed.';
  return {
    status: 502,
    body: {
      type: 'error',
      error: {
        type: 'api_error',
        message: redactTokenAndSecrets(rawMessage, upstreamToken).slice(0, 800),
      },
    },
  };
}

export function estimateInputTokens(rawBody: unknown): number {
  const serialized = JSON.stringify(rawBody ?? {});
  return Math.max(1, Math.ceil(serialized.length / 4));
}

export function toAnthropicUsage(
  usage: LanguageModelUsage | undefined,
  sessionState?: BridgeAdapterSessionState,
  providerMetadata?: ProviderMetadata,
) {
  const details = sessionState?.extractUsageDetails?.(usage, providerMetadata);
  const cacheRead = details?.cacheReadTokens ?? usage?.inputTokenDetails?.cacheReadTokens ?? 0;
  const cacheCreation =
    details?.cacheCreationTokens ?? usage?.inputTokenDetails?.cacheWriteTokens ?? 0;
  const inputTokens =
    usage?.inputTokenDetails?.noCacheTokens ?? Math.max(0, (usage?.inputTokens ?? 0) - cacheRead);
  const outputTokens = usage?.outputTokens ?? 0;
  return {
    input_tokens: inputTokens,
    output_tokens: outputTokens,
    // Always emit the cache counters, including zeros: Anthropic wire responses for
    // cache-enabled requests carry explicit zeros, and consumers treat absent fields
    // as unreported, which would hide the cache hit ratio on warm requests.
    cache_read_input_tokens: cacheRead,
    cache_creation_input_tokens: cacheCreation,
  };
}

export function writeJson(
  res: ServerResponse,
  status: number,
  payload: unknown,
  requestId?: string,
): void {
  if (res.destroyed || res.writableEnded) return;
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    ...(requestId ? { 'request-id': requestId } : {}),
  });
  res.end(JSON.stringify(payload));
}

export function writeSseEvent(res: ServerResponse, event: string, data: unknown): void {
  if (res.destroyed || res.writableEnded) return;
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

export async function readJsonBody(incoming: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of incoming) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > MAX_REQUEST_BODY_BYTES) {
      throw new BridgeRequestError(413, 'request_too_large', 'Request body exceeds 32 MiB limit.');
    }
    chunks.push(buf);
  }
  const text = Buffer.concat(chunks, total).toString('utf8');
  try {
    return JSON.parse(text);
  } catch {
    throw new BridgeRequestError(400, 'invalid_request_error', 'Request body is not valid JSON.');
  }
}
