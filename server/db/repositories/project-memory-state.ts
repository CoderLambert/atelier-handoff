/**
 * @file 共享项目学习、任务经验和 Skill 审批账本的版本化快照存取规则。
 * @implementation 仅在项目存在且未初始化时返回默认值，读写复核领域契约，按前一版本和受影响行数判定写入结果。
 * @updated 2027-01-01T02:04:00+08:00
 */
import { and, eq } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import type { z } from 'zod';
import type { memoryExperience } from '../schema/memory-experience.js';
import type { memoryLearning } from '../schema/memory-learning.js';
import type { memorySkills } from '../schema/memory-skills.js';
import { projects } from '../schema/session-snapshot.js';

export function projectMemoryState<State extends { revision: number }>(
  db: BetterSQLite3Database,
  table: typeof memoryLearning | typeof memoryExperience | typeof memorySkills,
  schema: z.ZodType<State>,
  empty: () => State,
  invalidMessage: string,
) {
  return {
    read(projectId: string): State | null {
      const row = db
        .select({ revision: table.revision, stateJson: table.stateJson })
        .from(projects)
        .leftJoin(table, eq(table.projectId, projects.id))
        .where(eq(projects.id, projectId))
        .get();
      if (!row) return null;
      if (row.revision === null && row.stateJson === null) return empty();
      try {
        const state = schema.parse(row.stateJson === null ? null : JSON.parse(row.stateJson));
        if (state.revision === row.revision && state.revision > 0) return state;
      } catch {
        // Do not turn a corrupt snapshot into a fresh state or expose stored values.
      }
      throw new Error(invalidMessage);
    },

    write(projectId: string, next: State): boolean {
      const state = schema.parse(next);
      const { revision } = state;
      if (revision === 0) return false;
      const stateJson = JSON.stringify(state);
      if (revision === 1) {
        if (!db.select({ id: projects.id }).from(projects).where(eq(projects.id, projectId)).get())
          return false;
        return (
          db
            .insert(table)
            .values({ projectId, revision, stateJson })
            .onConflictDoNothing({ target: table.projectId })
            .run().changes === 1
        );
      }
      return (
        db
          .update(table)
          .set({ revision, stateJson })
          .where(and(eq(table.projectId, projectId), eq(table.revision, revision - 1)))
          .run().changes === 1
      );
    },
  };
}
