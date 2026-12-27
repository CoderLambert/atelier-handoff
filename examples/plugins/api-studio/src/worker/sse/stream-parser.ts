/**
 * @file 提供 SSE 2xx 响应流的增量解析、脱敏、LLM Delta 聚合与事件派发处理器。
 * @implementation 维护 UTF-8 流式解码、单事件与总字节上限拦截、事件环形缓冲区裁剪及 stream end/error/close 状态收口。
 * @updated 2026-12-27T05:25:00-06:00
 */
import { randomUUID } from 'node:crypto';
import type http from 'node:http';
import { redactSecretsInString } from '../../shared/redaction.js';
import { createSseParser, extractLlmStreamDelta, redactSseText } from '../../shared/sse.js';
import {
  MAX_SSE_AGGREGATED_CHARS,
  MAX_SSE_EVENT_CHARS,
  MAX_SSE_EVENTS,
  type SseEventPayload,
  type SseEventRecord,
  type SseSessionState,
} from '../../shared/types.js';
import { SSE_MAX_TOTAL_BYTES, appendCapped } from './transport.js';

export interface AttachSseStreamHandlersParams {
  res: http.IncomingMessage;
  startedMs: number;
  isStale: () => boolean;
  isDisposed: () => boolean;
  getState: () => SseSessionState;
  setState: (next: SseSessionState) => void;
  getActiveSecrets: () => string[];
  destroyTransport: () => void;
  emitState: () => void;
  onEvent: (payload: SseEventPayload) => void;
}

export function attachSseStreamHandlers(params: AttachSseStreamHandlersParams): void {
  const {
    res,
    startedMs,
    isStale,
    isDisposed,
    getState,
    setState,
    getActiveSecrets,
    destroyTransport,
    emitState,
    onEvent,
  } = params;

  const parser = createSseParser(MAX_SSE_EVENT_CHARS);
  const decoder = new TextDecoder('utf-8');

  const emitParsedEvents = (events: ReturnType<typeof parser.feed>): void => {
    for (const parsed of events) {
      if (isStale()) return;
      const currentState = getState();
      const activeSecrets = getActiveSecrets();
      const seq = currentState.eventCount + 1;
      const nowMs = Date.now();
      const elapsedMs = nowMs - startedMs;
      const ttftMs = currentState.ttftMs === undefined ? elapsedMs : currentState.ttftMs;

      const safeData = redactSseText(parsed.data, activeSecrets);
      const safeEventName = redactSecretsInString(parsed.event, activeSecrets);
      const safeEventId =
        parsed.eventId !== undefined
          ? redactSecretsInString(parsed.eventId, activeSecrets)
          : undefined;

      const llm = extractLlmStreamDelta(safeData, safeEventName);
      let aggregatedText = currentState.aggregatedText;
      let aggregatedReasoning = currentState.aggregatedReasoning;
      let aggregatedTruncated = Boolean(currentState.aggregatedTruncated);

      if (llm.text) {
        const nextText = appendCapped(aggregatedText, llm.text, MAX_SSE_AGGREGATED_CHARS);
        aggregatedText = nextText.value;
        if (nextText.truncated) aggregatedTruncated = true;
      }
      if (llm.reasoning) {
        const nextReason = appendCapped(
          aggregatedReasoning,
          llm.reasoning,
          MAX_SSE_AGGREGATED_CHARS,
        );
        aggregatedReasoning = nextReason.value;
        if (nextReason.truncated) aggregatedTruncated = true;
      }

      const record: SseEventRecord = {
        id: randomUUID(),
        seq,
        event: safeEventName,
        ...(safeEventId !== undefined ? { eventId: safeEventId } : {}),
        ...(parsed.retryMs !== undefined ? { retryMs: parsed.retryMs } : {}),
        data: safeData,
        sizeBytes: parsed.sizeBytes,
        ...(parsed.truncated ? { truncated: true } : {}),
        timestamp: new Date(nowMs).toISOString(),
        elapsedMs,
        ...(llm.text ? { llmDelta: llm.text } : {}),
        ...(llm.reasoning ? { llmReasoningDelta: llm.reasoning } : {}),
      };

      let nextEvents = [...currentState.events, record];
      let dropped = currentState.droppedEvents;
      if (nextEvents.length > MAX_SSE_EVENTS) {
        dropped += nextEvents.length - MAX_SSE_EVENTS;
        nextEvents = nextEvents.slice(nextEvents.length - MAX_SSE_EVENTS);
      }

      const nextState: SseSessionState = {
        ...currentState,
        ttftMs,
        durationMs: elapsedMs,
        eventCount: seq,
        droppedEvents: dropped,
        aggregatedText,
        aggregatedReasoning,
        ...(aggregatedTruncated ? { aggregatedTruncated: true } : {}),
        events: nextEvents,
      };
      setState(nextState);

      if (!isDisposed()) {
        onEvent({
          type: 'event',
          event: record,
          stats: {
            ttftMs: nextState.ttftMs,
            durationMs: elapsedMs,
            totalBytes: nextState.totalBytes,
            eventCount: nextState.eventCount,
            droppedEvents: nextState.droppedEvents,
            ...(nextState.aggregatedTruncated ? { aggregatedTruncated: true } : {}),
          },
        });
      }
    }
  };

  res.on('data', (chunk: Buffer) => {
    if (isStale()) return;
    const currentState = getState();
    const chunkBytes = chunk.byteLength;
    currentState.totalBytes += chunkBytes;
    if (currentState.ttftMs === undefined && chunkBytes > 0) {
      currentState.ttftMs = Date.now() - startedMs;
    }

    if (currentState.totalBytes > SSE_MAX_TOTAL_BYTES) {
      destroyTransport();
      setState({
        ...currentState,
        status: 'stopped',
        completedAt: new Date().toISOString(),
        durationMs: Date.now() - startedMs,
        lastError: `SSE stream reached safety cap (${Math.round(SSE_MAX_TOTAL_BYTES / (1024 * 1024))} MiB) and was stopped automatically.`,
      });
      emitState();
      return;
    }

    const textChunk = decoder.decode(chunk, { stream: true });
    const events = parser.feed(textChunk);
    if (events.length > 0) {
      emitParsedEvents(events);
    }
  });

  res.on('end', () => {
    if (isStale()) return;
    const trailing = decoder.decode();
    if (trailing) {
      const evs = parser.feed(trailing);
      if (evs.length > 0) emitParsedEvents(evs);
    }
    const flushed = parser.flush();
    if (flushed.length > 0) emitParsedEvents(flushed);

    destroyTransport();
    setState({
      ...getState(),
      status: 'completed',
      completedAt: new Date().toISOString(),
      durationMs: Date.now() - startedMs,
    });
    emitState();
  });

  res.on('error', (err) => {
    if (isStale()) return;
    destroyTransport();
    setState({
      ...getState(),
      status: 'error',
      completedAt: new Date().toISOString(),
      durationMs: Date.now() - startedMs,
      lastError: redactSecretsInString(
        err.message || 'SSE stream interrupted.',
        getActiveSecrets(),
      ),
    });
    emitState();
  });

  res.on('close', () => {
    if (isStale()) return;
    if (getState().status === 'streaming' && !res.complete) {
      destroyTransport();
      setState({
        ...getState(),
        status: 'error',
        completedAt: new Date().toISOString(),
        durationMs: Date.now() - startedMs,
        lastError: 'SSE connection closed prematurely before stream ended.',
      });
      emitState();
    }
  });
}
