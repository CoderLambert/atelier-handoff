/**
 * @file 将 Codex 当前轮的工具通知投影为只读操作摘要和结果。
 * @implementation 仅投影子任务活动类别。以原生 item 为单位去重，优先最终回执。命令增量有单项及总预算，文件仅使用协议内的变更，不读取工作区。
 * @updated 2027-01-01T20:38:00+08:00
 */
import { stripVTControlCharacters } from 'node:util';
import { z } from 'zod';
import { textDiff } from '#server/infra/attachments/files.js';
import { redactSecrets } from '#server/infra/tools/secret-redaction.js';
import type { EngineEvent } from '#shared/sessions/interop/index.js';
import { nativeId } from './types.js';

const outputLimit = 128000;
const change = z.object({
  path: z.string(),
  kind: z.object({ type: z.string().optional(), move_path: z.string().nullish() }).optional(),
  diff: z.string().optional(),
});
const changes = z.array(change);
const itemSchema = z.object({
  type: nativeId,
  id: nativeId,
  status: z.string().optional(),
  changes: changes.optional(),
  error: z.object({ message: z.string() }).nullish(),
  command: z.unknown().optional(),
  aggregatedOutput: z.unknown().optional(),
  exitCode: z.unknown().optional(),
  server: z.unknown().optional(),
  tool: z.unknown().optional(),
  kind: z.unknown().optional(),
  result: z.unknown().optional(),
  query: z.unknown().optional(),
  path: z.unknown().optional(),
});
type Item = z.infer<typeof itemSchema>;
const notification = z.object({ item: itemSchema });
const delta = z.object({ itemId: nativeId, delta: z.string() });
const patch = z.object({ itemId: nativeId, changes });
const textContent = z.object({ type: z.literal('text'), text: z.string() });
const mcpResult = z.object({ content: z.array(z.unknown()).max(256) });

function clean(value: string, max: number) {
  const safe = redactSecrets(stripVTControlCharacters(value), 'checkpoint');
  return safe.length <= max ? safe : safe.slice(0, max - 2) + '\n…';
}
function paths(entries: z.infer<typeof changes>) {
  return entries
    .map((entry) => [entry.path, entry.kind?.move_path].filter(Boolean).join(' → '))
    .join('\n');
}
function describe(item: Item) {
  switch (item.type) {
    case 'commandExecution':
      return item.command;
    case 'fileChange':
      return paths(item.changes ?? []);
    case 'mcpToolCall':
      return [item.server, item.tool].filter((v) => typeof v === 'string').join(' · ');
    case 'subAgentActivity':
      return (
        z.enum(['started', 'completed', 'interacted', 'interrupted', 'closed']).safeParse(item.kind)
          .data ?? 'activity'
      );
    case 'dynamicToolCall':
    case 'collabAgentToolCall':
      return item.tool;
    case 'webSearch':
      return item.query;
    case 'imageView':
      return item.path;
    default:
      return;
  }
}
function renderDiff(entries: z.infer<typeof changes>) {
  let output = '';
  for (const [index, { path, kind, diff }] of entries.entries()) {
    if (diff === undefined) continue;
    const source = path.replace(/[\r\n]/gu, ' ');
    const target = kind?.move_path?.replace(/[\r\n]/gu, ' ') ?? source;
    if (kind?.type === 'add') output += textDiff(source, null, diff).replace(/^=+\n/u, '');
    else if (kind?.type === 'delete') output += textDiff(source, diff, null).replace(/^=+\n/u, '');
    else
      output += (diff.startsWith('--- ') ? '' : '--- ' + source + '\n+++ ' + target + '\n') + diff;
    if (output.length >= outputLimit) {
      if (index + 1 < entries.length || output.length > outputLimit)
        return clean(output, outputLimit - 2) + '\n…';
      break;
    }
    if (!output.endsWith('\n')) output += '\n';
  }
  return clean(output, outputLimit);
}
function mcpText(result: unknown) {
  const parsed = mcpResult.safeParse(result);
  if (!parsed.success) return '';
  return parsed.data.content
    .flatMap((value) => {
      const part = textContent.safeParse(value);
      return part.success ? [part.data.text] : [];
    })
    .join('\n');
}
function identity(entries: z.infer<typeof changes>) {
  const key = JSON.stringify(entries.map((entry) => [entry.path, entry.kind?.move_path ?? null]));
  if (key.length > 32768) throw new Error('file_paths_limit');
  return key;
}
type Pending = { paths?: string; type: string; delta: string; diff: string; truncated: boolean };
function output(item: Item, state: Pending) {
  const fallback = state.truncated ? state.delta + '\n…' : state.delta;
  if (item.type === 'commandExecution') {
    const code = z.int().safeParse(item.exitCode);
    const suffix = code.success ? 'exit code ' + code.data : '';
    const text = clean(
      typeof item.aggregatedOutput === 'string' ? item.aggregatedOutput : fallback,
      outputLimit - suffix.length - 1,
    );
    return [text, suffix].filter(Boolean).join('\n');
  }
  if (item.type === 'fileChange')
    return renderDiff(item.changes ?? []) || state.diff || clean(fallback, outputLimit);
  if (item.type === 'mcpToolCall')
    return clean(item.error?.message ?? mcpText(item.result), outputLimit);
  return '';
}
function status(item: Item) {
  if (
    item.status === 'declined' ||
    (item.type === 'mcpToolCall' && item.error?.message === 'user rejected MCP tool call')
  )
    return 'denied';
  if (item.status === 'cancelled' || item.status === 'canceled') return 'canceled';
  if (item.type === 'commandExecution' && typeof item.exitCode === 'number' && item.exitCode !== 0)
    return 'failed';
  if (
    item.status === undefined &&
    ['commandExecution', 'fileChange', 'mcpToolCall'].includes(item.type)
  )
    return 'failed';
  return item.status === 'completed' || item.status === undefined ? 'succeeded' : 'failed';
}

export function createOperations(
  emit: (payload: EngineEvent['payload']) => void,
  files: Map<string, string>,
) {
  const active = new Map<string, Pending>();
  const seen = new Set<string>();
  let remaining = 4 * outputLimit;
  function remember(state: Pending, entries: z.infer<typeof changes>) {
    remaining += state.diff.length;
    const rendered = remaining > 2 ? renderDiff(entries) : '…';
    state.diff =
      rendered.length <= remaining
        ? rendered
        : remaining > 2
          ? rendered.slice(0, remaining - 2) + '\n…'
          : '…';
    remaining -= state.diff.length;
  }
  return (method: string, params: unknown) => {
    if (
      method === 'item/commandExecution/outputDelta' ||
      method === 'item/fileChange/outputDelta'
    ) {
      const chunk = delta.parse(params);
      const state = active.get(chunk.itemId);
      if (!state || state.truncated || method !== 'item/' + state.type + '/outputDelta') return;
      const take = Math.min(
        Math.max(remaining, 0),
        outputLimit - state.delta.length,
        chunk.delta.length,
      );
      state.delta += chunk.delta.slice(0, take);
      remaining -= take;
      state.truncated = take < chunk.delta.length;
      return;
    }
    if (method === 'item/fileChange/patchUpdated') {
      const updated = patch.parse(params);
      const state = active.get(updated.itemId);
      if (state?.type === 'fileChange') {
        if (state.paths !== identity(updated.changes)) throw new Error('file_paths_changed');
        remember(state, updated.changes);
      }
      return;
    }
    const { item } = notification.parse(params);
    if (['userMessage', 'agentMessage', 'reasoning', 'plan'].includes(item.type)) return;
    const itemId = item.id;
    if (method === 'item/started') {
      if (seen.has(itemId)) return;
      if (seen.size >= 4096) throw new Error('operation_limit');
      seen.add(itemId);
      const state: Pending = { type: item.type, delta: '', diff: '', truncated: false };
      if (item.type === 'fileChange') state.paths = identity(item.changes ?? []);
      active.set(itemId, state);
      const label = describe(item);
      if (item.type === 'fileChange' && item.changes?.length) {
        // Approval data must use original paths, never a clipped display string.
        const original = paths(item.changes);
        if (files.size < 128 && original.length <= 4096) files.set(itemId, original);
        remember(state, item.changes);
      }
      const summary = typeof label === 'string' ? clean(label, 3800) : '';
      emit({
        type: 'operation.started',
        itemId,
        name: item.type,
        ...((summary || item.type === 'commandExecution' || item.type === 'fileChange') && {
          summary,
        }),
      });
      return item;
    }
    const state = active.get(itemId);
    if (!state || state.type !== item.type) return;
    if (
      item.type === 'fileChange' &&
      item.changes &&
      item.changes.length &&
      state.paths !== identity(item.changes)
    )
      throw new Error('file_paths_changed');
    active.delete(itemId);
    if (item.type === 'fileChange') files.delete(itemId);
    remaining += state.delta.length + state.diff.length;
    const result = output(item, state);
    emit({
      type: 'operation.finished',
      itemId,
      status: status(item),
      ...(result && { output: result }),
    });
    return item;
  };
}
