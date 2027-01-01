/**
 * @file 将会话窗口和按键读取的运行资料组合为现有会话交互模型。
 * @implementation 只拼接当前窗口，按条目引用复用工具与消息，工具摘要和审批动作绑定同一授权代次。
 * @updated 2027-01-01T13:26:00+08:00
 */
import type { Snapshot } from '@/api/types';
import type { TranscriptEntry, TranscriptText } from '@shared/sessions/performance/projection';
import type { TranscriptScope } from '@shared/sessions/performance/identity';
import type { Message, ToolCall, Permission, Run } from '@shared/types';
import type { TranscriptNotice, TranscriptPart } from '@shared/sessions/ordered-transcript';
import type { TranscriptWindow } from './transcript-window';
import { bindTranscriptPermission, bindTranscriptTool } from './transcript-receipt';

import { bindMessageBodies } from './transcript-body-context';
type Entry<K extends TranscriptEntry['kind']> = Extract<TranscriptEntry, { kind: K }>;
const toolCache = new WeakMap<TranscriptEntry, ToolCall>();
const permissionCache = new WeakMap<TranscriptEntry, Permission>();
const messages = new WeakMap<TranscriptEntry, { value: Message; parts: TranscriptEntry[] }>();
function tool(entry: Entry<'tool'>, scope: TranscriptScope) {
  let row = toolCache.get(entry);
  if (!row) {
    row = {
      id: entry.toolCallId,
      sessionId: scope.sessionId,
      runId: entry.runId,
      name: entry.name,
      inputSummary: entry.label ?? '',
      output: '',
      status: entry.status,
      permissionId: entry.permissionId,
      subagentId: entry.subagentId,
      startedAt: entry.startedAt,
      endedAt: entry.endedAt,
      transcriptOrder: entry.transcriptOrder,
    };
    toolCache.set(entry, row);
  }
  return bindTranscriptTool(row, scope, entry);
}
function permission(entry: Entry<'permission'>, scope: TranscriptScope) {
  let row = permissionCache.get(entry);
  if (!row) {
    row = {
      id: entry.permissionId,
      sessionId: scope.sessionId,
      runId: entry.runId,
      toolCallId: entry.toolCallId,
      kind: entry.permissionKind,
      version: entry.decisionVersion,
      status: entry.status,
      createdAt: entry.createdAt,
      expiresAt: entry.expiresAt,
      path: null,
      command: null,
      before: null,
      after: null,
      diff: '',
      reason: '',
      baseFingerprint: null,
    };
    permissionCache.set(entry, row);
  }
  return bindTranscriptPermission(row, scope, entry);
}
function notice(entry: Entry<'notice'>): TranscriptNotice | undefined {
  const position = { at: entry.at, order: entry.transcriptOrder ?? entry.position };
  if (entry.notice === 'api_retry')
    return {
      ...position,
      kind: entry.notice,
      attempt: entry.attempt ?? 0,
      maxRetries: entry.maxRetries ?? 0,
    };
  if (entry.notice === 'api_error')
    return { ...position, kind: entry.notice, code: entry.code ?? '' };
  if (!entry.toolCallId || !entry.toolName) return;
  return {
    ...position,
    kind: entry.notice,
    toolCallId: entry.toolCallId,
    toolName: entry.toolName,
  };
}
export type TranscriptMetadata = Snapshot & {
  scope: TranscriptScope;
  companions: TranscriptEntry[];
  controls: TranscriptEntry[];
};
export function adaptTranscript(
  window: TranscriptWindow,
  metadata: TranscriptMetadata,
  texts: ReadonlyMap<string, string>,
): Snapshot {
  const { scope, entries } = window;
  const visible = new Map(entries.map((e) => [e.id, e]));
  for (const e of metadata.controls)
    if (!visible.has(e.id) && e.revision <= window.watermark) visible.set(e.id, e);
  const result: Snapshot = {
    ...metadata,
    messages: [],
    tools: [],
    permissions: [],
    inheritedMessages: [],
    runs: [],
  };
  const anchors = new Map(metadata.messages.map((m) => [m.id, m.forkAnchor]));
  const parts = new Map<string, Entry<'text-part' | 'thinking'>[]>();
  const notices = new Map<string, TranscriptNotice[]>();
  const runs = new Map<string, Entry<'run'>>();
  function text(t: TranscriptText) {
    return t.format === 'inline' ? t.text : (texts.get(t.contentId) ?? t.preview);
  }
  for (const e of visible.values()) {
    switch (e.kind) {
      case 'text-part':
      case 'thinking': {
        const group = parts.get(e.messageId) ?? [];
        group.push(e);
        parts.set(e.messageId, group);
        break;
      }
      case 'tool':
        result.tools.push(tool(e, scope));
        break;
      case 'permission':
        result.permissions.push(permission(e, scope));
        break;
      case 'notice': {
        const item = notice(e);
        if (item) {
          const group = notices.get(e.runId) ?? [];
          group.push(item);
          notices.set(e.runId, group);
        }
        break;
      }
      case 'run':
        runs.set(e.runId, e);
        break;
    }
  }
  for (const run of metadata.runs) {
    const e = runs.get(run.id);
    const changes: Partial<Run> = {};
    if (e && e.status !== run.status)
      Object.assign(changes, { status: e.status, endedAt: e.endedAt, startedAt: e.startedAt });
    const rows = notices.get(run.id);
    if (rows && run.transcript) changes.transcript = { version: 1, notices: rows };
    result.runs.push(Object.keys(changes).length ? { ...run, ...changes } : run);
  }
  for (const entry of entries) {
    if (entry.kind !== 'message') continue;
    const { messageId: id, runId, createdAt, role, transcriptOrder } = entry;
    const body = text(entry.text);
    const refs = entry.text.format === 'reference' ? [entry.text.contentId] : [];
    if (runId === null) {
      const inherited = { id, createdAt, role, text: body };
      bindMessageBodies(inherited, refs);
      result.inheritedMessages?.push(inherited);
      continue;
    }
    const fragments = parts.get(id) ?? [];
    const old = messages.get(entry);
    if (
      old &&
      old.value.text === body &&
      old.value.forkAnchor === anchors.get(id) &&
      old.parts.length === fragments.length &&
      fragments.every((f, i) => old.parts[i] === f && f.kind !== 'thinking')
    ) {
      result.messages.push(old.value);
      continue;
    }
    const transcriptParts: TranscriptPart[] = [];
    for (const p of fragments) {
      const base = { id: p.id, order: p.transcriptOrder ?? p.position, at: p.at };
      if (p.kind === 'thinking') {
        const part = {
          ...base,
          kind: 'thinking' as const,
          thinking: text(p.text),
          start: 0,
          end: 0,
        };
        if (p.text.format === 'reference') bindMessageBodies(part, [p.text.contentId]);
        transcriptParts.push(part);
      } else if (p.start < body.length)
        transcriptParts.push({ ...base, start: p.start, end: Math.min(body.length, p.end) });
    }
    if (
      role === 'assistant' &&
      body &&
      !transcriptParts.some((p) => p.kind !== 'thinking') &&
      refs.length
    ) {
      transcriptParts.push({
        id: 'preview:' + id,
        order:
          fragments.find((p) => p.kind === 'text-part')?.transcriptOrder ??
          transcriptOrder ??
          entry.position,
        at: createdAt,
        start: 0,
        end: body.length,
      });
    }
    const value: Message = {
      id,
      runId,
      sessionId: scope.sessionId,
      role,
      text: body,
      createdAt,
      transcriptOrder,
      transcriptParts,
      forkAnchor: anchors.get(id),
    };
    bindMessageBodies(value, refs);
    messages.set(entry, { value, parts: fragments });
    result.messages.push(value);
  }
  return result;
}
