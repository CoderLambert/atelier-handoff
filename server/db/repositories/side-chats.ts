/**
 * @file 读取与持久化侧聊生命周期和冻结上下文。
 * @implementation 常规列表只读可见性，父会话列表联查子会话标题；冻结正文仅经运行时仓储取出。
 * @updated 2026-11-29T23:56:00+08:00
 */
import { and, desc, eq, getTableColumns, notExists } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import {
  sideChatSeedSchema,
  type SideChatInfo,
  type SideChatMode,
  type SideChatRecord,
} from '../../../shared/side-chat.js';
import { AppError } from '../../../shared/errors.js';
import { decodeRecord, records } from '../mappers/session-records.js';
import { sessions } from '../schema/session-snapshot.js';
import { sessionDeletionMembers } from '../schema/session-deletion.js';
import { sideChats } from '../schema/side-chats.js';

function decode(row: typeof sideChats.$inferSelect): SideChatRecord {
  const seed = sideChatSeedSchema.safeParse(row.seed);
  if (!seed.success) throw new AppError('DATABASE_RECORD_INVALID', '侧聊上下文记录损坏。', 500);
  return { ...row, seed: seed.data };
}

const { sessionId, parentSessionId, projectId, mode, createdAt, anchorMessageId, contextState } =
  getTableColumns(sideChats);
const childOf = (parentId: string) =>
  and(eq(parentSessionId, parentId), eq(sideChats.promoted, false));

export function sideChatRepository(db: BetterSQLite3Database) {
  const visibleChild = () =>
    notExists(
      db
        .select({ id: sessionDeletionMembers.sessionId })
        .from(sessionDeletionMembers)
        .where(eq(sessionDeletionMembers.sessionId, sessionId)),
    );
  return {
    get(id: string): SideChatRecord | undefined {
      const row = db.select().from(sideChats).where(eq(sessionId, id)).get();
      return row && decode(row);
    },
    isHidden(id: string): boolean {
      return (
        db
          .select({ sessionId })
          .from(sideChats)
          .where(and(eq(sessionId, id), eq(sideChats.promoted, false)))
          .get() !== undefined
      );
    },
    listChildSessionIds(parentId: string): string[] {
      return db
        .select({ sessionId })
        .from(sideChats)
        .where(and(childOf(parentId), visibleChild()))
        .all()
        .map((row) => row.sessionId);
    },
    countPromotedChildren(parentId: string): number {
      return db
        .select({ sessionId })
        .from(sideChats)
        .where(and(eq(parentSessionId, parentId), eq(sideChats.promoted, true), visibleChild()))
        .all().length;
    },
    listThreads(parentId: string, expectedProjectId: string): SideChatInfo[] {
      return db
        .select({
          sessionId,
          parentSessionId,
          projectId,
          mode,
          createdAt,
          anchorMessageId,
          contextState,
          sessionData: sessions.data,
        })
        .from(sideChats)
        .innerJoin(sessions, eq(sessions.id, sessionId))
        .where(and(childOf(parentId), eq(projectId, expectedProjectId), visibleChild()))
        .orderBy(desc(createdAt), desc(sessionId))
        .all()
        .flatMap(({ sessionData, ...thread }) => {
          const session = decodeRecord(records.sessions, {
            id: thread.sessionId,
            data: sessionData,
          });
          return session.projectId === expectedProjectId
            ? [{ ...thread, title: session.title }]
            : [];
        });
    },
    listHiddenSessionIds(): string[] {
      return db
        .select({ sessionId })
        .from(sideChats)
        .where(eq(sideChats.promoted, false))
        .all()
        .map((row) => row.sessionId);
    },
    insert(record: SideChatRecord): void {
      db.insert(sideChats).values(record).run();
    },
    setMode(id: string, nextMode: SideChatMode): void {
      db.update(sideChats)
        .set({ mode: nextMode })
        .where(and(eq(sessionId, id), eq(sideChats.promoted, false)))
        .run();
    },
    promote(id: string): void {
      db.update(sideChats)
        .set({ promoted: true })
        .where(and(eq(sessionId, id), eq(sideChats.promoted, false)))
        .run();
    },
  };
}
