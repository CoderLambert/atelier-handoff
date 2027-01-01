/**
 * @file 为历史投影生成独立命名空间中的稳定条目标识。
 * @implementation 使用长度前缀区分源标识和复合键，超长键使用确定性摘要。
 * @updated 2027-01-01T12:00:00+08:00
 */
import { createHash } from 'node:crypto';
import type { Step } from '#shared/run/types.js';

export function transcriptEntryId(kind: string, ...keys: string[]): string {
  const key = keys.map((value) => `${value.length}:${value}`).join('');
  const id = `${kind}:${key}`;
  if (id.length <= 1024) return id;
  return `${kind}:hash:${createHash('sha256').update(key, 'utf16le').digest('base64url')}`;
}

function legacyTranscriptTaskId(content: string, occurrence: number): string {
  const digest = createHash('sha256').update(content, 'utf16le').digest('base64url');
  return `legacy:${digest}:${occurrence}`;
}

export function transcriptRunTasks(steps: readonly Step[]) {
  const explicit = new Set(steps.map((step) => step.id?.trim()).filter(Boolean));
  const occurrences = new Map<string, number>();
  const legacyAliases = new Map<string, string>();
  const tasks = new Map<string, Step>();
  for (const [index, step] of steps.entries()) {
    let occurrence = occurrences.get(step.content) ?? 0;
    let id = step.id?.trim();
    if (!id) {
      id = legacyTranscriptTaskId(step.content, occurrence);
      while (explicit.has(id) || tasks.has(id)) {
        id = legacyTranscriptTaskId(step.content, ++occurrence);
      }
      legacyAliases.set(String(index + 1), id);
    }
    occurrences.set(step.content, occurrence + 1);
    tasks.set(id, step);
  }

  return Array.from(tasks, ([id, step]) => {
    const blockedBy = new Set<string>();
    for (const dependency of step.blockedBy ?? []) {
      const target = explicit.has(dependency)
        ? dependency
        : (legacyAliases.get(dependency) ?? dependency);
      if (target && target !== id) blockedBy.add(target);
    }
    return { id, step, blockedBy };
  });
}
