/**
 * @file 提取当前事务中的会话授权失效信号。
 * @implementation 与授权写入同事务清空去重键，交由 Store 在提交后通知 SSE。
 * @updated 2027-01-01T13:30:00+08:00
 */
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { transcriptAuthorizationPending } from '../schema/transcript-authorization.js';

export function transcriptAuthorizationRepository(db: BetterSQLite3Database) {
  return {
    drain(): string[] {
      return db
        .delete(transcriptAuthorizationPending)
        .returning({ sessionId: transcriptAuthorizationPending.sessionId })
        .all()
        .map(({ sessionId }) => sessionId);
    },
  };
}
