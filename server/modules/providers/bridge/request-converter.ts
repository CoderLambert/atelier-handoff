/**
 * @file 将 Anthropic /v1/messages 请求体转换为 Vercel AI SDK 调用参数。
 * @implementation 负责延迟加载工具与 tool_reference 归一化、system/developer 合并、实验性 Beta 元数据块兼容、工具 Schema 归一化、DeepSeek 思考回合空 reasoning 兜底及多模态消息与适配器覆盖项构造。
 * @updated 2026-12-31T15:35:00+08:00
 */
import {
  jsonSchema,
  tool,
  type AssistantContent,
  type ModelMessage,
  type ToolChoice,
  type ToolResultPart,
  type ToolSet,
  type UserContent,
} from 'ai';
import type { ReasoningEffort } from '#shared/types.js';
import { getProviderAdapter } from '../adapters/registry.js';
import type { BridgeAdapterSessionState, ProviderOptionsMap } from '../adapters/types.js';
import { normalizeToolSchema } from '../ai-sdk-transports.js';
import type { ResolvedModelTarget } from '../resolver.js';
import { rewriteDeferredAnthropicPayload } from './deferred-tools.js';
import { isRecord } from './helpers.js';
import { BridgeRequestError, SERVER_TOOL_PREFIXES, type NormalizedBridgeRequest } from './types.js';

const IGNORED_EXPERIMENTAL_USER_BLOCKS = new Set([
  'tool_reference',
  'tool_addition',
  'tool_removal',
  'compaction',
  'mcp_tool_listing',
  'mcp_tool_result',
  'tool_search_tool_result',
  'web_fetch_tool_result',
  'code_execution_tool_result',
  'text_editor_code_execution_tool_result',
  'search_result',
  'container_upload',
  'fallback',
]);

const IGNORED_EXPERIMENTAL_ASSISTANT_BLOCKS = new Set([
  'redacted_thinking',
  'server_tool_use',
  'web_search_tool_result',
  'mcp_tool_use',
  'mcp_tool_result',
  'compaction',
  'tool_search_tool_result',
  'web_fetch_tool_result',
  'code_execution_tool_result',
  'text_editor_code_execution_tool_result',
  'tool_addition',
  'tool_removal',
  'fallback',
]);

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
  sessionState: BridgeAdapterSessionState | undefined,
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
        } else if (block.type === 'connector_text' || block.type === 'mid_conv_system') {
          if (typeof block.text === 'string' && block.text.length > 0) {
            userParts.push({ type: 'text', text: block.text });
          }
        } else if (IGNORED_EXPERIMENTAL_USER_BLOCKS.has(block.type)) {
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
        const providerOptions = sessionState?.decorateAssistantReasoningPart?.(block);
        assistantParts.push({
          type: 'reasoning',
          text: block.thinking,
          ...(providerOptions ? { providerOptions } : {}),
        });
      } else if (IGNORED_EXPERIMENTAL_ASSISTANT_BLOCKS.has(block.type)) {
        // Anthropic-only server/experimental metadata blocks cannot be replayed to non-Anthropic upstreams.
        continue;
      } else if (
        block.type === 'tool_use' &&
        typeof block.id === 'string' &&
        typeof block.name === 'string'
      ) {
        toolNameByCallId.set(block.id, block.name);
        const providerOptions = sessionState?.decorateAssistantToolCallPart?.(block.id);
        assistantParts.push({
          type: 'tool-call',
          toolCallId: block.id,
          toolName: block.name,
          input: block.input ?? {},
          ...(providerOptions ? { providerOptions } : {}),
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

function isDeepSeekThinkingEnabled(providerOptions: ProviderOptionsMap | undefined): boolean {
  const deepseek = providerOptions?.deepseek;
  if (!isRecord(deepseek)) return false;
  const thinking = deepseek.thinking;
  return isRecord(thinking) && thinking.type === 'enabled';
}

function backfillDeepSeekAssistantReasoning(messages: ModelMessage[]): void {
  let lastUserIndex = -1;
  for (let i = 0; i < messages.length; i++) {
    if (messages[i]?.role === 'user') lastUserIndex = i;
  }
  for (let i = lastUserIndex + 1; i < messages.length; i++) {
    const msg = messages[i];
    if (!msg || msg.role !== 'assistant' || !Array.isArray(msg.content)) continue;
    const hasToolCall = msg.content.some((part) => part.type === 'tool-call');
    const hasReasoning = msg.content.some((part) => part.type === 'reasoning');
    if (hasToolCall && !hasReasoning) {
      msg.content = [{ type: 'reasoning', text: '' }, ...msg.content];
    }
  }
}

export function normalizeAnthropicBridgeRequest(
  inputBody: unknown,
  target: ResolvedModelTarget,
  sessionOrCache?: BridgeAdapterSessionState | ReadonlyMap<string, string>,
  defaultEffort?: ReasoningEffort,
): NormalizedBridgeRequest {
  const rawBody = rewriteDeferredAnthropicPayload(inputBody);
  if (!isRecord(rawBody)) {
    throw new BridgeRequestError(
      400,
      'invalid_request_error',
      'Request body must be a JSON object.',
    );
  }
  const adapter =
    target.protocol !== 'anthropic-messages' ? getProviderAdapter(target.protocol) : undefined;
  const isLegacyCache = (
    value: BridgeAdapterSessionState | ReadonlyMap<string, string> | undefined,
  ): value is ReadonlyMap<string, string> => value instanceof Map;
  const sessionState: BridgeAdapterSessionState | undefined = isLegacyCache(sessionOrCache)
    ? adapter?.createBridgeSessionState?.(sessionOrCache)
    : (sessionOrCache ?? adapter?.createBridgeSessionState?.());
  const topSystem = extractSystemPrompt(rawBody.system);
  const extraSystemParts: string[] = [];
  const messages = convertAnthropicMessages(rawBody.messages, sessionState, extraSystemParts);
  const systemParts = [topSystem, ...extraSystemParts].filter(
    (part): part is string => typeof part === 'string' && part.length > 0,
  );
  const system = systemParts.length > 0 ? systemParts.join('\n\n') : undefined;
  const tools = convertAnthropicTools(rawBody.tools, target.protocol);
  const baseToolChoice = convertToolChoice(rawBody.tool_choice, Boolean(tools));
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
  const overrides = adapter?.buildBridgeRequestOverrides?.({
    rawBody,
    target,
    toolChoice: baseToolChoice,
    defaultEffort,
  });
  const effectiveToolChoice =
    overrides?.toolChoiceOverride === null
      ? undefined
      : (overrides?.toolChoiceOverride ?? baseToolChoice);
  if (target.protocol === 'deepseek' && isDeepSeekThinkingEnabled(overrides?.providerOptions)) {
    backfillDeepSeekAssistantReasoning(messages);
  }

  return {
    modelId: typeof rawBody.model === 'string' && rawBody.model ? rawBody.model : target.rawModelId,
    stream: rawBody.stream === true,
    ...(system !== undefined ? { system } : {}),
    messages,
    ...(maxOutputTokens !== undefined ? { maxOutputTokens } : {}),
    ...(!overrides?.omitTemperature && typeof rawBody.temperature === 'number'
      ? { temperature: rawBody.temperature }
      : {}),
    ...(!overrides?.omitTopP && typeof rawBody.top_p === 'number' ? { topP: rawBody.top_p } : {}),
    ...(stopSequences?.length ? { stopSequences } : {}),
    ...(tools ? { tools } : {}),
    ...(effectiveToolChoice ? { toolChoice: effectiveToolChoice } : {}),
    ...(overrides?.providerOptions ? { providerOptions: overrides.providerOptions } : {}),
  };
}
