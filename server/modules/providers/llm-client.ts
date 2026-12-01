/**
 * @file 提供面向单轮模型请求的统一 LlmClient 与可插拔 Anthropic Messages 传输实现。
 * @implementation 依据 ModelProfile 自动处理思考模式、tool_choice 兼容、thinking 块过滤、有界响应与结构化错误体解析。
 * @updated 2026-11-30T08:42:00-06:00
 */
import { z } from 'zod';
import type { ReasoningEffort } from '../../../shared/types.js';
import { redactSecrets } from '../../secret-redaction.js';
import {
  resolveMessagesEndpoint,
  type ProviderProtocol,
  type ResolvedModelTarget,
} from './resolver.js';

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
  signal: AbortSignal;
}

export interface LlmContentBlock {
  type: string;
  text?: string;
  name?: string;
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
  'invalid-endpoint' | 'http' | 'network' | 'aborted' | 'invalid-response' | 'response-too-large';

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

const DEFAULT_MAX_RESPONSE_BYTES = 256 * 1024;
const MAX_ERROR_BODY_BYTES = 8 * 1024;
const ANTHROPIC_VERSION = '2023-06-01';

const rawContentBlockSchema = z
  .object({
    type: z.string(),
    text: z.string().optional(),
    name: z.string().optional(),
    content: z.unknown().optional(),
    citations: z.unknown().optional(),
  })
  .passthrough();

const rawEnvelopeSchema = z.object({
  stop_reason: z.string().nullable().optional(),
  content: z.array(rawContentBlockSchema),
  usage: z
    .object({
      input_tokens: z.number().int().nonnegative().optional(),
      output_tokens: z.number().int().nonnegative().optional(),
      cache_read_input_tokens: z.number().int().nonnegative().nullable().optional(),
      cache_creation_input_tokens: z.number().int().nonnegative().nullable().optional(),
    })
    .optional(),
});

const upstreamErrorSchema = z.object({
  error: z
    .object({
      type: z.string().max(120).optional(),
      message: z.string().max(2000).optional(),
    })
    .optional(),
  message: z.string().max(2000).optional(),
});

async function readBoundedBytes(
  response: Response,
  maxBytes: number,
): Promise<{ ok: true; text: string } | { ok: false; reason: 'invalid' | 'too-large' }> {
  const reader = response.body?.getReader();
  if (!reader) return { ok: false, reason: 'invalid' };
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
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

async function parseErrorBody(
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
        const upstreamType = parsed.data.error?.type;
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

export function buildAnthropicMessagesBody(request: LlmRequest): Record<string, unknown> {
  const { target, taskKind, system, messages, maxTokens, effort, tools, toolChoice } = request;
  const { profile } = target;
  const disableThinking = taskKind === 'utility' && profile.thinkingDefault === 'enabled';
  const effectiveThinkingEnabled = !disableThinking && profile.thinkingDefault === 'enabled';
  const body: Record<string, unknown> = {
    model: target.upstreamModelId,
    max_tokens:
      profile.maxOutputTokens !== undefined
        ? Math.min(maxTokens, profile.maxOutputTokens)
        : maxTokens,
    ...(system !== undefined ? { system } : {}),
    messages,
  };
  if (disableThinking) {
    body.thinking = { type: 'disabled' };
  }
  if (effort && taskKind === 'reasoning') {
    body.output_config = { effort };
  }
  if (tools?.length) {
    body.tools = tools;
  }
  if (toolChoice) {
    const conflictsWithThinking =
      effectiveThinkingEnabled &&
      profile.toolChoiceInThinking === 'auto-only' &&
      (toolChoice.type === 'tool' || toolChoice.type === 'any');
    if (!conflictsWithThinking) {
      body.tool_choice = toolChoice;
    }
  }
  return body;
}

export class AnthropicMessagesTransport implements LlmTransport {
  readonly protocol: ProviderProtocol = 'anthropic-messages';

  async send(request: LlmRequest): Promise<LlmResponse> {
    const endpoint = resolveMessagesEndpoint(request.target.baseUrl);
    if (!endpoint) {
      throw new LlmError('invalid-endpoint', '模型网关地址无效。');
    }
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'anthropic-version': ANTHROPIC_VERSION,
      ...(request.target.authScheme === 'x-api-key'
        ? { 'x-api-key': request.target.token }
        : { Authorization: `Bearer ${request.target.token}` }),
    };
    let response: Response;
    try {
      response = await fetch(endpoint, {
        method: 'POST',
        redirect: 'error',
        signal: request.signal,
        headers,
        body: JSON.stringify(buildAnthropicMessagesBody(request)),
      });
    } catch (error) {
      if (request.signal.aborted) {
        throw new LlmError('aborted', '模型请求已取消或超时。');
      }
      throw new LlmError(
        'network',
        error instanceof Error ? redactSecrets(error.message, 'diagnostic') : '模型网络请求失败。',
      );
    }
    if (!response.ok) {
      const errorDetails = await parseErrorBody(response);
      if (request.signal.aborted) {
        throw new LlmError('aborted', '模型请求已取消或超时。');
      }
      const detailText = errorDetails.upstreamMessage ? `：${errorDetails.upstreamMessage}` : '';
      throw new LlmError('http', `模型请求失败（HTTP ${response.status}）${detailText}`, {
        httpStatus: response.status,
        ...errorDetails,
      });
    }
    const rawBody = await readBoundedBytes(
      response,
      request.maxResponseBytes ?? DEFAULT_MAX_RESPONSE_BYTES,
    );
    if (request.signal.aborted) {
      throw new LlmError('aborted', '模型请求已取消或超时。');
    }
    if (!rawBody.ok) {
      throw new LlmError(
        rawBody.reason === 'too-large' ? 'response-too-large' : 'invalid-response',
        rawBody.reason === 'too-large' ? '模型响应超出大小限制。' : '模型返回无效响应流。',
      );
    }
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawBody.text);
    } catch {
      throw new LlmError('invalid-response', '模型响应不是有效的 JSON。');
    }
    const envelope = rawEnvelopeSchema.safeParse(parsedJson);
    if (!envelope.success) {
      throw new LlmError('invalid-response', '模型响应格式不符合协议约定。');
    }
    if (
      request.maxContentBlocks !== undefined &&
      envelope.data.content.length > request.maxContentBlocks
    ) {
      throw new LlmError('response-too-large', '模型响应块数量超出上限。');
    }
    const text = envelope.data.content
      .filter((block) => block.type === 'text')
      .map((block) => block.text ?? '')
      .join('');
    const rawUsage = envelope.data.usage;
    return {
      stopReason: envelope.data.stop_reason,
      content: envelope.data.content,
      text,
      usage: rawUsage
        ? {
            inputTokens: rawUsage.input_tokens ?? null,
            outputTokens: rawUsage.output_tokens ?? null,
            cacheReadTokens: rawUsage.cache_read_input_tokens ?? null,
            cacheCreationTokens: rawUsage.cache_creation_input_tokens ?? null,
          }
        : null,
    };
  }
}

export class LlmClient {
  private readonly transports: ReadonlyMap<ProviderProtocol, LlmTransport>;

  constructor(transports: readonly LlmTransport[] = [new AnthropicMessagesTransport()]) {
    this.transports = new Map(transports.map((transport) => [transport.protocol, transport]));
  }

  async send(request: LlmRequest): Promise<LlmResponse> {
    const transport = this.transports.get(request.target.protocol);
    if (!transport) {
      throw new LlmError('invalid-endpoint', `不支持的模型传输协议：${request.target.protocol}`);
    }
    return transport.send(request);
  }
}

export const defaultLlmClient = new LlmClient();
