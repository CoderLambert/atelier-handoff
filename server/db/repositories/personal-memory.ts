/**
 * @file 持久化本机个人偏好和各项目的启用状态。
 * @implementation 单次关联查询读取项目可见快照，按共享契约校验枚举集合，写入时逐项核对版本和受影响行数。
 * @updated 2027-01-01T01:22:00+08:00
 */
import { and, eq } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import {
  personalChoicesSchema,
  personalMemorySchema,
  type PersonalChoice,
  type PersonalMemory,
} from '#shared/memory/personal.js';
import { personalMemory, personalMemoryProjects } from '../schema/personal-memory.js';
import { projects } from '../schema/session-snapshot.js';

const singleton = 1;

export function createPersonalMemoryRepository(db: BetterSQLite3Database) {
  return {
    read(projectId: string): PersonalMemory | null {
      const row = db
        .select({
          revision: personalMemory.revision,
          choices: personalMemory.choicesJson,
          projectRevision: personalMemoryProjects.revision,
          enabled: personalMemoryProjects.enabled,
        })
        .from(projects)
        .leftJoin(personalMemory, eq(personalMemory.id, singleton))
        .leftJoin(personalMemoryProjects, eq(personalMemoryProjects.projectId, projects.id))
        .where(eq(projects.id, projectId))
        .get();
      if (!row) return null;
      try {
        return personalMemorySchema.parse({
          revision: row.revision,
          choices: row.choices === null ? null : JSON.parse(row.choices),
          projectRevision: row.projectRevision ?? 0,
          enabled: row.enabled ?? true,
        });
      } catch {
        // A damaged snapshot is a storage failure. Do not expose stored text as an input error.
        throw new Error('Invalid stored personal memory.');
      }
    },

    changeChoices(revision: number, choices: PersonalChoice[]): boolean {
      const choicesJson = JSON.stringify(personalChoicesSchema.parse(choices));
      return (
        db
          .update(personalMemory)
          .set({ revision: revision + 1, choicesJson })
          .where(and(eq(personalMemory.id, singleton), eq(personalMemory.revision, revision)))
          .run().changes === 1
      );
    },

    changeProject(projectId: string, revision: number, enabled: boolean): boolean {
      if (revision === 0) {
        return (
          db
            .insert(personalMemoryProjects)
            .values({ projectId, revision: 1, enabled })
            .onConflictDoNothing({ target: personalMemoryProjects.projectId })
            .run().changes === 1
        );
      }
      return (
        db
          .update(personalMemoryProjects)
          .set({ revision: revision + 1, enabled })
          .where(
            and(
              eq(personalMemoryProjects.projectId, projectId),
              eq(personalMemoryProjects.revision, revision),
            ),
          )
          .run().changes === 1
      );
    },
  };
}
