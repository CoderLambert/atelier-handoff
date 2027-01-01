/**
 * @file 验证 Orca 本机短名从预览安装到项目沙箱资源访问的闭环。
 * @implementation 使用独立本机包目录、真实 SQLite Store、安装器与 HTTP 服务核对摘要同意、项目开关及卸载。
 * @updated 2027-01-01T02:18:00+08:00
 */
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createRequestHandler } from '#server/http/request-handler.js';
import { createExternalPluginAssetRoute } from '#server/http/plugins/asset-route.js';
import {
  createExternalPluginInstallerService,
  createPluginLifecycleService,
} from '#server/modules/plugins/index.js';
import { Store } from '#server/store.js';

test('Orca local catalog installs the reviewed digest and serves only enabled project assets', async () => {
  const root = await mkdtemp(join(tmpdir(), 'atelier-orca-preview-'));
  const previousRoot = process.env.ATELIER_ORCA_PLUGINS_DIR;
  const packages = join(root, 'packages');
  process.env.ATELIER_ORCA_PLUGINS_DIR = packages;
  const dataDir = join(root, 'data');
  const store = new Store(dataDir);
  const dependencies = {
    repo: store.plugins,
    transaction: <T>(work: () => T) => store.transaction(work),
    emitEvent() {},
  };
  const lifecycle = createPluginLifecycleService(dependencies);
  const installer = createExternalPluginInstallerService({
    ...dependencies,
    lifecycle,
    dataDir,
    localAuth: { isEnvEnabled: () => false },
  });
  const handler = createRequestHandler({
    root,
    csrfToken: 'test',
    isShuttingDown: () => false,
    routes: [createExternalPluginAssetRoute(lifecycle)],
  });
  const server = createServer(handler);
  try {
    const src = join(packages, 'draw');
    const id = 'orca.excalidraw';
    const source = 'local:orca/draw';
    await assert.rejects(installer.preview(source), { code: 'ORCA_PACKAGE_NOT_FOUND' });
    await mkdir(join(src, 'orca'), { recursive: true });
    const manifest = {
      id,
      name: 'Test drawing',
      description: 'Local catalog test',
      version: '1.0.0',
      apiVersion: 1,
      trustLevel: 'trusted-host',
      permissions: ['storage'],
      uiEntry: 'orca/index.html',
      uiBundle: 'host.mjs',
      contributes: {},
    };
    await writeFile(join(src, 'atelier-plugin.json'), JSON.stringify(manifest));
    await writeFile(join(src, 'orca/index.html'), '<!doctype html>');
    await writeFile(join(src, 'host.mjs'), 'export function activate() {}');
    await assert.rejects(installer.preview('local:' + src), { code: 'LOCAL_PLUGINS_DISABLED' });
    const preview = await installer.preview(source);
    assert.equal(preview.manifest.id, id);
    const request = {
      source,
      grantedPermissions: preview.manifest.permissions,
      expectedDigest: preview.packageDigest,
      confirmPermissions: true as const,
    };
    await lifecycle.updateTrustPolicy({ allowTrustedHostPlugins: true });
    await assert.rejects(installer.install(request), {
      code: 'PLUGIN_TRUST_CONFIRMATION_REQUIRED',
    });
    await installer.install({ ...request, confirmTrustedHost: true });
    await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready));
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const base = `http://127.0.0.1:${address.port}/plugin-assets/${id}/local-${preview.packageDigest.slice(0, 16)}`;
    const url = base + '/orca/@project-a/index.html';
    const ok = await fetch(url);
    assert.equal(ok.status, 200);
    assert.equal(await ok.text(), '<!doctype html>');
    assert.match(ok.headers.get('content-security-policy') ?? '', /sandbox allow-scripts/u);
    assert.equal((await fetch(base + '/host.mjs')).status, 403);
    await lifecycle.updatePreference({ pluginId: id, projectId: 'project-a', enabled: false });
    assert.equal((await fetch(url)).status, 403);
    assert.equal((await fetch(base + '/orca/@project-b/index.html')).status, 200);
    await installer.uninstall(id);
    assert.equal((await fetch(url)).status, 404);
  } finally {
    if (previousRoot === undefined) delete process.env.ATELIER_ORCA_PLUGINS_DIR;
    else process.env.ATELIER_ORCA_PLUGINS_DIR = previousRoot;
    if (server.listening) await new Promise<void>((done) => server.close(() => done()));
    store.close();
    await rm(root, { recursive: true, force: true });
  }
});
