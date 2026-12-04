/**
 * @file 提供面向单轮模型请求的统一 LlmClient 与多协议传输路由。
 * @implementation 聚合 AnthropicMessagesTransport、DeepSeekTransport、OpenAIChatTransport、OpenAIResponsesTransport 与 GoogleGeminiTransport，依据 ResolvedModelTarget.protocol 自动派发并保持协议边界一致；Anthropic 传输支持 opt-in SSE 流式聚合与活动回调。
 * @updated 2026-12-03T23:10:00+08:00
 */
import { z } from 'zod';
import { redactSecrets } from '#server/infra/tools/secret-redaction.js';
import {
  DeepSeekTransport,
  GoogleGeminiTransport,
  OpenAIResponsesTransport,
} from './ai-sdk-transports.js';
import { aggregateAnthropicStream } from './anthropic-sse.js';
import { OpenAIChatTransport } from './openai-chat-transport.js';
import { resolveMessagesEndpoint, type ProviderProtocol } from './resolver.js';
import {
  buildProviderAuthHeaders,
  DEFAULT_MAX_RESPONSE_BYTES,
  LlmError,
  parseUpstreamErrorBody,
  readBoundedResponseBytes,
  type LlmRequest,
  type LlmResponse,
  type LlmTransport,
} from './transport-types.js';

export {
  LlmError,
  type LlmContentBlock,
  type LlmErrorKind,
  type LlmMessage,
  type LlmRequest,
  type LlmResponse,
  type LlmTaskKind,
  type LlmToolChoice,
  type LlmTransport,
  type LlmUsage,
} from './transport-types.js';
export { buildOpenAIChatBody, OpenAIChatTransport } from './openai-chat-transport.js';
export {
  DeepSeekTransport,
  GoogleGeminiTransport,
  OpenAIResponsesTransport,
} from './ai-sdk-transports.js';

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

export function buildAnthropicMessagesBody(request: LlmRequest): Record<string, unknown> {
  const { target, taskKind, system, messages, maxTokens, effort, tools, toolChoice } = request;
  const { profile } = target;
  const disableThinking =
    effort === 'off' || (taskKind === 'utility' && profile.thinkingDefault === 'enabled');
  const effectiveThinkingEnabled = !disableThinking && profile.thinkingDefault === 'enabled';
  const body: Record<string, unknown> = {
    model: target.upstreamModelId,
    max_tokens:
      profile.maxOutputTokens !== undefined
        ? Math.min(maxTokens, profile.maxOutputTokens)
        : maxTokens,
    ...(system !== undefined ? { system } : {}),
    messages,
    ...(request.stream ? { stream: true } : {}),
  };
  if (disableThinking) {
    body.thinking = { type: 'disabled' };
  }
  if (effort && effort !== 'off' && taskKind === 'reasoning') {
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
      ...buildProviderAuthHeaders(request.target.authScheme, request.target.token),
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
      const errorDetails = await parseUpstreamErrorBody(response);
      if (request.signal.aborted) {
        throw new LlmError('aborted', '模型请求已取消或超时。');
      }
      const detailText = errorDetails.upstreamMessage ? `：${errorDetails.upstreamMessage}` : '';
      throw new LlmError('http', `模型请求失败（HTTP ${response.status}）${detailText}`, {
        httpStatus: response.status,
        ...errorDetails,
      });
    }
    const responseLimit = request.maxResponseBytes ?? DEFAULT_MAX_RESPONSE_BYTES;
    if (response.headers.get('content-type')?.includes('text/event-stream')) {
      if (!response.body) {
        throw new LlmError('invalid-response', '模型返回了空的事件流。');
      }
      return aggregateAnthropicStream(response.body, {
        maxResponseBytes: responseLimit,
        maxContentBlocks: request.maxContentBlocks,
        signal: request.signal,
        onActivity: request.onActivity,
      });
    }
    const rawBody = await readBoundedResponseBytes(response, responseLimit, request.onActivity);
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

  constructor(
    transports: readonly LlmTransport[] = [
      new AnthropicMessagesTransport(),
      new DeepSeekTransport(),
      new OpenAIChatTransport(),
      new OpenAIResponsesTransport(),
      new GoogleGeminiTransport(),
    ],
  ) {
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
