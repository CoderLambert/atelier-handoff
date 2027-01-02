/**
 * @file 验证 Wave 3 T10：Host SDK 声明式能力矩阵、跨插件可见性、trusted-loader 生命周期修复、服务端原子安装/AAD/资产路由加固及 code-explorer-ide Worker 防护。
 * @implementation 覆盖 shared/plugins/capabilities、前端 Host SDK（trusted-loader/cross-plugin-bus/workbench-bridge/workbench-shell）、服务端（package-validator/trusted-asset-route/plugin-host-services）与 code-explorer-ide Worker 的安全与生命周期回归测试。
 * @updated 2026-12-26T03:42:00-06:00
 */
import assert from 'node:assert/strict';
import { createCipheriv, randomBytes } from 'node:crypto';
import { fork, spawnSync } from 'node:child_process';
import {
  copyFile,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rename,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { AppError } from '#shared/errors.js';
import {
  DEFAULT_PLUGIN_EXECUTION_POLICY,
  PLUGIN_CAPABILITY_MATRIX,
  evaluatePluginCapability,
} from '#shared/plugins/index.js';
import {
  parseAndValidatePluginManifest,
  writePluginPackageAtomically,
} from '#server/modules/plugins/external/package-validator.js';
import { createTrustedPluginAssetRoute } from '#server/http/plugins/trusted-asset-route.js';
import {
  createPluginHostCredentialsAdapter,
  createPluginHostFsAdapter,
  createPluginHostWorkspaceAdapter,
} from '#server/runtime/plugin-host-services.js';
import type { PluginLifecycleService } from '#server/modules/plugins/index.js';
import {
  buildSearchRegex,
  compileGlobPattern,
} from '../../examples/plugins/code-explorer-ide/src/worker/search-utils.js';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

function runFrontendTsCheck(scriptSource: string): void {
  const result = spawnSync(
    process.execPath,
    [
      '--import',
      'tsx',
      '--import',
      './scripts/test-css-hook.mts',
      '--input-type=module',
      '-e',
      scriptSource,
    ],
    {
      cwd: REPO_ROOT,
      encoding: 'utf8',
      env: {
        ...process.env,
        TSX_TSCONFIG_PATH: 'frontend/tsconfig.json',
      },
    },
  );
  if (result.status !== 0) {
    assert.fail(
      `Frontend script failed (exit ${String(result.status)}):\nSTDOUT:\n${result.stdout}\nSTDERR:\n${result.stderr}`,
    );
  }
}

test('T10.1 shared/plugins/capabilities enforces Fail-Closed permissions and active-only projectScope', () => {
  assert.equal(DEFAULT_PLUGIN_EXECUTION_POLICY.aadPrefix, 'atelier-plugin-cred-v1');
  assert.equal(DEFAULT_PLUGIN_EXECUTION_POLICY.blockCloudMetadata, true);
  assert.ok(PLUGIN_CAPABILITY_MATRIX['workbench.files.readContent']);
  assert.ok(PLUGIN_CAPABILITY_MATRIX['workbench.files.saveContent']);
  assert.ok(PLUGIN_CAPABILITY_MATRIX['workbench.files.getRawUrl']);
  assert.ok(PLUGIN_CAPABILITY_MATRIX['workbench.git.openDiff']);
  assert.ok(PLUGIN_CAPABILITY_MATRIX['workbench.browser.openUrl']);
  assert.ok(PLUGIN_CAPABILITY_MATRIX['workbench.setEditorKeymapMode']);

  // Unknown capability fails closed.
  const unknownResult = evaluatePluginCapability('workbench.unknown.op', {
    pluginId: 'community.demo',
    grantedPermissions: new Set(['workspace-fs:read', 'workspace-fs:write']),
    activeProjectId: 'proj-1',
  });
  assert.equal(unknownResult.allowed, false);

  // Missing required permission fails closed.
  const missingPerm = evaluatePluginCapability('workbench.files.saveContent', {
    pluginId: 'community.demo',
    grantedPermissions: new Set(['workspace-fs:read']),
    activeProjectId: 'proj-1',
    requestedProjectId: 'proj-1',
  });
  assert.equal(missingPerm.allowed, false);

  // Cross-project request violates active-only policy.
  const wrongProject = evaluatePluginCapability('workbench.files.readContent', {
    pluginId: 'community.demo',
    grantedPermissions: new Set(['workspace-fs:read']),
    activeProjectId: 'proj-1',
    requestedProjectId: 'proj-2',
  });
  assert.equal(wrongProject.allowed, false);

  // Matching permission and active project succeeds.
  const ok = evaluatePluginCapability('workbench.files.readContent', {
    pluginId: 'community.demo',
    grantedPermissions: new Set(['workspace-fs:read']),
    activeProjectId: 'proj-1',
    requestedProjectId: 'proj-1',
  });
  assert.equal(ok.allowed, true);
});

test('T10.2 frontend Host SDK guards capabilities, sanitizes paths/ESC, fixes lifecycle leaks, and enforces cross-plugin visibility', () => {
  runFrontendTsCheck(`
    import assert from 'node:assert/strict';
    import { TrustedHostPluginLoader } from './frontend/src/app/plugins/host-sdk/trusted-loader.ts';
    import { CrossPluginBus } from './frontend/src/app/plugins/host-sdk/cross-plugin-bus.ts';
    import { TrustedPluginContributionRegistry } from './frontend/src/app/plugins/host-sdk/slot-registry.ts';
    import {
      sanitizeWorkbenchTerminalCommand,
      workbenchPluginBridge,
    } from './frontend/src/app/plugins/host-sdk/workbench-bridge.ts';
    import { HostToastStore } from './frontend/src/components/ui/toast-store.ts';

    // 1. workbench-bridge rejects ESC (\\x1b) and control characters
    assert.equal(sanitizeWorkbenchTerminalCommand('echo \\x1b[31mhi'), null);
    assert.equal(sanitizeWorkbenchTerminalCommand('echo \\x07bell'), null);
    assert.equal(sanitizeWorkbenchTerminalCommand('echo hello'), 'echo hello');

    let providerRunCalls = 0;
    const unregBridge = workbenchPluginBridge.register({
      getActiveSessionId: () => 'sess-1',
      getActiveProjectId: () => 'proj-1',
      getModuleStatus: () => ({ enabled: true, availability: 'available' }),
      openPanel: async () => ({ ok: true, data: undefined }),
      insertToComposer: async () => ({ ok: true, data: undefined }),
      runInTerminal: async () => {
        providerRunCalls += 1;
        return { ok: true, data: { terminalId: 't1', reused: false } };
      },
      openGitPanel: async () => ({ ok: true, data: undefined }),
      openGitDiff: async () => ({ ok: true, data: undefined }),
      openBrowserUrl: async () => ({ ok: true, data: undefined }),
    });

    const escRes = await workbenchPluginBridge.runInTerminal('community.a', { command: 'ls \\x1b]0;pwn\\x07' });
    assert.equal(escRes.ok, false);
    if (!escRes.ok) assert.equal(escRes.reason, 'invalid-target');
    assert.equal(providerRunCalls, 0);

    // 2. CrossPluginBus visibility defaults to 'internal' and enforces callerPluginId
    const bus = new CrossPluginBus();
    const reg = new TrustedPluginContributionRegistry();
    reg.registerCommand('plugin.a', {
      id: 'secretCmd',
      title: 'Secret',
      run: () => 'secret-result',
    });
    reg.registerCommand('plugin.a', {
      id: 'publicCmd',
      title: 'Public',
      run: () => 'public-result',
    });
    bus.setCommandVisibility('plugin.a', 'publicCmd', 'public');

    // Cross-plugin caller cannot see or execute internal command
    assert.equal(bus.isCommandAvailable('plugin.a:secretCmd', { registry: reg, callerPluginId: 'plugin.b' }), false);
    assert.deepEqual(
      await bus.executeCommand('plugin.a:secretCmd', undefined, { registry: reg, callerPluginId: 'plugin.b' }),
      { ok: false, reason: 'unavailable' },
    );
    assert.deepEqual(
      bus.listAvailableCommands({ registry: reg, callerPluginId: 'plugin.b' }).map((c) => c.qualifiedId),
      ['plugin.a:publicCmd'],
    );
    // Same plugin can execute its own internal command
    assert.deepEqual(
      await bus.executeCommand('plugin.a:secretCmd', undefined, { registry: reg, callerPluginId: 'plugin.a' }),
      { ok: true, data: 'secret-result' },
    );
    // Cross-plugin caller can execute public command
    assert.deepEqual(
      await bus.executeCommand('plugin.a:publicCmd', undefined, { registry: reg, callerPluginId: 'plugin.b' }),
      { ok: true, data: 'public-result' },
    );

    // Events default to internal for cross-plugin subscribers
    const gotEvents = [];
    bus.onEvent('plugin.a:priv', (p) => gotEvents.push(['b-priv', p]), { subscriberPluginId: 'plugin.b' });
    bus.onEvent('plugin.a:priv', (p) => gotEvents.push(['a-priv', p]), { subscriberPluginId: 'plugin.a' });
    bus.onEvent('plugin.a:pub', (p) => gotEvents.push(['b-pub', p]), { subscriberPluginId: 'plugin.b' });
    bus.emitEvent('plugin.a', 'priv', 1);
    bus.emitEvent('plugin.a', 'pub', 2, { visibility: 'public' });
    assert.deepEqual(gotEvents, [['a-priv', 1], ['b-pub', 2]]);

    // 3. TrustedHostPluginLoader Fail-Closed capability guards + lifecycle fixes
    const toastStore = new HostToastStore();
    const loaderRegistry = new TrustedPluginContributionRegistry();
    const loaderBus = new CrossPluginBus();
    const captured = {};
    let reloadCount = 0;
    let shouldFailImport = true;

    const loader = new TrustedHostPluginLoader({
      registry: loaderRegistry,
      toastStore,
      crossBus: loaderBus,
      onRequestReload: () => { reloadCount += 1; },
      importModule: async (url) => {
        if (url.includes('community.flaky') && shouldFailImport) {
          throw new Error('transient network error');
        }
        return {
          activate(sdk) {
            captured[sdk.pluginId] = sdk;
          },
        };
      },
    });

    const digestA = 'a'.repeat(64);
    const digestB = 'b'.repeat(64);
    const makePlugin = (id, perms, digest = digestA, activationEvents) => ({
      id,
      source: { kind: 'local', path: '/tmp/' + id },
      installedAt: '2026-12-25T00:00:00Z',
      updatedAt: '2026-12-25T00:00:00Z',
      trustLevel: 'trusted-host',
      packageDigest: digest,
      trustedApprovedAt: '2026-12-25T00:00:00Z',
      trustedApprovedDigest: digest,
      grantedPermissions: perms,
      assetBaseUrl: '/plugin-assets/' + id + '/local',
      hasServerEntry: false,
      manifest: {
        id,
        name: id,
        description: 'test plugin',
        version: '1.0.0',
        apiVersion: 1,
        trustLevel: 'trusted-host',
        icon: 'puzzle',
        defaultEnabled: true,
        permissions: perms,
        uiEntry: 'ui/index.html',
        uiBundle: 'dist/index.mjs',
        ...(activationEvents ? { activationEvents } : {}),
        contributes: {
          commands: [{ id: 'run', title: 'Run' }],
        },
      },
    });

    // Failed import must NOT record loadedRealmDigests (so upgrading digest later doesn't trigger false reload)
    await loader.sync({
      allowTrustedHostPlugins: true,
      targets: [{ plugin: makePlugin('community.flaky', [], digestA), enabled: true }],
      activeProjectId: 'proj-1',
      isStreamingRun: false,
    });
    shouldFailImport = false;
    await loader.sync({
      allowTrustedHostPlugins: true,
      targets: [{ plugin: makePlugin('community.flaky', [], digestB), enabled: true }],
      activeProjectId: 'proj-1',
      isStreamingRun: false,
    });
    assert.equal(reloadCount, 0);
    assert.ok(captured['community.flaky']);
    await loader.disposeAll();

    // Capability guards on no-perm vs full-perm plugin
    await loader.sync({
      allowTrustedHostPlugins: true,
      targets: [
        { plugin: makePlugin('community.noperm', []), enabled: true },
        { plugin: makePlugin('community.fullperm', ['workspace-fs:read', 'workspace-fs:write', 'git:read', 'network', 'terminal']), enabled: true },
        { plugin: makePlugin('community.slotlazy', [], digestA, ['onSlot:ide-main']), enabled: true },
      ],
      activeProjectId: 'proj-1',
      isStreamingRun: false,
    });

    const noPerm = captured['community.noperm'];
    const fullPerm = captured['community.fullperm'];

    // Deferred onSlot:* plugin command stub is registered & discoverable
    assert.ok(loaderRegistry.getCommands().some((c) => c.pluginId === 'community.slotlazy' && c.id === 'run'));

    // files.getRawUrl permission + sanitizeWorkbenchFilePath + active-only
    assert.equal(noPerm.workbench.files.getRawUrl({ path: 'src/a.ts' }), null);
    assert.equal(fullPerm.workbench.files.getRawUrl({ path: '../etc/passwd' }), null);
    assert.equal(fullPerm.workbench.files.getRawUrl({ path: '.git/config' }), null);
    assert.equal(fullPerm.workbench.files.getRawUrl({ path: 'src/a.ts', projectId: 'proj-other' }), null);
    assert.equal(fullPerm.workbench.files.getRawUrl({ path: 'src/a.ts' }), '/api/projects/proj-1/files/raw?path=src%2Fa.ts');

    // files.readContent / saveContent / setEditorKeymapMode / git / browser / editorExtensions fail closed
    assert.equal((await noPerm.workbench.files.readContent({ path: 'src/a.ts' })).reason, 'permission-denied');
    assert.equal((await noPerm.workbench.files.saveContent({ path: 'src/a.ts', content: 'x' })).reason, 'permission-denied');
    assert.equal((await noPerm.workbench.setEditorKeymapMode('vim')).reason, 'permission-denied');
    assert.equal(noPerm.workbench.git.isAvailable(), false);
    assert.equal((await noPerm.workbench.git.openPanel()).reason, 'permission-denied');
    assert.equal((await noPerm.workbench.git.openDiff({ path: 'src/a.ts' })).reason, 'permission-denied');
    assert.equal(noPerm.workbench.browser.isAvailable(), false);
    assert.equal((await noPerm.workbench.browser.openUrl({ url: 'https://example.com' })).reason, 'permission-denied');
    assert.equal((await noPerm.workbench.editorExtensions.list()).reason, 'permission-denied');
    assert.equal((await noPerm.workbench.editorExtensions.install({ extensionId: 'x' })).reason, 'permission-denied');

    // Full-perm git & browser available
    assert.equal(fullPerm.workbench.git.isAvailable(), true);
    assert.equal(fullPerm.workbench.browser.isAvailable(), true);
    assert.equal((await fullPerm.workbench.git.openPanel()).ok, true);
    assert.equal((await fullPerm.workbench.browser.openUrl({ url: 'https://example.com' })).ok, true);

    // disposeAll resets everything and guards getShortcutPreferences
    await loader.disposeAll();
    assert.equal(loader.hasPendingReload(), false);
    assert.deepEqual(noPerm.workbench.getShortcutPreferences(), {
      enabled: false,
      editorKeymapMode: 'default',
      editorBindings: {},
    });

    unregBridge();
  `);
});

test('T10.3 package-validator blocks private/loopback/metadata networkAllowlist and rolls back failed atomic install', async () => {
  const blockedOrigins = [
    'https://localhost',
    'https://sub.localhost',
    'https://127.0.0.1',
    'https://169.254.169.254',
    'https://metadata.google.internal',
    'https://10.0.0.1',
    'https://192.168.1.1',
    'https://172.16.0.1',
    'https://[::1]',
    'https://user:pass@api.example.com',
    'https://[::a9fe:a9fe]',
    'https://[::7f00:1]',
    'https://[::ffff:0:127.0.0.1]',
  ];

  for (const origin of blockedOrigins) {
    assert.throws(
      () =>
        parseAndValidatePluginManifest(
          JSON.stringify({
            id: 'acme.net-test',
            name: 'Net Test',
            description: 'Tests networkAllowlist validation.',
            version: '1.0.0',
            apiVersion: 1,
            permissions: ['network'],
            networkAllowlist: [origin],
            uiEntry: 'ui/index.html',
          }),
          new Set(['atelier-plugin.json', 'ui/index.html']),
        ),
      (err: unknown) => err instanceof AppError && err.code === 'PLUGIN_MANIFEST_INVALID',
      `Expected networkAllowlist origin ${origin} to be rejected`,
    );
  }

  // Public HTTPS origin is allowed
  const valid = parseAndValidatePluginManifest(
    JSON.stringify({
      id: 'acme.net-ok',
      name: 'Net OK',
      description: 'Valid public HTTPS origin.',
      version: '1.0.0',
      apiVersion: 1,
      permissions: ['network'],
      networkAllowlist: ['https://api.github.com'],
      uiEntry: 'ui/index.html',
    }),
    new Set(['atelier-plugin.json', 'ui/index.html']),
  );
  assert.deepEqual(valid.networkAllowlist, ['https://api.github.com']);

  // Atomic install preserves existing installation when replacement fails (rollback)
  const root = await mkdtemp(join(tmpdir(), 'atelier-t10-atomic-'));
  try {
    const targetDir = join(root, 'plugin-v1');
    await mkdir(targetDir, { recursive: true });
    await writeFile(join(targetDir, 'keep.txt'), 'original-content', 'utf8');

    // Invalid relative path inside files should abort before touching targetDir
    await assert.rejects(() =>
      writePluginPackageAtomically(targetDir, [
        { path: '../escape.txt', bytes: Buffer.from('bad') },
      ]),
    );
    assert.equal(await readFile(join(targetDir, 'keep.txt'), 'utf8'), 'original-content');

    // Post-backup rename(stageDir, targetDir) failure must restore backupDir -> targetDir
    let backupMoved = false;
    let rolledBack = false;
    await assert.rejects(
      () =>
        writePluginPackageAtomically(
          targetDir,
          [{ path: 'keep.txt', bytes: Buffer.from('staged-fail') }],
          {
            rename: async (src, dst) => {
              const srcStr = String(src);
              const dstStr = String(dst);
              if (srcStr === targetDir && dstStr.includes('.backup-')) {
                backupMoved = true;
                return rename(src, dst);
              }
              if (srcStr.includes('.stage-') && dstStr === targetDir) {
                throw new Error('simulated stage->target rename failure');
              }
              if (srcStr.includes('.backup-') && dstStr === targetDir) {
                rolledBack = true;
                return rename(src, dst);
              }
              return rename(src, dst);
            },
          },
        ),
      /simulated stage->target rename failure/,
    );
    assert.equal(backupMoved, true);
    assert.equal(rolledBack, true);
    assert.equal(await readFile(join(targetDir, 'keep.txt'), 'utf8'), 'original-content');
    const entriesAfterRollback = await readdir(root);
    assert.equal(
      entriesAfterRollback.some((name) => name.includes('.stage-') || name.includes('.backup-')),
      false,
      `Expected no leftover stage/backup dirs, got: ${entriesAfterRollback.join(', ')}`,
    );

    // Successful atomic replace overwrites cleanly and leaves no leftover backup dirs
    await writePluginPackageAtomically(targetDir, [
      { path: 'keep.txt', bytes: Buffer.from('new-content') },
    ]);
    assert.equal(await readFile(join(targetDir, 'keep.txt'), 'utf8'), 'new-content');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('T10.4 trusted-asset-route enforces O_NOFOLLOW, size limit, and try/catch around readFile', async () => {
  const root = await mkdtemp(join(tmpdir(), 'atelier-t10-asset-route-'));
  try {
    const installDir = join(root, '1.0.0');
    await mkdir(installDir, { recursive: true });
    const digest = 'c'.repeat(64);
    await writeFile(join(installDir, 'ok.mjs'), 'export const x = 1;', 'utf8');
    // Oversized file (17 MiB > 16 MiB cap)
    await writeFile(join(installDir, 'huge.bin'), Buffer.alloc(17 * 1024 * 1024));
    await writeFile(join(root, 'outside.txt'), 'secret', 'utf8');
    await symlink(join(root, 'outside.txt'), join(installDir, 'link.txt'));

    const fakeLifecycle = {
      readPreferences: () => ({ allowTrustedHostPlugins: true, global: {}, byProject: {} }),
      getInstalledRecord: (id: string) =>
        id === 'acme.trusted'
          ? {
              id: 'acme.trusted',
              trustLevel: 'trusted-host',
              packageDigest: digest,
              trustedApprovedDigest: digest,
              installDir,
              source: { kind: 'local', path: installDir },
            }
          : undefined,
      isEnabled: () => true,
    } as unknown as PluginLifecycleService;

    const handler = createTrustedPluginAssetRoute(fakeLifecycle);

    const invoke = async (assetName: string) => {
      let status = 0;
      const chunks: Buffer[] = [];
      const res = {
        setHeader: () => undefined,
        writeHead: (code: number) => {
          status = code;
        },
        end: (chunk?: Buffer | string) => {
          if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        },
      } as unknown as ServerResponse;
      const req = Readable.from([]) as IncomingMessage;
      await handler({
        req,
        res,
        url: new URL(`http://127.0.0.1/api/plugins/acme.trusted/trusted-assets/1.0.0/${assetName}`),
        parts: ['api', 'plugins', 'acme.trusted', 'trusted-assets', '1.0.0', assetName],
        method: 'GET',
      });
      return { status, body: Buffer.concat(chunks).toString('utf8') };
    };

    const ok = await invoke('ok.mjs');
    assert.equal(ok.status, 200);
    assert.equal(ok.body, 'export const x = 1;');

    await assert.rejects(
      () => invoke('huge.bin'),
      (err: unknown) => err instanceof AppError && err.status === 413,
    );

    await assert.rejects(
      () => invoke('link.txt'),
      (err: unknown) => err instanceof AppError && err.status === 403,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('T10.5 plugin-host-services binds AAD to pluginId, migrates legacy no-AAD ciphertext, guards fs.rename dataDir, and isolates workspace.emit', async () => {
  const root = await mkdtemp(join(tmpdir(), 'atelier-t10-host-svc-'));
  try {
    const masterKey = randomBytes(32);
    const dataDir = join(root, 'data');
    const creds = createPluginHostCredentialsAdapter({ dataDir, masterKey });

    // Set credential for plugin-a
    await creds.set('acme.plugin-a', 'api_token', 'secret-value-a');
    assert.equal(await creds.get('acme.plugin-a', 'api_token'), 'secret-value-a');

    // Transplanting plugin-a.enc to plugin-b.enc MUST fail due to AAD mismatch!
    const secretsDir = join(dataDir, 'plugin-secrets');
    await copyFile(join(secretsDir, 'acme.plugin-a.enc'), join(secretsDir, 'acme.plugin-b.enc'));
    await assert.rejects(
      () => creds.get('acme.plugin-b', 'api_token'),
      (err: unknown) => err instanceof AppError && err.code === 'PLUGIN_CREDENTIAL_CORRUPT',
    );

    // Legacy no-AAD ciphertext for plugin-legacy still decrypts and smoothly migrates!
    const iv = randomBytes(12);
    const legacyCipher = createCipheriv('aes-256-gcm', masterKey, iv);
    const legacyCt = Buffer.concat([
      legacyCipher.update(JSON.stringify({ legacy_key: 'legacy-val' }), 'utf8'),
      legacyCipher.final(),
    ]);
    const legacyTag = legacyCipher.getAuthTag();
    await writeFile(
      join(secretsDir, 'acme.plugin-legacy.enc'),
      Buffer.concat([iv, legacyTag, legacyCt]),
    );
    assert.equal(await creds.get('acme.plugin-legacy', 'legacy_key'), 'legacy-val');
    // After migration, transplanting plugin-legacy.enc to plugin-c.enc must also fail!
    await copyFile(
      join(secretsDir, 'acme.plugin-legacy.enc'),
      join(secretsDir, 'acme.plugin-c.enc'),
    );
    await assert.rejects(
      () => creds.get('acme.plugin-c', 'legacy_key'),
      (err: unknown) => err instanceof AppError && err.code === 'PLUGIN_CREDENTIAL_CORRUPT',
    );
    creds.dispose();

    // fs.rename blocks moving a directory that contains dataDir
    const projectRoot = join(root, 'workspace');
    const nestedDataDir = join(projectRoot, 'outer', 'atelier-data');
    await mkdir(nestedDataDir, { recursive: true });
    const fsAdapter = createPluginHostFsAdapter({
      projects: {
        getProject: (id) =>
          id === 'p1'
            ? {
                id: 'p1',
                name: 'P1',
                path: projectRoot,
                branch: 'main',
                available: true,
                createdAt: '',
                updatedAt: '',
              }
            : undefined,
      },
      dataDir: nestedDataDir,
    });
    await assert.rejects(
      () => fsAdapter.rename('acme.p', 'p1', 'outer', 'outer-moved'),
      (err: unknown) => err instanceof AppError && err.code === 'PATH_DENIED',
    );

    // workspace.emit isolates throwing listener
    const ws = createPluginHostWorkspaceAdapter({
      projects: { getProject: () => undefined },
    });
    const received: string[] = [];
    ws.onEvent('p1', 'proj-1', () => {
      throw new Error('listener boom');
    });
    ws.onEvent('p2', 'proj-1', (ev) => {
      received.push(ev.type);
    });
    assert.doesNotThrow(() => {
      ws.emit({ type: 'git.changed', projectId: 'proj-1' });
    });
    assert.deepEqual(received, ['git.changed']);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('T10.6 code-explorer-ide search-utils rejects ReDoS regex and unsafe glob patterns', () => {
  // Nested quantifier ReDoS pattern rejected
  assert.throws(
    () => buildSearchRegex({ query: '(a+)+$', regex: true }),
    /unsafe|ReDoS|quantifier|complex/iu,
  );
  // Overlong regex rejected
  assert.throws(
    () => buildSearchRegex({ query: 'a'.repeat(600), regex: true }),
    /length|long|limit/iu,
  );
  // Safe regex still works
  const safe = buildSearchRegex({ query: 'foo\\s+bar', regex: true });
  assert.equal(safe.test('foo   bar'), true);

  // Overlong or deeply nested glob pattern fails safely without hanging
  const longGlob = compileGlobPattern('**/**/**/**/**/**/**/**/**/'.repeat(20) + '*.ts');
  assert.equal(longGlob('a/b/c.ts'), false);
  const normalGlob = compileGlobPattern('src/**/*.{ts,tsx}');
  assert.equal(normalGlob('src/app/index.tsx'), true);
});

test('T10.7 code-explorer-ide worker serializes reconcileWatchedFiles with generation check, validates paths/oid, and times out stalled hostCalls', async () => {
  const workerPath = resolve('examples/plugins/code-explorer-ide/worker/index.mjs');
  const child = fork(workerPath, [], {
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    env: {
      ...process.env,
      ATELIER_WORKER_HOST_CALL_TIMEOUT_MS: '150',
    },
  });

  const pendingRpc = new Map<
    string,
    { resolve: (v: unknown) => void; reject: (e: Error) => void }
  >();
  const watchedCalls: Array<{ id: string; method: string; params: Record<string, unknown> }> = [];
  const unwatchedSubIds: string[] = [];
  let subSeq = 0;
  let stallNextHostCall = false;
  const delayWatchRef: { resolve: (() => void) | null } = { resolve: null };

  child.on('message', (msg: unknown) => {
    if (!msg || typeof msg !== 'object') return;
    const record = msg as Record<string, unknown>;
    if (record.kind === 'host-call') {
      const callId = String(record.id);
      const service = String(record.service);
      const method = String(record.method);
      const params = (
        record.params && typeof record.params === 'object' ? record.params : {}
      ) as Record<string, unknown>;
      if (stallNextHostCall) {
        stallNextHostCall = false;
        return; // Intentionally never reply -> must trigger worker hostCall timeout
      }
      if (service === 'fs' && method === 'watch') {
        watchedCalls.push({ id: callId, method, params });
        const subId = `sub-${++subSeq}`;
        if (watchedCalls.length === 1) {
          // Delay first watch so a second fs.setWatchedFiles overlaps
          delayWatchRef.resolve = () => {
            child.send({
              kind: 'host-result',
              id: callId,
              ok: true,
              result: { subscriptionId: subId },
            });
          };
          return;
        }
        child.send({
          kind: 'host-result',
          id: callId,
          ok: true,
          result: { subscriptionId: subId },
        });
        return;
      }
      if (service === 'fs' && method === 'unwatch') {
        unwatchedSubIds.push(String(params.subscriptionId ?? ''));
        child.send({ kind: 'host-result', id: callId, ok: true, result: { ok: true } });
        return;
      }
      child.send({ kind: 'host-result', id: callId, ok: true, result: {} });
      return;
    }
    if (typeof record.id === 'string' && pendingRpc.has(record.id)) {
      const entry = pendingRpc.get(record.id);
      if (!entry) return;
      pendingRpc.delete(record.id);
      if (record.ok) entry.resolve(record.result);
      else {
        const errObj = record.error as { message?: string } | undefined;
        entry.reject(new Error(errObj?.message || 'worker error'));
      }
    }
  });

  let rpcSeq = 0;
  const callWorker = (method: string, params: Record<string, unknown> = {}) =>
    new Promise<unknown>((resolve, reject) => {
      const id = `rpc-${++rpcSeq}`;
      pendingRpc.set(id, { resolve, reject });
      child.send({ id, method, params });
    });

  try {
    // 1. Path traversal / invalid relative paths rejected in worker before hostCall
    await assert.rejects(
      () => callWorker('fs.readFile', { path: '../secret.txt' }),
      /Invalid relative path/u,
    );
    await assert.rejects(
      () => callWorker('fs.stat', { path: '/etc/passwd' }),
      /Invalid relative path/u,
    );
    await assert.rejects(
      () => callWorker('fs.listDir', { dir: '../../escape' }),
      /Invalid relative path/u,
    );
    await assert.rejects(
      () => callWorker('git.diff', { path: '../outside.ts' }),
      /Invalid relative path/u,
    );

    // 2. Invalid git oid rejected in git.commitDiff
    await assert.rejects(
      () => callWorker('git.commitDiff', { oid: '--exec=pwn' }),
      /Invalid commit oid/u,
    );
    await assert.rejects(
      () => callWorker('git.commitDiff', { oid: 'not-hex-zzzz' }),
      /Invalid commit oid/u,
    );

    // 3. Concurrent fs.setWatchedFiles serialized & stale generation unwatched
    const firstWatch = callWorker('fs.setWatchedFiles', { paths: ['dirA/a.ts'] });
    // Wait briefly until first fs.watch host-call arrives
    for (let i = 0; i < 40 && !delayWatchRef.resolve; i += 1) {
      await new Promise((r) => setTimeout(r, 15));
    }
    assert.ok(delayWatchRef.resolve, 'expected first fs.watch host-call');
    const secondWatch = callWorker('fs.setWatchedFiles', { paths: ['dirB/b.ts'] });
    // Release first watch after second request has arrived
    delayWatchRef.resolve?.();
    await Promise.all([firstWatch, secondWatch]);
    assert.ok(
      unwatchedSubIds.includes('sub-1'),
      `expected stale sub-1 to be unwatched, got ${JSON.stringify(unwatchedSubIds)}`,
    );

    // 4. Stalled hostCall times out instead of hanging forever
    stallNextHostCall = true;
    await assert.rejects(
      () => callWorker('fs.readFile', { path: 'src/ok.ts' }),
      /timed out|timeout/iu,
    );
  } finally {
    child.kill('SIGTERM');
  }
});

test('T10.8 workbench-shell encodes whitespace in DOM tab IDs and surfaces disable-plugin failure via hostToastStore', () => {
  runFrontendTsCheck(`
    import assert from 'node:assert/strict';
    import { readFileSync } from 'node:fs';
    import { encodeWorkbenchDomIdSegment } from './frontend/src/app/plugins/workbench/workbench-shell.tsx';

    const encoded = encodeWorkbenchDomIdSegment('community.code-explorer-ide::editor::src/my folder/file name.ts');
    assert.equal(encoded.includes(' '), false);
    assert.equal(encoded.includes('%20'), true);
    assert.notEqual(
      encodeWorkbenchDomIdSegment('a b.ts'),
      encodeWorkbenchDomIdSegment('a_b.ts'),
    );

    const src = [
      readFileSync('frontend/src/app/plugins/workbench/workbench-shell.tsx', 'utf8'),
      readFileSync('frontend/src/app/plugins/workbench/shell/workbench-main-area.tsx', 'utf8'),
    ].join(' ');
    assert.equal(src.includes('encodeWorkbenchDomIdSegment') && src.includes('encId(tab.key)'), true);
    assert.equal(src.includes('hostToastStore.show('), true);
    assert.equal(src.includes('onError:'), true);
  `);
});
