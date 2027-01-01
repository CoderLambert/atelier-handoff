/**
 * @file 管理跨会话消息去重、回信归属和收件箱游标。
 * @implementation 按来源和消息编号查重，回信必须指向同任务的反向消息，认领核对双方代次并原子写入认领时间。
 * @updated 2027-01-01T02:32:42+08:00
 */
import { and, asc, eq, gt, isNull } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { z } from 'zod';
import { now, AppError } from '#shared/errors.js';
import { delegationEnvelopeSchema } from '#shared/sessions/interop/index.js';
import { decodeMessage, encodeEnvelope, validated } from '#server/db/mappers/interop/records.js';
import { messages } from '#server/db/schema/interop/tables.js';
import type { Owner, Task, Envelope, Engines } from '#server/modules/sessions/interop/types.js';

function routed(task: Task, envelope: Envelope, engines: Engines) {
  const { from, to } = envelope;
  if (
    task.projectId !== envelope.projectId ||
    task.taskId !== envelope.taskId ||
    task.deadline !== envelope.deadline
  )
    return false;
  return (
    (from.sessionId === task.sourceSessionId &&
      from.engine === engines.source &&
      to.sessionId === task.targetSessionId &&
      to.engine === engines.target) ||
    (from.sessionId === task.targetSessionId &&
      from.engine === engines.target &&
      to.sessionId === task.sourceSessionId &&
      to.engine === engines.source &&
      envelope.replyTo !== undefined)
  );
}
function deliverable(task?: Task): task is Task {
  return (
    !!task &&
    (task.status === 'accepted' || task.status === 'running') &&
    Date.parse(task.deadline) > Date.now()
  );
}
function invalidClaim(): never {
  throw new AppError('INVALID_STORED_RECORD', '协作消息认领状态异常。', 500);
}

export function messageRepository(
  db: BetterSQLite3Database,
  delegation: (key: Owner) => Task | undefined,
  participants: (key: Owner, requireActiveParent?: boolean) => Engines | undefined,
) {
  function first(task: Task) {
    return db
      .select()
      .from(messages)
      .where(eq(messages.taskId, task.taskId))
      .orderBy(asc(messages.seq))
      .limit(1)
      .get();
  }
  function byIdentity(sessionId: string, messageId: string) {
    return db
      .select()
      .from(messages)
      .where(and(eq(messages.sourceSessionId, sessionId), eq(messages.messageId, messageId)))
      .get();
  }
  function insert(envelope: Envelope) {
    db.insert(messages)
      .values({
        sourceSessionId: envelope.from.sessionId,
        messageId: envelope.messageId,
        targetSessionId: envelope.to.sessionId,
        taskId: envelope.taskId,
        envelopeJson: encodeEnvelope(envelope),
        createdAt: now(),
      })
      .run();
  }
  function sendMessage(key: Owner, sender: string, raw: unknown) {
    const envelope = validated(delegationEnvelopeSchema, raw);
    return db.transaction(
      () => {
        const task = delegation(key);
        if (sender !== envelope.from.sessionId || !deliverable(task)) return 'rejected' as const;
        const engines = participants(task);
        if (!engines || !routed(task, envelope, engines)) return 'rejected' as const;
        if (envelope.replyTo !== undefined) {
          const previous = byIdentity(envelope.to.sessionId, envelope.replyTo);
          if (
            previous?.taskId !== task.taskId ||
            previous.targetSessionId !== envelope.from.sessionId ||
            !routed(task, decodeMessage(previous, task).envelope, engines)
          )
            return 'rejected' as const;
        }
        const existing = byIdentity(envelope.from.sessionId, envelope.messageId);
        if (existing)
          return existing.taskId === task.taskId &&
            existing.envelopeJson === encodeEnvelope(envelope)
            ? ('duplicate' as const)
            : ('conflict' as const);
        insert(envelope);
        return 'created' as const;
      },
      { behavior: 'immediate' },
    );
  }
  function inbox(key: Owner, recipient: string, after = 0, limit = 50) {
    const task = delegation(key);
    if (!task || (recipient !== task.sourceSessionId && recipient !== task.targetSessionId))
      return [];
    const engines = participants(task, false);
    if (!engines) return [];
    return db
      .select()
      .from(messages)
      .where(
        and(
          eq(messages.taskId, task.taskId),
          eq(messages.targetSessionId, recipient),
          gt(messages.seq, z.int().nonnegative().parse(after)),
        ),
      )
      .orderBy(asc(messages.seq))
      .limit(z.int().min(1).max(100).parse(limit))
      .all()
      .map((row) => {
        const message = decodeMessage(row, task);
        if (!routed(task, message.envelope, engines)) invalidClaim();
        return message;
      });
  }
  function claim(task: Task, engines: Engines, recipient: string, seq: number) {
    const row = db
      .update(messages)
      .set({ claimedAt: now() })
      .where(
        and(
          eq(messages.taskId, task.taskId),
          eq(messages.targetSessionId, recipient),
          eq(messages.seq, seq),
          isNull(messages.claimedAt),
        ),
      )
      .returning()
      .get();
    if (!row) return undefined;
    const { envelope } = decodeMessage(row, task);
    if (!routed(task, envelope, engines)) invalidClaim();
    return envelope;
  }
  function claimFirst(task: Task, engines: Engines) {
    const row = first(task);
    if (!row) invalidClaim();
    const envelope = claim(task, engines, task.targetSessionId, row.seq);
    if (!envelope || envelope.replyTo !== undefined) invalidClaim();
    return envelope;
  }
  function claimMessage(key: Owner, recipient: string, seq: number) {
    return db.transaction(
      () => {
        const task = delegation(key);
        if (
          !deliverable(task) ||
          (recipient !== task.targetSessionId && recipient !== task.sourceSessionId)
        )
          return undefined;
        const engines = participants(task);
        return engines && claim(task, engines, recipient, z.int().positive().parse(seq));
      },
      { behavior: 'immediate' },
    );
  }
  return {
    sendMessage,
    insert,
    inbox,
    claimFirst,
    claimMessage,
    isFirst: (task: Task, envelope: Envelope) =>
      first(task)?.envelopeJson === encodeEnvelope(envelope),
    hasIdentity: (envelope: Envelope) => !!byIdentity(envelope.from.sessionId, envelope.messageId),
  };
}
