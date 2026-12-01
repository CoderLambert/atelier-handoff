/**
 * @file 内置按需回环 Anthropic /v1/messages → Vercel AI SDK 轻量协议桥。
 * @implementation 仅对非 anthropic-messages 协议按需监听 127.0.0.1 随机端口，使用单次随机 Bearer Token 鉴权并拒绝 connect/upgrade；覆盖流式 SSE、非流式 JSON、count_tokens、Gemini thoughtSignature 缓存与冷恢复兜底、Schema 清洗、私有字段过滤、双向 AbortSignal 与脱敏错误响应。
 * @updated 2026-12-01T08:03:00-06:00
 */
import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import {
  APICallError,
  generateText,
  jsonSchema,
  streamText,
  tool,
  type AssistantContent,
  type LanguageModel,
  type LanguageModelUsage,
  type ModelMessage,
  type ProviderMetadata,
  type ToolChoice,
  type ToolResultPart,
  type ToolSet,
  type UserContent,
} from 'ai';
import {
  createAiSdkModel,
  mapAiSdkFinishReason,
  normalizeToolSchema,
  redactTokenAndSecrets,
} from './ai-sdk-transports.js';
import type { ResolvedModelTarget } from './resolver.js';

export const SKIP_THOUGHT_SIGNATURE_VALIDATOR = 'skip_thought_signature_validator';

const MAX_REQUEST_BODY_BYTES = 32 * 1024 * 1024;
const SERVER_TOOL_PREFIXES = [
  'web_search',
  'web_fetch',
  'computer',
  'bash',
  'text_editor',
  'code_execution',
  'memory',
  'mcp_toolset',
];

class BridgeRequestError extends Error {
  constructor(
    readonly status: number,
    readonly errorType: string,
    message: string,
  ) {
    super(message);
    this.name = 'BridgeRequestError';
  }
}

export interface AnthropicBridgeHandle {
  readonly origin: string;
  readonly token: string;
  close(): Promise<void>;
}

export interface OpenAnthropicBridgeOptions {
  modelFactory?: (target: ResolvedModelTarget, overrideModelId?: string) => LanguageModel;
  streamTextFn?: typeof streamText;
  generateTextFn?: typeof generateText;
}

interface NormalizedBridgeRequest {
  modelId: string;
  stream: boolean;
  system?: string;
  messages: ModelMessage[];
  maxOutputTokens?: number;
  temperature?: number;
  topP?: number;
  stopSequences?: string[];
  tools?: ToolSet;
  toolChoice?: ToolChoice<ToolSet>;
  providerOptions?: Record<string, Record<string, unknown>>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function constantTimeTokenEquals(actual: string | undefined, expected: string): boolean {
  if (!actual) return false;
  const a = Buffer.from(actual, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

function isAuthorized(incoming: IncomingMessage, token: string): boolean {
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

function extractThoughtSignature(metadata: ProviderMetadata | undefined): string | undefined {
  const googleMeta = metadata?.google;
  if (
    isRecord(googleMeta) &&
    typeof googleMeta.thoughtSignature === 'string' &&
    googleMeta.thoughtSignature
  ) {
    return googleMeta.thoughtSignature;
  }
  return undefined;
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

function extractSystemPrompt(rawSystem: unknown): string | undefined {
  if (typeof rawSystem === 'string') return rawSystem;
  if (!Array.isArray(rawSystem)) return undefined;
  const parts: string[] = [];
  for (const block of rawSystem) {
    if (isRecord(block) && block.type === 'text' && typeof block.text === 'string') {
      parts.push(block.text);
    }
  }
  return parts.length > 0 ? parts.join('\n\n') : undefined;
}

function isAnthropicServerTool(item: Record<string, unknown>): boolean {
  const type = typeof item.type === 'string' ? item.type : undefined;
  if (!type || type === 'custom') return false;
  if (SERVER_TOOL_PREFIXES.some((prefix) => type.startsWith(prefix))) return true;
  return item.input_schema === undefined;
}

function convertAnthropicTools(
  rawTools: unknown,
  protocol: ResolvedModelTarget['protocol'],
): ToolSet | undefined {
  if (!Array.isArray(rawTools) || rawTools.length === 0) return undefined;
  const result: ToolSet = {};
  for (const item of rawTools) {
    if (!isRecord(item)) continue;
    if (isAnthropicServerTool(item)) continue;
    if (typeof item.name !== 'string' || !item.name.trim()) continue;
    const schema = normalizeToolSchema(item.input_schema, protocol);
    result[item.name] = tool({
      ...(typeof item.description === 'string' ? { description: item.description } : {}),
      inputSchema: jsonSchema(schema),
    });
  }
  return Object.keys(result).length > 0 ? result : undefined;
}

function convertToolChoice(rawChoice: unknown, hasTools: boolean): ToolChoice<ToolSet> | undefined {
  if (!hasTools || !isRecord(rawChoice) || typeof rawChoice.type !== 'string') return undefined;
  if (rawChoice.type === 'auto') return 'auto';
  if (rawChoice.type === 'any') return 'required';
  if (rawChoice.type === 'none') return 'none';
  if (rawChoice.type === 'tool' && typeof rawChoice.name === 'string' && rawChoice.name) {
    return { type: 'tool', toolName: rawChoice.name };
  }
  return undefined;
}

function convertToolResultOutput(rawContent: unknown, isError: boolean): ToolResultPart['output'] {
  if (typeof rawContent === 'string') {
    return isError
      ? { type: 'error-text', value: rawContent }
      : { type: 'text', value: rawContent };
  }
  if (!Array.isArray(rawContent)) {
    const serialized =
      rawContent === undefined || rawContent === null ? '' : JSON.stringify(rawContent);
    return isError
      ? { type: 'error-text', value: serialized }
      : { type: 'text', value: serialized };
  }
  if (isError) {
    const texts: string[] = [];
    for (const block of rawContent) {
      if (isRecord(block) && block.type === 'text' && typeof block.text === 'string') {
        texts.push(block.text);
      }
    }
    return { type: 'error-text', value: texts.join('\n') || 'Tool execution failed.' };
  }

  let hasImage = false;
  const contentParts: Array<
    { type: 'text'; text: string } | { type: 'image-data'; data: string; mediaType: string }
  > = [];
  for (const block of rawContent) {
    if (!isRecord(block)) continue;
    if (block.type === 'text' && typeof block.text === 'string') {
      contentParts.push({ type: 'text', text: block.text });
    } else if (
      block.type === 'image' &&
      isRecord(block.source) &&
      block.source.type === 'base64' &&
      typeof block.source.media_type === 'string' &&
      typeof block.source.data === 'string'
    ) {
      hasImage = true;
      contentParts.push({
        type: 'image-data',
        data: block.source.data,
        mediaType: block.source.media_type,
      });
    }
  }
  if (hasImage) {
    return { type: 'content', value: contentParts };
  }
  const joined = contentParts
    .filter((part): part is { type: 'text'; text: string } => part.type === 'text')
    .map((part) => part.text)
    .join('\n');
  return { type: 'text', value: joined };
}

function convertAnthropicMessages(
  rawMessages: unknown,
  target: ResolvedModelTarget,
  thoughtSignatureCache: ReadonlyMap<string, string>,
  extraSystemParts: string[] = [],
): ModelMessage[] {
  if (!Array.isArray(rawMessages) || rawMessages.length === 0) {
    throw new BridgeRequestError(
      400,
      'invalid_request_error',
      'messages must be a non-empty array.',
    );
  }
  const messages: ModelMessage[] = [];
  const toolNameByCallId = new Map<string, string>();

  for (const rawMsg of rawMessages) {
    if (!isRecord(rawMsg) || typeof rawMsg.role !== 'string') {
      throw new BridgeRequestError(
        400,
        'invalid_request_error',
        'Each message must have role "user", "assistant", or "system".',
      );
    }
    if (rawMsg.role === 'system' || rawMsg.role === 'developer') {
      const sysText = extractSystemPrompt(rawMsg.content);
      if (sysText) {
        extraSystemParts.push(sysText);
      }
      continue;
    }
    if (rawMsg.role !== 'user' && rawMsg.role !== 'assistant') {
      throw new BridgeRequestError(
        400,
        'invalid_request_error',
        `Unsupported message role: ${rawMsg.role}`,
      );
    }

    if (rawMsg.role === 'user') {
      if (typeof rawMsg.content === 'string') {
        messages.push({ role: 'user', content: rawMsg.content });
        continue;
      }
      if (!Array.isArray(rawMsg.content)) {
        throw new BridgeRequestError(
          400,
          'invalid_request_error',
          'User message content must be a string or content block array.',
        );
      }
      const toolResults: ToolResultPart[] = [];
      const userParts: Exclude<UserContent, string> = [];
      for (const block of rawMsg.content) {
        if (!isRecord(block) || typeof block.type !== 'string') {
          throw new BridgeRequestError(
            400,
            'invalid_request_error',
            'Invalid content block in user message.',
          );
        }
        if (block.type === 'text' && typeof block.text === 'string') {
          userParts.push({ type: 'text', text: block.text });
        } else if (block.type === 'image' && isRecord(block.source)) {
          if (
            block.source.type === 'base64' &&
            typeof block.source.media_type === 'string' &&
            typeof block.source.data === 'string'
          ) {
            userParts.push({
              type: 'image',
              image: block.source.data,
              mediaType: block.source.media_type,
            });
          } else if (block.source.type === 'url' && typeof block.source.url === 'string') {
            userParts.push({ type: 'image', image: new URL(block.source.url) });
          } else {
            throw new BridgeRequestError(
              400,
              'invalid_request_error',
              'Unsupported image source in user message.',
            );
          }
        } else if (block.type === 'tool_result' && typeof block.tool_use_id === 'string') {
          const toolName = toolNameByCallId.get(block.tool_use_id) ?? 'unknown_tool';
          toolResults.push({
            type: 'tool-result',
            toolCallId: block.tool_use_id,
            toolName,
            output: convertToolResultOutput(block.content, block.is_error === true),
          });
        } else if (block.type === 'document' && isRecord(block.source)) {
          if (
            block.source.type === 'base64' &&
            typeof block.source.media_type === 'string' &&
            typeof block.source.data === 'string'
          ) {
            userParts.push({
              type: 'file',
              data: block.source.data,
              mediaType: block.source.media_type,
            });
          } else if (block.source.type === 'text' && typeof block.source.data === 'string') {
            userParts.push({ type: 'text', text: block.source.data });
          }
        } else if (block.type === 'tool_reference') {
          continue;
        } else {
          throw new BridgeRequestError(
            400,
            'invalid_request_error',
            `Unsupported user content block type: ${block.type}`,
          );
        }
      }
      if (toolResults.length > 0) {
        messages.push({ role: 'tool', content: toolResults });
      }
      if (userParts.length > 0) {
        messages.push({ role: 'user', content: userParts });
      }
      continue;
    }

    // Assistant message
    if (typeof rawMsg.content === 'string') {
      messages.push({ role: 'assistant', content: rawMsg.content });
      continue;
    }
    if (!Array.isArray(rawMsg.content)) {
      throw new BridgeRequestError(
        400,
        'invalid_request_error',
        'Assistant message content must be a string or content block array.',
      );
    }
    const assistantParts: Exclude<AssistantContent, string> = [];
    for (const block of rawMsg.content) {
      if (!isRecord(block) || typeof block.type !== 'string') {
        throw new BridgeRequestError(
          400,
          'invalid_request_error',
          'Invalid content block in assistant message.',
        );
      }
      if (block.type === 'text' && typeof block.text === 'string') {
        assistantParts.push({ type: 'text', text: block.text });
      } else if (block.type === 'thinking' && typeof block.thinking === 'string') {
        const sig =
          typeof block.signature === 'string' && block.signature ? block.signature : undefined;
        assistantParts.push({
          type: 'reasoning',
          text: block.thinking,
          ...(target.protocol === 'google-gemini' && sig
            ? { providerOptions: { google: { thoughtSignature: sig } } }
            : {}),
        });
      } else if (
        block.type === 'redacted_thinking' ||
        block.type === 'server_tool_use' ||
        block.type === 'web_search_tool_result'
      ) {
        // Anthropic-only server/redacted blocks cannot be replayed to non-Anthropic upstreams.
        continue;
      } else if (
        block.type === 'tool_use' &&
        typeof block.id === 'string' &&
        typeof block.name === 'string'
      ) {
        toolNameByCallId.set(block.id, block.name);
        const thoughtSignature =
          target.protocol === 'google-gemini'
            ? (thoughtSignatureCache.get(block.id) ?? SKIP_THOUGHT_SIGNATURE_VALIDATOR)
            : undefined;
        assistantParts.push({
          type: 'tool-call',
          toolCallId: block.id,
          toolName: block.name,
          input: block.input ?? {},
          ...(thoughtSignature ? { providerOptions: { google: { thoughtSignature } } } : {}),
        });
      } else {
        throw new BridgeRequestError(
          400,
          'invalid_request_error',
          `Unsupported assistant content block type: ${block.type}`,
        );
      }
    }
    if (assistantParts.length > 0) {
      messages.push({ role: 'assistant', content: assistantParts });
    }
  }
  return messages;
}

function buildProviderOptions(
  rawBody: Record<string, unknown>,
  target: ResolvedModelTarget,
): Record<string, Record<string, unknown>> | undefined {
  const thinking = isRecord(rawBody.thinking) ? rawBody.thinking : undefined;
  const outputConfig = isRecord(rawBody.output_config) ? rawBody.output_config : undefined;
  const effort = typeof outputConfig?.effort === 'string' ? outputConfig.effort : undefined;

  if (target.protocol === 'google-gemini') {
    if (thinking?.type === 'enabled') {
      const budget =
        typeof thinking.budget_tokens === 'number' && Number.isFinite(thinking.budget_tokens)
          ? Math.max(0, Math.floor(thinking.budget_tokens))
          : undefined;
      return {
        google: {
          thinkingConfig: {
            includeThoughts: true,
            ...(budget !== undefined ? { thinkingBudget: budget } : {}),
          },
        },
      };
    }
    return undefined;
  }

  if (target.protocol === 'openai-responses') {
    const mappedEffort =
      effort === 'low' || effort === 'medium' || effort === 'high'
        ? effort
        : effort === 'xhigh' || effort === 'max'
          ? 'high'
          : undefined;
    if (mappedEffort || thinking?.type === 'enabled') {
      return {
        openai: {
          reasoningSummary: 'auto',
          ...(mappedEffort ? { reasoningEffort: mappedEffort } : {}),
        },
      };
    }
  }
  return undefined;
}

export function normalizeAnthropicBridgeRequest(
  rawBody: unknown,
  target: ResolvedModelTarget,
  thoughtSignatureCache: ReadonlyMap<string, string>,
): NormalizedBridgeRequest {
  if (!isRecord(rawBody)) {
    throw new BridgeRequestError(
      400,
      'invalid_request_error',
      'Request body must be a JSON object.',
    );
  }
  const topSystem = extractSystemPrompt(rawBody.system);
  const extraSystemParts: string[] = [];
  const messages = convertAnthropicMessages(
    rawBody.messages,
    target,
    thoughtSignatureCache,
    extraSystemParts,
  );
  const systemParts = [topSystem, ...extraSystemParts].filter(
    (part): part is string => typeof part === 'string' && part.length > 0,
  );
  const system = systemParts.length > 0 ? systemParts.join('\n\n') : undefined;
  const tools = convertAnthropicTools(rawBody.tools, target.protocol);
  const toolChoice = convertToolChoice(rawBody.tool_choice, Boolean(tools));
  const rawMax =
    typeof rawBody.max_tokens === 'number' &&
    Number.isFinite(rawBody.max_tokens) &&
    rawBody.max_tokens > 0
      ? Math.floor(rawBody.max_tokens)
      : undefined;
  const maxOutputTokens =
    rawMax !== undefined && target.profile.maxOutputTokens !== undefined
      ? Math.min(rawMax, target.profile.maxOutputTokens)
      : rawMax;
  const stopSequences = Array.isArray(rawBody.stop_sequences)
    ? rawBody.stop_sequences.filter((item): item is string => typeof item === 'string')
    : undefined;
  const providerOptions = buildProviderOptions(rawBody, target);

  return {
    modelId: typeof rawBody.model === 'string' && rawBody.model ? rawBody.model : target.rawModelId,
    stream: rawBody.stream === true,
    ...(system !== undefined ? { system } : {}),
    messages,
    ...(maxOutputTokens !== undefined ? { maxOutputTokens } : {}),
    ...(typeof rawBody.temperature === 'number' ? { temperature: rawBody.temperature } : {}),
    ...(typeof rawBody.top_p === 'number' ? { topP: rawBody.top_p } : {}),
    ...(stopSequences?.length ? { stopSequences } : {}),
    ...(tools ? { tools } : {}),
    ...(toolChoice ? { toolChoice } : {}),
    ...(providerOptions ? { providerOptions } : {}),
  };
}

function estimateInputTokens(rawBody: unknown): number {
  const serialized = JSON.stringify(rawBody ?? {});
  return Math.max(1, Math.ceil(serialized.length / 4));
}

function toAnthropicUsage(usage: LanguageModelUsage | undefined) {
  const cacheRead = usage?.inputTokenDetails?.cacheReadTokens ?? 0;
  const cacheCreation = usage?.inputTokenDetails?.cacheWriteTokens ?? 0;
  const inputTokens =
    usage?.inputTokenDetails?.noCacheTokens ?? Math.max(0, (usage?.inputTokens ?? 0) - cacheRead);
  const outputTokens = usage?.outputTokens ?? 0;
  return {
    input_tokens: inputTokens,
    output_tokens: outputTokens,
    ...(cacheRead > 0 ? { cache_read_input_tokens: cacheRead } : {}),
    ...(cacheCreation > 0 ? { cache_creation_input_tokens: cacheCreation } : {}),
  };
}

function writeJson(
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

function writeSseEvent(res: ServerResponse, event: string, data: unknown): void {
  if (res.destroyed || res.writableEnded) return;
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

async function readJsonBody(incoming: IncomingMessage): Promise<unknown> {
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

export async function openAnthropicBridge(
  target: ResolvedModelTarget,
  signal: AbortSignal,
  options: OpenAnthropicBridgeOptions = {},
): Promise<AnthropicBridgeHandle> {
  signal.throwIfAborted();
  const bridgeToken = randomBytes(32).toString('hex');
  const thoughtSignatureCache = new Map<string, string>();
  const activeControllers = new Set<AbortController>();
  const modelFactory = options.modelFactory ?? createAiSdkModel;
  const runStreamText = options.streamTextFn ?? streamText;
  const runGenerateText = options.generateTextFn ?? generateText;

  const handleRequest = async (incoming: IncomingMessage, outgoing: ServerResponse) => {
    const requestId = `req_atelier_bridge_${randomUUID()}`;
    if (!isAuthorized(incoming, bridgeToken)) {
      writeJson(
        outgoing,
        401,
        {
          type: 'error',
          error: { type: 'authentication_error', message: 'Invalid bridge token.' },
        },
        requestId,
      );
      return;
    }

    let pathname = '';
    try {
      pathname = new URL(incoming.url ?? '/', 'http://127.0.0.1').pathname;
    } catch {
      writeJson(
        outgoing,
        400,
        {
          type: 'error',
          error: { type: 'invalid_request_error', message: 'Invalid request URL.' },
        },
        requestId,
      );
      return;
    }

    if (incoming.method === 'POST' && pathname === '/v1/messages/count_tokens') {
      try {
        const rawBody = await readJsonBody(incoming);
        writeJson(outgoing, 200, { input_tokens: estimateInputTokens(rawBody) }, requestId);
      } catch (error) {
        const formatted = formatSanitizedAnthropicError(error, target.token);
        writeJson(outgoing, formatted.status, formatted.body, requestId);
      }
      return;
    }

    if (incoming.method !== 'POST' || pathname !== '/v1/messages') {
      writeJson(
        outgoing,
        404,
        { type: 'error', error: { type: 'not_found_error', message: 'Unsupported bridge route.' } },
        requestId,
      );
      return;
    }

    const reqController = new AbortController();
    activeControllers.add(reqController);
    const abortRequest = () => {
      if (!reqController.signal.aborted) reqController.abort();
    };
    if (signal.aborted) abortRequest();
    signal.addEventListener('abort', abortRequest, { once: true });
    incoming.once('close', () => {
      if (!incoming.complete) abortRequest();
    });
    outgoing.once('close', () => {
      if (!outgoing.writableFinished) abortRequest();
    });

    try {
      const rawBody = await readJsonBody(incoming);
      const normalized = normalizeAnthropicBridgeRequest(rawBody, target, thoughtSignatureCache);
      const model = modelFactory(target);
      const messageId = `msg_bridge_${randomUUID()}`;

      const commonCall = {
        model,
        ...(normalized.system !== undefined ? { system: normalized.system } : {}),
        messages: normalized.messages,
        ...(normalized.maxOutputTokens !== undefined
          ? { maxOutputTokens: normalized.maxOutputTokens }
          : {}),
        ...(normalized.temperature !== undefined ? { temperature: normalized.temperature } : {}),
        ...(normalized.topP !== undefined ? { topP: normalized.topP } : {}),
        ...(normalized.stopSequences ? { stopSequences: normalized.stopSequences } : {}),
        ...(normalized.tools ? { tools: normalized.tools } : {}),
        ...(normalized.toolChoice ? { toolChoice: normalized.toolChoice } : {}),
        ...(normalized.providerOptions ? { providerOptions: normalized.providerOptions } : {}),
        abortSignal: reqController.signal,
      };

      if (!normalized.stream) {
        const result = await runGenerateText(commonCall as Parameters<typeof generateText>[0]);
        const content: Array<Record<string, unknown>> = [];
        let sawToolCalls = false;
        for (const part of result.content) {
          if (part.type === 'reasoning' && part.text) {
            const sig = extractThoughtSignature(part.providerMetadata);
            content.push({
              type: 'thinking',
              thinking: part.text,
              ...(sig ? { signature: sig } : {}),
            });
          } else if (part.type === 'text' && part.text) {
            content.push({ type: 'text', text: part.text });
          } else if (part.type === 'tool-call') {
            sawToolCalls = true;
            const sig = extractThoughtSignature(part.providerMetadata);
            if (sig) thoughtSignatureCache.set(part.toolCallId, sig);
            content.push({
              type: 'tool_use',
              id: part.toolCallId,
              name: part.toolName,
              input: part.input ?? {},
            });
          }
        }
        writeJson(
          outgoing,
          200,
          {
            id: messageId,
            type: 'message',
            role: 'assistant',
            model: normalized.modelId,
            content,
            stop_reason: mapAiSdkFinishReason(result.finishReason, sawToolCalls),
            stop_sequence: null,
            usage: toAnthropicUsage(result.totalUsage ?? result.usage),
          },
          requestId,
        );
        return;
      }

      // Streaming SSE mode
      const streamResult = runStreamText(commonCall as Parameters<typeof streamText>[0]);
      let sseStarted = false;
      let nextBlockIndex = 0;
      let activeBlock: {
        index: number;
        type: 'thinking' | 'text' | 'tool_use';
        id?: string;
      } | null = null;
      const openToolBlocks = new Map<
        string,
        { index: number; emittedDelta: boolean; closed: boolean }
      >();
      let sawToolUse = false;
      let emittedStop = false;

      const ensureSseStarted = () => {
        if (sseStarted || outgoing.destroyed) return;
        sseStarted = true;
        outgoing.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
          'request-id': requestId,
        });
        outgoing.flushHeaders();
        writeSseEvent(outgoing, 'message_start', {
          type: 'message_start',
          message: {
            id: messageId,
            type: 'message',
            role: 'assistant',
            model: normalized.modelId,
            content: [],
            stop_reason: null,
            stop_sequence: null,
            usage: { input_tokens: 0, output_tokens: 0 },
          },
        });
      };

      const closeActiveBlock = () => {
        if (!activeBlock) return;
        writeSseEvent(outgoing, 'content_block_stop', {
          type: 'content_block_stop',
          index: activeBlock.index,
        });
        if (activeBlock.type === 'tool_use' && activeBlock.id) {
          const entry = openToolBlocks.get(activeBlock.id);
          if (entry) entry.closed = true;
        }
        activeBlock = null;
      };

      for await (const part of streamResult.fullStream) {
        if (reqController.signal.aborted || outgoing.destroyed) break;

        if (part.type === 'error') {
          const formatted = formatSanitizedAnthropicError(part.error, target.token);
          if (!sseStarted) {
            writeJson(outgoing, formatted.status, formatted.body, requestId);
          } else {
            closeActiveBlock();
            writeSseEvent(outgoing, 'error', formatted.body);
            outgoing.end();
          }
          return;
        }

        if (part.type === 'reasoning-delta') {
          if (!part.text) continue;
          ensureSseStarted();
          if (activeBlock?.type !== 'thinking') {
            closeActiveBlock();
            const index = nextBlockIndex++;
            activeBlock = { index, type: 'thinking' };
            writeSseEvent(outgoing, 'content_block_start', {
              type: 'content_block_start',
              index,
              content_block: { type: 'thinking', thinking: '' },
            });
          }
          writeSseEvent(outgoing, 'content_block_delta', {
            type: 'content_block_delta',
            index: activeBlock.index,
            delta: { type: 'thinking_delta', thinking: part.text },
          });
          continue;
        }

        if (part.type === 'text-delta') {
          if (!part.text) continue;
          ensureSseStarted();
          if (activeBlock?.type !== 'text') {
            closeActiveBlock();
            const index = nextBlockIndex++;
            activeBlock = { index, type: 'text' };
            writeSseEvent(outgoing, 'content_block_start', {
              type: 'content_block_start',
              index,
              content_block: { type: 'text', text: '' },
            });
          }
          writeSseEvent(outgoing, 'content_block_delta', {
            type: 'content_block_delta',
            index: activeBlock.index,
            delta: { type: 'text_delta', text: part.text },
          });
          continue;
        }

        if (part.type === 'tool-input-start') {
          ensureSseStarted();
          closeActiveBlock();
          const sig = extractThoughtSignature(part.providerMetadata);
          if (sig) thoughtSignatureCache.set(part.id, sig);
          const index = nextBlockIndex++;
          activeBlock = { index, type: 'tool_use', id: part.id };
          openToolBlocks.set(part.id, { index, emittedDelta: false, closed: false });
          sawToolUse = true;
          writeSseEvent(outgoing, 'content_block_start', {
            type: 'content_block_start',
            index,
            content_block: {
              type: 'tool_use',
              id: part.id,
              name: part.toolName,
              input: {},
            },
          });
          continue;
        }

        if (part.type === 'tool-input-delta') {
          const entry = openToolBlocks.get(part.id);
          if (entry && !entry.closed && part.delta) {
            ensureSseStarted();
            entry.emittedDelta = true;
            writeSseEvent(outgoing, 'content_block_delta', {
              type: 'content_block_delta',
              index: entry.index,
              delta: { type: 'input_json_delta', partial_json: part.delta },
            });
          }
          continue;
        }

        if (part.type === 'tool-input-end') {
          const sig = extractThoughtSignature(part.providerMetadata);
          if (sig) thoughtSignatureCache.set(part.id, sig);
          const entry = openToolBlocks.get(part.id);
          if (entry && entry.emittedDelta && activeBlock?.id === part.id) {
            closeActiveBlock();
          }
          continue;
        }

        if (part.type === 'tool-call') {
          ensureSseStarted();
          sawToolUse = true;
          const sig = extractThoughtSignature(part.providerMetadata);
          if (sig) thoughtSignatureCache.set(part.toolCallId, sig);
          const existing = openToolBlocks.get(part.toolCallId);
          if (existing) {
            if (!existing.emittedDelta && !existing.closed) {
              writeSseEvent(outgoing, 'content_block_delta', {
                type: 'content_block_delta',
                index: existing.index,
                delta: {
                  type: 'input_json_delta',
                  partial_json: JSON.stringify(part.input ?? {}),
                },
              });
              existing.emittedDelta = true;
            }
            if (!existing.closed && activeBlock?.id === part.toolCallId) {
              closeActiveBlock();
            }
          } else {
            closeActiveBlock();
            const index = nextBlockIndex++;
            writeSseEvent(outgoing, 'content_block_start', {
              type: 'content_block_start',
              index,
              content_block: {
                type: 'tool_use',
                id: part.toolCallId,
                name: part.toolName,
                input: {},
              },
            });
            writeSseEvent(outgoing, 'content_block_delta', {
              type: 'content_block_delta',
              index,
              delta: {
                type: 'input_json_delta',
                partial_json: JSON.stringify(part.input ?? {}),
              },
            });
            writeSseEvent(outgoing, 'content_block_stop', {
              type: 'content_block_stop',
              index,
            });
          }
          continue;
        }

        if (part.type === 'finish') {
          ensureSseStarted();
          closeActiveBlock();
          writeSseEvent(outgoing, 'message_delta', {
            type: 'message_delta',
            delta: {
              stop_reason: mapAiSdkFinishReason(part.finishReason, sawToolUse),
              stop_sequence: null,
            },
            usage: toAnthropicUsage(part.totalUsage),
          });
          writeSseEvent(outgoing, 'message_stop', { type: 'message_stop' });
          emittedStop = true;
          continue;
        }

        if (part.type === 'abort') {
          break;
        }
      }

      if (sseStarted && !emittedStop && !reqController.signal.aborted && !outgoing.destroyed) {
        closeActiveBlock();
        writeSseEvent(outgoing, 'message_delta', {
          type: 'message_delta',
          delta: { stop_reason: sawToolUse ? 'tool_use' : 'end_turn', stop_sequence: null },
          usage: { input_tokens: 0, output_tokens: 0 },
        });
        writeSseEvent(outgoing, 'message_stop', { type: 'message_stop' });
      }
      if (!outgoing.destroyed && !outgoing.writableEnded) {
        outgoing.end();
      }
    } catch (error) {
      if (reqController.signal.aborted || outgoing.destroyed) {
        if (!outgoing.destroyed && !outgoing.writableEnded) outgoing.destroy();
        return;
      }
      const formatted = formatSanitizedAnthropicError(error, target.token);
      if (!outgoing.headersSent) {
        writeJson(outgoing, formatted.status, formatted.body, requestId);
      } else {
        writeSseEvent(outgoing, 'error', formatted.body);
        outgoing.end();
      }
    } finally {
      signal.removeEventListener('abort', abortRequest);
      activeControllers.delete(reqController);
    }
  };

  const server = createServer((incoming, outgoing) => {
    void handleRequest(incoming, outgoing);
  });
  server.on('connect', (_request, socket) => socket.destroy());
  server.on('upgrade', (_request, socket) => socket.destroy());

  let closed: Promise<void> | undefined;
  function close() {
    return (closed ??= new Promise<void>((done) => {
      signal.removeEventListener('abort', onAbort);
      for (const controller of activeControllers) {
        if (!controller.signal.aborted) controller.abort();
      }
      activeControllers.clear();
      server.close(() => done());
      server.closeAllConnections();
    }));
  }
  function onAbort() {
    void close();
  }

  try {
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', () => {
        server.removeListener('error', reject);
        resolve();
      });
    });
    signal.addEventListener('abort', onAbort, { once: true });
    signal.throwIfAborted();
    const address = server.address();
    if (!address || typeof address === 'string') {
      throw new Error('Missing Anthropic bridge loopback address');
    }
    return {
      origin: `http://127.0.0.1:${address.port}`,
      token: bridgeToken,
      close,
    };
  } catch (error) {
    await close();
    throw error;
  }
}
