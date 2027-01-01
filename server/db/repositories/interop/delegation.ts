/**
 * @file 按父运行、项目和双方会话代次管理持久委派。
 * @implementation 用事务保护任务所有者和代次，按来源回看显式信封，恢复时区分未认领和可能已执行的委派。
 * @updated 2027-01-01T09:54:45+08:00
 */
import { z } from 'zod';
import { and, asc, desc, gt, eq, inArray } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { now } from '#shared/errors.js';
import { resolveRunScope } from '#shared/run/scope.js';
import { delegationEnvelopeSchema } from '#shared/sessions/interop/index.js';
import { decodeRecord, records } from '#server/db/mappers/session-records.js';
import { decodeMessage, validated } from '#server/db/mappers/interop/records.js';
import { runs } from '#server/db/schema/session-snapshot.js';
import { tasks, messages } from '#server/db/schema/interop/tables.js';
import {
  outcomeSchema,
  ownerSchema,
  taskSchema,
  filterSchema,
  type TaskFilter,
  type Owner,
} from '#server/modules/sessions/interop/types.js';
import type { bindingRepository } from './binding.js';
import { messageRepository } from './messages.js';

function owned(owner: Owner) {
  return and(
    eq(tasks.taskId, owner.taskId),
    eq(tasks.projectId, owner.projectId),
    eq(tasks.parentRunId, owner.parentRunId),
    eq(tasks.sourceSessionId, owner.sourceSessionId),
    eq(tasks.targetSessionId, owner.targetSessionId),
    eq(tasks.sourceGeneration, owner.sourceGeneration),
    eq(tasks.targetGeneration, owner.targetGeneration),
  );
}

export function delegationRepository(
  db: BetterSQLite3Database,
  currentBinding: ReturnType<typeof bindingRepository>['currentBinding'],
) {
  const write = <T>(work: () => T) => db.transaction(work, { behavior: 'immediate' });
  function delegation(key: Owner) {
    const row = db
      .select()
      .from(tasks)
      .where(owned(validated(ownerSchema, key)))
      .get();
    return row && validated(taskSchema, row);
  }

  // Recovery and cancellation need to rediscover the exact owners without scanning the inbox.
  function listDelegations(raw: TaskFilter, after = '', limit = 50) {
    const filter = validated(filterSchema, raw);
    const scope =
      'parentRunId' in filter
        ? and(
            eq(tasks.parentRunId, filter.parentRunId),
            eq(tasks.sourceSessionId, filter.sourceSessionId),
          )
        : eq(tasks.targetSessionId, filter.targetSessionId);
    return db
      .select()
      .from(tasks)
      .where(
        and(
          scope,
          eq(tasks.projectId, filter.projectId),
          eq(tasks.status, filter.status),
          gt(tasks.taskId, z.string().max(512).parse(after)),
        ),
      )
      .orderBy(asc(tasks.taskId))
      .limit(z.int().min(1).max(100).parse(limit))
      .all()
      .map((row) => {
        const task = validated(taskSchema, row);
        return { owner: ownerSchema.strip().parse(task), status: task.status };
      });
  }

  function participants(key: Owner, requireActiveParent = true) {
    const source = currentBinding(key.sourceSessionId, key.sourceGeneration);
    const target = currentBinding(key.targetSessionId, key.targetGeneration);
    if (
      source?.scope.kind !== 'workspace' ||
      target?.scope.kind !== 'workspace' ||
      source.scope.projectId !== key.projectId ||
      target.scope.projectId !== key.projectId
    )
      return undefined;
    const row = db
      .select()
      .from(runs)
      .where(and(eq(runs.id, key.parentRunId), eq(runs.sessionId, key.sourceSessionId)))
      .get();
    if (!row) return undefined;
    const parent = decodeRecord(records.runs, row);
    const scope = resolveRunScope(parent);
    if (
      parent.projectId !== key.projectId ||
      parent.sessionId !== key.sourceSessionId ||
      scope.kind !== 'workspace' ||
      scope.projectId !== key.projectId ||
      (scope.worktreeId ?? null) !== (source.scope.worktreeId ?? null) ||
      (requireActiveParent &&
        parent.status !== 'running' &&
        parent.status !== 'awaiting_permission')
    )
      return undefined;
    return { source: source.engine, target: target.engine };
  }
  const mailbox = messageRepository(db, delegation, participants);

  function createDelegation(key: Owner, raw: unknown) {
    const owner = validated(ownerSchema, key);
    const envelope = validated(delegationEnvelopeSchema, raw);
    return write(() => {
      const engines = participants(owner);
      if (
        !engines ||
        envelope.replyTo !== undefined ||
        envelope.projectId !== owner.projectId ||
        envelope.taskId !== owner.taskId ||
        envelope.from.sessionId !== owner.sourceSessionId ||
        envelope.to.sessionId !== owner.targetSessionId ||
        envelope.from.engine !== engines.source ||
        envelope.to.engine !== engines.target ||
        !(Date.parse(envelope.deadline) > Date.now())
      )
        return 'rejected' as const;
      const task = delegation(owner);
      if (task)
        return mailbox.isFirst(task, envelope) ? ('duplicate' as const) : ('conflict' as const);
      if (mailbox.hasIdentity(envelope)) return 'conflict' as const;
      const created = db
        .insert(tasks)
        .values({ ...owner, status: 'queued', deadline: envelope.deadline, updatedAt: now() })
        .onConflictDoNothing()
        .run();
      if (created.changes !== 1) return 'conflict' as const;
      mailbox.insert(envelope);
      return 'created' as const;
    });
  }

  function claimDelegation(key: Owner) {
    return write(() => {
      const task = delegation(key);
      if (task?.status !== 'queued' || !(Date.parse(task.deadline) > Date.now())) return undefined;
      const engines = participants(task);
      if (!engines) return undefined;
      const result = db
        .update(tasks)
        .set({ status: 'accepted', updatedAt: now() })
        .where(and(owned(task), eq(tasks.status, 'queued')))
        .run();
      if (result.changes !== 1) return undefined;
      return mailbox.claimFirst(task, engines);
    });
  }
  function startDelegation(key: Owner) {
    return write(() => {
      const task = delegation(key);
      if (
        task?.status !== 'accepted' ||
        !(Date.parse(task.deadline) > Date.now()) ||
        !participants(task)
      )
        return false;
      return (
        db
          .update(tasks)
          .set({ status: 'running', updatedAt: now() })
          .where(and(owned(task), eq(tasks.status, 'accepted')))
          .run().changes === 1
      );
    });
  }

  function finishDelegation(key: Owner, raw: unknown) {
    const outcome = validated(outcomeSchema, raw);
    const resultRef = outcome.status === 'completed' ? (outcome.resultRef ?? null) : null;
    const cancelReason = outcome.status === 'cancelled' ? outcome.cancelReason : null;
    return write(() => {
      const task = delegation(key);
      if (!task) return false;
      if (task.status === outcome.status)
        return task.resultRef === resultRef && task.cancelReason === cancelReason;
      if (task.status !== 'queued' && task.status !== 'accepted' && task.status !== 'running')
        return false;
      if (
        outcome.status === 'completed' &&
        (task.status !== 'running' || !(Date.parse(task.deadline) > Date.now()))
      )
        return false;
      if (outcome.status === 'uncertain' && task.status === 'queued') return false;
      if (!participants(task, outcome.status === 'completed')) return false;
      return (
        db
          .update(tasks)
          .set({ status: outcome.status, resultRef, cancelReason, updatedAt: now() })
          .where(and(owned(task), eq(tasks.status, task.status)))
          .run().changes === 1
      );
    });
  }

  // A user can revisit explicit exchanges after a later run advances the binding.
  // Model-side reads continue to require the exact original run and generation.
  function sourceHistory(projectId: string, sessionId: string) {
    const rows = db
      .select()
      .from(tasks)
      .where(and(eq(tasks.projectId, projectId), eq(tasks.sourceSessionId, sessionId)))
      .orderBy(desc(tasks.updatedAt), desc(tasks.taskId))
      .limit(12)
      .all()
      .map((row) => validated(taskSchema, row));
    if (!rows.length) return [];
    const byId = new Map(rows.map((task) => [task.taskId, task]));
    const inbox = new Map<string, ReturnType<typeof decodeMessage>['envelope'][]>();
    for (const row of db
      .select()
      .from(messages)
      .where(
        inArray(
          messages.taskId,
          rows.map((task) => task.taskId),
        ),
      )
      .orderBy(asc(messages.taskId), asc(messages.seq))
      .limit(12 * 64)
      .all()) {
      const task = byId.get(row.taskId);
      if (!task) continue;
      const list = inbox.get(task.taskId) ?? [];
      list.push(decodeMessage(row, task).envelope);
      inbox.set(task.taskId, list);
    }
    return rows.map((task) => ({ task, envelopes: inbox.get(task.taskId) ?? [] }));
  }

  function recoverInterrupted() {
    // The in-memory scheduler is gone. Only an unclaimed job is safe to cancel.
    const updatedAt = now();
    const cancelled = db
      .update(tasks)
      .set({ status: 'cancelled', cancelReason: 'interrupted', updatedAt })
      .where(eq(tasks.status, 'queued'))
      .run().changes;
    // A claim may already have triggered a write or a paid request, even without a start receipt.
    const uncertain = db
      .update(tasks)
      .set({ status: 'uncertain', updatedAt })
      .where(inArray(tasks.status, ['accepted', 'running']))
      .run().changes;
    return cancelled + uncertain;
  }
  return {
    createDelegation,
    listDelegations,
    sourceHistory,
    delegation,
    claimDelegation,
    startDelegation,
    finishDelegation,
    recoverInterrupted,
    inbox: mailbox.inbox,
    sendMessage: mailbox.sendMessage,
    claimMessage: mailbox.claimMessage,
  };
}
