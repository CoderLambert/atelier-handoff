/**
 * @file 验证 Phase M2a：静态 Import Map + 精确 sha256 CSP、同源 React 虚拟模块、Tier 2 四重门禁资产路由、Desktop Pairing 与 Origin: null 拒止、/plugin-assets 跨轨拦截，以及 M1 损坏主密钥防覆盖回归。
 * @implementation 通过内存 stub 与真实 HTTP 服务器端到端验证请求头、状态码、错误码、Orca 项目级公开沙箱资产与符号链接边界。
 * @updated 2027-01-01T02:12:18+08:00
 */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { desktopPairingHeader } from '#shared/desktop/host.js';
import type { InstalledExternalPlugin, PluginPreferences } from '#shared/plugins/index.js';
import {
  buildClientCsp,
  PLUGIN_IMPORT_MAP_CANONICAL_JSON,
  resolveImportMapCspHash,
} from '#server/client-assets.js';
import { createExternalPluginAssetRoute } from '#server/http/plugins/asset-route.js';
import { createPluginRoutes } from '#server/http/plugins/routes.js';
import { createRequestHandler } from '#server/http/request-handler.js';
import type {
  ExternalPluginInstallerService,
  InstalledExternalPluginRecord,
  PluginLifecycleService,
  PluginStorageService,
} from '#server/modules/plugins/index.js';
import { createPluginHostCredentialsAdapter } from '#server/runtime/plugin-host-services.js';

const DIGEST_A = 'a'.repeat(64);
const DIGEST_B = 'b'.repeat(64);

function makeInstalledRecord(
  installDir: string,
  overrides: Partial<InstalledExternalPluginRecord> = {},
): InstalledExternalPluginRecord {
  const id = overrides.id ?? 'community.ide-explorer';
  const trustLevel = overrides.trustLevel ?? 'trusted-host';
  const packageDigest = overrides.packageDigest ?? DIGEST_A;
  return {
    id,
    manifest: {
      id,
      name: 'IDE Explorer',
      description: 'Trusted host test plugin',
      version: '1.0.0',
      apiVersion: 1,
      trustLevel,
      icon: 'puzzle',
      defaultEnabled: true,
      permissions: ['workspace-fs:read'],
      uiEntry: 'ui/index.html',
      uiBundle: trustLevel === 'trusted-host' ? 'dist/client/index.mjs' : undefined,
      contributes: {},
    },
    source: { kind: 'local', path: installDir },
    packageDigest,
    grantedPermissions: ['workspace-fs:read'],
    trustLevel,
    trustedApprovedAt: trustLevel === 'trusted-host' ? '2026-12-17T00:00:00.000Z' : undefined,
    trustedApprovedDigest: trustLevel === 'trusted-host' ? packageDigest : undefined,
    installedAt: '2026-12-17T00:00:00.000Z',
    updatedAt: '2026-12-17T00:00:00.000Z',
    installDir,
    ...overrides,
  };
}

test('M2a: index.html static importmap produces exact sha256 CSP without unsafe-inline', async () => {
  const html = await readFile(join(process.cwd(), 'frontend/index.html'), 'utf8');
  const importMapMatch = /<script\s+type="importmap">([\s\S]*?)<\/script>/u.exec(html);
  assert.ok(importMapMatch?.[1]);
  assert.deepEqual(JSON.parse(importMapMatch[1]), JSON.parse(PLUGIN_IMPORT_MAP_CANONICAL_JSON));

  const hash = resolveImportMapCspHash(html);
  assert.match(hash, /^'sha256-[A-Za-z0-9+/=]+'$/u);

  const csp = buildClientCsp(hash);
  assert.ok(csp.includes(`script-src 'self' ${hash}`));
  assert.ok(csp.includes("font-src 'self' data:"));
  assert.equal(/script-src[^;]*unsafe-inline/u.test(csp), false);
  assert.equal(resolveImportMapCspHash(html.replace(/\n/gu, '\r\n')), hash);
  assert.equal(resolveImportMapCspHash(html.replace('type="importmap"', 'type=importmap')), hash);
});

test('M2a: runtime-shims, trusted-assets 4 gates, Desktop Pairing, Origin: null, symlink, and /plugin-assets isolation', async () => {
  const workDir = await mkdtemp(join(tmpdir(), 'atelier-m2a-http-'));
  try {
    const trustedDir = join(workDir, 'trusted-plugin');
    const sandboxDir = join(workDir, 'sandbox-plugin');
    const outsideSecret = join(workDir, 'outside.txt');
    await mkdir(join(trustedDir, 'dist/client'), { recursive: true });
    await mkdir(join(sandboxDir, 'ui'), { recursive: true });
    await writeFile(join(trustedDir, 'dist/client/index.mjs'), 'export function activate() {}\n');
    await writeFile(join(trustedDir, 'dist/client/chunk.mjs'), 'export const helper = 1;\n');
    await writeFile(
      join(trustedDir, 'dist/client/icon.svg'),
      '<svg xmlns="http://www.w3.org/2000/svg"></svg>\n',
    );
    await writeFile(join(sandboxDir, 'ui/index.html'), '<h1>sandbox</h1>\n');
    const outsideDir = join(workDir, 'outside-dir');
    await mkdir(outsideDir, { recursive: true });
    await writeFile(outsideSecret, 'TOP_SECRET\n');
    await writeFile(join(outsideDir, 'index.mjs'), 'export const leaked = true;\n');
    await symlink(outsideSecret, join(trustedDir, 'dist/client/escape.mjs'));
    await symlink(outsideDir, join(trustedDir, 'dist/symlink-dir'));

    let prefs: PluginPreferences = {
      version: 1,
      allowTrustedHostPlugins: false,
      global: {},
      byProject: {},
    };
    const records = new Map<string, InstalledExternalPluginRecord>([
      ['community.ide-explorer', makeInstalledRecord(trustedDir)],
      [
        'community.sandbox-widget',
        makeInstalledRecord(sandboxDir, {
          id: 'community.sandbox-widget',
          trustLevel: 'sandboxed',
          trustedApprovedAt: undefined,
          trustedApprovedDigest: undefined,
        }),
      ],
    ]);
    let enabledOverride = true;
    const projectScopedEnabled = new Map<string, boolean>();

    const lifecycle = {
      readPreferences: () => prefs,
      listInstalled: () => [...records.values()] as InstalledExternalPlugin[],
      getInstalledRecord: (id: string) => records.get(id),
      isEnabled: (id: string, projectId?: string | null) => {
        if (!records.has(id)) return false;
        if (projectScopedEnabled.size > 0) {
          return projectId ? Boolean(projectScopedEnabled.get(projectId)) : false;
        }
        return enabledOverride;
      },
    } as unknown as PluginLifecycleService;

    const pairingToken = 'pairing-secret-token-m2a';
    const handler = createRequestHandler({
      root: workDir,
      csrfToken: 'csrf-token-m2a',
      desktopPairing: pairingToken,
      isShuttingDown: () => false,
      routes: [
        createExternalPluginAssetRoute(lifecycle),
        createPluginRoutes({
          lifecycle,
          storage: {} as PluginStorageService,
          installer: {} as ExternalPluginInstallerService,
          isShuttingDown: () => false,
        }),
      ],
    });

    const server = createServer((req, res) => {
      void handler(req, res);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const baseUrl = `http://127.0.0.1:${address.port}`;

    try {
      // 1. Runtime shims work with pairing and enforce same-origin CORP.
      const shimRes = await fetch(`${baseUrl}/api/plugins/runtime-shims/react.mjs`, {
        headers: { [desktopPairingHeader]: pairingToken },
      });
      assert.equal(shimRes.status, 200);
      assert.equal(shimRes.headers.get('cross-origin-resource-policy'), 'same-origin');
      const shimText = await shimRes.text();
      assert.ok(shimText.includes('__ATELIER_PLUGIN_RUNTIME__'));
      assert.ok(shimText.includes('useState'));

      const jsxShimRes = await fetch(`${baseUrl}/api/plugins/runtime-shims/jsx-runtime.mjs`, {
        headers: { [desktopPairingHeader]: pairingToken },
      });
      assert.equal(jsxShimRes.status, 200);

      const domShimRes = await fetch(`${baseUrl}/api/plugins/runtime-shims/react-dom.mjs`, {
        headers: { [desktopPairingHeader]: pairingToken },
      });
      assert.equal(domShimRes.status, 200);
      assert.equal(domShimRes.headers.get('cross-origin-resource-policy'), 'same-origin');
      const domShimText = await domShimRes.text();
      assert.ok(domShimText.includes('createPortal'));
      assert.ok(domShimText.includes('flushSync'));

      const unknownShimRes = await fetch(`${baseUrl}/api/plugins/runtime-shims/unknown.mjs`, {
        headers: { [desktopPairingHeader]: pairingToken },
      });
      assert.equal(unknownShimRes.status, 404);

      const trustedUrl = `${baseUrl}/api/plugins/community.ide-explorer/trusted-assets/local/dist/client/index.mjs`;

      // 2. Missing Desktop Pairing header -> 403 DESKTOP_PAIRING_REQUIRED.
      const noPairRes = await fetch(trustedUrl);
      assert.equal(noPairRes.status, 403);
      assert.equal((await noPairRes.json()).error.code, 'DESKTOP_PAIRING_REQUIRED');

      // 3. Opaque Origin: null rejected on /api/.../trusted-assets -> 403 ORIGIN_DENIED.
      const opaqueRes = await fetch(trustedUrl, {
        headers: { [desktopPairingHeader]: pairingToken, origin: 'null' },
      });
      assert.equal(opaqueRes.status, 403);
      assert.equal((await opaqueRes.json()).error.code, 'ORIGIN_DENIED');

      // 4. Gate 1: allowTrustedHostPlugins === false -> 403 PLUGIN_TRUST_REQUIRED.
      const gate1Res = await fetch(trustedUrl, {
        headers: { [desktopPairingHeader]: pairingToken },
      });
      assert.equal(gate1Res.status, 403);
      assert.equal((await gate1Res.json()).error.code, 'PLUGIN_TRUST_REQUIRED');

      // Enable global trust switch.
      prefs = { ...prefs, allowTrustedHostPlugins: true };

      // 5. Gate 2: sandboxed plugin on trusted-assets -> 403 PLUGIN_ASSET_FORBIDDEN.
      const sandboxOnTrustedRes = await fetch(
        `${baseUrl}/api/plugins/community.sandbox-widget/trusted-assets/local/ui/index.html`,
        { headers: { [desktopPairingHeader]: pairingToken } },
      );
      assert.equal(sandboxOnTrustedRes.status, 403);
      assert.equal((await sandboxOnTrustedRes.json()).error.code, 'PLUGIN_ASSET_FORBIDDEN');

      // 6. Gate 3: mismatched trustedApprovedDigest -> 403 PLUGIN_TRUST_REQUIRED.
      records.set(
        'community.ide-explorer',
        makeInstalledRecord(trustedDir, { trustedApprovedDigest: DIGEST_B }),
      );
      const badDigestRes = await fetch(trustedUrl, {
        headers: { [desktopPairingHeader]: pairingToken },
      });
      assert.equal(badDigestRes.status, 403);
      assert.equal((await badDigestRes.json()).error.code, 'PLUGIN_TRUST_REQUIRED');
      records.set('community.ide-explorer', makeInstalledRecord(trustedDir));

      // 7. Gate 4: disabled plugin -> 403 PLUGIN_DISABLED.
      enabledOverride = false;
      const disabledRes = await fetch(trustedUrl, {
        headers: { [desktopPairingHeader]: pairingToken },
      });
      assert.equal(disabledRes.status, 403);
      assert.equal((await disabledRes.json()).error.code, 'PLUGIN_DISABLED');
      enabledOverride = true;

      // 8. File & intermediate directory symlink escape -> 403 PLUGIN_ASSET_FORBIDDEN.
      const symlinkRes = await fetch(
        `${baseUrl}/api/plugins/community.ide-explorer/trusted-assets/local/dist/client/escape.mjs`,
        { headers: { [desktopPairingHeader]: pairingToken } },
      );
      assert.equal(symlinkRes.status, 403);
      assert.equal((await symlinkRes.json()).error.code, 'PLUGIN_ASSET_FORBIDDEN');
      const dirSymlinkRes = await fetch(
        `${baseUrl}/api/plugins/community.ide-explorer/trusted-assets/local/dist/symlink-dir/index.mjs`,
        { headers: { [desktopPairingHeader]: pairingToken } },
      );
      assert.equal(dirSymlinkRes.status, 403);
      assert.equal((await dirSymlinkRes.json()).error.code, 'PLUGIN_ASSET_FORBIDDEN');

      // 9. Valid trusted-assets request (including local-<digest16> versionKey, project-scoped relative chunks, and SVG sandbox CSP).
      const okRes = await fetch(trustedUrl, {
        headers: { [desktopPairingHeader]: pairingToken },
      });
      assert.equal(okRes.status, 200);
      assert.equal(okRes.headers.get('cross-origin-resource-policy'), 'same-origin');
      assert.equal(okRes.headers.get('access-control-allow-origin'), null);
      assert.equal(await okRes.text(), 'export function activate() {}\n');

      const localDigestVersionKey = `local-${DIGEST_A.slice(0, 16)}`;
      const digestKeyRes = await fetch(
        `${baseUrl}/api/plugins/community.ide-explorer/trusted-assets/${localDigestVersionKey}/dist/client/index.mjs`,
        { headers: { [desktopPairingHeader]: pairingToken } },
      );
      assert.equal(digestKeyRes.status, 200);

      const svgRes = await fetch(
        `${baseUrl}/api/plugins/community.ide-explorer/trusted-assets/${localDigestVersionKey}/dist/client/icon.svg`,
        { headers: { [desktopPairingHeader]: pairingToken } },
      );
      assert.equal(svgRes.status, 200);
      assert.ok(svgRes.headers.get('content-security-policy')?.includes('sandbox'));

      // 9b. Globally disabled + byProject['proj-1'] enabled: entry ?projectId=proj-1 and relative chunk.mjs (no query) succeed, ?projectId=proj-2 fails.
      prefs = {
        ...prefs,
        global: { 'community.ide-explorer': false },
        byProject: { 'proj-1': { 'community.ide-explorer': true } },
      };
      projectScopedEnabled.set('proj-1', true);
      const proj1EntryRes = await fetch(
        `${baseUrl}/api/plugins/community.ide-explorer/trusted-assets/${localDigestVersionKey}/dist/client/index.mjs?projectId=proj-1`,
        { headers: { [desktopPairingHeader]: pairingToken } },
      );
      assert.equal(proj1EntryRes.status, 200);

      const proj2EntryRes = await fetch(
        `${baseUrl}/api/plugins/community.ide-explorer/trusted-assets/${localDigestVersionKey}/dist/client/index.mjs?projectId=proj-2`,
        { headers: { [desktopPairingHeader]: pairingToken } },
      );
      assert.equal(proj2EntryRes.status, 403);
      assert.equal((await proj2EntryRes.json()).error.code, 'PLUGIN_DISABLED');

      const relativeChunkRes = await fetch(
        `${baseUrl}/api/plugins/community.ide-explorer/trusted-assets/${localDigestVersionKey}/dist/client/chunk.mjs`,
        { headers: { [desktopPairingHeader]: pairingToken } },
      );
      assert.equal(relativeChunkRes.status, 200);
      assert.equal(await relativeChunkRes.text(), 'export const helper = 1;\n');

      projectScopedEnabled.set('proj-1', false);
      const relativeChunkDisabledRes = await fetch(
        `${baseUrl}/api/plugins/community.ide-explorer/trusted-assets/${localDigestVersionKey}/dist/client/chunk.mjs`,
        { headers: { [desktopPairingHeader]: pairingToken } },
      );
      assert.equal(relativeChunkDisabledRes.status, 403);
      assert.equal((await relativeChunkDisabledRes.json()).error.code, 'PLUGIN_DISABLED');
      projectScopedEnabled.clear();
      prefs = { ...prefs, global: {}, byProject: {} };

      // 10. Public /plugin-assets rejects trusted-host plugin with 403 PLUGIN_ASSET_FORBIDDEN.
      const publicTrustedRes = await fetch(
        `${baseUrl}/plugin-assets/community.ide-explorer/local/dist/client/index.mjs`,
        { headers: { origin: 'null' } },
      );
      assert.equal(publicTrustedRes.status, 403);
      assert.equal((await publicTrustedRes.json()).error.code, 'PLUGIN_ASSET_FORBIDDEN');

      const orcaId = 'orca.excalidraw';
      const orca = makeInstalledRecord(trustedDir, { id: orcaId });
      await mkdir(join(trustedDir, 'orca'));
      await writeFile(join(trustedDir, 'orca/index.html'), '<!doctype html>');
      records.set(orcaId, orca);
      const orcaBase = `${baseUrl}/plugin-assets/${orcaId}/${localDigestVersionKey}`;
      const orcaEntry = `${orcaBase}/orca/@proj-1/index.html`;
      projectScopedEnabled.set('proj-1', true);
      const orcaRes = await fetch(orcaEntry);
      assert.equal(orcaRes.status, 200);
      assert.equal(await orcaRes.text(), '<!doctype html>');
      const orcaCsp = orcaRes.headers.get('content-security-policy') || '';
      assert.ok(orcaCsp.includes('sandbox allow-scripts'));
      assert.ok(orcaCsp.includes("connect-src 'none'"));
      assert.ok(orcaCsp.includes(`script-src ${orcaBase}/orca/@proj-1/`));
      assert.ok(!orcaCsp.includes('allow-same-origin'));
      assert.equal((await fetch(`${orcaBase}/orca/@proj-2/index.html`)).status, 403);
      assert.equal((await fetch(`${orcaBase}/dist/client/index.mjs`)).status, 403);
      assert.equal((await fetch(orcaEntry.replace(localDigestVersionKey, 'local'))).status, 404);
      prefs = { ...prefs, allowTrustedHostPlugins: false };
      assert.equal((await fetch(orcaEntry)).status, 403);
      prefs = { ...prefs, allowTrustedHostPlugins: true };
      records.set(orcaId, { ...orca, trustedApprovedDigest: DIGEST_B });
      assert.equal((await fetch(orcaEntry)).status, 403);
      records.delete(orcaId);
      assert.equal((await fetch(orcaEntry)).status, 404);
      projectScopedEnabled.clear();

      // 11. Encoded traversal (%2e%2e normalized away -> 404; ..%2f decoded segment -> 403 PLUGIN_ASSET_FORBIDDEN).
      const normalizedTraversalRes = await fetch(
        `${baseUrl}/api/plugins/community.ide-explorer/trusted-assets/local/%2e%2e/outside.txt`,
        { headers: { [desktopPairingHeader]: pairingToken } },
      );
      assert.equal(normalizedTraversalRes.status, 404);
      const slashTraversalRes = await fetch(
        `${baseUrl}/api/plugins/community.ide-explorer/trusted-assets/local/..%2foutside.txt`,
        { headers: { [desktopPairingHeader]: pairingToken } },
      );
      assert.equal(slashTraversalRes.status, 403);
      assert.equal((await slashTraversalRes.json()).error.code, 'PLUGIN_ASSET_FORBIDDEN');

      // 12. Deleted installDir returns 404 NOT_FOUND instead of 500.
      records.set('community.ide-explorer', makeInstalledRecord(join(workDir, 'deleted-dir')));
      const missingDirRes = await fetch(trustedUrl, {
        headers: { [desktopPairingHeader]: pairingToken },
      });
      assert.equal(missingDirRes.status, 404);
      assert.equal((await missingDirRes.json()).error.code, 'NOT_FOUND');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
});

test('M1 regression: corrupted .plugin-master.key fails closed without overwriting file on disk', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'atelier-corrupt-master-key-'));
  try {
    const keyPath = join(dataDir, '.plugin-master.key');
    const corruptedContent = 'not-a-valid-64-hex-key';
    await writeFile(keyPath, corruptedContent, { mode: 0o600 });

    const adapter = createPluginHostCredentialsAdapter({ dataDir, env: {} });
    try {
      await assert.rejects(
        () => adapter.set('community.ide-explorer', 'api-token', 'secret-value-1234'),
        (error: unknown) => {
          assert.ok(error instanceof Error);
          return true;
        },
      );
      const afterContent = await readFile(keyPath, 'utf8');
      assert.equal(afterContent, corruptedContent);
    } finally {
      adapter.dispose();
    }
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
});
