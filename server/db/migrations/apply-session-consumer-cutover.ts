/**
 * @file 装载 v25 会话使用方切流迁移。
 * @implementation 在同一启动事务内追加通道目标种类，执行固定的历史回填与旧投递撤销。
 * @updated 2026-11-30T16:00:00+08:00
 */
import { readFileSync } from 'node:fs';
import type { LegacyDatabase } from '../connection.js';

export function applySessionConsumerCutover(db: Pick<LegacyDatabase, 'prepare' | 'exec'>): void {
  const columns = db.prepare('PRAGMA table_info(channel_sessions)').all();
  if (!columns.some(({ name }) => name === 'target_kind')) {
    db.exec(`ALTER TABLE channel_sessions ADD COLUMN target_kind TEXT NOT NULL DEFAULT 'project'
      CHECK (target_kind IN ('assistant', 'project'));`);
  }
  db.exec(readFileSync(new URL('./0025-session-consumer-cutover.sql', import.meta.url), 'utf8'));
}
