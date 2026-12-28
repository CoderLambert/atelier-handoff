/**
 * @file 实现 API Studio SQLite 环境、KV 元数据、请求历史与全量状态替换仓储。
 * @implementation 封装 environments、kv_meta、request_history 读写及原子级 replaceAllState 事务重建。
 * @updated 2026-12-26T19:45:00-08:00
 */
import type { ApiCollection, ApiEnvironment, HistoryEntry } from '../../../shared/types.js';
import { MAX_HISTORY_ENTRIES } from '../../../shared/types.js';
import { safeJsonParse } from './query-codec.js';
import type { ApiStudioDb, SqliteContext } from './types.js';

export type WorkspaceRepo = Pick<
  ApiStudioDb,
  | 'isEmpty'
  | 'hasMigratedFromKv'
  | 'markMigratedFromKv'
  | 'listEnvironments'
  | 'replaceEnvironments'
  | 'getMeta'
  | 'setMeta'
  | 'listHistory'
  | 'appendHistory'
  | 'replaceHistory'
  | 'clearHistory'
  | 'replaceAllState'
>;

export function createWorkspaceRepo(
  ctx: SqliteContext,
  deps: { upsertCollectionInternal: (collection: ApiCollection, sortOrder?: number) => void },
): WorkspaceRepo {
  const { db, runInTransaction } = ctx;
  const { upsertCollectionInternal } = deps;

  return {
    isEmpty(): boolean {
      const row = db.prepare('SELECT COUNT(*) AS cnt FROM collections').get() as
        | { cnt?: number }
        | undefined;
      return Number(row?.cnt ?? 0) === 0;
    },

    hasMigratedFromKv(): boolean {
      const row = db
        .prepare("SELECT value_json FROM kv_meta WHERE key = 'migratedFromKv'")
        .get() as { value_json?: string } | undefined;
      return safeJsonParse<boolean>(row?.value_json, false) === true;
    },

    markMigratedFromKv(): void {
      const now = new Date().toISOString();
      db.prepare(
        `INSERT INTO kv_meta (key, value_json, updated_at) VALUES ('migratedFromKv', 'true', ?)
         ON CONFLICT(key) DO UPDATE SET value_json = 'true', updated_at = excluded.updated_at`,
      ).run(now);
    },

    listEnvironments(): ApiEnvironment[] {
      const rows = db
        .prepare('SELECT data_json FROM environments ORDER BY sort_order ASC')
        .all() as Array<{ data_json: string }>;
      return rows
        .map((r) => safeJsonParse<ApiEnvironment | null>(r.data_json, null))
        .filter((env): env is ApiEnvironment => env !== null);
    },

    replaceEnvironments(environments: readonly ApiEnvironment[]): void {
      runInTransaction(() => {
        db.prepare('DELETE FROM environments').run();
        const insert = db.prepare(
          'INSERT INTO environments (id, name, sort_order, data_json, updated_at) VALUES (?, ?, ?, ?, ?)',
        );
        environments.forEach((env, idx) => {
          insert.run(
            env.id,
            env.name,
            idx,
            JSON.stringify(env),
            env.updatedAt || new Date().toISOString(),
          );
        });
      });
    },

    getMeta<T>(key: string): T | null {
      const row = db.prepare('SELECT value_json FROM kv_meta WHERE key = ?').get(key) as
        | { value_json?: string }
        | undefined;
      return row ? safeJsonParse<T | null>(row.value_json, null) : null;
    },

    setMeta(key: string, value: unknown): void {
      const now = new Date().toISOString();
      db.prepare(
        `INSERT INTO kv_meta (key, value_json, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
      ).run(key, JSON.stringify(value ?? null), now);
    },

    listHistory(limit = MAX_HISTORY_ENTRIES): HistoryEntry[] {
      const rows = db
        .prepare(
          'SELECT entry_json FROM request_history ORDER BY created_at DESC, rowid DESC LIMIT ?',
        )
        .all(Math.max(1, Math.min(200, limit))) as Array<{ entry_json: string }>;
      return rows
        .map((r) => safeJsonParse<HistoryEntry | null>(r.entry_json, null))
        .filter((h): h is HistoryEntry => h !== null);
    },

    appendHistory(entry: HistoryEntry): void {
      runInTransaction(() => {
        db.prepare(
          `INSERT OR REPLACE INTO request_history (id, endpoint_id, method, url, status, duration_ms, entry_json, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(
          entry.id,
          entry.endpointId ?? null,
          entry.method,
          entry.url,
          entry.status ?? null,
          entry.durationMs ?? null,
          JSON.stringify(entry),
          entry.timestamp || new Date().toISOString(),
        );
        db.prepare(
          `DELETE FROM request_history WHERE id NOT IN (
             SELECT id FROM request_history ORDER BY created_at DESC, rowid DESC LIMIT ?
           )`,
        ).run(MAX_HISTORY_ENTRIES);
      });
    },

    replaceHistory(entries: readonly HistoryEntry[]): void {
      runInTransaction(() => {
        db.prepare('DELETE FROM request_history').run();
        const insert = db.prepare(
          `INSERT OR REPLACE INTO request_history (id, endpoint_id, method, url, status, duration_ms, entry_json, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        );
        for (const entry of entries.slice(0, MAX_HISTORY_ENTRIES)) {
          insert.run(
            entry.id,
            entry.endpointId ?? null,
            entry.method,
            entry.url,
            entry.status ?? null,
            entry.durationMs ?? null,
            JSON.stringify(entry),
            entry.timestamp || new Date().toISOString(),
          );
        }
      });
    },

    clearHistory(): void {
      db.prepare('DELETE FROM request_history').run();
    },

    replaceAllState(input): void {
      runInTransaction(() => {
        db.prepare('DELETE FROM endpoints_fts').run();
        db.prepare('DELETE FROM endpoints').run();
        db.prepare('DELETE FROM schemas_fts').run();
        db.prepare('DELETE FROM schemas').run();
        db.prepare('DELETE FROM folders').run();
        db.prepare('DELETE FROM collections').run();
        input.collections.forEach((col, idx) => {
          upsertCollectionInternal(col, idx);
        });

        db.prepare('DELETE FROM environments').run();
        const insertEnv = db.prepare(
          'INSERT INTO environments (id, name, sort_order, data_json, updated_at) VALUES (?, ?, ?, ?, ?)',
        );
        input.environments.forEach((env, idx) => {
          insertEnv.run(
            env.id,
            env.name,
            idx,
            JSON.stringify(env),
            env.updatedAt || new Date().toISOString(),
          );
        });

        const now = new Date().toISOString();
        const putMeta = db.prepare(
          `INSERT INTO kv_meta (key, value_json, updated_at) VALUES (?, ?, ?)
           ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
        );
        putMeta.run('activeEnvironmentId', JSON.stringify(input.activeEnvironmentId ?? null), now);
        if (input.activeCollectionId !== undefined) {
          putMeta.run('activeCollectionId', JSON.stringify(input.activeCollectionId ?? null), now);
        }
        if (input.apifoxConfig !== undefined) {
          putMeta.run('apifoxConfig', JSON.stringify(input.apifoxConfig), now);
        }
        if (input.cookieJar !== undefined) {
          putMeta.run('cookieJar', JSON.stringify(input.cookieJar), now);
        }
        if (input.history !== undefined) {
          db.prepare('DELETE FROM request_history').run();
          const insertHist = db.prepare(
            `INSERT OR REPLACE INTO request_history (id, endpoint_id, method, url, status, duration_ms, entry_json, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          );
          for (const entry of input.history.slice(0, MAX_HISTORY_ENTRIES)) {
            insertHist.run(
              entry.id,
              entry.endpointId ?? null,
              entry.method,
              entry.url,
              entry.status ?? null,
              entry.durationMs ?? null,
              JSON.stringify(entry),
              entry.timestamp || now,
            );
          }
        }
      });
    },
  };
}
