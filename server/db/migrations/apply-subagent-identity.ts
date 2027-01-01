/**
 * @file 执行 v43 子任务可空身份快照迁移。
 * @implementation 在 Store 事务内加载固定 SQL；模拟降级保留全部身份列时只推进版本，不重写历史记录。
 * @updated 2027-01-02T00:58:00+08:00
 */
import { readFileSync } from 'node:fs';
import type { LegacyDatabase } from '../types.js';

export function applySubagentIdentity(db: LegacyDatabase): void {
  const columns = db.prepare('PRAGMA table_info(subagents)').all();
  const existing = new Set(columns.map((column) => column.name));
  if (
    ['agent_type', 'display_name', 'role_version', 'role_source'].every((name) =>
      existing.has(name),
    )
  ) {
    db.exec('PRAGMA user_version = 43');
    return;
  }
  db.exec(readFileSync(new URL('./0043-subagent-identity.sql', import.meta.url), 'utf8'));
}
