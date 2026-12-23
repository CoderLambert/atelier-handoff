/**
 * @file 验证 Phase 1 插件隔离持久化数据目录底座（路径隔离、符号链接与越权拦截、磁盘配额、Worker 环境注入、优雅退出与卸载清理）。
 * @implementation 覆盖 plugin-data-paths、createPluginHostPluginDataAdapter、ExternalPluginWorkerHost 的真实子进程 node:sqlite WAL 读写与 onShutdown 优雅关闭，以及 installer clearData 生命周期。
 * @updated 2026-12-19T10:40:00-08:00
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  createExternalPluginInstallerService,
  createExternalPluginWorkerHost,
  createPluginLifecycleService,
  normalizePluginDataProjectSegment,
  resolvePluginDataRoot,
  resolvePluginDataScopeDir,
} from '#server/modules/plugins/index.js';
import { createPluginHostPluginDataAdapter } from '#server/runtime/plugin-data-adapter.js';
import { Store } from '../server/store.js';

function createTempDir(prefix: string): string {
  return mkdtempSync(join(tmpdir(), prefix));
}

function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

test('plugin-data-paths: isolates projects safely and rejects invalid plugin IDs', () => {
  const root = createTempDir('atelier-pdata-paths-');
  try {
    const p1 = resolvePluginDataScopeDir(root, 'community.api-studio', 'proj-alpha');
    const p2 = resolvePluginDataScopeDir(root, 'community.api-studio', 'proj-beta');
    const pg = resolvePluginDataScopeDir(root, 'community.api-studio', null);
    assert.notEqual(p1, p2);
    assert.notEqual(p1, pg);
    assert.ok(pg.endsWith(join('plugin-data', 'community.api-studio', 'global')));

    // Traversal characters in projectId are safely hashed into a single flat segment
    const weird = normalizePluginDataProjectSegment('../../etc/passwd');
    assert.ok(!weird.includes('/') && !weird.includes('..'));

    assert.throws(() => resolvePluginDataRoot(root, '../evil'), /非法插件 ID/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('createPluginHostPluginDataAdapter: atomic IO, path/symlink guards, quota & project isolation', async () => {
  const root = createTempDir('atelier-pdata-adapter-');
  try {
    const adapter = createPluginHostPluginDataAdapter({
      dataDir: root,
      quotaBytes: 1024,
    });

    // Atomic write + read + list + info
    const written = await adapter.writeFileAtomic(
      'community.api-studio',
      'proj-1',
      'blobs/spec.json',
      '{"ok":true}',
    );
    assert.equal(written.bytesWritten, 11);
    assert.equal(
      await adapter.readFile('community.api-studio', 'proj-1', 'blobs/spec.json'),
      '{"ok":true}',
    );

    const listed = await adapter.listFiles('community.api-studio', 'proj-1', 'blobs');
    assert.equal(listed.length, 1);
    assert.equal(listed[0]?.name, 'spec.json');

    // Cross-project isolation
    await assert.rejects(
      () => adapter.readFile('community.api-studio', 'proj-2', 'blobs/spec.json'),
      /不存在/,
    );

    // Path traversal blocked
    for (const badPath of ['../secret.txt', '/etc/passwd', 'blobs/../../escape', 'a\0b']) {
      await assert.rejects(
        () => adapter.writeFileAtomic('community.api-studio', 'proj-1', badPath, 'x'),
        /禁止|越权/,
      );
    }

    // Symlink escape blocked
    const info = await adapter.getInfo('community.api-studio', 'proj-1');
    const outsideFile = join(root, 'outside.txt');
    writeFileSync(outsideFile, 'secret', 'utf8');
    symlinkSync(outsideFile, join(info.dataDir, 'link.txt'));
    await assert.rejects(
      () => adapter.readFile('community.api-studio', 'proj-1', 'link.txt'),
      /符号链接/,
    );

    // Quota enforcement (1024 bytes max)
    await assert.rejects(
      () => adapter.writeFileAtomic('community.api-studio', 'proj-1', 'big.txt', 'a'.repeat(2000)),
      /配额上限/,
    );

    // Delete & clearPlugin
    const del = await adapter.deleteFile('community.api-studio', 'proj-1', 'blobs/spec.json');
    assert.equal(del.deleted, true);
    await adapter.clearPlugin('community.api-studio');
    assert.equal(existsSync(resolvePluginDataRoot(root, 'community.api-studio')), false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('ExternalPluginWorkerHost: injects ATELIER_PLUGIN_DATA_DIR, runs node:sqlite FTS5, graceful shutdown & uninstall clearData', async () => {
  const root = createTempDir('atelier-pdata-worker-');
  const store = new Store(root);
  const workerHostEvents: Array<Record<string, unknown>> = [];

  try {
    const lifecycle = createPluginLifecycleService({
      repo: store.plugins,
      transaction: (work) => store.transaction(work),
      emitEvent: (_r, _s, _t, payload) => {
        workerHostEvents.push(payload);
      },
    });
    await lifecycle.updateTrustPolicy({ allowTrustedHostPlugins: true });

    const pluginId = 'community.sqlite-probe';
    const pluginDir = join(root, 'plugins', pluginId, '1.0.0');
    mkdirSync(pluginDir, { recursive: true });
    const workerCode = `
      import { DatabaseSync } from 'node:sqlite';
      import { writeFileSync } from 'node:fs';
      import { join } from 'node:path';

      const dataDir = process.env.ATELIER_PLUGIN_DATA_DIR || '';
      let db = null;
      if (dataDir) {
        db = new DatabaseSync(join(dataDir, 'probe.db'));
        db.exec('PRAGMA journal_mode = WAL;');
        db.exec('CREATE TABLE IF NOT EXISTS docs (id TEXT PRIMARY KEY, title TEXT);');
        db.exec('CREATE VIRTUAL TABLE IF NOT EXISTS docs_fts USING fts5(id UNINDEXED, title);');
      }

      globalThis.__ATELIER_WORKER_HOST__?.onShutdown(() => {
        if (db) {
          db.close();
          db = null;
        }
        if (dataDir) {
          writeFileSync(join(dataDir, 'graceful-shutdown.ok'), 'closed', 'utf8');
        }
      });

      process.on('message', (msg) => {
        if (!msg || typeof msg !== 'object' || !msg.id) return;
        try {
          if (msg.method === 'env') {
            process.send({
              id: msg.id,
              ok: true,
              result: {
                dataDir: process.env.ATELIER_PLUGIN_DATA_DIR || null,
                globalDataDir: process.env.ATELIER_PLUGIN_GLOBAL_DATA_DIR || null,
                quota: process.env.ATELIER_PLUGIN_DATA_QUOTA_BYTES || null,
              },
            });
            return;
          }
          if (msg.method === 'writeAndSearch') {
            db.prepare('INSERT OR REPLACE INTO docs (id, title) VALUES (?, ?)').run('ep-1', 'Create GitHub Issue');
            db.prepare('INSERT INTO docs_fts (id, title) VALUES (?, ?)').run('ep-1', 'Create GitHub Issue');
            const rows = db.prepare('SELECT id, title FROM docs_fts WHERE docs_fts MATCH ?').all('"GitHub"*');
            process.send({ id: msg.id, ok: true, result: { rows } });
            return;
          }
          process.send({ id: msg.id, ok: false, error: { code: 'UNKNOWN', message: 'unknown' } });
        } catch (err) {
          process.send({ id: msg.id, ok: false, error: { code: 'ERR', message: String(err) } });
        }
      });
    `;
    writeFileSync(join(pluginDir, 'worker.mjs'), workerCode, 'utf8');
    const digest = sha256Hex(workerCode);

    const manifest = {
      id: pluginId,
      name: 'SQLite Probe',
      description: 'Tests Tier 2 pluginData + node:sqlite FTS5',
      version: '1.0.0',
      apiVersion: 1 as const,
      trustLevel: 'trusted-host' as const,
      icon: 'box' as const,
      defaultEnabled: true,
      permissions: ['storage', 'backend-worker'] as ('storage' | 'backend-worker')[],
      uiEntry: 'ui/index.html',
      serverEntry: 'worker.mjs',
      contributes: {},
    };
    const now = new Date().toISOString();
    store.plugins.upsertInstalled({
      id: pluginId,
      manifest,
      source: { kind: 'local', path: pluginDir },
      installDir: pluginDir,
      grantedPermissions: ['storage', 'backend-worker'],
      trustLevel: 'trusted-host',
      packageDigest: digest,
      trustedApprovedDigest: digest,
      trustedApprovedAt: now,
      installedAt: now,
      updatedAt: now,
    });

    const workerHost = createExternalPluginWorkerHost({
      dataDir: root,
      lifecycle,
      gracefulShutdownTimeoutMs: 1_500,
    });

    const envRes = (await workerHost.call(pluginId, 'env', {}, { projectId: 'proj-gh' })) as {
      dataDir: string | null;
      globalDataDir: string | null;
      quota: string | null;
    };
    assert.ok(envRes.dataDir && envRes.dataDir.startsWith(resolvePluginDataRoot(root, pluginId)));
    assert.ok(envRes.globalDataDir && envRes.globalDataDir.endsWith('global'));
    assert.equal(Number(envRes.quota), 256 * 1024 * 1024);

    // Real node:sqlite + FTS5 write & query inside Worker
    const searchRes = (await workerHost.call(
      pluginId,
      'writeAndSearch',
      {},
      { projectId: 'proj-gh' },
    )) as { rows: Array<{ id: string; title: string }> };
    assert.equal(searchRes.rows.length, 1);
    assert.equal(searchRes.rows[0]?.id, 'ep-1');
    assert.ok(existsSync(join(envRes.dataDir, 'probe.db')));

    // Graceful shutdown via terminateAndWait runs onShutdown and closes DB cleanly
    await workerHost.terminateAndWait(pluginId, 1_500);
    assert.equal(workerHost.isRunning(pluginId), false);
    assert.ok(
      existsSync(join(envRes.dataDir, 'graceful-shutdown.ok')),
      'graceful shutdown hook must run before worker exits',
    );

    // Uninstall with clearData: true cleans up plugin-data/<pluginId>
    const installer = createExternalPluginInstallerService({
      dataDir: root,
      repo: store.plugins,
      lifecycle,
      transaction: (work) => store.transaction(work),
      emitEvent: () => {},
    });
    await installer.uninstall(pluginId, { clearData: true });
    assert.equal(existsSync(resolvePluginDataRoot(root, pluginId)), false);
  } finally {
    store.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test('createPluginHostPluginDataAdapter: concurrent writeFileAtomic respects per-plugin quota lock', async () => {
  const root = createTempDir('atelier-pdata-race-');
  try {
    const adapter = createPluginHostPluginDataAdapter({
      dataDir: root,
      quotaBytes: 1024,
    });
    const chunk = 'x'.repeat(400);
    const settled = await Promise.allSettled([
      adapter.writeFileAtomic('community.api-studio', 'proj-1', 'f1.txt', chunk),
      adapter.writeFileAtomic('community.api-studio', 'proj-1', 'f2.txt', chunk),
      adapter.writeFileAtomic('community.api-studio', 'proj-1', 'f3.txt', chunk),
      adapter.writeFileAtomic('community.api-studio', 'proj-1', 'f4.txt', chunk),
    ]);
    const fulfilled = settled.filter((r) => r.status === 'fulfilled');
    const rejected = settled.filter((r) => r.status === 'rejected');
    assert.equal(fulfilled.length, 2, 'at most two 400B writes fit in 1024B quota');
    assert.equal(rejected.length, 2, 'remaining concurrent writes must fail quota check');
    const info = await adapter.getInfo('community.api-studio', 'proj-1');
    assert.ok(info.usageBytes <= 1024, `final usage ${info.usageBytes} must stay within quota`);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('installer.uninstall: stops running worker before clearData=true and preserves data when clearData=false', async () => {
  const root = createTempDir('atelier-pdata-uninstall-race-');
  const store = new Store(root);
  try {
    const lifecycle = createPluginLifecycleService({
      repo: store.plugins,
      transaction: (work) => store.transaction(work),
      emitEvent: () => {},
    });
    await lifecycle.updateTrustPolicy({ allowTrustedHostPlugins: true });

    const installProbePlugin = (pluginId: string) => {
      const pluginDir = join(root, 'plugins', pluginId, '1.0.0');
      mkdirSync(pluginDir, { recursive: true });
      const workerCode = `
        import { writeFileSync } from 'node:fs';
        import { join } from 'node:path';
        const dataDir = process.env.ATELIER_PLUGIN_DATA_DIR || '';
        globalThis.__ATELIER_WORKER_HOST__?.onShutdown(() => {
          if (dataDir) writeFileSync(join(dataDir, 'shutdown.ok'), 'yes', 'utf8');
        });
        process.on('message', (msg) => {
          if (!msg || typeof msg !== 'object' || !msg.id) return;
          if (msg.method === 'write') {
            writeFileSync(join(dataDir, 'state.txt'), 'alive', 'utf8');
            process.send({ id: msg.id, ok: true, result: { dataDir } });
          }
        });
      `;
      writeFileSync(join(pluginDir, 'worker.mjs'), workerCode, 'utf8');
      const digest = sha256Hex(workerCode);
      const now = new Date().toISOString();
      store.plugins.upsertInstalled({
        id: pluginId,
        manifest: {
          id: pluginId,
          name: pluginId,
          description: 'Uninstall race probe',
          version: '1.0.0',
          apiVersion: 1,
          trustLevel: 'trusted-host',
          icon: 'box',
          defaultEnabled: true,
          permissions: ['storage', 'backend-worker'],
          uiEntry: 'ui/index.html',
          serverEntry: 'worker.mjs',
          contributes: {},
        },
        source: { kind: 'local', path: pluginDir },
        installDir: pluginDir,
        grantedPermissions: ['storage', 'backend-worker'],
        trustLevel: 'trusted-host',
        packageDigest: digest,
        trustedApprovedDigest: digest,
        trustedApprovedAt: now,
        installedAt: now,
        updatedAt: now,
      });
    };

    const workerHost = createExternalPluginWorkerHost({
      dataDir: root,
      lifecycle,
      gracefulShutdownTimeoutMs: 1_500,
    });
    const installer = createExternalPluginInstallerService({
      dataDir: root,
      repo: store.plugins,
      lifecycle,
      transaction: (work) => store.transaction(work),
      emitEvent: () => {},
      terminatePluginWorkers: (id) => workerHost.terminateAndWait(id, 1_500),
    });

    // Case 1: clearData: true while worker is STILL running
    installProbePlugin('community.probe-clear');
    await workerHost.call('community.probe-clear', 'write', {}, { projectId: 'p1' });
    assert.equal(workerHost.isRunning('community.probe-clear'), true);
    await installer.uninstall('community.probe-clear', { clearData: true });
    assert.equal(workerHost.isRunning('community.probe-clear'), false);
    assert.equal(existsSync(resolvePluginDataRoot(root, 'community.probe-clear')), false);

    // Case 2: clearData: false while worker is running preserves plugin-data
    installProbePlugin('community.probe-keep');
    const keepRes = (await workerHost.call(
      'community.probe-keep',
      'write',
      {},
      { projectId: 'p1' },
    )) as {
      dataDir: string;
    };
    await installer.uninstall('community.probe-keep', { clearData: false });
    assert.equal(workerHost.isRunning('community.probe-keep'), false);
    assert.equal(existsSync(join(keepRes.dataDir, 'state.txt')), true);
  } finally {
    store.close();
    rmSync(root, { recursive: true, force: true });
  }
});
