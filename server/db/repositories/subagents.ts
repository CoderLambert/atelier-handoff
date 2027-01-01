/**
 * @file 使用 Drizzle 保存并终结会话子任务。
 * @implementation 按归属与不可变角色快照判定幂等冲突，恢复和终结时省略历史行缺失的身份字段。
 * @updated 2027-01-02T00:58:00+08:00
 */
import { and, eq } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { subagentSchema, type Subagent } from '#shared/run/subagents.js';
import { AppError } from '#shared/errors.js';
import type { SubagentRepository } from '#server/modules/sessions/subagent-repository.js';
import { subagents } from '../schema/subagents.js';

const identityKeys = ['agentType', 'displayName', 'roleVersion', 'roleSource'] as const;

export function decodeSubagent(value: typeof subagents.$inferSelect): Subagent {
  const row: Partial<typeof value> = { ...value };
  for (const key of identityKeys) if (row[key] === null) delete row[key];
  const parsed = subagentSchema.safeParse(row);
  if (!parsed.success) throw new AppError('INVALID_STORED_RECORD', '子任务记录格式异常。', 500);
  return parsed.data;
}

export function subagentRepository(db: BetterSQLite3Database): SubagentRepository {
  return {
    start(value) {
      const inserted = db
        .insert(subagents)
        .values(value)
        .onConflictDoNothing({ target: subagents.id })
        .run();
      if (inserted.changes === 1) return true;
      const existing = db.select().from(subagents).where(eq(subagents.id, value.id)).get();
      if (
        !existing ||
        existing.runId !== value.runId ||
        existing.sessionId !== value.sessionId ||
        existing.kind !== value.kind ||
        identityKeys.some((key) => existing[key] !== (value[key] ?? null)) ||
        existing.title !== value.title ||
        existing.startedAt !== value.startedAt
      )
        throw new AppError('SUBAGENT_CONFLICT', '子任务标识已用于其他任务。', 409);
      return false;
    },
    progress(id, runId, summary) {
      const row = db
        .update(subagents)
        .set({ summary })
        .where(
          and(eq(subagents.id, id), eq(subagents.runId, runId), eq(subagents.status, 'running')),
        )
        .returning()
        .get();
      return row ? decodeSubagent(row) : undefined;
    },
    finish(id, runId, status, summary, endedAt) {
      const row = db
        .update(subagents)
        .set({ status, summary, endedAt })
        .where(
          and(eq(subagents.id, id), eq(subagents.runId, runId), eq(subagents.status, 'running')),
        )
        .returning()
        .get();
      return row ? decodeSubagent(row) : undefined;
    },
    interruptRunning(endedAt) {
      return db
        .update(subagents)
        .set({ status: 'interrupted', endedAt })
        .where(eq(subagents.status, 'running'))
        .returning()
        .all()
        .map(decodeSubagent);
    },
  };
}
