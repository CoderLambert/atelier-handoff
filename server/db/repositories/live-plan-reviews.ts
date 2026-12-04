/**
 * @file 读写按会话及运行限定的实时评审正文、调用身份和决定。
 * @implementation 不同修订只新增行；决定通过比较并设置单次保存，正文及调用身份不更新。
 * @updated 2026-11-30T03:26:00+08:00
 */
import { and, eq, isNull } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import type { LivePlanDecision } from '#shared/sessions/session-commands.js';
import { livePlanReviews } from '../schema/live-plan-reviews.js';

export function livePlanReviewRepository(db: BetterSQLite3Database) {
  const scope = (sessionId: string, runId: string, revision: string) =>
    and(
      eq(livePlanReviews.sessionId, sessionId),
      eq(livePlanReviews.runId, runId),
      eq(livePlanReviews.revision, revision),
    );
  return {
    get(sessionId: string, runId: string, revision: string) {
      return db
        .select()
        .from(livePlanReviews)
        .where(scope(sessionId, runId, revision))
        .get();
    },
    insert(record: Omit<typeof livePlanReviews.$inferInsert, 'action' | 'feedback'>): boolean {
      return db.insert(livePlanReviews).values(record).onConflictDoNothing().run().changes === 1;
    },
    decide(
      sessionId: string,
      runId: string,
      { revision, action, feedback }: LivePlanDecision,
    ): boolean {
      return (
        db
          .update(livePlanReviews)
          .set({ action, feedback: feedback ?? null })
          .where(and(scope(sessionId, runId, revision), isNull(livePlanReviews.action)))
          .run().changes === 1
      );
    },
  };
}
