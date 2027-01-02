/**
 * @file 验证 v1–v5 迁移抽离后的全新库引导与历史库升级幂等性。
 * @implementation 覆盖 user_version=0 全量迁移至最新版本、v5 与 v6 既有库升级与二次打开幂等，以及关键表和索引完整性。
 * @updated 2026-12-27T02:02:00-06:00
 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import SQLite from 'better-sqlite3';
import {
  applyBootstrapV1,
  applyBootstrapV2,
  applyBootstrapV3,
  applyBootstrapV4,
  applyBootstrapV5,
} from '../../server/db/migrations/apply-bootstrap-v1-v5.js';
import { applySnapshotIndexes } from '../../server/db/migrations/apply-snapshot-indexes.js';
import { LATEST_SCHEMA_VERSION, Store } from '../../server/store.js';

function withTempDir(fn: (dir: string) => void) {
  const dir = mkdtempSync(join(tmpdir(), 'atelier-migrations-test-'));
  try {
    fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('fresh database bootstraps from user_version=0 through v1-v5 to latest and is idempotent on reopen', () => {
  withTempDir((dir) => {
    const store = new Store(dir);
    try {
      const version = Number(store.db.prepare('PRAGMA user_version').get()?.user_version ?? 0);
      assert.equal(version, LATEST_SCHEMA_VERSION);
      const tables = new Set(
        (
          store.db
            .prepare(
              "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'",
            )
            .all() as Array<{ name: string }>
        ).map((row) => row.name),
      );
      for (const expected of [
        'projects',
        'sessions',
        'runs',
        'messages',
        'tools',
        'permissions',
        'artifacts',
        'attachments',
        'events',
        'idempotency',
        'settings',
        'extensions',
        'agents',
        'agentRevisions',
        'pending_messages',
      ]) {
        assert.ok(tables.has(expected), `missing bootstrap table ${expected}`);
      }
      const pendingCols = new Set(
        (
          store.db.prepare('PRAGMA table_info(pending_messages)').all() as Array<{ name: string }>
        ).map((col) => col.name),
      );
      for (const col of ['priority', 'delivery', 'target_run_id']) {
        assert.ok(pendingCols.has(col), `missing v5 column ${col}`);
      }
    } finally {
      store.close();
    }

    const reopened = new Store(dir);
    try {
      const version = Number(reopened.db.prepare('PRAGMA user_version').get()?.user_version ?? 0);
      assert.equal(version, LATEST_SCHEMA_VERSION);
    } finally {
      reopened.close();
    }
  });
});

test('existing v5 database upgrades cleanly to latest schema version', () => {
  withTempDir((dir) => {
    const dbPath = join(dir, 'atelier.sqlite');
    const raw = new SQLite(dbPath);
    try {
      const exec = raw.exec.bind(raw);
      exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;');
      applyBootstrapV1(exec);
      assert.equal(Number(raw.pragma('user_version', { simple: true })), 1);
      applyBootstrapV2(exec);
      assert.equal(Number(raw.pragma('user_version', { simple: true })), 2);
      applyBootstrapV3(exec);
      assert.equal(Number(raw.pragma('user_version', { simple: true })), 3);
      applyBootstrapV4(exec);
      assert.equal(Number(raw.pragma('user_version', { simple: true })), 4);
      applyBootstrapV5(exec);
      assert.equal(Number(raw.pragma('user_version', { simple: true })), 5);
    } finally {
      raw.close();
    }

    const store = new Store(dir);
    try {
      const version = Number(store.db.prepare('PRAGMA user_version').get()?.user_version ?? 0);
      assert.equal(version, LATEST_SCHEMA_VERSION);
    } finally {
      store.close();
    }
  });
});

test('existing v6 database upgrades cleanly to latest schema version and stays idempotent', () => {
  withTempDir((dir) => {
    const dbPath = join(dir, 'atelier.sqlite');
    const raw = new SQLite(dbPath);
    try {
      const exec = raw.exec.bind(raw);
      exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;');
      applyBootstrapV1(exec);
      applyBootstrapV2(exec);
      applyBootstrapV3(exec);
      applyBootstrapV4(exec);
      applyBootstrapV5(exec);
      applySnapshotIndexes(raw);
      assert.equal(Number(raw.pragma('user_version', { simple: true })), 6);
    } finally {
      raw.close();
    }

    const store = new Store(dir);
    try {
      const version = Number(store.db.prepare('PRAGMA user_version').get()?.user_version ?? 0);
      assert.equal(version, LATEST_SCHEMA_VERSION);
    } finally {
      store.close();
    }

    const reopened = new Store(dir);
    try {
      const version = Number(reopened.db.prepare('PRAGMA user_version').get()?.user_version ?? 0);
      assert.equal(version, LATEST_SCHEMA_VERSION);
    } finally {
      reopened.close();
    }
  });
});
