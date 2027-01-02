/**
 * @file 覆盖 Phase 3 T9：SQLite v29→v30 迁移、PluginStorage 隔离与配额、GitHub 直装/哈希校验/权限重确认及受控 local: 加载测试。
 * @implementation 使用隔离临时数据目录与可控 fetch 替身验证数据库迁移、文件权限 0o700/0o600、安全拦截与卸载数据保留/清理。
 * @updated 2027-01-01T15:00:00+08:00
 */
import { removeTranscriptSchema } from '../fixtures/legacy-workbench-database.js';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { chmod, mkdir, mkdtemp, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import SQLite from 'better-sqlite3';
import { AppError } from '#shared/errors.js';
import { LATEST_SCHEMA_VERSION, Store } from '../../server/store.js';
import {
  createExternalPluginInstallerService,
  createPluginLifecycleService,
  createPluginStorageService,
} from '../../server/modules/plugins/index.js';

function blobSha(content: string | Buffer): string {
  const buf = Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8');
  return createHash('sha1').update(`blob ${buf.length}\0`).update(buf).digest('hex');
}

function makeMockGithubFetch(opts: {
  owner: string;
  repo: string;
  commitSha: string;
  treeSha: string;
  files: Record<string, string>;
  tamperFile?: string;
  extraTreeEntries?: Array<{
    path: string;
    mode: string;
    type: 'blob' | 'tree' | 'commit';
    sha: string;
    size?: number;
  }>;
}): typeof fetch {
  const { owner, repo, commitSha, treeSha, files, tamperFile, extraTreeEntries = [] } = opts;
  const apiPrefix = `https://api.github.com/repos/${owner}/${repo}`;
  const rawPrefix = `https://raw.githubusercontent.com/${owner}/${repo}/${commitSha}`;

  const treeEntries = [
    ...Object.entries(files).map(([path, content]) => ({
      path,
      mode: '100644',
      type: 'blob' as const,
      sha: blobSha(content),
      size: Buffer.byteLength(content, 'utf8'),
    })),
    ...extraTreeEntries,
  ];

  return async (input) => {
    const url = String(input);
    if (
      url === `${apiPrefix}/commits/HEAD` ||
      url === `${apiPrefix}/commits/main` ||
      url === `${apiPrefix}/commits/${commitSha}`
    ) {
      return new Response(JSON.stringify({ sha: commitSha, commit: { tree: { sha: treeSha } } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url === `${apiPrefix}/git/trees/${treeSha}?recursive=1`) {
      return new Response(JSON.stringify({ sha: treeSha, truncated: false, tree: treeEntries }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.startsWith(`${rawPrefix}/`)) {
      const relPath = decodeURIComponent(url.slice(rawPrefix.length + 1));
      const content = files[relPath];
      if (content !== undefined) {
        const body = tamperFile === relPath ? `${content}\n// tampered` : content;
        return new Response(body, { status: 200 });
      }
    }
    return new Response('Not Found', { status: 404 });
  };
}

test('T9: SQLite v29 -> v30 migration preserves data and creates installed_plugins + plugin_storage', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-t9-mig-'));
  try {
    assert.ok(LATEST_SCHEMA_VERSION >= 31);
    // Create a fresh DB, then downgrade to v29 by dropping v30 tables and setting user_version=29
    const store1 = new Store(dir);
    store1.plugins.savePreferences({ version: 1, global: { 'atelier.git': false }, byProject: {} });
    store1.close();

    const dbPath = join(dir, 'atelier.sqlite');
    const raw = new SQLite(dbPath);
    removeTranscriptSchema(raw);
    raw.exec('DROP TABLE installed_plugins; DROP TABLE plugin_storage; PRAGMA user_version = 29;');
    raw.close();

    // Reopen with Store — should migrate v29 -> v30 cleanly
    const store2 = new Store(dir);
    const versionRow = store2.db.prepare('PRAGMA user_version').get() as { user_version: number };
    assert.equal(versionRow.user_version, LATEST_SCHEMA_VERSION);
    assert.equal(store2.plugins.readPreferences().global['atelier.git'], false);
    assert.deepEqual(store2.plugins.listInstalled(), []);
    store2.close();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('T9: PluginStorage enforces project isolation, prefix filter, quota, permissions, and SSE broadcast', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-t9-storage-'));
  const events: Array<{ type: string; payload: Record<string, unknown> }> = [];
  const store = new Store(dir);
  try {
    const lifecycle = createPluginLifecycleService({
      repo: store.plugins,
      transaction: (work) => store.transaction(work),
      emitEvent: (_r, _s, type, payload) => events.push({ type, payload }),
    });
    const storage = createPluginStorageService({
      repo: store.plugins,
      lifecycle,
      transaction: (work) => store.transaction(work),
      emitEvent: (_r, _s, type, payload) => events.push({ type, payload }),
    });

    const projectA = 'project:11111111-1111-1111-1111-111111111111';
    const projectB = 'project:22222222-2222-2222-2222-222222222222';

    // Put items in distinct scopes for builtin plugin
    storage.put('atelier.tickets', projectA, 'todo:1', { title: 'A1' });
    storage.put('atelier.tickets', projectA, 'todo:2', { title: 'A2' });
    storage.put('atelier.tickets', projectA, 'meta:count', 2);
    storage.put('atelier.tickets', projectB, 'todo:1', { title: 'B1' });

    const listA = storage.list('atelier.tickets', projectA, 'todo:');
    assert.equal(listA.length, 2);
    assert.deepEqual(
      listA.map((item) => item.key),
      ['todo:1', 'todo:2'],
    );
    const listB = storage.list('atelier.tickets', projectB);
    assert.equal(listB.length, 1);
    assert.deepEqual(listB[0]?.value, { title: 'B1' });

    // Verify SSE event emitted
    assert.ok(
      events.some((e) => e.type === 'plugins.storage.updated' && e.payload.key === 'todo:1'),
    );

    // Value size quota (>256KB) rejected with 413
    const huge = 'x'.repeat(300 * 1024);
    assert.throws(
      () => storage.put('atelier.tickets', projectA, 'huge', huge),
      (err: unknown) =>
        err instanceof AppError &&
        err.code === 'PLUGIN_STORAGE_VALUE_TOO_LARGE' &&
        err.status === 413,
    );

    // Disabled plugin rejected with 403
    await lifecycle.updatePreference({
      pluginId: 'atelier.tickets',
      projectId: '11111111-1111-1111-1111-111111111111',
      enabled: false,
    });
    assert.throws(
      () => storage.get('atelier.tickets', projectA, 'todo:1'),
      (err: unknown) =>
        err instanceof AppError && err.code === 'PLUGIN_DISABLED' && err.status === 403,
    );

    // Project B still enabled
    assert.deepEqual(storage.get('atelier.tickets', projectB, 'todo:1')?.value, { title: 'B1' });
  } finally {
    store.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('T9: GitHub external plugin preview, secure install (0o700/0o600), blob tamper rejection, permission-bump upgrade, and uninstall', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-t9-github-'));
  const events: Array<{ type: string; payload: Record<string, unknown> }> = [];
  const store = new Store(dir);
  try {
    const lifecycle = createPluginLifecycleService({
      repo: store.plugins,
      transaction: (work) => store.transaction(work),
      emitEvent: (_r, _s, type, payload) => events.push({ type, payload }),
    });
    const storage = createPluginStorageService({
      repo: store.plugins,
      lifecycle,
      transaction: (work) => store.transaction(work),
      emitEvent: (_r, _s, type, payload) => events.push({ type, payload }),
    });

    const shaV1 = 'a'.repeat(40);
    const treeV1 = 'b'.repeat(40);
    const manifestV1 = JSON.stringify({
      id: 'acme.todo-board',
      name: 'Todo Board',
      description: 'Project kanban board plugin.',
      version: '1.0.0',
      apiVersion: 1,
      permissions: ['storage'],
      uiEntry: 'ui/index.html',
      contributes: { rail: { group: 'workspace', order: 50 } },
    });
    const filesV1 = {
      'atelier-plugin.json': manifestV1,
      'ui/index.html': '<!doctype html><h1>Todo v1</h1>',
    };

    let activeFetch = makeMockGithubFetch({
      owner: 'acme',
      repo: 'todo-board',
      commitSha: shaV1,
      treeSha: treeV1,
      files: filesV1,
    });

    const installer = createExternalPluginInstallerService({
      dataDir: dir,
      repo: store.plugins,
      lifecycle,
      transaction: (work) => store.transaction(work),
      emitEvent: (_r, _s, type, payload) => events.push({ type, payload }),
      fetchImpl: (input, init) => activeFetch(input, init),
    });

    // 1. Preview v1
    const preview1 = await installer.preview('https://github.com/acme/todo-board');
    assert.equal(preview1.manifest.id, 'acme.todo-board');
    assert.equal(preview1.source.kind, 'github');
    assert.equal(preview1.source.commitSha, shaV1);
    assert.deepEqual(preview1.addedPermissions, ['storage']);

    // 2. Tampered blob rejected with 409 PLUGIN_SOURCE_CHANGED
    activeFetch = makeMockGithubFetch({
      owner: 'acme',
      repo: 'todo-board',
      commitSha: shaV1,
      treeSha: treeV1,
      files: filesV1,
      tamperFile: 'ui/index.html',
    });
    await assert.rejects(
      () =>
        installer.install({
          source: 'https://github.com/acme/todo-board',
          expectedCommitSha: shaV1,
          expectedDigest: preview1.packageDigest,
          grantedPermissions: ['storage'],
          confirmPermissions: true,
        }),
      (err: unknown) =>
        err instanceof AppError && err.code === 'PLUGIN_SOURCE_CHANGED' && err.status === 409,
    );

    // 3. Clean install v1 and verify 0o700 / 0o600 permissions on disk
    activeFetch = makeMockGithubFetch({
      owner: 'acme',
      repo: 'todo-board',
      commitSha: shaV1,
      treeSha: treeV1,
      files: filesV1,
    });
    const installed1 = await installer.install({
      source: 'https://github.com/acme/todo-board',
      expectedCommitSha: shaV1,
      expectedDigest: preview1.packageDigest,
      grantedPermissions: ['storage'],
      confirmPermissions: true,
    });
    assert.equal(installed1.upgraded, false);
    assert.equal(installed1.installed.id, 'acme.todo-board');

    const installedDirV1 = join(dir, 'plugins', 'acme.todo-board', shaV1);
    const dirStat = await stat(installedDirV1);
    const fileStat = await stat(join(installedDirV1, 'ui', 'index.html'));
    assert.equal(dirStat.mode & 0o777, 0o700);
    assert.equal(fileStat.mode & 0o777, 0o600);

    // Write plugin storage data
    storage.put('acme.todo-board', 'global', 'card:1', { title: 'Ship T9' });

    // 4. Upgrade v2 adding 'mcp-tools' permission -> must fail if not granted, succeed when confirmed
    const shaV2 = 'c'.repeat(40);
    const treeV2 = 'd'.repeat(40);
    const manifestV2 = JSON.stringify({
      id: 'acme.todo-board',
      name: 'Todo Board',
      description: 'Project kanban board plugin v2.',
      version: '1.1.0',
      apiVersion: 1,
      permissions: ['storage', 'mcp-tools'],
      uiEntry: 'ui/index.html',
      contributes: { rail: { group: 'workspace', order: 50 } },
    });
    activeFetch = makeMockGithubFetch({
      owner: 'acme',
      repo: 'todo-board',
      commitSha: shaV2,
      treeSha: treeV2,
      files: {
        'atelier-plugin.json': manifestV2,
        'ui/index.html': '<!doctype html><h1>Todo v2</h1>',
      },
    });

    const updateCheck = await installer.checkUpdate('acme.todo-board');
    assert.equal(updateCheck.hasUpdate, true);
    assert.equal(updateCheck.latestCommitSha, shaV2);
    assert.deepEqual(updateCheck.addedPermissions, ['mcp-tools']);
    assert.ok(updateCheck.preview);

    // Reject if user didn't approve the newly added 'mcp-tools' permission
    await assert.rejects(
      () =>
        installer.install({
          source: 'https://github.com/acme/todo-board',
          expectedCommitSha: shaV2,
          expectedDigest: updateCheck.preview!.packageDigest,
          grantedPermissions: ['storage'],
          confirmPermissions: true,
        }),
      (err: unknown) =>
        err instanceof AppError &&
        err.code === 'PLUGIN_PERMISSIONS_UNCONFIRMED' &&
        err.status === 409,
    );

    // Approve both permissions -> upgrade succeeds and old dir cleaned up
    const installed2 = await installer.install({
      source: 'https://github.com/acme/todo-board',
      expectedCommitSha: shaV2,
      expectedDigest: updateCheck.preview.packageDigest,
      grantedPermissions: ['storage', 'mcp-tools'],
      confirmPermissions: true,
    });
    assert.equal(installed2.upgraded, true);
    await assert.rejects(() => stat(installedDirV1));

    // 5. Reject symlink entry (mode 120000) in GitHub tree
    activeFetch = makeMockGithubFetch({
      owner: 'acme',
      repo: 'evil-plugin',
      commitSha: shaV1,
      treeSha: treeV1,
      files: filesV1,
      extraTreeEntries: [
        { path: 'ui/leak', mode: '120000', type: 'blob', sha: blobSha('/etc/passwd'), size: 11 },
      ],
    });
    await assert.rejects(
      () => installer.preview('https://github.com/acme/evil-plugin'),
      (err: unknown) =>
        err instanceof AppError &&
        err.code === 'PLUGIN_PACKAGE_UNSUPPORTED_ENTRY' &&
        err.status === 422,
    );

    // 6. Uninstall with clearData: true removes storage & disk files
    const uninstallRes = await installer.uninstall('acme.todo-board', { clearData: true });
    assert.equal(uninstallRes.uninstalled, true);
    assert.equal(uninstallRes.clearedStorageItems, 1);
    assert.equal(store.plugins.listInstalled().length, 0);
    await assert.rejects(() => stat(join(dir, 'plugins', 'acme.todo-board')));
  } finally {
    store.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('T9: controlled local: plugin loader rejects unauthorized paths and symlinks', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'atelier-t9-local-data-'));
  const pluginDir = await mkdtemp(join(tmpdir(), 'atelier-t9-local-src-'));
  const store = new Store(dataDir);
  try {
    await mkdir(join(pluginDir, 'ui'), { recursive: true });
    await writeFile(
      join(pluginDir, 'atelier-plugin.json'),
      JSON.stringify({
        id: 'local.demo',
        name: 'Local Demo',
        description: 'Local dev plugin.',
        version: '0.1.0',
        apiVersion: 1,
        permissions: [],
        uiEntry: 'ui/index.html',
      }),
    );
    await writeFile(join(pluginDir, 'ui', 'index.html'), '<h1>Local</h1>');

    const lifecycle = createPluginLifecycleService({
      repo: store.plugins,
      transaction: (work) => store.transaction(work),
      emitEvent: () => undefined,
    });

    // Disabled by default when env var is off and path not authorized
    const installer = createExternalPluginInstallerService({
      dataDir,
      repo: store.plugins,
      lifecycle,
      transaction: (work) => store.transaction(work),
      emitEvent: () => undefined,
      localAuth: { isEnvEnabled: () => false },
    });

    await assert.rejects(
      () => installer.preview(`local:${pluginDir}`),
      (err: unknown) =>
        err instanceof AppError && err.code === 'LOCAL_PLUGINS_DISABLED' && err.status === 403,
    );

    // Explicitly authorize path -> succeeds
    const realPluginDir = await stat(pluginDir).then(() => pluginDir);
    installer.authorizeLocalPath(realPluginDir);
    const preview = await installer.preview(`local:${pluginDir}`);
    assert.equal(preview.manifest.id, 'local.demo');

    // Add symlink -> rejected with 422
    await symlink('/etc/hosts', join(pluginDir, 'ui', 'bad-link'));
    await assert.rejects(
      () => installer.preview(`local:${pluginDir}`),
      (err: unknown) =>
        err instanceof AppError &&
        err.code === 'PLUGIN_PACKAGE_UNSUPPORTED_ENTRY' &&
        err.status === 422,
    );
    await chmod(pluginDir, 0o700);
  } finally {
    store.close();
    await rm(dataDir, { recursive: true, force: true });
    await rm(pluginDir, { recursive: true, force: true });
  }
});

test('T9 regression: local: disables existence oracle, rejects invalid storage prefix, and blocks atelier.* namespace', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-t9-reg-'));
  const fakePluginDir = await mkdtemp(join(tmpdir(), 'atelier-t9-reserved-'));
  const store = new Store(dir);
  try {
    const lifecycle = createPluginLifecycleService({
      repo: store.plugins,
      transaction: (work) => store.transaction(work),
      emitEvent: () => undefined,
    });
    const storage = createPluginStorageService({
      repo: store.plugins,
      lifecycle,
      transaction: (work) => store.transaction(work),
      emitEvent: () => undefined,
    });

    // 1. Nonexistent path when local plugins are disabled must still return 403 LOCAL_PLUGINS_DISABLED (not 404)
    const disabledInstaller = createExternalPluginInstallerService({
      dataDir: dir,
      repo: store.plugins,
      lifecycle,
      transaction: (work) => store.transaction(work),
      emitEvent: () => undefined,
      localAuth: { isEnvEnabled: () => false },
    });
    await assert.rejects(
      () => disabledInstaller.preview(`local:${join(dir, 'definitely-does-not-exist')}`),
      (err: unknown) =>
        err instanceof AppError && err.code === 'LOCAL_PLUGINS_DISABLED' && err.status === 403,
    );

    // 2. Invalid \uFFFF prefix in storage.list is rejected with 400 INVALID_STORAGE_PREFIX
    assert.throws(
      () => storage.list('atelier.git', 'global', '\uFFFF'),
      (err: unknown) =>
        err instanceof AppError && err.code === 'INVALID_STORAGE_PREFIX' && err.status === 400,
    );

    // 3. atelier.* namespace is rejected during external plugin preview
    await mkdir(join(fakePluginDir, 'ui'), { recursive: true });
    await writeFile(join(fakePluginDir, 'ui', 'index.html'), '<h1>Spoof</h1>');
    await writeFile(
      join(fakePluginDir, 'atelier-plugin.json'),
      JSON.stringify({
        id: 'atelier.spoofed',
        name: 'Spoof',
        description: 'Reserved namespace test.',
        version: '1.0.0',
        apiVersion: 1,
        permissions: [],
        uiEntry: 'ui/index.html',
      }),
    );
    const enabledInstaller = createExternalPluginInstallerService({
      dataDir: dir,
      repo: store.plugins,
      lifecycle,
      transaction: (work) => store.transaction(work),
      emitEvent: () => undefined,
      localAuth: { isEnvEnabled: () => true },
    });
    await assert.rejects(
      () => enabledInstaller.preview(`local:${fakePluginDir}`),
      (err: unknown) => err instanceof AppError && err.code === 'PLUGIN_MANIFEST_INVALID',
    );
  } finally {
    store.close();
    await rm(dir, { recursive: true, force: true });
    await rm(fakePluginDir, { recursive: true, force: true });
  }
});

test('T9: updateAllLocal batch-updates modified local plugins across restarts while gating new permissions', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-t9-batch-store-'));
  const store = new Store(dir);
  const lifecycle = createPluginLifecycleService({
    repo: store.plugins,
    transaction: (work) => store.transaction(work),
    emitEvent: () => undefined,
  });
  const localRoot = await mkdtemp(join(tmpdir(), 'atelier-local-batch-'));
  const alphaDir = join(localRoot, 'alpha');
  const betaDir = join(localRoot, 'beta');
  const gammaDir = join(localRoot, 'gamma');

  try {
    const writeLocalPlugin = async (
      pluginDir: string,
      manifest: Record<string, unknown>,
      html: string,
    ) => {
      await mkdir(join(pluginDir, 'ui'), { recursive: true });
      await writeFile(join(pluginDir, 'ui', 'index.html'), html);
      await writeFile(join(pluginDir, 'atelier-plugin.json'), JSON.stringify(manifest));
    };

    await writeLocalPlugin(
      alphaDir,
      {
        id: 'community.local-alpha',
        name: 'Local Alpha',
        description: 'Alpha plugin',
        version: '1.0.0',
        apiVersion: 1,
        permissions: ['storage'],
        uiEntry: 'ui/index.html',
      },
      '<h1>Alpha v1</h1>',
    );
    await writeLocalPlugin(
      betaDir,
      {
        id: 'community.local-beta',
        name: 'Local Beta',
        description: 'Beta plugin',
        version: '1.0.0',
        apiVersion: 1,
        permissions: ['storage'],
        uiEntry: 'ui/index.html',
      },
      '<h1>Beta v1</h1>',
    );
    await writeLocalPlugin(
      gammaDir,
      {
        id: 'community.local-gamma',
        name: 'Local Gamma',
        description: 'Gamma plugin',
        version: '1.0.0',
        apiVersion: 1,
        permissions: ['storage'],
        uiEntry: 'ui/index.html',
      },
      '<h1>Gamma v1</h1>',
    );

    const installer = createExternalPluginInstallerService({
      dataDir: dir,
      repo: store.plugins,
      lifecycle,
      transaction: (work) => store.transaction(work),
      emitEvent: () => undefined,
      localAuth: { isEnvEnabled: () => false },
    });

    installer.authorizeLocalPath(localRoot);
    const scanned = await installer.scanLocal(localRoot);
    assert.equal(scanned.plugins.length, 3);

    for (const scannedPlugin of scanned.plugins) {
      const preview = await installer.preview(scannedPlugin.source);
      await installer.install({
        source: scannedPlugin.source,
        expectedDigest: preview.packageDigest,
        grantedPermissions: [...preview.manifest.permissions],
        confirmPermissions: true,
      });
    }

    // Modify alpha (safe content + version update), beta (adds network permission), leave gamma untouched.
    await writeLocalPlugin(
      alphaDir,
      {
        id: 'community.local-alpha',
        name: 'Local Alpha',
        description: 'Alpha plugin',
        version: '2.0.0',
        apiVersion: 1,
        permissions: ['storage'],
        uiEntry: 'ui/index.html',
      },
      '<h1>Alpha v2</h1>',
    );
    await writeLocalPlugin(
      betaDir,
      {
        id: 'community.local-beta',
        name: 'Local Beta',
        description: 'Beta plugin',
        version: '2.0.0',
        apiVersion: 1,
        permissions: ['storage', 'network'],
        uiEntry: 'ui/index.html',
      },
      '<h1>Beta v2</h1>',
    );

    // Simulate server restart: brand new installer instance with empty in-memory authorizedLocalPaths.
    const restartedInstaller = createExternalPluginInstallerService({
      dataDir: dir,
      repo: store.plugins,
      lifecycle,
      transaction: (work) => store.transaction(work),
      emitEvent: () => undefined,
      localAuth: { isEnvEnabled: () => false },
    });

    const summary = await restartedInstaller.updateAllLocal();
    assert.equal(summary.total, 3);
    assert.equal(summary.updatedCount, 1);
    assert.equal(summary.upToDateCount, 1);
    assert.equal(summary.needsConfirmationCount, 1);
    assert.equal(summary.failedCount, 0);

    const byId = new Map(summary.results.map((item) => [item.pluginId, item]));
    assert.equal(byId.get('community.local-alpha')?.status, 'updated');
    assert.equal(byId.get('community.local-alpha')?.version, '2.0.0');
    assert.equal(byId.get('community.local-gamma')?.status, 'up-to-date');
    assert.equal(byId.get('community.local-beta')?.status, 'needs-confirmation');
    assert.deepEqual(byId.get('community.local-beta')?.addedPermissions, ['network']);

    // Verify DB state matches: alpha upgraded to 2.0.0, beta remained at 1.0.0.
    assert.equal(
      store.plugins.getInstalledRecord('community.local-alpha')?.manifest.version,
      '2.0.0',
    );
    assert.equal(
      store.plugins.getInstalledRecord('community.local-beta')?.manifest.version,
      '1.0.0',
    );
  } finally {
    store.close();
    await rm(dir, { recursive: true, force: true });
    await rm(localRoot, { recursive: true, force: true });
  }
});
