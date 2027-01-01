/**
 * @file 准备旧工作台数据库迁移测试夹具。
 * @implementation 常规夹具从空库推进到指定版本，组合候选版夹具撤下后加的会话投影。
 * @updated 2027-01-01T15:00:00+08:00
 */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { openWorkbenchDatabase } from '#server/db/connection.js';

export function openLegacyWorkbenchDatabase(directory: string, version: number) {
  mkdirSync(directory, { recursive: true });
  const connection = openWorkbenchDatabase(join(directory, 'atelier.sqlite'));
  try {
    connection.configurePragmas();
    for (const migration of connection.migrations) {
      if (migration.version > version) break;
      connection.writeTransaction(migration.apply);
    }
    return connection;
  } catch (error) {
    connection.db.close();
    throw error;
  }
}

export function removeTranscriptSchema(db: {
  exec(source: string): unknown;
  prepare(source: string): { all(): readonly { name?: unknown }[] };
}): void {
  const triggers = db
    .prepare("SELECT name FROM sqlite_schema WHERE type = 'trigger' AND name GLOB 'transcript_*'")
    .all();
  for (const { name } of triggers) {
    if (typeof name !== 'string' || !/^transcript_[a-z_]+$/.test(name))
      throw new Error('Invalid transcript fixture trigger');
    db.exec('DROP TRIGGER ' + name);
  }
  db.exec(`
    DROP TABLE IF EXISTS transcript_authorization_pending;
    DROP TABLE transcript_changes;
    DROP TABLE transcript_entries;
    DROP TABLE transcript_state;
    DROP TABLE transcript_pending_sources;
    DROP TABLE transcript_pending_guard;
    ALTER TABLE sessions DROP COLUMN transcript_project_id;
    ALTER TABLE sessions DROP COLUMN transcript_creating_fork;
  `);
}
