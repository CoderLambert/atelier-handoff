/**
 * @file 按项目读取并更新学习状态。
 * @implementation 只为有项目且尚未初始化的记录提供默认值；读写时校验共享契约，初始插入及后续版本更新均核对受影响行数。
 * @updated 2027-01-01T01:45:00+08:00
 */
import { and, eq } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import {
  emptyLearningState,
  learningStateSchema,
  type LearningState,
} from '#shared/memory/learning.js';
import { memoryLearning } from '../schema/memory-learning.js';
import { projects } from '../schema/session-snapshot.js';

export function createMemoryLearningRepository(db: BetterSQLite3Database) {
  return {
    read(projectId: string): LearningState | null {
      const row = db
        .select({ revision: memoryLearning.revision, stateJson: memoryLearning.stateJson })
        .from(projects)
        .leftJoin(memoryLearning, eq(memoryLearning.projectId, projects.id))
        .where(eq(projects.id, projectId))
        .get();
      if (!row) return null;
      if (row.revision === null && row.stateJson === null) return emptyLearningState();
      try {
        const state = learningStateSchema.parse(
          row.stateJson === null ? null : JSON.parse(row.stateJson),
        );
        if (state.revision === row.revision && state.revision > 0) return state;
      } catch {
        // Do not turn a corrupt snapshot into an empty budget or expose stored values.
      }
      throw new Error('Invalid stored memory learning state.');
    },

    write(projectId: string, next: LearningState): boolean {
      const state = learningStateSchema.parse(next);
      const { revision } = state;
      if (revision === 0) return false;
      const stateJson = JSON.stringify(state);
      if (revision === 1) {
        if (!db.select({ id: projects.id }).from(projects).where(eq(projects.id, projectId)).get())
          return false;
        return (
          db
            .insert(memoryLearning)
            .values({ projectId, revision, stateJson })
            .onConflictDoNothing({ target: memoryLearning.projectId })
            .run().changes === 1
        );
      }
      return (
        db
          .update(memoryLearning)
          .set({ revision, stateJson })
          .where(
            and(eq(memoryLearning.projectId, projectId), eq(memoryLearning.revision, revision - 1)),
          )
          .run().changes === 1
      );
    },
  };
}
