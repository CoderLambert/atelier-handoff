/**
 * @file 验证快捷操作偏好的共享契约、HTTP 路由读写、跨重启 SQLite 持久化与异常回退。
 * @implementation 覆盖 pinnedIds 去重与校验、reconcileQuickActionPreferences 首次迁移决策、/api/settings/quick-actions 读写与 CSRF 保护、重启后数据保留与损坏回退。
 * @updated 2026-12-27T21:22:00-08:00
 */
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import {
  defaultQuickActionPreferences,
  quickActionPreferencesSchema,
  reconcileQuickActionPreferences,
  type QuickActionPreferences,
} from '#shared/actions/index.js';
import { createApp } from '../../server/app.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const endpoint = '/api/settings/quick-actions';

test('quickActionPreferencesSchema validates defaults, deduplicates pinnedIds, and rejects invalid payloads', () => {
  assert.deepEqual(quickActionPreferencesSchema.parse({}), defaultQuickActionPreferences);

  const parsed = quickActionPreferencesSchema.parse({
    version: 1,
    pinnedIds: ['plugins.updateAllLocal', 'git.pull', 'plugins.updateAllLocal'],
    confirmOverrides: { 'git.push': false, 'schedule:nightly': true },
  });
  assert.deepEqual(parsed, {
    version: 1,
    pinnedIds: ['plugins.updateAllLocal', 'git.pull'],
    confirmOverrides: { 'git.push': false, 'schedule:nightly': true },
  });

  assert.equal(quickActionPreferencesSchema.safeParse({ version: 2 }).success, false);
  assert.equal(quickActionPreferencesSchema.safeParse({ pinnedIds: [''] }).success, false);
  assert.equal(
    quickActionPreferencesSchema.safeParse({ confirmOverrides: { 'git.pull': 'yes' } }).success,
    false,
  );
  assert.equal(
    quickActionPreferencesSchema.safeParse({
      pinnedIds: Array.from({ length: 101 }, (_, idx) => `action.${idx}`),
    }).success,
    false,
  );
});

test('reconcileQuickActionPreferences migrates localStorage once when server is empty and prefers server otherwise', () => {
  const local: QuickActionPreferences = {
    version: 1,
    pinnedIds: ['plugins.updateAllLocal', 'git.pull'],
    confirmOverrides: { 'git.push': false },
  };
  const migrated = reconcileQuickActionPreferences(defaultQuickActionPreferences, local);
  assert.equal(migrated.shouldMigrateToServer, true);
  assert.deepEqual(migrated.effective, local);

  const serverSaved: QuickActionPreferences = {
    version: 1,
    pinnedIds: ['git.aiCommit'],
    confirmOverrides: {},
  };
  const hydrated = reconcileQuickActionPreferences(serverSaved, local);
  assert.equal(hydrated.shouldMigrateToServer, false);
  assert.deepEqual(hydrated.effective, serverSaved);

  const bothEmpty = reconcileQuickActionPreferences(
    defaultQuickActionPreferences,
    defaultQuickActionPreferences,
  );
  assert.equal(bothEmpty.shouldMigrateToServer, false);
  assert.deepEqual(bothEmpty.effective, defaultQuickActionPreferences);
});

test('persists quick action preferences via /api/settings/quick-actions across server restarts and recovers corrupt rows', async () => {
  const data = await mkdtemp(join(tmpdir(), 'atelier-quick-actions-'));
  let app = await createApp({ root, data });

  async function connect() {
    await new Promise<void>((resolveListen) => app.server.listen(0, '127.0.0.1', resolveListen));
    const address = app.server.address();
    assert.ok(address && typeof address === 'object');
    const origin = `http://127.0.0.1:${address.port}`;
    const { csrfToken } = z
      .object({ csrfToken: z.string() })
      .parse(await fetch(origin + '/api/bootstrap').then((response) => response.json()));
    return {
      origin,
      csrfToken,
      request: async (method = 'GET', body?: unknown, expected = 200) => {
        const response = await fetch(origin + endpoint, {
          method,
          headers: { 'content-type': 'application/json', 'x-atelier-token': csrfToken },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        });
        const value: unknown = await response.json();
        assert.equal(response.status, expected, JSON.stringify(value));
        return value;
      },
    };
  }

  try {
    let client = await connect();

    // Missing CSRF token on PATCH is rejected
    const noCsrf = await fetch(client.origin + endpoint, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(defaultQuickActionPreferences),
    });
    assert.equal(noCsrf.status, 403);

    // Initial GET returns default empty preferences
    assert.deepEqual(await client.request('GET'), defaultQuickActionPreferences);

    // Invalid payload returns 400
    await client.request('PATCH', { version: 2 }, 400);
    assert.deepEqual(app.store.quickActionPreferences.read(), defaultQuickActionPreferences);

    // PATCH persists deduplicated pinnedIds and confirmOverrides
    const saved: QuickActionPreferences = {
      version: 1,
      pinnedIds: ['plugins.updateAllLocal', 'git.pull'],
      confirmOverrides: { 'git.push': false, 'schedule:task-1': true },
    };
    assert.deepEqual(
      await client.request('PATCH', {
        ...saved,
        pinnedIds: [...saved.pinnedIds, 'git.pull'],
      }),
      saved,
    );
    assert.deepEqual(await client.request('GET'), saved);

    // Simulate Dev environment restart: close app, reopen with same data directory
    await app.close();
    app = await createApp({ root, data });
    client = await connect();

    assert.deepEqual(await client.request('GET'), saved);
    assert.deepEqual(app.store.quickActionPreferences.read(), saved);

    // Corrupt SQLite row falls back safely to defaults
    app.store.db
      .prepare('UPDATE settings SET value = ? WHERE key = ?')
      .run('{corrupt-json', 'quick-action-preferences-v1');
    assert.deepEqual(await client.request('GET'), defaultQuickActionPreferences);
  } finally {
    await app.close();
    await rm(data, { recursive: true, force: true });
  }
});
