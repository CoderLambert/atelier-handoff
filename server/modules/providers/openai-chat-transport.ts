/**
 * @file 提供 OpenAI Chat Completions 兼容传输层（支持 LiteLLM、DeepSeek Chat API 与 OpenAI）。
 * @implementation 将标准 LlmRequest 转换为 /v1/chat/completions 载荷，归一化 reasoning_content、tool_calls、finish_reason 与缓存用量。
 * @updated 2026-12-01T00:18:00-06:00
 */
import { z } from 'zod';
import { redactSecrets } from '../../secret-redaction.js';
import { resolveChatCompletionsEndpoint, type ProviderProtocol } from './resolver.js';
import {
  buildProviderAuthHeaders,
  DEFAULT_MAX_RESPONSE_BYTES,
  LlmError,
  parseUpstreamErrorBody,
  readBoundedResponseBytes,
  type LlmContentBlock,
  type LlmRequest,
  type LlmResponse,
  type LlmTransport,
} from './transport-types.js';

const openAiToolSchema = z.object({
  name: z.string().min(1),
  description: z.string().optional(),
  input_schema: z.record(z.string(), z.unknown()),
});

const openAiResponseSchema = z.object({
  choices: z
    .array(
      z.object({
        finish_reason: z.string().nullable().optional(),
        message: z.object({
          content: z.string().nullable().optional(),
          reasoning_content: z.string().nullable().optional(),
          refusal: z.string().nullable().optional(),
          tool_calls: z
            .array(
              z.object({
                id: z.string(),
                type: z.string().optional(),
                function: z.object({
                  name: z.string(),
                  arguments: z.string().optional(),
                }),
              }),
            )
            .optional(),
        }),
      }),
    )
    .min(1),
  usage: z
    .object({
      prompt_tokens: z.number().int().nonnegative().optional(),
      completion_tokens: z.number().int().nonnegative().optional(),
      prompt_cache_hit_tokens: z.number().int().nonnegative().nullable().optional(),
      prompt_cache_miss_tokens: z.number().int().nonnegative().nullable().optional(),
      prompt_tokens_details: z
        .object({
          cached_tokens: z.number().int().nonnegative().nullable().optional(),
        })
        .optional(),
    })
    .optional(),
});

function mapFinishReason(reason: string | null | undefined): string | null | undefined {
  if (reason === 'stop') return 'end_turn';
  if (reason === 'length') return 'max_tokens';
  if (reason === 'tool_calls' || reason === 'function_call') return 'tool_use';
  if (reason === 'content_filter') return 'refusal';
  return reason;
}

function normalizeMessageContent(content: string | unknown[]): string | unknown[] {
  if (typeof content === 'string') return content;
  return content.map((block) => {
    if (
      typeof block === 'object' &&
      block !== null &&
      'type' in block &&
      block.type === 'image' &&
      'source' in block &&
      typeof block.source === 'object' &&
      block.source !== null &&
      'type' in block.source &&
      block.source.type === 'base64' &&
      'media_type' in block.source &&
      'data' in block.source
    ) {
      return {
        type: 'image_url',
        image_url: {
          url: `data:${String(block.source.media_type)};base64,${String(block.source.data)}`,
        },
      };
    }
    return block;
  });
}

export function buildOpenAIChatBody(request: LlmRequest): Record<string, unknown> {
  const { target, taskKind, system, messages, maxTokens, effort, tools, toolChoice } = request;
  const { profile } = target;
  const disableThinking = taskKind === 'utility' && profile.thinkingDefault === 'enabled';
  const effectiveThinkingEnabled = !disableThinking && profile.thinkingDefault === 'enabled';

  const openAiMessages: Array<{ role: string; content: string | unknown[] }> = [];
  if (system !== undefined) {
    openAiMessages.push({ role: 'system', content: system });
  }
  for (const message of messages) {
    openAiMessages.push({
      role: message.role,
      content: normalizeMessageContent(message.content),
    });
  }

  const body: Record<string, unknown> = {
    model: target.upstreamModelId,
    max_tokens:
      profile.maxOutputTokens !== undefined
        ? Math.min(maxTokens, profile.maxOutputTokens)
        : maxTokens,
    messages: openAiMessages,
  };
  if (disableThinking) {
    body.thinking = { type: 'disabled' };
  }
  if (effort && taskKind === 'reasoning') {
    body.reasoning_effort = effort;
  }

  const convertedTools: unknown[] = [];
  for (const tool of tools ?? []) {
    const parsed = openAiToolSchema.safeParse(tool);
    if (parsed.success) {
      convertedTools.push({
        type: 'function',
        function: {
          name: parsed.data.name,
          ...(parsed.data.description ? { description: parsed.data.description } : {}),
          parameters: parsed.data.input_schema,
        },
      });
    }
  }
  if (convertedTools.length > 0) {
    body.tools = convertedTools;
  }

  if (toolChoice && convertedTools.length > 0) {
    const conflictsWithThinking =
      effectiveThinkingEnabled &&
      profile.toolChoiceInThinking === 'auto-only' &&
      (toolChoice.type === 'tool' || toolChoice.type === 'any');
    if (!conflictsWithThinking) {
      if (toolChoice.type === 'auto') body.tool_choice = 'auto';
      else if (toolChoice.type === 'none') body.tool_choice = 'none';
      else if (toolChoice.type === 'any') body.tool_choice = 'required';
      else if (toolChoice.type === 'tool') {
        body.tool_choice = { type: 'function', function: { name: toolChoice.name } };
      }
    }
  }
  return body;
}

export class OpenAIChatTransport implements LlmTransport {
  readonly protocol: ProviderProtocol = 'openai-chat';

  async send(request: LlmRequest): Promise<LlmResponse> {
    const endpoint = resolveChatCompletionsEndpoint(request.target.baseUrl);
    if (!endpoint) {
      throw new LlmError('invalid-endpoint', '模型网关地址无效。');
    }
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...buildProviderAuthHeaders(request.target.authScheme, request.target.token),
    };
    let response: Response;
    try {
      response = await fetch(endpoint, {
        method: 'POST',
        redirect: 'error',
        signal: request.signal,
        headers,
        body: JSON.stringify(buildOpenAIChatBody(request)),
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
    const rawBody = await readBoundedResponseBytes(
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
    const envelope = openAiResponseSchema.safeParse(parsedJson);
    if (!envelope.success) {
      throw new LlmError('invalid-response', '模型响应格式不符合 OpenAI Chat 协议约定。');
    }

    const choice = envelope.data.choices[0]!;
    const blocks: LlmContentBlock[] = [];
    if (choice.message.reasoning_content) {
      blocks.push({ type: 'thinking', thinking: choice.message.reasoning_content });
    }
    if (choice.message.refusal) {
      blocks.push({ type: 'refusal', text: choice.message.refusal });
    }
    if (typeof choice.message.content === 'string' && choice.message.content.length > 0) {
      blocks.push({ type: 'text', text: choice.message.content });
    }
    for (const call of choice.message.tool_calls ?? []) {
      let input: unknown = {};
      if (call.function.arguments) {
        try {
          input = JSON.parse(call.function.arguments);
        } catch {
          input = { raw: call.function.arguments };
        }
      }
      blocks.push({
        type: 'tool_use',
        id: call.id,
        name: call.function.name,
        input,
      });
    }

    if (request.maxContentBlocks !== undefined && blocks.length > request.maxContentBlocks) {
      throw new LlmError('response-too-large', '模型响应块数量超出上限。');
    }

    const rawUsage = envelope.data.usage;
    const cacheRead =
      rawUsage?.prompt_cache_hit_tokens ?? rawUsage?.prompt_tokens_details?.cached_tokens ?? null;
    const uncachedInput =
      rawUsage?.prompt_cache_miss_tokens ??
      (rawUsage?.prompt_tokens !== undefined
        ? Math.max(0, rawUsage.prompt_tokens - (cacheRead ?? 0))
        : null);

    return {
      stopReason: choice.message.refusal ? 'refusal' : mapFinishReason(choice.finish_reason),
      content: blocks,
      text: blocks
        .filter((block) => block.type === 'text')
        .map((block) => block.text ?? '')
        .join(''),
      usage: rawUsage
        ? {
            inputTokens: uncachedInput,
            outputTokens: rawUsage.completion_tokens ?? null,
            cacheReadTokens: cacheRead,
            cacheCreationTokens: 0,
          }
        : null,
    };
  }
}
