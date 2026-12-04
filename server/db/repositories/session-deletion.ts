/**
 * @file 提供会话删除状态与清理重试记录的 Drizzle 仓储。
 * @implementation 追踪待删除会话、清理阶段与重试计数，支持崩溃后幂等恢复。
 * @updated 2026-12-04T09:15:00Z
 */
import { and, asc, eq, isNull } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import type {
  SessionDeletionMember,
  SessionDeletionOperation,
} from '#server/modules/sessions/deletion-types.js';
import {
  sessionDeletionMembers as members,
  sessionDeletions as operations,
} from '../schema/session-deletion.js';
import {
  artifacts,
  attachments,
  messages,
  permissions,
  runs,
  sessions,
  tools,
} from '../schema/session-snapshot.js';

export function sessionDeletionRepository(db: BetterSQLite3Database) {
  const ownedIds = (
    table: typeof tools | typeof attachments | typeof artifacts,
    sessionId: string,
  ) =>
    db
      .select({ id: table.id })
      .from(table)
      .where(eq(table.sessionId, sessionId))
      .all()
      .map(({ id }) => id);
  return {
    contains(sessionId: string): boolean {
      return Boolean(
        db
          .select({ sessionId: members.sessionId })
          .from(members)
          .where(eq(members.sessionId, sessionId))
          .get(),
      );
    },
    pendingSessionIds(): string[] {
      return db
        .select({ sessionId: members.sessionId })
        .from(members)
        .innerJoin(operations, eq(operations.id, members.operationId))
        .where(isNull(operations.completedAt))
        .all()
        .map(({ sessionId }) => sessionId);
    },
    find(id: string): SessionDeletionOperation | undefined {
      return db.select().from(operations).where(eq(operations.id, id)).get();
    },
    findForRoot(rootSessionId: string): SessionDeletionOperation | undefined {
      return db.select().from(operations).where(eq(operations.rootSessionId, rootSessionId)).get();
    },
    members(operationId: string): SessionDeletionMember[] {
      return db
        .select({ sessionId: members.sessionId, parentSessionId: members.parentSessionId })
        .from(members)
        .where(eq(members.operationId, operationId))
        .orderBy(asc(members.sessionId))
        .all();
    },
    create(operation: SessionDeletionOperation, targets: readonly SessionDeletionMember[]): void {
      db.insert(operations).values(operation).run();
      for (const member of targets)
        db.insert(members)
          .values({ ...member, operationId: operation.id })
          .run();
    },
    next(): SessionDeletionOperation | undefined {
      return db
        .select()
        .from(operations)
        .where(isNull(operations.completedAt))
        .orderBy(asc(operations.retryAt), asc(operations.id))
        .limit(1)
        .get();
    },
    defer(id: string, attempts: number, retryAt: string, lastError: string): void {
      db.update(operations)
        .set({ attempts, retryAt, lastError })
        .where(and(eq(operations.id, id), isNull(operations.completedAt)))
        .run();
    },
    complete(id: string, at: string): boolean {
      return (
        db
          .update(operations)
          .set({ completedAt: at, lastError: null })
          .where(and(eq(operations.id, id), isNull(operations.completedAt)))
          .run().changes === 1
      );
    },
    filesForSession(sessionId: string) {
      return {
        toolIds: ownedIds(tools, sessionId),
        artifactIds: ownedIds(artifacts, sessionId),
        attachmentIds: ownedIds(attachments, sessionId),
      };
    },
    purgeSession(sessionId: string): void {
      for (const table of [tools, permissions, artifacts, attachments, messages, runs])
        db.delete(table).where(eq(table.sessionId, sessionId)).run();
      db.delete(sessions).where(eq(sessions.id, sessionId)).run();
    },
    hasPending(): boolean {
      return Boolean(
        db
          .select({ id: operations.id })
          .from(operations)
          .where(isNull(operations.completedAt))
          .limit(1)
          .get(),
      );
    },
  };
}
