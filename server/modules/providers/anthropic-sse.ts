/**
 * @file 将 Anthropic Messages 的 SSE 流聚合为与非流式响应同构的 LlmResponse。
 * @implementation 行缓冲解析事件并经 zod 从 unknown 校验，累计 text/thinking 块、停止原因与用量，沿用响应字节与块数上限，每个 chunk 上报活动信号。
 * @updated 2026-12-31T16:05:00+08:00
 */
import { z } from 'zod';
import { redactSecrets } from '#server/infra/tools/secret-redaction.js';
import { cancelQuietly } from '#shared/utils/async.js';
import {
  LlmError,
  type LlmContentBlock,
  type LlmResponse,
  type LlmUsage,
} from './transport-types.js';

const usageSchema = z
  .object({
    input_tokens: z.number().int().nonnegative().optional(),
    output_tokens: z.number().int().nonnegative().optional(),
    cache_read_input_tokens: z.number().int().nonnegative().nullable().optional(),
    cache_creation_input_tokens: z.number().int().nonnegative().nullable().optional(),
  })
  .passthrough();

const messageStartSchema = z
  .object({
    type: z.literal('message_start'),
    message: z.object({ usage: usageSchema.optional() }).passthrough(),
  })
  .passthrough();

const blockStartSchema = z
  .object({
    type: z.literal('content_block_start'),
    index: z.number().int().nonnegative(),
    content_block: z.object({ type: z.string() }).passthrough(),
  })
  .passthrough();

const blockDeltaSchema = z
  .object({
    type: z.literal('content_block_delta'),
    index: z.number().int().nonnegative(),
    delta: z
      .object({
        type: z.string(),
        text: z.string().optional(),
        thinking: z.string().optional(),
        data: z.string().optional(),
      })
      .passthrough(),
  })
  .passthrough();

const messageDeltaSchema = z
  .object({
    type: z.literal('message_delta'),
    delta: z.object({ stop_reason: z.string().nullable().optional() }).passthrough(),
    usage: z
      .object({ output_tokens: z.number().int().nonnegative().optional() })
      .passthrough()
      .optional(),
  })
  .passthrough();

const streamErrorSchema = z
  .object({
    type: z.literal('error').optional(),
    error: z
      .object({
        type: z.string().max(120).optional(),
        message: z.string().max(2000).optional(),
      })
      .passthrough()
      .optional(),
    message: z.string().max(2000).optional(),
  })
  .passthrough();

interface AggregateOptions {
  readonly maxResponseBytes: number;
  readonly maxContentBlocks?: number;
  readonly signal: AbortSignal;
  readonly onActivity?: () => void;
}

interface MutableBlock {
  type: string;
  text?: string;
  thinking?: string;
  data?: string;
}

/**
 * 消费一个 `text/event-stream` 响应。约定与 Anthropic 官方 SDK 的行缓冲解析一致：
 * 空行分隔事件，事件内可含多行 `data:`；解析失败与未正常结束都按无效响应处理。
 */
export async function aggregateAnthropicStream(
  body: NonNullable<Response['body']>,
  { maxResponseBytes, maxContentBlocks, signal, onActivity }: AggregateOptions,
): Promise<LlmResponse> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  const blocks = new Map<number, MutableBlock>();
  let rawBytes = 0;
  let buffer = '';
  let stopReason: string | null | undefined;
  let initialUsage: z.infer<typeof usageSchema> | undefined;
  let finalOutputTokens: number | null = null;
  let finished = false;

  const ensureBlock = (index: number, type: string): MutableBlock => {
    const existing = blocks.get(index);
    if (existing) return existing;
    const block: MutableBlock = { type };
    if (type === 'text' || type === 'thinking' || type === 'redacted_thinking') {
      block[type === 'redacted_thinking' ? 'data' : type] = '';
    }
    blocks.set(index, block);
    return block;
  };

  const handleEvent = (rawEvent: string) => {
    let eventName: string | undefined;
    const dataLines: string[] = [];
    for (const line of rawEvent.split('\n')) {
      if (line.startsWith('event:')) {
        const value = line.slice(6).trim();
        if (value) eventName = value;
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trimStart());
      }
    }
    if (eventName === 'ping') return;
    if (dataLines.length === 0) return;
    const rawData = dataLines.join('\n');
    if (rawData.trim() === '[DONE]') return;
    const parsed: unknown = JSON.parse(rawData);
    const parsedObj =
      parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : undefined;
    const eventType =
      typeof parsedObj?.type === 'string' && parsedObj.type.trim() ? parsedObj.type : eventName;
    if (!eventType) {
      const keys = parsedObj ? Object.keys(parsedObj).slice(0, 8).join(',') : typeof parsed;
      throw new LlmError(
        'invalid-response',
        `模型流事件格式不符合协议约定（event=${eventName ?? 'none'} keys=${keys}）。`,
      );
    }
    const normalizedEvent =
      parsedObj && typeof parsedObj.type !== 'string' ? { ...parsedObj, type: eventType } : parsed;
    switch (eventType) {
      case 'message_start': {
        const event = messageStartSchema.parse(normalizedEvent);
        initialUsage = event.message.usage;
        return;
      }
      case 'content_block_start': {
        const event = blockStartSchema.parse(normalizedEvent);
        if (maxContentBlocks !== undefined && blocks.size >= maxContentBlocks) {
          throw new LlmError('response-too-large', '模型响应块数量超出上限。');
        }
        ensureBlock(event.index, event.content_block.type);
        return;
      }
      case 'content_block_delta': {
        const event = blockDeltaSchema.parse(normalizedEvent);
        const block = ensureBlock(event.index, event.delta.type.replace(/_delta$/u, ''));
        if (event.delta.type === 'text_delta' && event.delta.text !== undefined) {
          block.text = (block.text ?? '') + event.delta.text;
        } else if (event.delta.type === 'thinking_delta' && event.delta.thinking !== undefined) {
          block.thinking = (block.thinking ?? '') + event.delta.thinking;
        } else if (
          event.delta.type === 'redacted_thinking_delta' &&
          event.delta.data !== undefined
        ) {
          block.data = (block.data ?? '') + event.delta.data;
        }
        return;
      }
      case 'content_block_stop':
      case 'ping':
        return;
      case 'message_delta': {
        const event = messageDeltaSchema.parse(normalizedEvent);
        if (event.delta.stop_reason !== undefined) stopReason = event.delta.stop_reason;
        if (event.usage?.output_tokens !== undefined) finalOutputTokens = event.usage.output_tokens;
        return;
      }
      case 'message_stop':
        finished = true;
        return;
      case 'error': {
        const event = streamErrorSchema.parse(normalizedEvent);
        const rawMessage = event.error?.message ?? event.message ?? '模型流返回错误。';
        const message = redactSecrets(rawMessage, 'diagnostic').slice(0, 600);
        throw new LlmError('http', `模型请求失败：${message}`, {
          upstreamType: event.error?.type,
          upstreamMessage: message,
        });
      }
      default:
        // 前向兼容：忽略协议新增且当前无需消费的事件。
        return;
    }
  };

  try {
    for (;;) {
      let read: Awaited<ReturnType<typeof reader.read>>;
      try {
        read = await reader.read();
      } catch (error) {
        if (signal.aborted) throw new LlmError('aborted', '模型请求已取消或超时。');
        throw new LlmError(
          'network',
          error instanceof Error
            ? redactSecrets(error.message, 'diagnostic')
            : '模型网络请求失败。',
        );
      }
      if (read.done) break;
      onActivity?.();
      rawBytes += read.value.length;
      if (rawBytes > maxResponseBytes) {
        await cancelQuietly(reader);
        throw new LlmError('response-too-large', '模型响应超出大小限制。');
      }
      buffer = (buffer + decoder.decode(read.value, { stream: true })).replaceAll('\r\n', '\n');
      let separator: number;
      while ((separator = buffer.indexOf('\n\n')) >= 0) {
        const rawEvent = buffer.slice(0, separator);
        buffer = buffer.slice(separator + 2);
        if (rawEvent.trim()) handleEvent(rawEvent);
      }
    }
    const tail = buffer.trim();
    if (tail) handleEvent(tail);
  } catch (error) {
    if (error instanceof LlmError) throw error;
    if (signal.aborted) throw new LlmError('aborted', '模型请求已取消或超时。');
    throw new LlmError(
      'invalid-response',
      error instanceof Error ? redactSecrets(error.message, 'diagnostic') : '模型返回无效响应流。',
    );
  } finally {
    reader.releaseLock();
  }

  if (!finished) throw new LlmError('invalid-response', '模型流未正常结束。');

  const content: LlmContentBlock[] = [...blocks.entries()]
    .sort(([left], [right]) => left - right)
    .map(([, block]) => {
      const normalized: LlmContentBlock = { type: block.type };
      if (block.text !== undefined) normalized.text = block.text;
      if (block.thinking !== undefined) normalized.thinking = block.thinking;
      if (block.data !== undefined) normalized.data = block.data;
      return normalized;
    });
  const text = content
    .filter((block) => block.type === 'text')
    .map((block) => block.text ?? '')
    .join('');

  const usage: LlmUsage | null =
    initialUsage || finalOutputTokens !== null
      ? {
          inputTokens: initialUsage?.input_tokens ?? null,
          outputTokens: finalOutputTokens ?? initialUsage?.output_tokens ?? null,
          cacheReadTokens: initialUsage?.cache_read_input_tokens ?? null,
          cacheCreationTokens: initialUsage?.cache_creation_input_tokens ?? null,
        }
      : null;

  return { stopReason, content, text, usage };
}
