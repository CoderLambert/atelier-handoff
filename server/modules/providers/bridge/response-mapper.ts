/**
 * @file 将 Vercel AI SDK 生成结果映射为 Anthropic JSON 消息或 SSE 事件流。
 * @implementation 分别处理非流式 generateText 响应组装与流式 streamText fullStream 到 Anthropic content_block/message_delta/message_stop 事件的逐帧映射。
 * @updated 2026-12-04T15:05:00+08:00
 */
import type { ServerResponse } from 'node:http';
import type { generateText, ProviderMetadata, streamText } from 'ai';
import type { BridgeAdapterSessionState } from '../adapters/types.js';
import { mapAiSdkFinishReason } from '../ai-sdk-transports.js';
import {
  formatSanitizedAnthropicError,
  toAnthropicUsage,
  writeJson,
  writeSseEvent,
} from './helpers.js';

export function buildAnthropicJsonMessage(params: {
  messageId: string;
  modelId: string;
  result: Awaited<ReturnType<typeof generateText>>;
  sessionState?: BridgeAdapterSessionState;
}) {
  const { messageId, modelId, result, sessionState } = params;
  const content: Array<Record<string, unknown>> = [];
  let sawToolCalls = false;
  for (const part of result.content) {
    if (part.type === 'reasoning' && part.text) {
      const sig = sessionState?.extractReasoningSignature?.(part.providerMetadata);
      content.push({
        type: 'thinking',
        thinking: part.text,
        ...(sig ? { signature: sig } : {}),
      });
    } else if (part.type === 'text' && part.text) {
      content.push({ type: 'text', text: part.text });
    } else if (part.type === 'tool-call') {
      sawToolCalls = true;
      sessionState?.observeToolMetadata?.(part.toolCallId, part.providerMetadata);
      content.push({
        type: 'tool_use',
        id: part.toolCallId,
        name: part.toolName,
        input: part.input ?? {},
      });
    }
  }
  return {
    id: messageId,
    type: 'message',
    role: 'assistant',
    model: modelId,
    content,
    stop_reason: mapAiSdkFinishReason(result.finishReason, sawToolCalls),
    stop_sequence: null,
    usage: toAnthropicUsage(
      result.totalUsage ?? result.usage,
      sessionState,
      result.providerMetadata,
    ),
  };
}

export async function streamAnthropicSseResponse(params: {
  streamResult: ReturnType<typeof streamText>;
  outgoing: ServerResponse;
  requestId: string;
  messageId: string;
  modelId: string;
  upstreamToken?: string;
  sessionState?: BridgeAdapterSessionState;
  signal: AbortSignal;
}): Promise<void> {
  const { streamResult, outgoing, requestId, messageId, modelId, upstreamToken, sessionState } =
    params;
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
        model: modelId,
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
    if (params.signal.aborted || outgoing.destroyed) break;

    if (part.type === 'error') {
      const formatted = formatSanitizedAnthropicError(part.error, upstreamToken);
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
      sessionState?.observeToolMetadata?.(part.id, part.providerMetadata);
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
      sessionState?.observeToolMetadata?.(part.id, part.providerMetadata);
      const entry = openToolBlocks.get(part.id);
      if (entry && entry.emittedDelta && activeBlock?.id === part.id) {
        closeActiveBlock();
      }
      continue;
    }

    if (part.type === 'tool-call') {
      ensureSseStarted();
      sawToolUse = true;
      sessionState?.observeToolMetadata?.(part.toolCallId, part.providerMetadata);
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
      const finishMeta =
        'providerMetadata' in part
          ? (part.providerMetadata as ProviderMetadata | undefined)
          : undefined;
      writeSseEvent(outgoing, 'message_delta', {
        type: 'message_delta',
        delta: {
          stop_reason: mapAiSdkFinishReason(part.finishReason, sawToolUse),
          stop_sequence: null,
        },
        usage: toAnthropicUsage(part.totalUsage, sessionState, finishMeta),
      });
      writeSseEvent(outgoing, 'message_stop', { type: 'message_stop' });
      emittedStop = true;
      continue;
    }

    if (part.type === 'abort') {
      break;
    }
  }

  if (sseStarted && !emittedStop && !params.signal.aborted && !outgoing.destroyed) {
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
}
