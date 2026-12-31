/**
 * @file 按项目记录受管 Skill 的实际使用。
 * @implementation 仅监听已提交的手动完成与成功调用事件，复核项目引用、会话、技能签名与版本，以事件游标和有限运行摘要去重。
 * @updated 2027-01-01T02:17:00+08:00
 */
import { z } from 'zod';
import type { Store } from '#server/store.js';
import { AppError } from '#shared/errors.js';
import { resolveRunScope } from '#shared/run/scope.js';
import type { RunEvent, UsedExtension } from '#shared/types.js';
import { digest, managedSkill } from '../evolution/catalog.js';

const invocation = z.strictObject({
  extensionId: z.string().min(1),
  name: z.string().min(1),
  version: z.int().positive(),
  source: z.literal('atelier').optional(),
});

function selected(event: RunEvent, extensions: UsedExtension[] | undefined) {
  if (event.type === 'skill.invoked') {
    const result = invocation.safeParse(event.payload);
    if (!result.success) return [];
    const { extensionId: id, name, version } = result.data;
    return [{ id, name, version }];
  }
  return (
    extensions?.filter(
      (ref) => ref.kind === 'skill' && (ref.source === undefined || ref.source === 'atelier'),
    ) ?? []
  );
}

function recordUsage(store: Store, event: RunEvent) {
  const at = Date.parse(event.at);
  if (!Number.isSafeInteger(event.id) || event.id <= 0 || !Number.isSafeInteger(at) || at < 0)
    return;
  const run = store.get('runs', event.runId);
  const scope = resolveRunScope(run);
  if (
    run.id !== event.runId ||
    run.sessionId !== event.sessionId ||
    run.memoryDisabled ||
    scope.kind !== 'workspace' ||
    scope.projectId !== run.projectId ||
    (event.type === 'run.finished' && run.status !== 'completed')
  )
    return;
  const refs = selected(event, run.extensions);
  if (!refs.length) return;
  const projectId = scope.projectId;
  store.transaction(() => {
    const session = store.get('sessions', event.sessionId);
    if (
      session.id !== event.sessionId ||
      session.projectId !== projectId ||
      session.status !== 'active' ||
      session.creatingFork ||
      session.memoryDisabled ||
      !store.projectSessionRefs.has(projectId, event.sessionId) ||
      !store.get('projects', projectId).available
    )
      return;
    const repo = store.repos.memorySkills;
    const ledger = repo.read(projectId);
    if (!ledger?.records.length) return;
    const key = digest([projectId, run.id]);
    let changed = false;
    for (const record of ledger.records) {
      const { usage } = record;
      if (
        record.archived ||
        at < record.updatedAt ||
        event.id <= (usage?.lastEvent ?? 0) ||
        usage?.recent.includes(key)
      )
        continue;
      if (
        !refs.some(
          (ref) =>
            ref.id === record.id && ref.version === record.version && ref.name === record.name,
        )
      )
        continue;
      try {
        if (!managedSkill(record, store.get('extensions', record.id))) continue;
      } catch (error) {
        if (error instanceof AppError && error.code === 'NOT_FOUND') continue;
        throw error;
      }
      record.usage = {
        count: (usage?.count ?? 0) + 1,
        lastUsedAt: Math.max(at, usage?.lastUsedAt ?? 0),
        lastEvent: event.id,
        recent: [key, ...(usage?.recent ?? [])].slice(0, 64),
      };
      changed = true;
    }
    if (changed) {
      ledger.revision++;
      // A stale compare-and-set is a missed observation. Never retry against a new approval.
      repo.write(projectId, ledger);
    }
  });
}

export function bindSkillUsage(store: Store): () => void {
  function onEvent(event: RunEvent) {
    if (
      event.type !== 'skill.invoked' &&
      (event.type !== 'run.finished' || event.payload?.status !== 'completed')
    )
      return;
    try {
      recordUsage(store, event);
    } catch {
      // The triggering run or tool event has already committed. Usage is best effort.
    }
  }
  store.events.on('event', onEvent);
  return () => {
    store.events.off('event', onEvent);
  };
}
