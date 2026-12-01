/**
 * @file 提供基于 Vercel AI SDK 的 Google Gemini 与 OpenAI Responses 传输层、模型工厂及 JSON Schema 清洗工具。
 * @implementation 统一构造 @ai-sdk/google 与 @ai-sdk/openai 模型实例，实现单轮 LlmTransport（GoogleGeminiTransport / OpenAIResponsesTransport）与 Gemini Schema 清洗，避免 Zod 4 转换问题。
 * @updated 2026-12-01T03:45:00-06:00
 */
import { createGoogleGenerativeAI, type GoogleGenerativeAIProvider } from '@ai-sdk/google';
import { createOpenAI, type OpenAIProvider } from '@ai-sdk/openai';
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
import type { ReasoningEffort } from '../../../shared/types.js';
import { redactSecrets } from '../../secret-redaction.js';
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

const GEMINI_UNSUPPORTED_SCHEMA_KEYS = new Set([
  '$schema',
  '$id',
  '$defs',
  '$ref',
  '$comment',
  'definitions',
  'additionalProperties',
  'patternProperties',
  'propertyNames',
  'default',
  'examples',
  'exclusiveMinimum',
  'exclusiveMaximum',
  'minProperties',
  'maxProperties',
  'uniqueItems',
  'contentEncoding',
  'contentMediaType',
  'readOnly',
  'writeOnly',
  'deprecated',
]);

function normalizeBaseUrl(rawUrl: string): string | undefined {
  try {
    const parsed = new URL(rawUrl);
    if (
      !['http:', 'https:'].includes(parsed.protocol) ||
      parsed.username ||
      parsed.password ||
      parsed.search ||
      parsed.hash
    ) {
      return undefined;
    }
    return parsed.href.replace(/\/+$/u, '');
  } catch {
    return undefined;
  }
}

export function normalizeGoogleBaseUrl(rawUrl: string): string | undefined {
  const normalized = normalizeBaseUrl(rawUrl);
  if (!normalized) return undefined;
  const parsed = new URL(normalized);
  const trimmedPath = parsed.pathname.replace(/\/+$/u, '');
  if (!trimmedPath || trimmedPath === '/') {
    parsed.pathname = '/v1beta';
  } else if (!/\/v1(?:beta|alpha)?$/u.test(trimmedPath)) {
    parsed.pathname = `${trimmedPath}/v1beta`;
  }
  return parsed.href.replace(/\/+$/u, '');
}

export function normalizeOpenAiBaseUrl(rawUrl: string): string | undefined {
  const normalized = normalizeBaseUrl(rawUrl);
  if (!normalized) return undefined;
  const parsed = new URL(normalized);
  const trimmedPath = parsed.pathname.replace(/\/+$/u, '');
  if (!trimmedPath || trimmedPath === '/') {
    parsed.pathname = '/v1';
  }
  return parsed.href.replace(/\/+$/u, '');
}

export function createGoogleProvider(target: ResolvedModelTarget): GoogleGenerativeAIProvider {
  const baseURL = normalizeGoogleBaseUrl(target.baseUrl);
  if (!baseURL) {
    throw new LlmError('invalid-endpoint', 'Google Gemini 网关地址无效。');
  }
  return createGoogleGenerativeAI({
    baseURL,
    apiKey: target.authScheme === 'none' ? '' : target.token || 'unused',
  });
}

export function createOpenAiProvider(target: ResolvedModelTarget): OpenAIProvider {
  const baseURL = normalizeOpenAiBaseUrl(target.baseUrl);
  if (!baseURL) {
    throw new LlmError('invalid-endpoint', 'OpenAI 网关地址无效。');
  }
  const extraHeaders =
    target.authScheme === 'x-api-key' && target.token ? { 'x-api-key': target.token } : undefined;
  return createOpenAI({
    baseURL,
    apiKey: target.authScheme === 'none' ? '' : target.token || 'unused',
    ...(extraHeaders ? { headers: extraHeaders } : {}),
  });
}

export function createAiSdkModel(
  target: ResolvedModelTarget,
  overrideModelId?: string,
): LanguageModel {
  const modelId = overrideModelId || target.upstreamModelId;
  if (target.protocol === 'google-gemini') {
    return createGoogleProvider(target)(modelId);
  }
  if (target.protocol === 'openai-responses') {
    return createOpenAiProvider(target).responses(modelId);
  }
  if (target.protocol === 'openai-chat') {
    return createOpenAiProvider(target).chat(modelId);
  }
  throw new LlmError('invalid-endpoint', `不支持通过 AI SDK 桥接的协议：${target.protocol}`);
}

function sanitizeSchemaNodeForGemini(node: unknown): unknown {
  if (Array.isArray(node)) {
    return node.map((item) => sanitizeSchemaNodeForGemini(item));
  }
  if (!node || typeof node !== 'object') {
    return node;
  }
  const record = node as Record<string, unknown>;
  const cleaned: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(record)) {
    if (GEMINI_UNSUPPORTED_SCHEMA_KEYS.has(key)) continue;
    if (key === 'const') {
      cleaned.enum = [value];
      continue;
    }
    if (key === 'type' && Array.isArray(value)) {
      const nonNull = value.filter(
        (item): item is string => typeof item === 'string' && item !== 'null',
      );
      cleaned.type = nonNull[0] ?? 'string';
      if (value.includes('null')) cleaned.nullable = true;
      continue;
    }
    if (key === 'properties' && value && typeof value === 'object' && !Array.isArray(value)) {
      const props: Record<string, unknown> = {};
      for (const [propName, propSchema] of Object.entries(value as Record<string, unknown>)) {
        props[propName] = sanitizeSchemaNodeForGemini(propSchema);
      }
      cleaned.properties = props;
      continue;
    }
    cleaned[key] = sanitizeSchemaNodeForGemini(value);
  }
  if (cleaned.type === 'object' && cleaned.properties === undefined) {
    cleaned.properties = {};
  }
  return cleaned;
}

export function sanitizeJsonSchemaForGemini(schema: unknown): JSONSchema7 {
  const base =
    schema && typeof schema === 'object' && !Array.isArray(schema)
      ? (sanitizeSchemaNodeForGemini(schema) as Record<string, unknown>)
      : {};
  if (base.type === undefined) {
    base.type = 'object';
  }
  if (base.type === 'object' && base.properties === undefined) {
    base.properties = {};
  }
  return base as JSONSchema7;
}

export function normalizeToolSchema(schema: unknown, protocol: ProviderProtocol): JSONSchema7 {
  if (protocol === 'google-gemini') {
    return sanitizeJsonSchemaForGemini(schema);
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

function mapOpenAiEffort(effort: ReasoningEffort): 'low' | 'medium' | 'high' {
  if (effort === 'xhigh' || effort === 'max') return 'high';
  return effort;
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
  protocol: 'google-gemini' | 'openai-responses',
  request: LlmRequest,
): Promise<LlmResponse> {
  const model = createAiSdkModel(request.target);
  const messages = convertSimpleMessages(request.messages);
  const tools = convertSimpleTools(request.tools, protocol);
  const toolChoice = convertSimpleToolChoice(request.toolChoice, Boolean(tools));
  const maxOutputTokens =
    request.target.profile.maxOutputTokens !== undefined
      ? Math.min(request.maxTokens, request.target.profile.maxOutputTokens)
      : request.maxTokens;

  const providerOptions =
    protocol === 'openai-responses' && request.effort && request.taskKind === 'reasoning'
      ? { openai: { reasoningEffort: mapOpenAiEffort(request.effort) } }
      : undefined;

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
