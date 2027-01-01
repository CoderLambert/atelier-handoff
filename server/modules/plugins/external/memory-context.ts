/**
 * @file 在宿主分配的上下文额度内选择项目记忆。
 * @implementation 对已授权插件的版本化条目做严格校验，整条选择，按实际项目指令及本轮标准偏好例外取舍；旧包整段接纳或省略。
 * @updated 2027-01-01T02:40:00+08:00
 */
import { projectPreferenceVeto } from '#shared/memory/preference-policy.js';
import { z } from 'zod';
import {
  matchReasonSchema,
  memoryRevisionSchema,
  omissionReasonSchema,
  type MemoryTrace,
} from '#shared/run/memory.js';

const contributionSchema = z.strictObject({
  version: z.literal(1),
  paused: z.boolean(),
  omitted: z.int().nonnegative(),
  entries: z
    .array(
      z.union([
        z.strictObject({
          revision: memoryRevisionSchema,
          reason: matchReasonSchema,
          line: z.string().min(1).max(1800),
          content: z.string().min(1).max(1800),
        }),
        z.strictObject({ revision: memoryRevisionSchema, reason: omissionReasonSchema }),
      ]),
    )
    .max(64),
});

export function emptyTrace(status: MemoryTrace['status']): MemoryTrace {
  return { status, entries: [], omitted: 0, sdkRead: false };
}

export function fitProjectMemory(
  raw: unknown,
  legacyText: string,
  limit: number,
  instructions: string,
  task = '',
) {
  const skip = (status: MemoryTrace['status']) => ({ body: '', trace: emptyTrace(status) });
  if (!raw || typeof raw !== 'object' || !('memory' in raw)) {
    if (legacyText.length > limit) return skip('legacyBudget');
    return { body: legacyText, trace: legacyText ? emptyTrace('legacy') : undefined };
  }
  const result = contributionSchema.safeParse(raw.memory);
  if (!result.success) return skip('unavailable');
  const { entries, paused, omitted } = result.data;
  if (!entries.length && !paused && !omitted) return { body: '', trace: undefined };
  const trace = emptyTrace(paused ? 'paused' : 'checked');
  trace.omitted = omitted;
  const activeRules = new Set(
    instructions.split(/\r?\n/u).map((line) => line.trim().replace(/^[-*+]\s+/u, '')),
  );
  const veto = projectPreferenceVeto(task, activeRules);
  const revisions = new Set<string>();
  const header = '[Project Memory]';
  let body = '';
  for (const entry of entries) {
    const { revision } = entry;
    if (revisions.has(revision)) return skip('unavailable');
    revisions.add(revision);
    let reason: MemoryTrace['entries'][number]['reason'] = entry.reason;
    if (paused) reason = 'paused';
    else if ('line' in entry) {
      const override = veto(entry.content);
      if (override) reason = override;
      else if (activeRules.has(entry.content.trim()) && entry.content.trim()) reason = 'covered';
      else if ((body || header).length + 1 + entry.line.length > Math.min(limit, 1800))
        reason = 'budget';
      else body = (body || header) + '\n' + entry.line;
    }
    trace.entries.push({ revision, reason });
  }
  return { body, trace };
}
