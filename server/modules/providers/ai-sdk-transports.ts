/**
 * @file 提供基于 Vercel AI SDK 的多厂商模型工厂、JSON Schema 归一化与单轮 LlmTransport 实现。
 * @implementation 通过 ProviderAdapter 注册表统一分发模型实例化、Schema 清洗与单轮推理参数，实现 GoogleGeminiTransport、OpenAIResponsesTransport 与 DeepSeekTransport，避免厂商逻辑耦合。
 * @updated 2026-12-01T19:25:00-08:00
 */
import {
  APICallError,
  generateText,
  jsonSchema,
  tool,
  type FinishReason,
  type JSONSchema7,
  type LanguageModel,
  type LanguageModelUsage,
  type ModelMessage,
  type ToolChoice,
  type ToolSet,
} from 'ai';
import { z } from 'zod';
import { redactSecrets } from '#server/infra/tools/secret-redaction.js';
import { createDeepSeekProvider, normalizeDeepSeekBaseUrl } from './adapters/deepseek.js';
import {
  createGoogleProvider,
  normalizeGoogleBaseUrl,
  sanitizeJsonSchemaForGemini,
} from './adapters/google-gemini.js';
import { createOpenAiProvider, normalizeOpenAiBaseUrl } from './adapters/openai-common.js';
import { getProviderAdapter } from './adapters/registry.js';
import type { AiSdkBridgeProtocol } from './adapters/types.js';
import type { ProviderProtocol, ResolvedModelTarget } from './resolver.js';
import {
  LlmError,
  type LlmContentBlock,
  type LlmMessage,
  type LlmRequest,
  type LlmResponse,
  type LlmToolChoice,
  type LlmTransport,
  type LlmUsage,
} from './transport-types.js';

export {
  createDeepSeekProvider,
  createGoogleProvider,
  createOpenAiProvider,
  normalizeDeepSeekBaseUrl,
  normalizeGoogleBaseUrl,
  normalizeOpenAiBaseUrl,
  sanitizeJsonSchemaForGemini,
};

export function createAiSdkModel(
  target: ResolvedModelTarget,
  overrideModelId?: string,
): LanguageModel {
  return getProviderAdapter(target.protocol).createModel(target, overrideModelId);
}

export function normalizeToolSchema(schema: unknown, protocol: ProviderProtocol): JSONSchema7 {
  if (protocol !== 'anthropic-messages') {
    const adapter = getProviderAdapter(protocol);
    if (adapter.normalizeToolSchema) {
      return adapter.normalizeToolSchema(schema);
    }
  }
  if (schema && typeof schema === 'object' && !Array.isArray(schema)) {
    const record = { ...(schema as Record<string, unknown>) };
    if (record.type === undefined) record.type = 'object';
    if (record.type === 'object' && record.properties === undefined) record.properties = {};
    return record as JSONSchema7;
  }
  return { type: 'object', properties: {} };
}

export function mapAiSdkFinishReason(
  reason: FinishReason | undefined,
  sawToolCalls = false,
): string {
  if (reason === 'tool-calls' || (sawToolCalls && reason === 'stop')) return 'tool_use';
  if (reason === 'length') return 'max_tokens';
  if (reason === 'content-filter') return 'refusal';
  return 'end_turn';
}

export function mapAiSdkUsage(usage: LanguageModelUsage | undefined): LlmUsage | null {
  if (!usage) return null;
  const cacheRead = usage.inputTokenDetails?.cacheReadTokens ?? null;
  const cacheWrite = usage.inputTokenDetails?.cacheWriteTokens ?? null;
  const inputTokens =
    usage.inputTokenDetails?.noCacheTokens ??
    (usage.inputTokens !== undefined ? Math.max(0, usage.inputTokens - (cacheRead ?? 0)) : null);
  return {
    inputTokens,
    outputTokens: usage.outputTokens ?? null,
    cacheReadTokens: cacheRead,
    cacheCreationTokens: cacheWrite,
  };
}

export function redactTokenAndSecrets(message: string, token?: string): string {
  let sanitized = redactSecrets(message, 'diagnostic');
  if (token && token.length >= 6) {
    sanitized = sanitized.split(token).join('[REDACTED]');
  }
  return sanitized;
}

const simpleBlockSchema = z.union([
  z.object({ type: z.literal('text'), text: z.string() }).passthrough(),
  z
    .object({
      type: z.literal('image'),
      source: z
        .object({
          type: z.literal('base64'),
          media_type: z.string().min(1),
          data: z.string().min(1),
        })
        .passthrough(),
    })
    .passthrough(),
]);

function convertSimpleMessages(messages: readonly LlmMessage[]): ModelMessage[] {
  return messages.map((message) => {
    if (typeof message.content === 'string') {
      return { role: message.role, content: message.content };
    }
    if (message.role === 'assistant') {
      const parts = message.content.map((raw) => {
        const parsed = simpleBlockSchema.safeParse(raw);
        if (!parsed.success || parsed.data.type !== 'text') {
          throw new LlmError('unsupported-input', '助手消息包含单轮传输无法表达的内容块。');
        }
        return { type: 'text' as const, text: parsed.data.text };
      });
      return { role: 'assistant', content: parts };
    }
    const parts = message.content.map((raw) => {
      const parsed = simpleBlockSchema.safeParse(raw);
      if (!parsed.success) {
        throw new LlmError(
          'unsupported-input',
          '模型消息包含单轮传输无法表达的内容块（仅支持文本与内联图片）。',
        );
      }
      if (parsed.data.type === 'text') {
        return { type: 'text' as const, text: parsed.data.text };
      }
      return {
        type: 'image' as const,
        image: parsed.data.source.data,
        mediaType: parsed.data.source.media_type,
      };
    });
    return { role: 'user', content: parts };
  });
}

const customToolSchema = z.object({
  type: z.string().optional(),
  name: z.string().min(1),
  description: z.string().optional(),
  input_schema: z.record(z.string(), z.unknown()),
});

function convertSimpleTools(
  rawTools: readonly unknown[] | undefined,
  protocol: ProviderProtocol,
): ToolSet | undefined {
  if (!rawTools?.length) return undefined;
  const tools: ToolSet = {};
  for (const item of rawTools) {
    const parsed = customToolSchema.safeParse(item);
    if (!parsed.success) continue;
    if (parsed.data.type && parsed.data.type !== 'custom') continue;
    tools[parsed.data.name] = tool({
      description: parsed.data.description,
      inputSchema: jsonSchema(normalizeToolSchema(parsed.data.input_schema, protocol)),
    });
  }
  return Object.keys(tools).length > 0 ? tools : undefined;
}

function convertSimpleToolChoice(
  toolChoice: LlmToolChoice | undefined,
  hasTools: boolean,
): ToolChoice<ToolSet> | undefined {
  if (!toolChoice || !hasTools) return undefined;
  if (toolChoice.type === 'auto') return 'auto';
  if (toolChoice.type === 'none') return 'none';
  if (toolChoice.type === 'any') return 'required';
  return { type: 'tool', toolName: toolChoice.name };
}

async function sendViaAiSdk(
  protocol: AiSdkBridgeProtocol,
  request: LlmRequest,
): Promise<LlmResponse> {
  const adapter = getProviderAdapter(protocol);
  const model = adapter.createModel(request.target);
  const messages = convertSimpleMessages(request.messages);
  const tools = convertSimpleTools(request.tools, protocol);
  const toolChoice = convertSimpleToolChoice(request.toolChoice, Boolean(tools));
  const maxOutputTokens =
    request.target.profile.maxOutputTokens !== undefined
      ? Math.min(request.maxTokens, request.target.profile.maxOutputTokens)
      : request.maxTokens;
  const providerOptions = adapter.buildSingleTurnProviderOptions?.(request);

  let result;
  try {
    result = await generateText({
      model,
      ...(request.system !== undefined ? { system: request.system } : {}),
      messages,
      maxOutputTokens,
      ...(tools ? { tools } : {}),
      ...(toolChoice ? { toolChoice } : {}),
      ...(providerOptions ? { providerOptions } : {}),
      abortSignal: request.signal,
    });
  } catch (error) {
    if (request.signal.aborted) {
      throw new LlmError('aborted', '模型请求已取消或超时。');
    }
    if (APICallError.isInstance(error)) {
      const safeMsg = redactTokenAndSecrets(error.message, request.target.token).slice(0, 600);
      throw new LlmError(
        'http',
        `模型请求失败（HTTP ${error.statusCode ?? 'unknown'}）${safeMsg ? `：${safeMsg}` : ''}`,
        {
          httpStatus: error.statusCode,
          upstreamMessage: safeMsg,
        },
      );
    }
    throw new LlmError(
      'network',
      error instanceof Error
        ? redactTokenAndSecrets(error.message, request.target.token)
        : '模型网络请求失败。',
    );
  }

  if (request.signal.aborted) {
    throw new LlmError('aborted', '模型请求已取消或超时。');
  }

  const blocks: LlmContentBlock[] = [];
  let sawToolCalls = false;
  for (const part of result.content) {
    if (part.type === 'reasoning' && part.text) {
      blocks.push({ type: 'thinking', thinking: part.text });
    } else if (part.type === 'text' && part.text) {
      blocks.push({ type: 'text', text: part.text });
    } else if (part.type === 'tool-call') {
      sawToolCalls = true;
      blocks.push({
        type: 'tool_use',
        id: part.toolCallId,
        name: part.toolName,
        input: part.input ?? {},
      });
    }
  }
  if (blocks.length === 0 && result.text) {
    blocks.push({ type: 'text', text: result.text });
  }
  if (request.maxContentBlocks !== undefined && blocks.length > request.maxContentBlocks) {
    throw new LlmError('response-too-large', '模型响应块数量超出上限。');
  }
  return {
    stopReason: mapAiSdkFinishReason(result.finishReason, sawToolCalls),
    content: blocks,
    text: blocks
      .filter((block) => block.type === 'text')
      .map((block) => block.text ?? '')
      .join(''),
    usage: mapAiSdkUsage(result.totalUsage ?? result.usage),
  };
}

export class GoogleGeminiTransport implements LlmTransport {
  readonly protocol: ProviderProtocol = 'google-gemini';

  send(request: LlmRequest): Promise<LlmResponse> {
    return sendViaAiSdk('google-gemini', request);
  }
}

export class OpenAIResponsesTransport implements LlmTransport {
  readonly protocol: ProviderProtocol = 'openai-responses';

  send(request: LlmRequest): Promise<LlmResponse> {
    return sendViaAiSdk('openai-responses', request);
  }
}

export class DeepSeekTransport implements LlmTransport {
  readonly protocol: ProviderProtocol = 'deepseek';

  send(request: LlmRequest): Promise<LlmResponse> {
    return sendViaAiSdk('deepseek', request);
  }
}
