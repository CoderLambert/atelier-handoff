/**
 * @file 组合 API Studio Worker 侧嵌入式 SQLite + FTS5 单一真相源存储引擎。
 * @implementation 打开 node:sqlite 连接、执行 DDL 迁移并装配 collections/schemas/workspace 三个领域仓储，对外保持 ApiStudioDb 统一入口。
 * @updated 2026-12-26T19:45:00-08:00
 */
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createCollectionsRepo } from './sqlite/collections-repo.js';
import { initializeApiStudioSchema } from './sqlite/ddl.js';
import { buildSafeFtsQuery, toEndpointIndexItem } from './sqlite/query-codec.js';
import { createSchemasRepo } from './sqlite/schemas-repo.js';
import {
  API_STUDIO_DB_SCHEMA_VERSION,
  type ApiStudioDb,
  type FtsEndpointSearchHit,
  type FtsSchemaSearchHit,
  type SqliteContext,
} from './sqlite/types.js';
import { createWorkspaceRepo } from './sqlite/workspace-repo.js';

export { API_STUDIO_DB_SCHEMA_VERSION, buildSafeFtsQuery, toEndpointIndexItem };
export type { ApiStudioDb, FtsEndpointSearchHit, FtsSchemaSearchHit };

export function openApiStudioDb(dbPath: string): ApiStudioDb {
  if (dbPath !== ':memory:') {
    mkdirSync(dirname(dbPath), { recursive: true, mode: 0o700 });
  }
  const db = new DatabaseSync(dbPath);
  let closed = false;

  try {
    initializeApiStudioSchema(db);
  } catch (initErr) {
    try {
      db.close();
    } catch {
      /* ignore */
    }
    throw initErr;
  }

  function runInTransaction<T>(fn: () => T): T {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      try {
        db.exec('ROLLBACK');
      } catch {
        /* Ignore rollback errors when connection is already closed. */
      }
      throw error;
    }
  }

  const ctx: SqliteContext = { db, runInTransaction };
  const { upsertCollectionInternal, ...collectionsRepo } = createCollectionsRepo(ctx);
  const schemasRepo = createSchemasRepo(ctx);
  const workspaceRepo = createWorkspaceRepo(ctx, { upsertCollectionInternal });

  return {
    dbPath,
    ...workspaceRepo,
    ...collectionsRepo,
    ...schemasRepo,
    close(): void {
      if (closed) return;
      closed = true;
      try {
        db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
      } catch {
        /* Ignore checkpoint failure during shutdown. */
      }
      db.close();
    },
  };
}
