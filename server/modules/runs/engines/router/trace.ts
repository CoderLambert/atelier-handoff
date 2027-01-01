/**
 * @file 把原生会话文本、操作与用量写入现有消息和工具轨迹。
 * @implementation 拆分缓存用量，脱敏原生摘要与结果，共享转录顺位并按同一原生消息合并增量。工具主键由本地创建，调度回执保留分页、拒绝与未知状态。
 * @updated 2027-01-01T21:00:37+08:00
 */
import { nativeChildren } from './native-children.js';
import { randomUUID } from 'node:crypto';
import type { EngineEvent } from '#shared/sessions/interop/index.js';
import type { TranscriptPart } from '#shared/sessions/ordered-transcript.js';
import { now, type Run, type ToolCall } from '#shared/types.js';
import type { AgentRunContext } from '#server/modules/runs/runner/types.js';
import { safeText } from '#server/modules/runs/capabilities/dispatch/output.js';
import type { EngineContext } from './types.js';
import { stale } from './selection.js';

// Shell, diff and MCP text can contain quoted credentials or multiple cookies.
// Drop the remainder of a sensitive line even for partially received values.
function nativeText(value: string) {
  return safeText(value).replace(
    /(\b(?:set-cookie|cookie|(?:refresh|session|access|id|auth)?[_-]?token|api[_-]?key|client[_-]?secret|password|passwd|authorization)["']?\s*[:=]|--(?:password|passwd|(?:access-|refresh-|session-)?token|api-key|client-secret)\s+)[^\r\n]*/giu,
    '$1[redacted]',
  );
}

export function createTrace(ctx: AgentRunContext, run: Run, promptMessageId?: string) {
  const { store } = ctx;
  const { id: runId, sessionId } = run;
  let order = 0;
  const event = (type: string, payload: Record<string, unknown>) =>
    store.event(runId, sessionId, type, payload);
  const children = nativeChildren(store, run, nativeText);
  const tools = new Set<string>();
  const operations = new Map<string, string>();
  const createAssistant = () =>
    store.put('messages', {
      id: randomUUID(),
      role: 'assistant',
      runId,
      sessionId,
      text: '',
      createdAt: now(),
    }).id;
  let assistant: string | undefined;
  let parts: TranscriptPart[] = [];
  let text = '';
  let lastItem: string | undefined;
  let dirty = false;
  function flush() {
    if (!dirty || !assistant) return;
    dirty = false;
    store.update('messages', assistant, { text, transcriptParts: parts });
    event('message.delta', { messageId: assistant });
  }
  function delta(itemId: string, chunk: string) {
    if (!chunk) return;
    assistant ??= createAssistant();
    const last = parts.at(-1);
    if (last && lastItem === itemId && last.order === order) {
      text += chunk;
      last.end = text.length;
    } else {
      if (text) text += '\n\n';
      const start = text.length;
      text += chunk;
      parts.push({
        id: randomUUID(),
        order: ++order,
        at: now(),
        kind: 'text',
        start,
        end: text.length,
      });
      lastItem = itemId;
    }
    dirty = true;
  }

  function getTool(id: string) {
    if (!tools.has(id)) stale();
    const value = store.get('tools', id);
    if (value.runId !== runId || value.sessionId !== sessionId) stale();
    return value;
  }
  const recorder: EngineContext['host']['recorder'] = {
    pagedOutputIds: new Set(),
    createTool(id, name, args, subagentId) {
      if (tools.has(id)) return getTool(id);
      flush();
      const item = store.put('tools', {
        id,
        runId,
        sessionId,
        subagentId,
        name,
        inputSummary: safeText(args).slice(0, 4000),
        output: '',
        status: 'running',
        startedAt: now(),
        endedAt: null,
        transcriptOrder: ++order,
      });
      tools.add(id);
      event('tool.started', { toolCallId: id });
      return item;
    },
    finishTool(id, ok, output) {
      const prior = getTool(id);
      if (prior.endedAt) return prior;
      const status: ToolCall['status'] =
        ok === true
          ? 'succeeded'
          : ok === 'denied'
            ? 'denied'
            : ok === 'stopped' || ok === 'unknown'
              ? 'canceled'
              : 'failed';
      if (output.length > 32000) ctx.files.saveOutput(id, output);
      const saved = store.update('tools', id, {
        status,
        output: output.slice(0, 32000),
        outputLength: output.length,
        outputTruncated: output.length > 32000,
        endedAt: now(),
      });
      event('tool.finished', {
        toolCallId: id,
        status,
        ...(ok === 'unknown' || ok === 'timed_out' ? { outcome: ok } : {}),
      });
      return saved;
    },
  };
  function accept(payload: EngineEvent['payload'], codex: boolean) {
    switch (payload.type) {
      case 'subagent.state':
        if (codex) children.accept(payload);
        break;
      case 'message.delta':
        delta(payload.itemId, payload.text);
        break;
      case 'operation.started': {
        if (operations.has(payload.itemId)) break;
        const id = randomUUID();
        operations.set(payload.itemId, id);
        let summary = codex ? nativeText(payload.summary ?? '') : '';
        // Keep the native marker parseable even when JSON escaping expands the preview.
        while (summary.length && JSON.stringify({ native: 'codex', summary }).length > 4000)
          summary = summary.slice(0, Math.floor(summary.length * 0.8)) + '…';
        recorder.createTool(
          id,
          ctx.cleanError(payload.name, 512),
          codex && payload.summary !== undefined ? { native: 'codex', summary } : {},
        );
        break;
      }
      case 'operation.finished': {
        const id = operations.get(payload.itemId);
        if (!id) break;
        const status = payload.status;
        recorder.finishTool(
          id,
          status === 'denied'
            ? 'denied'
            : status === 'canceled'
              ? 'stopped'
              : status === 'succeeded',
          codex && payload.output !== undefined ? nativeText(payload.output) : status,
        );
        break;
      }
      case 'usage': {
        const { inputTokens, outputTokens, costUsd } = payload;
        store.update('runs', runId, {
          usage: {
            model: run.config.model,
            inputTokens,
            outputTokens,
            cacheReadTokens: payload.cacheReadTokens ?? null,
            cacheCreationTokens: payload.cacheCreationTokens ?? null,
            costEstimateUsd: costUsd,
            sdkEstimateUsd: null,
            pricingBasis: 'unknown',
            complete: inputTokens !== null && outputTokens !== null,
          },
        });
        event('usage.updated', {});
        break;
      }
      case 'warning':
        event('sdk.notice', { type: 'engine_warning', message: ctx.cleanError(payload.message) });
        break;
    }
  }
  return {
    children,
    recorder,
    getTool,
    event,
    flush,
    accept,
    initialize() {
      store.update('runs', runId, { transcript: { version: 1, notices: [] } });
      if (promptMessageId) {
        const prompt = store.get('messages', promptMessageId);
        if (prompt.sessionId !== sessionId || prompt.runId !== runId || prompt.role !== 'user')
          stale();
        store.update('messages', promptMessageId, { transcriptOrder: ++order });
      }
    },
    insert(id: string, input: string) {
      flush();
      store.put('messages', {
        id,
        sessionId,
        runId,
        role: 'user',
        text: input,
        createdAt: now(),
        transcriptOrder: ++order,
      });
      assistant = undefined;
      parts = [];
      lastItem = undefined;
      text = '';
      event('message.delta', { messageId: id });
    },
    operation(itemId: string) {
      return operations.get(itemId);
    },
  };
}
