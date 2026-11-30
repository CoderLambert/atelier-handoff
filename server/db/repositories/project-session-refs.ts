/**
 * @file 读写项目工作台的会话引用关系。
 * @implementation 通过 Drizzle 类型化查询提供幂等附加、解除引用及按项目/会话维度列表读取，不直接读写会话本体内容。
 * @updated 2026-11-30T13:15:00+08:00
 */
import { and, desc, eq } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { projectSessionRefs } from '../schema/project-session-refs.js';
import { sessionDeletionRepository } from './session-deletion.js';
import { AppError } from '../../../shared/errors.js';

export function projectSessionRefsRepository(db: BetterSQLite3Database) {
  const deletion = sessionDeletionRepository(db);
  return {
    attach(projectId: string, sessionId: string, createdAt: string): void {
      if (deletion.contains(sessionId))
        throw new AppError('SESSION_DELETING', '会话正在删除或已删除。', 409);
      db.insert(projectSessionRefs)
        .values({ projectId, sessionId, createdAt })
        .onConflictDoNothing()
        .run();
    },

    detach(projectId: string, sessionId: string): boolean {
      const result = db
        .delete(projectSessionRefs)
        .where(
          and(
            eq(projectSessionRefs.projectId, projectId),
            eq(projectSessionRefs.sessionId, sessionId),
          ),
        )
        .run();
      return result.changes > 0;
    },

    has(projectId: string, sessionId: string): boolean {
      return Boolean(
        db
          .select({ sessionId: projectSessionRefs.sessionId })
          .from(projectSessionRefs)
          .where(
            and(
              eq(projectSessionRefs.projectId, projectId),
              eq(projectSessionRefs.sessionId, sessionId),
            ),
          )
          .get(),
      );
    },

    listSessionIdsByProject(projectId: string): string[] {
      return db
        .select({ sessionId: projectSessionRefs.sessionId })
        .from(projectSessionRefs)
        .where(eq(projectSessionRefs.projectId, projectId))
        .orderBy(desc(projectSessionRefs.createdAt), desc(projectSessionRefs.sessionId))
        .all()
        .map((row) => row.sessionId);
    },

    listAllSessionIds(): string[] {
      return db
        .selectDistinct({ sessionId: projectSessionRefs.sessionId })
        .from(projectSessionRefs)
        .all()
        .map((row) => row.sessionId);
    },

    listProjectIdsBySession(sessionId: string): string[] {
      return db
        .select({ projectId: projectSessionRefs.projectId })
        .from(projectSessionRefs)
        .where(eq(projectSessionRefs.sessionId, sessionId))
        .all()
        .map((row) => row.projectId);
    },
  };
}

export type ProjectSessionRefsRepository = ReturnType<typeof projectSessionRefsRepository>;
