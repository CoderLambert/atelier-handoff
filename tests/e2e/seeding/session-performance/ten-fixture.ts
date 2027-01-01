/**
 * @file 构造十个独立的 v40 会话并核对真实桌面升级结果。
 * @implementation 按桌面回归或大档压力规格写入历史，为每个会话替换确切的尾部标记，再用只读连接核对升级前备份与升级后的历史计数。
 * @updated 2027-01-02T01:03:00+08:00
 */
import { deepStrictEqual, equal, ok } from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createSessionFixture } from '#e2e/session-performance/fixture.js';
import { LATEST_SCHEMA_VERSION, openWorkbenchDatabase } from '#server/db/connection.js';
import { persistFixture } from './storage-fixture.js';

export function makeTenHistoryFixture(profile: 'large' | 'tiny' = 'large') {
  const sourceCounts =
    profile === 'tiny'
      ? { runs: 3, messages: 6, tools: 30 }
      : { runs: 5000, messages: 10000, tools: 50000 };

  const projectId = randomUUID();
  const emptyId = randomUUID();
  const sessions = Array.from({ length: 10 }, (_, index) => {
    const fixture = createSessionFixture(profile, index, { projectId, sessionId: randomUUID() });
    const marker = `SP12 history ${index + 1} complete`;
    return {
      slot: index + 1,
      id: fixture.session.id,
      tailMessageId: fixture.tailMessageId,
      marker,
      fixture: {
        ...fixture,
        messages: {
          *[Symbol.iterator]() {
            for (const row of fixture.messages) {
              yield row.id === fixture.tailMessageId
                ? {
                    ...row,
                    text: marker,
                    transcriptParts: row.transcriptParts?.map((part) => ({
                      ...part,
                      end: marker.length,
                    })),
                  }
                : row;
            }
          },
        },
      },
    };
  });

  async function seed({ dataDir, tmpRoot }: { dataDir: string; tmpRoot: string }) {
    const first = sessions[0]?.fixture.session;
    const last = sessions.at(-1)?.fixture.session;
    ok(first && last);
    const path = join(tmpRoot, 'project');
    await mkdir(path);
    const legacy = openWorkbenchDatabase(join(dataDir, 'atelier.sqlite'));
    try {
      legacy.configurePragmas();
      for (const migration of legacy.migrations) {
        if (migration.version <= 40) legacy.writeTransaction(migration.apply);
      }
      equal(legacy.readUserVersion(), 40);
      const store = {
        legacyDb: legacy.db,
        repos: legacy.repos,
        put: legacy.repos.documents.put,
        transaction: legacy.writeTransaction,
      };
      store.put('projects', {
        id: projectId,
        name: 'SP12 history fixture',
        path,
        branch: '',
        available: true,
        createdAt: first.createdAt,
      });
      for (const { fixture, id, slot } of sessions) {
        const { runs, messages, tools } = await persistFixture(
          store,
          fixture,
          new AbortController().signal,
        );
        deepStrictEqual({ runs, messages, tools }, sourceCounts);
        legacy.repos.projectSessionRefs.attach(projectId, id, fixture.session.createdAt);
        console.error(`Seeded history ${slot}/${sessions.length}`);
      }
      const createdAt = new Date(Date.parse(last.updatedAt) + 1000).toISOString();
      store.put('sessions', {
        ...last,
        id: emptyId,
        title: 'SP12 empty session',
        createdAt,
        updatedAt: createdAt,
      });
      legacy.repos.projectSessionRefs.attach(projectId, emptyId, createdAt);
      legacy.assertForeignKeyIntegrity();
    } finally {
      legacy.db.close();
    }
  }

  async function audit(dataDir: string) {
    const backups = (await readdir(dataDir)).filter((name) =>
      name.startsWith(`before-v${LATEST_SCHEMA_VERSION}-`),
    );
    equal(backups.length, 1, 'A single pre-upgrade backup must persist');
    const backup = backups[0];
    ok(backup);
    const legacy = new DatabaseSync(join(dataDir, backup, 'atelier.sqlite'), { readOnly: true });
    const file = join(dataDir, 'atelier.sqlite');
    const upgraded = new DatabaseSync(file, { readOnly: true });
    try {
      const before = legacy.prepare('PRAGMA user_version').get()?.user_version;
      const after = upgraded.prepare('PRAGMA user_version').get()?.user_version;
      equal(before, 40);
      equal(after, LATEST_SCHEMA_VERSION);
      deepStrictEqual(upgraded.prepare('PRAGMA foreign_key_check').all(), []);
      const projected = upgraded.prepare(
        `SELECT count(DISTINCT run_id) AS runs,
                count(DISTINCT CASE WHEN source_table = 'messages' THEN source_id END) AS messages,
                count(DISTINCT CASE WHEN source_table = 'tools' THEN source_id END) AS tools,
                count(*) AS entries
         FROM transcript_entries WHERE session_id = ?`,
      );
      const counts = sessions.map(({ id, slot }) => {
        const count = projected.get(id);
        ok(count);
        const { runs, messages, tools, entries } = count;
        deepStrictEqual({ runs, messages, tools }, sourceCounts, `Upgraded history ${slot}`);
        return { slot, source: sourceCounts, projected: { runs, messages, tools, entries } };
      });
      return {
        schemaBefore: before,
        schemaAfter: after,
        preUpgradeBackupCount: backups.length,
        databaseBytes: (await stat(file)).size,
        counts,
      };
    } finally {
      legacy.close();
      upgraded.close();
    }
  }

  return { projectId, emptyId, sessions, seed, audit };
}
