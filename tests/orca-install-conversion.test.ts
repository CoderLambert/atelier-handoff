/**
 * @file Exercises converted Orca packages through the real installer and SQLite store.
 * @implementation Covers source identity, preview consent, immutable verification, active updates, restart and uninstall.
 * @updated 2027-01-01T02:51:00+08:00
 */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { Store } from '#server/store.js';
import {
  createExternalPluginInstallerService,
  createPluginLifecycleService,
} from '#server/modules/plugins/index.js';
import { gitBlobSha1 } from '#server/modules/plugins/external/package-validator.js';
import { checkOrcaIdentity } from '#server/modules/plugins/external/remote-package.js';
import type { GithubRead } from '#server/modules/plugins/orca/github-read.js';
import { githubPluginVersionKey } from '#shared/plugins/external-manifest.js';
const commit = 'a'.repeat(40),
  next = 'b'.repeat(40),
  tree = 'c'.repeat(40);
const source = 'orca:https://github.com/demo/theme';
const toBytes = (x: unknown) => Buffer.from(JSON.stringify(x));
test('reviewed source protocol, commit, derived permissions and digest survive updates and restart', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'orca-conversion-test-'));
  let store = new Store(root);
  t.after(async () => {
    store.close();
    await rm(root, { recursive: true, force: true });
  });
  let active = commit;
  let mismatch = false;
  let large = false;
  let files = new Map<string, Buffer>();
  const read: GithubRead = async (url) => {
    if (url.endsWith('/commits/HEAD') || url.includes('/git/commits/')) {
      const revision = url.includes('/git/commits/') ? url.slice(-40) : active;
      files = new Map([
        [
          'orca-plugin.json',
          toBytes({
            manifestVersion: 2,
            id: 'field-test',
            version: revision === commit ? '1.0.0' : '1.1.0',
            name: 'Field test',
            description: 'Test theme',
            execution: 'data',
            capabilities: [],
            contributes: {
              themes: [{ id: 'field-test', title: 'Field test', path: 'themes/test.json' }],
            },
          }),
        ],
        [
          'themes/test.json',
          toBytes({
            schemaVersion: 1,
            base: 'dark',
            tokens: { '--background': '#263443', '--foreground': '#E2ECEC' },
          }),
        ],
      ]);
      return toBytes(
        url.includes('/git/commits/')
          ? { sha: revision, tree: { sha: tree } }
          : { sha: revision, commit: { tree: { sha: tree } } },
      );
    }
    if (url.includes('/git/trees/'))
      return toBytes({
        sha: tree,
        truncated: false,
        tree: [
          ...[...files].map(([path, b]) => ({
            path,
            type: 'blob',
            mode: '100644',
            size: b.length,
            sha: gitBlobSha1(b),
          })),
          ...(large
            ? [{ path: 'extra.js', type: 'blob', mode: '100644', size: 4000000, sha: next }]
            : []),
        ],
      });
    const file = files.get(url.split('/').slice(6).join('/'));
    assert.ok(file, 'unexpected raw URL ' + url);
    return mismatch ? Buffer.alloc(file.length) : file;
  };
  function setup() {
    const deps = {
      repo: store.plugins,
      transaction: <T>(fn: () => T) => store.transaction(fn),
      emitEvent() {},
    };
    const lifecycle = createPluginLifecycleService(deps);
    return {
      lifecycle,
      installer: createExternalPluginInstallerService({
        ...deps,
        lifecycle,
        dataDir: root,
        orcaRead: read,
      }),
    };
  }
  let { lifecycle, installer } = setup();
  const preview = await installer.preview(source);
  assert.equal(preview.source.kind, 'github');
  assert.ok(preview.source.kind === 'github' && preview.source.orca);
  const request = {
    source,
    expectedCommitSha: commit,
    expectedDigest: preview.packageDigest,
    grantedPermissions: preview.manifest.permissions,
    confirmPermissions: true as const,
    confirmTrustedHost: true,
  };
  await assert.rejects(installer.install({ ...request, expectedCommitSha: next }), {
    code: 'PLUGIN_SOURCE_CHANGED',
  });
  await assert.rejects(installer.install({ ...request, expectedDigest: '0'.repeat(64) }), {
    code: 'PLUGIN_SOURCE_CHANGED',
  });
  mismatch = true;
  await assert.rejects(installer.install(request), { code: 'ORCA_SOURCE_CHANGED' });
  mismatch = false;
  large = true;
  await assert.rejects(installer.preview(source), { code: 'ORCA_NOT_INSTALLABLE' });
  large = false;
  await lifecycle.updateTrustPolicy({ allowTrustedHostPlugins: true });
  const installed = (await installer.install(request)).installed;
  const dir = join(
    root,
    'plugins',
    installed.id,
    githubPluginVersionKey(preview.source, preview.packageDigest),
  );
  assert.ok(existsSync(join(dir, 'atelier-plugin.json')));
  assert.throws(
    () => checkOrcaIdentity(installed.id, { kind: 'local', path: root }, installed.source),
    { code: 'PLUGIN_SOURCE_CONFLICT' },
  );
  store.close();
  store = new Store(root);
  ({ lifecycle, installer } = setup());
  assert.equal((await installer.checkUpdate(installed.id)).hasUpdate, false);
  active = next;
  const update = await installer.checkUpdate(installed.id);
  assert.equal(update.hasUpdate, true);
  assert.ok(update.preview);
  await installer.install({
    ...request,
    expectedCommitSha: next,
    expectedDigest: update.preview.packageDigest,
  });
  assert.equal(existsSync(dir), false);
  assert.equal(lifecycle.getInstalledRecord(installed.id)?.manifest.version, '1.1.0');
  await installer.uninstall(installed.id);
  assert.equal(lifecycle.getInstalledRecord(installed.id), undefined);
});
