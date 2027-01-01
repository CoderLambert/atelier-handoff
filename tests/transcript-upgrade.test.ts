/**
 * @file 从六个大历史会话的 v40 数据根启动真实 Electron 并发读页。
 * @implementation 仅显式启用时通过回环网关启动隔离桌面，检查升级前备份、双主题首窗和分会话响应。
 * @updated 2027-01-01T13:15:00+08:00
 */
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { LATEST_SCHEMA_VERSION, openWorkbenchDatabase } from '#server/db/connection.js';
import { transcriptPageSchema } from '#shared/sessions/performance/reads.js';
import { startElectronRuntime } from '#e2e/drivers/electron-runtime.js';
import { createSessionFixture } from '#e2e/session-performance/fixture.js';

test(
  'Electron upgrades v40 and serves six independent large histories',
  { skip: process.env.ATELIER_TRANSCRIPT_DESKTOP !== '1', timeout: 180000 },
  async (t) => {
    const sessions = Array.from({ length: 6 }, (_, i) => createSessionFixture('large', i));
    let start = 0;
    const desktop = await startElectronRuntime(async ({ dataDir }) => {
      const legacy = openWorkbenchDatabase(join(dataDir, 'atelier.sqlite'));
      try {
        legacy.configurePragmas();
        for (const migration of legacy.migrations)
          if (migration.version <= 40) legacy.writeTransaction(migration.apply);
        for (const fixture of sessions)
          legacy.writeTransaction(() => {
            const docs = legacy.repos.documents;
            docs.put('sessions', fixture.session);
            for (const row of fixture.runs) docs.put('runs', row);
            for (const row of fixture.messages) docs.put('messages', row);
            for (const row of fixture.tools) docs.put('tools', row);
          });
        assert.equal(legacy.readUserVersion(), 40);
      } finally {
        legacy.db.close();
      }
      start = performance.now();
    });
    t.after(() => desktop.close());
    const readyMs = performance.now() - start;
    const page = desktop.initialPage;
    assert.ok(page);
    assert.equal(
      readdirSync(desktop.dataDir).filter((name) =>
        name.startsWith(`before-v${LATEST_SCHEMA_VERSION}-`),
      ).length,
      1,
    );
    const ids = sessions.map((f) => f.session.id);
    const durations: number[] = [];
    for (let i = 0; i < 10; i++) {
      const begin = performance.now();
      const results = await page.evaluate(
        async (ids) =>
          Promise.all(
            ids.map(async (id) => {
              const res = await fetch('/api/sessions/' + id + '/transcript');
              if (!res.ok) throw new Error('HTTP ' + res.status);
              return res.text();
            }),
          ),
        ids,
      );
      durations.push(performance.now() - begin);
      results.forEach((raw, index) => {
        const data = transcriptPageSchema.parse(JSON.parse(raw));
        assert.equal(data.scope.sessionId, ids[index]);
        assert.equal(data.entries.length, 96);
        assert.ok(data.entries.every((row) => row.runId?.startsWith(ids[index] + '-run-')));
      });
    }
    await page.locator('#root').locator('> *').first().waitFor({ state: 'visible' });
    const backgrounds = new Set<string>();
    for (const theme of ['obsidian', 'midnight']) {
      const color = await page.evaluate(async (theme) => {
        document.documentElement.dataset.theme = theme;
        await new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        );
        return getComputedStyle(document.body).backgroundColor;
      }, theme);
      backgrounds.add(color);
      const output = process.env.ATELIER_TRANSCRIPT_EVIDENCE;
      if (output) await page.screenshot({ path: join(output, theme + '.png') });
    }
    assert.equal(backgrounds.size, 2);
    durations.sort((a, b) => a - b);
    t.diagnostic(
      JSON.stringify({ readyMs, sixPagesMedian: durations[4], sixPagesMax: durations[9] }),
    );
  },
);
