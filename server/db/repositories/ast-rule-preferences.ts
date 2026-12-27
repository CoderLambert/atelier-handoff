/**
 * @file 实现 AST 规则本地个人偏好的 Drizzle 仓储。
 * @implementation 在 SQLite v34 ast_rule_preferences 表上提供按项目隔离的列表、读取、幂等更新与删除，并将 enabled 整型 0/1 与布尔值严格互转。
 * @updated 2026-12-27T11:09:00-08:00
 */
import { and, asc, eq } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import {
  astRuleIdSchema,
  astRulePreferenceSchema,
  astRulePreferenceUpsertSchema,
  type AstRulePreference,
  type AstRulePreferenceUpsert,
} from '#shared/ast-rules/index.js';
import { astRulePreferences } from '../schema/ast-rule-preferences.js';

function mapPreferenceRow(row: typeof astRulePreferences.$inferSelect): AstRulePreference {
  return astRulePreferenceSchema.parse({
    projectId: row.projectId,
    ruleId: row.ruleId,
    enabled: row.enabled !== 0,
    localNote: row.localNote,
    updatedAt: row.updatedAt,
  });
}

export function createAstRulePreferencesRepository(db: BetterSQLite3Database) {
  return {
    listByProject(projectId: string): AstRulePreference[] {
      const rows = db
        .select()
        .from(astRulePreferences)
        .where(eq(astRulePreferences.projectId, projectId))
        .orderBy(asc(astRulePreferences.ruleId))
        .all();
      return rows.map(mapPreferenceRow);
    },

    get(projectId: string, ruleId: string): AstRulePreference | null {
      const validatedRuleId = astRuleIdSchema.parse(ruleId);
      const row = db
        .select()
        .from(astRulePreferences)
        .where(
          and(
            eq(astRulePreferences.projectId, projectId),
            eq(astRulePreferences.ruleId, validatedRuleId),
          ),
        )
        .get();
      return row ? mapPreferenceRow(row) : null;
    },

    upsert(projectId: string, ruleId: string, input: AstRulePreferenceUpsert): AstRulePreference {
      const validatedRuleId = astRuleIdSchema.parse(ruleId);
      const validatedInput = astRulePreferenceUpsertSchema.parse(input);
      const updatedAt = new Date().toISOString();
      const enabledInt = validatedInput.enabled ? 1 : 0;

      db.insert(astRulePreferences)
        .values({
          projectId,
          ruleId: validatedRuleId,
          enabled: enabledInt,
          localNote: validatedInput.localNote,
          updatedAt,
        })
        .onConflictDoUpdate({
          target: [astRulePreferences.projectId, astRulePreferences.ruleId],
          set: {
            enabled: enabledInt,
            localNote: validatedInput.localNote,
            updatedAt,
          },
        })
        .run();

      return astRulePreferenceSchema.parse({
        projectId,
        ruleId: validatedRuleId,
        enabled: validatedInput.enabled,
        localNote: validatedInput.localNote,
        updatedAt,
      });
    },

    remove(projectId: string, ruleId: string): boolean {
      const validatedRuleId = astRuleIdSchema.parse(ruleId);
      const result = db
        .delete(astRulePreferences)
        .where(
          and(
            eq(astRulePreferences.projectId, projectId),
            eq(astRulePreferences.ruleId, validatedRuleId),
          ),
        )
        .run();
      return result.changes > 0;
    },
  };
}

export type AstRulePreferencesRepository = ReturnType<typeof createAstRulePreferencesRepository>;
