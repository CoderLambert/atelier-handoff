/**
 * @file 提供 WHATWG Server-Sent Events (SSE) 增量解析器、AI/LLM 流式 Delta 聚合提取与脱敏诊断提示词构建。
 * @implementation 支持跨 chunk 边界的 \r\n/\n/\r 行切分、UTF-8 BOM 剥离、多行 data 拼接、event/id/retry 字段解析与单事件体积上限截断；自动识别 OpenAI Chat/Responses、Anthropic Messages 与 Google Gemini SSE 增量文本及思考过程。
 * @updated 2026-12-19T03:13:00-08:00
 */
import { redactSecretsInString } from './redaction.js';
import { MAX_SSE_EVENT_CHARS, REDACTED_VALUE, type SseSessionState } from './types.js';

export interface ParsedSseEvent {
  event: string;
  data: string;
  eventId?: string;
  retryMs?: number;
  sizeBytes: number;
  truncated?: boolean;
}

export interface SseParser {
  feed(chunk: string): ParsedSseEvent[];
  flush(): ParsedSseEvent[];
}

const RAW_JSON_SENSITIVE_PAIR_RE =
  /("(?:[^"\\]*(?:password|passwd|secret|token|api[-_]?key|access[-_]?key|private[-_]?key|client[-_]?secret|authorization|cookie|credential)[^"\\]*)"\s*:\s*")((?:\\.|[^"\\])*)("|$)/giu;

/**
 * Scrubs both known secret values and common sensitive JSON key-value pairs inside SSE event data.
 */
export function redactSseText(text: string, secretValues: readonly string[] = []): string {
  if (!text) return text;
  let out = redactSecretsInString(text, secretValues);
  out = out.replace(
    RAW_JSON_SENSITIVE_PAIR_RE,
    (_m, prefix: string, val: string, suffix: string) => {
      const trimmed = val.trim();
      if (!trimmed || /^\{\{[^}]+\}\}$/u.test(trimmed) || trimmed === REDACTED_VALUE) {
        return `${prefix}${val}${suffix}`;
      }
      return `${prefix}${REDACTED_VALUE}${suffix || '"'}`;
    },
  );
  return out;
}

/**
 * Incremental WHATWG EventSource (`text/event-stream`) parser.
 */
export function createSseParser(maxEventChars = MAX_SSE_EVENT_CHARS): SseParser {
  let buffer = '';
  let firstChunk = true;
  let eventName = '';
  let dataLines: string[] = [];
  let dataCharCount = 0;
  let rawDataBytes = 0;
  let dataTruncated = false;
  let lastEventId: string | undefined;
  let currentEventId: string | undefined;
  let retryMs: number | undefined;
  let hasField = false;

  const dispatchIfReady = (out: ParsedSseEvent[]): void => {
    if (!hasField && dataLines.length === 0) {
      eventName = '';
      currentEventId = undefined;
      retryMs = undefined;
      return;
    }
    if (dataLines.length === 0) {
      // Spec: if data buffer is empty, reset event type and do not dispatch
      eventName = '';
      currentEventId = undefined;
      retryMs = undefined;
      hasField = false;
      return;
    }

    const joined = dataLines.join('\n');
    const sizeBytes = rawDataBytes;
    let finalData = joined;
    let truncated = dataTruncated;
    if (finalData.length > maxEventChars) {
      finalData = `${finalData.slice(0, maxEventChars)}\n… [truncated]`;
      truncated = true;
    } else if (dataTruncated && !finalData.endsWith('… [truncated]')) {
      finalData = `${finalData}\n… [truncated]`;
    }

    out.push({
      event: eventName || 'message',
      data: finalData,
      ...(currentEventId !== undefined
        ? { eventId: currentEventId }
        : lastEventId !== undefined
          ? { eventId: lastEventId }
          : {}),
      ...(retryMs !== undefined ? { retryMs } : {}),
      sizeBytes,
      ...(truncated ? { truncated: true } : {}),
    });

    eventName = '';
    dataLines = [];
    dataCharCount = 0;
    rawDataBytes = 0;
    dataTruncated = false;
    currentEventId = undefined;
    retryMs = undefined;
    hasField = false;
  };

  const processLine = (line: string, out: ParsedSseEvent[]): void => {
    if (line === '') {
      dispatchIfReady(out);
      return;
    }
    // Comment line
    if (line.startsWith(':')) {
      return;
    }

    const colonIdx = line.indexOf(':');
    let field: string;
    let value: string;
    if (colonIdx === -1) {
      field = line;
      value = '';
    } else {
      field = line.slice(0, colonIdx);
      value = line.slice(colonIdx + 1);
      if (value.startsWith(' ')) {
        value = value.slice(1);
      }
    }

    hasField = true;
    if (field === 'event') {
      eventName = value;
    } else if (field === 'data') {
      rawDataBytes += (dataLines.length > 0 ? 1 : 0) + new TextEncoder().encode(value).byteLength;
      if (dataCharCount < maxEventChars) {
        const remaining = maxEventChars - dataCharCount;
        if (value.length > remaining) {
          dataLines.push(value.slice(0, remaining));
          dataCharCount = maxEventChars;
          dataTruncated = true;
        } else {
          dataLines.push(value);
          dataCharCount += value.length + 1;
        }
      } else {
        dataTruncated = true;
      }
    } else if (field === 'id') {
      if (!value.includes('\u0000')) {
        lastEventId = value;
        currentEventId = value;
      }
    } else if (field === 'retry') {
      if (/^\d+$/u.test(value)) {
        const parsed = Number.parseInt(value, 10);
        if (Number.isSafeInteger(parsed) && parsed >= 0) {
          retryMs = parsed;
        }
      }
    }
  };

  return {
    feed(chunk: string): ParsedSseEvent[] {
      if (!chunk) return [];
      let text = chunk;
      if (firstChunk) {
        firstChunk = false;
        if (text.startsWith('\uFEFF')) {
          text = text.slice(1);
        }
      }
      buffer += text;

      const out: ParsedSseEvent[] = [];
      let lineStart = 0;
      for (let i = 0; i < buffer.length; i += 1) {
        const ch = buffer[i];
        if (ch === '\r') {
          // Wait for next chunk if \r is the last character so \r\n isn't split into two newlines
          if (i + 1 === buffer.length) {
            break;
          }
          const line = buffer.slice(lineStart, i);
          processLine(line, out);
          if (buffer[i + 1] === '\n') {
            i += 1;
          }
          lineStart = i + 1;
        } else if (ch === '\n') {
          const line = buffer.slice(lineStart, i);
          processLine(line, out);
          lineStart = i + 1;
        }
      }
      buffer = buffer.slice(lineStart);
      return out;
    },

    flush(): ParsedSseEvent[] {
      const out: ParsedSseEvent[] = [];
      if (buffer.length > 0) {
        const trailing = buffer.endsWith('\r') ? buffer.slice(0, -1) : buffer;
        buffer = '';
        if (trailing.length > 0) {
          processLine(trailing, out);
        }
      }
      dispatchIfReady(out);
      return out;
    },
  };
}

export interface LlmStreamDelta {
  text?: string;
  reasoning?: string;
  done?: boolean;
}

/**
 * Extracts incremental text / reasoning deltas from OpenAI, Anthropic, and Gemini SSE payloads.
 */
export function extractLlmStreamDelta(data: string, eventName?: string): LlmStreamDelta {
  const trimmed = data.trim();
  if (!trimmed) return {};
  if (trimmed === '[DONE]') return { done: true };
  if (!trimmed.startsWith('{')) return {};

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return {};
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
  const obj = parsed as Record<string, unknown>;

  let text = '';
  let reasoning = '';
  let done = false;

  // 1. OpenAI Chat Completions: choices[].delta.{content, reasoning_content}
  if (Array.isArray(obj.choices)) {
    for (const choice of obj.choices) {
      if (!choice || typeof choice !== 'object') continue;
      const c = choice as Record<string, unknown>;
      const delta = c.delta as Record<string, unknown> | undefined;
      if (delta && typeof delta === 'object') {
        if (typeof delta.content === 'string') text += delta.content;
        if (typeof delta.reasoning_content === 'string') reasoning += delta.reasoning_content;
        if (typeof delta.reasoning === 'string') reasoning += delta.reasoning;
      }
      if (typeof c.finish_reason === 'string' && c.finish_reason.length > 0) {
        done = true;
      }
    }
  }

  // 2. OpenAI Responses API: type === 'response.output_text.delta' | 'response.reasoning_summary_text.delta'
  const typeField = typeof obj.type === 'string' ? obj.type : (eventName ?? '');
  if (typeField === 'response.output_text.delta' && typeof obj.delta === 'string') {
    text += obj.delta;
  } else if (
    (typeField === 'response.reasoning_summary_text.delta' ||
      typeField === 'response.reasoning_text.delta') &&
    typeof obj.delta === 'string'
  ) {
    reasoning += obj.delta;
  } else if (typeField === 'response.completed') {
    done = true;
  }

  // 3. Anthropic Messages API: content_block_delta -> delta.{text, thinking}
  if (typeField === 'content_block_delta' && obj.delta && typeof obj.delta === 'object') {
    const delta = obj.delta as Record<string, unknown>;
    if (delta.type === 'text_delta' && typeof delta.text === 'string') {
      text += delta.text;
    } else if (delta.type === 'thinking_delta' && typeof delta.thinking === 'string') {
      reasoning += delta.thinking;
    } else if (typeof delta.text === 'string') {
      text += delta.text;
    }
  } else if (typeField === 'message_stop') {
    done = true;
  }

  // 4. Google Gemini SSE: candidates[].content.parts[].{text, thought}
  if (Array.isArray(obj.candidates)) {
    for (const cand of obj.candidates) {
      if (!cand || typeof cand !== 'object') continue;
      const c = cand as Record<string, unknown>;
      const content = c.content as Record<string, unknown> | undefined;
      if (content && Array.isArray(content.parts)) {
        for (const part of content.parts) {
          if (!part || typeof part !== 'object') continue;
          const p = part as Record<string, unknown>;
          if (typeof p.text === 'string') {
            if (p.thought === true) {
              reasoning += p.text;
            } else {
              text += p.text;
            }
          }
        }
      }
      if (typeof c.finishReason === 'string' && c.finishReason.length > 0) {
        done = true;
      }
    }
  }

  return {
    ...(text ? { text } : {}),
    ...(reasoning ? { reasoning } : {}),
    ...(done ? { done: true } : {}),
  };
}

/**
 * Builds a redacted Ask-AI diagnostic prompt summarizing an SSE streaming session.
 */
export function buildSseDiagnosticPrompt(
  state: SseSessionState,
  locale: 'zh' | 'en' = 'zh',
): string {
  const isZh = locale === 'zh';
  const lines: string[] = [];
  lines.push(
    isZh
      ? `请帮我分析这次 SSE 流式接口调试会话（所有敏感凭证已自动脱敏）：`
      : `Please help diagnose this SSE streaming session (sensitive credentials have been redacted):`,
  );
  lines.push('');
  lines.push(`- **Request**: \`${state.method} ${state.redactedUrl || state.url || '(empty)'}\``);
  lines.push(
    `- **Status**: \`${state.status}\`${state.httpStatus ? ` (HTTP ${state.httpStatus}${state.statusText ? ` ${state.statusText}` : ''})` : ''}`,
  );
  if (state.ttftMs !== undefined) {
    lines.push(`- **TTFT**: ${state.ttftMs} ms`);
  }
  if (state.durationMs !== undefined) {
    lines.push(`- **Duration**: ${state.durationMs} ms`);
  }
  lines.push(`- **Events**: ${state.eventCount} (${state.totalBytes} bytes)`);
  if (state.lastError) {
    lines.push(`- **Error**: ${state.lastError}`);
  }

  if (state.aggregatedText.trim()) {
    lines.push('');
    lines.push(
      isZh ? '### 聚合输出预览（前 2000 字符）' : '### Aggregated Text Preview (first 2000 chars)',
    );
    lines.push('```text');
    lines.push(state.aggregatedText.slice(0, 2000));
    lines.push('```');
  }

  const tailEvents = state.events.slice(-8);
  if (tailEvents.length > 0) {
    lines.push('');
    lines.push(
      isZh
        ? `### 最近 ${tailEvents.length} 条 SSE 事件`
        : `### Last ${tailEvents.length} SSE Events`,
    );
    lines.push('```text');
    for (const ev of tailEvents) {
      const snippet = ev.data.length > 300 ? `${ev.data.slice(0, 300)}…` : ev.data;
      lines.push(`[#${ev.seq} +${ev.elapsedMs}ms event=${ev.event}] ${snippet}`);
    }
    lines.push('```');
  }

  return lines.join('\n');
}
