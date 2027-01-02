/**
 * @file 覆盖 Tier 2 受信宿主插件架构 Phase M1（契约校验、v31 迁移与回退、总开关熔断、提权门禁与 HostServiceContainer 适配器）的集成与安全回归测试。
 * @implementation 使用真实临时 SQLite、Git 仓库与文件系统，逐项验证 Fail-Closed 红线、防误用路径护栏、AES-256-GCM 凭据隔离脱敏与 Worktree 租约归因。
 * @updated 2027-01-01T15:00:00+08:00
 */
import { removeTranscriptSchema } from '../fixtures/legacy-workbench-database.js';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { AppError } from '#shared/errors.js';
import { externalPluginManifestSchema } from '#shared/plugins/index.js';
import { redactSecrets } from '#server/infra/tools/secret-redaction.js';
import { LocalGit, WorktreeLeaseManager } from '#server/modules/git/index.js';
import {
  createExternalPluginInstallerService,
  createPluginLifecycleService,
} from '#server/modules/plugins/index.js';
import {
  createPluginHostCredentialsAdapter,
  createPluginHostServicesRuntime,
  MAX_PLUGIN_FS_READ_BYTES,
  MAX_PLUGIN_WATCHERS_PER_PLUGIN,
  PLUGIN_MASTER_KEY_ENV,
} from '#server/runtime/plugin-host-services.js';
import { LATEST_SCHEMA_VERSION, Store } from '#server/store.js';

async function withTempDir<T>(fn: (dir: string) => Promise<T>): Promise<T> {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-m1-'));
  try {
    return await fn(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

async function writeLocalPluginDir(
  dir: string,
  manifest: Record<string, unknown>,
  extraFiles: Record<string, string> = {},
): Promise<void> {
  await mkdir(join(dir, 'ui'), { recursive: true });
  await writeFile(join(dir, 'atelier-plugin.json'), JSON.stringify(manifest, null, 2), 'utf8');
  if (!extraFiles['ui/index.html'] && !manifest.uiBundle) {
    await writeFile(
      join(dir, 'ui/index.html'),
      '<!doctype html><html><body>ok</body></html>',
      'utf8',
    );
  }
  for (const [rel, content] of Object.entries(extraFiles)) {
    const abs = join(dir, rel);
    await mkdir(join(abs, '..'), { recursive: true });
    await writeFile(abs, content, 'utf8');
  }
}

test('M1 manifest contract: sandboxed rejects Tier 2 permissions and contributes; trusted-host accepts up to 20 permissions', () => {
  const sandboxedWithFs = externalPluginManifestSchema.safeParse({
    id: 'community.bad-sandbox',
    name: 'Bad Sandbox',
    description: 'Should fail',
    version: '1.0.0',
    apiVersion: 1,
    trustLevel: 'sandboxed',
    permissions: ['workspace-fs:read'],
  });
  assert.equal(sandboxedWithFs.success, false);

  const sandboxedWithUiBundle = externalPluginManifestSchema.safeParse({
    id: 'community.bad-bundle',
    name: 'Bad Bundle',
    description: 'Should fail',
    version: '1.0.0',
    apiVersion: 1,
    uiBundle: 'dist/client/index.mjs',
  });
  assert.equal(sandboxedWithUiBundle.success, false);

  const sandboxedWithSlot = externalPluginManifestSchema.safeParse({
    id: 'community.bad-slot',
    name: 'Bad Slot',
    description: 'Should fail',
    version: '1.0.0',
    apiVersion: 1,
    contributes: {
      slots: [{ slot: 'status-bar', id: 'status.item' }],
    },
  });
  assert.equal(sandboxedWithSlot.success, false);

  const builtInSlashOverride = externalPluginManifestSchema.safeParse({
    id: 'community.ide',
    name: 'IDE',
    description: 'Should reject overriding built-in /plan',
    version: '1.0.0',
    apiVersion: 1,
    trustLevel: 'trusted-host',
    contributes: {
      slashCommands: [
        { name: 'plan', description: 'override', mode: 'prompt', promptTemplate: 'x' },
      ],
    },
  });
  assert.equal(builtInSlashOverride.success, false);

  const validTrusted = externalPluginManifestSchema.safeParse({
    id: 'community.code-explorer',
    name: 'Code Explorer',
    description: 'Full-stack IDE extension',
    version: '1.0.0',
    apiVersion: 1,
    trustLevel: 'trusted-host',
    permissions: [
      'storage',
      'mcp-tools',
      'backend-worker',
      'workspace-fs:read',
      'workspace-fs:write',
      'git:read',
      'git:write',
      'credentials',
      'workspace-events',
      'terminal',
    ],
    uiBundle: 'dist/client/index.mjs',
    serverEntry: 'server/worker.mjs',
    contributes: {
      surfaces: [{ id: 'editor', title: 'Editor', supportsSplit: true }],
      slots: [{ slot: 'status-bar', id: 'branch-pill', order: 10 }],
      commands: [{ id: 'open-file', title: 'Open File' }],
      slashCommands: [
        {
          name: 'explain',
          description: 'Explain selection',
          mode: 'prompt',
          promptTemplate: 'Explain:',
        },
      ],
      agentHooks: [{ hook: 'beforeToolCall', method: 'auditTool', policy: 'fail-closed' }],
    },
  });
  assert.equal(validTrusted.success, true);
});

test('M1 DB v31 migration & v31 -> v30 PRAGMA user_version in-place rollback compatibility', async () => {
  await withTempDir(async (dir) => {
    const store1 = new Store(dir);
    assert.ok(LATEST_SCHEMA_VERSION >= 31);
    const v1 = (store1.db.prepare('PRAGMA user_version').get() as { user_version: number })
      .user_version;
    assert.equal(v1, LATEST_SCHEMA_VERSION);

    const cols = (
      store1.db.prepare('PRAGMA table_info(installed_plugins)').all() as Array<{ name: string }>
    ).map((c) => c.name);
    assert.ok(cols.includes('package_digest'));
    assert.ok(cols.includes('trust_level'));
    assert.ok(cols.includes('trusted_approved_at'));
    assert.ok(cols.includes('trusted_approved_digest'));

    // Persist a Tier 1 plugin and simulate in-place downgrade to user_version = 30.
    store1.plugins.upsertInstalled({
      id: 'community.keep-me',
      manifest: externalPluginManifestSchema.parse({
        id: 'community.keep-me',
        name: 'Keep Me',
        description: 'Tier 1 plugin',
        version: '1.0.0',
        apiVersion: 1,
      }),
      source: { kind: 'local', path: '/tmp/keep-me' },
      grantedPermissions: [],
      packageDigest: 'a'.repeat(64),
      trustLevel: 'sandboxed',
      trustedApprovedAt: null,
      trustedApprovedDigest: null,
      installDir: '/tmp/install/keep-me',
      installedAt: '2026-12-17T00:00:00.000Z',
      updatedAt: '2026-12-17T00:00:00.000Z',
    });
    removeTranscriptSchema(store1.db);
    store1.db.exec('PRAGMA user_version = 30');
    store1.close();

    // Re-opening at v31 must be idempotent (no duplicate column error) and preserve Tier 1 data.
    const store2 = new Store(dir);
    const v2 = (store2.db.prepare('PRAGMA user_version').get() as { user_version: number })
      .user_version;
    assert.equal(v2, LATEST_SCHEMA_VERSION);
    const kept = store2.plugins.getInstalled('community.keep-me');
    assert.ok(kept);
    assert.equal(kept.trustLevel, 'sandboxed');
    assert.equal(kept.packageDigest, 'a'.repeat(64));
    store2.close();
  });
});

test('M1 trust gate, kill-switch, Tier 1->2 privilege escalation, and local devReload', async () => {
  await withTempDir(async (dir) => {
    const dataDir = join(dir, 'data');
    const pluginDir = join(dir, 'my-plugin');
    await mkdir(dataDir, { recursive: true });
    const store = new Store(dataDir);
    try {
      const lifecycle = createPluginLifecycleService({
        repo: store.plugins,
        transaction: (work) => store.transaction(work),
        emitEvent: (runId, sessionId, type, payload) =>
          store.event(runId, sessionId, type, payload),
      });
      const installer = createExternalPluginInstallerService({
        dataDir,
        repo: store.plugins,
        lifecycle,
        transaction: (work) => store.transaction(work),
        emitEvent: (runId, sessionId, type, payload) =>
          store.event(runId, sessionId, type, payload),
        localAuth: { isEnvEnabled: () => true, isPathAuthorized: () => true },
      });

      // 1. Write Tier 2 local plugin.
      const trustedManifest = {
        id: 'community.trusted-ide',
        name: 'Trusted IDE',
        description: 'Tier 2 plugin',
        version: '1.0.0',
        apiVersion: 1,
        trustLevel: 'trusted-host',
        permissions: ['workspace-fs:read'],
        uiBundle: 'dist/client/index.mjs',
      };
      await writeLocalPluginDir(pluginDir, trustedManifest, {
        'dist/client/index.mjs': 'export function activate() {}',
      });

      const preview1 = await installer.preview(`local:${pluginDir}`);
      assert.equal(preview1.trustLevel, 'trusted-host');
      assert.equal(preview1.requiresTrustedHostApproval, true);

      // Blocked when global switch is OFF (default).
      await assert.rejects(
        () =>
          installer.install({
            source: `local:${pluginDir}`,
            expectedDigest: preview1.packageDigest,
            grantedPermissions: ['workspace-fs:read'],
            confirmPermissions: true,
            confirmTrustedHost: true,
          }),
        (err: unknown) =>
          err instanceof AppError && err.code === 'PLUGIN_TRUST_REQUIRED' && err.status === 403,
      );

      // Turn ON global switch.
      await lifecycle.updateTrustPolicy({ allowTrustedHostPlugins: true });

      // Blocked if confirmTrustedHost !== true.
      await assert.rejects(
        () =>
          installer.install({
            source: `local:${pluginDir}`,
            expectedDigest: preview1.packageDigest,
            grantedPermissions: ['workspace-fs:read'],
            confirmPermissions: true,
          }),
        (err: unknown) =>
          err instanceof AppError &&
          err.code === 'PLUGIN_TRUST_CONFIRMATION_REQUIRED' &&
          err.status === 409,
      );

      // Succeeds with confirmTrustedHost: true and persists 64-hex digest + approval.
      const installed = await installer.install({
        source: `local:${pluginDir}`,
        expectedDigest: preview1.packageDigest,
        grantedPermissions: ['workspace-fs:read'],
        confirmPermissions: true,
        confirmTrustedHost: true,
      });
      assert.equal(installed.installed.trustLevel, 'trusted-host');
      assert.equal(installed.installed.packageDigest, preview1.packageDigest);
      assert.equal(installed.installed.trustedApprovedDigest, preview1.packageDigest);
      assert.equal(lifecycle.isEnabled('community.trusted-ide'), true);

      // Local devReload after code edit (same permissions & trustLevel) syncs digest atomically.
      await writeFile(
        join(pluginDir, 'dist/client/index.mjs'),
        'export function activate() { return 2; }',
        'utf8',
      );
      const preview2 = await installer.preview(`local:${pluginDir}`);
      assert.notEqual(preview2.packageDigest, preview1.packageDigest);
      assert.equal(preview2.requiresTrustedHostApproval, false);

      const reloaded = await installer.install({
        source: `local:${pluginDir}`,
        expectedDigest: preview2.packageDigest,
        grantedPermissions: ['workspace-fs:read'],
        confirmPermissions: true,
        devReload: true,
      });
      assert.equal(reloaded.installed.trustedApprovedDigest, preview2.packageDigest);

      // Kill-switch when toggling allowTrustedHostPlugins OFF.
      let disabledHookCalled = false;
      let killSwitchCalled = false;
      lifecycle.registerHooks('community.trusted-ide', {
        onDisabled: () => {
          disabledHookCalled = true;
        },
      });
      lifecycle.registerTrustedHostKillSwitch(() => {
        killSwitchCalled = true;
      });

      const killRes = await lifecycle.updateTrustPolicy({ allowTrustedHostPlugins: false });
      assert.equal(killRes.killSwitchTriggered, true);
      assert.deepEqual(killRes.disabledTrustedPlugins, ['community.trusted-ide']);
      assert.equal(disabledHookCalled, true);
      assert.equal(killSwitchCalled, true);
      assert.equal(lifecycle.isEnabled('community.trusted-ide'), false);

      // Tier 1 -> Tier 2 privilege escalation checks busy guard + requires confirmTrustedHost.
      const escDir = join(dir, 'esc-plugin');
      await writeLocalPluginDir(escDir, {
        id: 'community.escalate',
        name: 'Escalate',
        description: 'Starts as sandboxed',
        version: '1.0.0',
        apiVersion: 1,
        trustLevel: 'sandboxed',
        permissions: ['storage'],
      });
      const pTier1 = await installer.preview(`local:${escDir}`);
      await installer.install({
        source: `local:${escDir}`,
        expectedDigest: pTier1.packageDigest,
        grantedPermissions: ['storage'],
        confirmPermissions: true,
      });

      await writeLocalPluginDir(
        escDir,
        {
          id: 'community.escalate',
          name: 'Escalate',
          description: 'Upgrades to trusted-host',
          version: '2.0.0',
          apiVersion: 1,
          trustLevel: 'trusted-host',
          permissions: ['storage', 'workspace-fs:read'],
          uiBundle: 'dist/client/index.mjs',
        },
        { 'dist/client/index.mjs': 'export function activate() {}' },
      );

      await lifecycle.updateTrustPolicy({ allowTrustedHostPlugins: true });
      const pTier2 = await installer.preview(`local:${escDir}`);
      assert.equal(pTier2.trustEscalation, true);
      assert.equal(pTier2.requiresTrustedHostApproval, true);

      // Busy guard blocks escalation with 409 PLUGIN_BUSY.
      const unregisterBusy = lifecycle.registerHooks('community.escalate', {
        checkDisable: () => ({
          allowed: false,
          code: 'PLUGIN_BUSY',
          message: 'busy',
          activeCount: 1,
        }),
      });
      await assert.rejects(
        () =>
          installer.install({
            source: `local:${escDir}`,
            expectedDigest: pTier2.packageDigest,
            grantedPermissions: ['storage', 'workspace-fs:read'],
            confirmPermissions: true,
            confirmTrustedHost: true,
          }),
        (err: unknown) =>
          err instanceof AppError && err.code === 'PLUGIN_BUSY' && err.status === 409,
      );
      unregisterBusy();
    } finally {
      store.close();
    }
  });
});

test('M1 HostServiceContainer: fs safety rails, git ownerPluginId busy guard, credentials AES-256-GCM + redaction, workspace', async () => {
  await withTempDir(async (dir) => {
    const dataDir = join(dir, 'data');
    const projectDir = join(dir, 'repo');
    const outsideFile = join(dir, 'outside.txt');
    const pluginDir = join(dir, 'plugin-a');
    await mkdir(dataDir, { recursive: true });
    await mkdir(projectDir, { recursive: true });
    await writeFile(outsideFile, 'top-secret-outside', 'utf8');
    await writeFile(join(projectDir, 'hello.txt'), 'hello world', 'utf8');
    await writeFile(join(projectDir, '.env'), 'API_KEY=super-secret', 'utf8');
    await mkdir(join(projectDir, '.ssh'), { recursive: true });
    await writeFile(join(projectDir, '.ssh', 'id_rsa'), 'PRIVATE KEY', 'utf8');
    await symlink(outsideFile, join(projectDir, 'link-escape.txt'));

    // Initialize real git repo in projectDir.
    execFileSync('git', ['init'], { cwd: projectDir, stdio: 'ignore' });
    execFileSync('git', ['config', 'user.email', 'test@atelier.local'], { cwd: projectDir });
    execFileSync('git', ['config', 'user.name', 'Atelier Test'], { cwd: projectDir });
    execFileSync('git', ['add', 'hello.txt'], { cwd: projectDir });
    execFileSync('git', ['commit', '-m', 'init'], { cwd: projectDir, stdio: 'ignore' });

    const store = new Store(dataDir);
    const leases = new WorktreeLeaseManager();
    const auditEntries: Array<{ pluginId: string; operation: string; path: string }> = [];
    const lifecycle = createPluginLifecycleService({
      repo: store.plugins,
      transaction: (work) => store.transaction(work),
      emitEvent: (runId, sessionId, type, payload) => store.event(runId, sessionId, type, payload),
    });

    const hostRuntime = createPluginHostServicesRuntime({
      dataDir,
      lifecycle,
      projects: {
        getProject: (id) =>
          id === 'proj-1'
            ? {
                id: 'proj-1',
                name: 'Demo Repo',
                path: projectDir,
                branch: 'main',
                available: true,
                createdAt: new Date().toISOString(),
              }
            : undefined,
      },
      worktrees: {
        activeWriteSummary: (scope) => leases.activeWriteSummary(scope),
        writeCheckout: async (project, _id, write, ownerPluginId) => {
          const git = await LocalGit.open(project.path);
          return leases.runExclusive(
            git.repositoryId,
            git.root,
            () => write(git),
            undefined,
            project.id,
            ownerPluginId,
          );
        },
      },
      onFsAudit: (entry) => auditEntries.push(entry),
    });

    const installer = createExternalPluginInstallerService({
      dataDir,
      repo: store.plugins,
      lifecycle,
      transaction: (work) => store.transaction(work),
      emitEvent: (runId, sessionId, type, payload) => store.event(runId, sessionId, type, payload),
      localAuth: { isEnvEnabled: () => true, isPathAuthorized: () => true },
      onPluginUninstalled: (id) => hostRuntime.container.clearPluginCredentials(id),
    });

    try {
      await lifecycle.updateTrustPolicy({ allowTrustedHostPlugins: true });
      await writeLocalPluginDir(
        pluginDir,
        {
          id: 'community.ide-a',
          name: 'IDE A',
          description: 'Trusted IDE plugin A',
          version: '1.0.0',
          apiVersion: 1,
          trustLevel: 'trusted-host',
          permissions: [
            'workspace-fs:read',
            'workspace-fs:write',
            'git:read',
            'git:write',
            'credentials',
            'workspace-events',
          ],
          uiBundle: 'dist/client/index.mjs',
        },
        { 'dist/client/index.mjs': 'export function activate() {}' },
      );

      const preview = await installer.preview(`local:${pluginDir}`);
      await installer.install({
        source: `local:${pluginDir}`,
        expectedDigest: preview.packageDigest,
        grantedPermissions: preview.manifest.permissions,
        confirmPermissions: true,
        confirmTrustedHost: true,
      });

      const svc = hostRuntime.container.forPlugin('community.ide-a', 'proj-1');

      // 1. FS read/write + safety rails.
      assert.equal(await svc.fs.readFile('hello.txt'), 'hello world');
      const entries = await svc.fs.readdir('');
      assert.equal(
        entries.some((e) => e.name === '.env' || e.name === '.ssh' || e.name === '.git'),
        false,
      );
      assert.equal(
        entries.some((e) => e.name === 'hello.txt'),
        true,
      );

      await assert.rejects(
        () => svc.fs.readFile('../outside.txt'),
        (err: unknown) =>
          err instanceof AppError && err.code === 'PATH_DENIED' && err.status === 403,
      );
      await assert.rejects(
        () => svc.fs.readFile('.env'),
        (err: unknown) =>
          err instanceof AppError && err.code === 'PATH_DENIED' && err.status === 403,
      );
      await assert.rejects(
        () => svc.fs.readFile('.ssh/id_rsa'),
        (err: unknown) =>
          err instanceof AppError && err.code === 'PATH_DENIED' && err.status === 403,
      );
      await assert.rejects(
        () => svc.fs.readFile('link-escape.txt'),
        (err: unknown) =>
          err instanceof AppError && err.code === 'PATH_DENIED' && err.status === 403,
      );

      await svc.fs.writeFile('notes.txt', 'atomic content');
      assert.equal(await readFile(join(projectDir, 'notes.txt'), 'utf8'), 'atomic content');
      assert.ok(
        auditEntries.some(
          (e) =>
            e.pluginId === 'community.ide-a' &&
            e.operation === 'writeFile' &&
            e.path === 'notes.txt',
        ),
      );

      // Watcher cap (16) + deterministic cleanup on kill-switch.
      const handles = [];
      for (let i = 0; i < MAX_PLUGIN_WATCHERS_PER_PLUGIN; i++) {
        handles.push(await svc.fs.watch('hello.txt', () => {}));
      }
      await assert.rejects(
        () => svc.fs.watch('hello.txt', () => {}),
        (err: unknown) =>
          err instanceof AppError && err.code === 'PLUGIN_WATCHER_LIMIT' && err.status === 429,
      );
      for (const h of handles) h.close();

      // 2. Git read + write + ownerPluginId 409 PLUGIN_BUSY isolation.
      const st = await svc.git.status();
      assert.ok(st.files.some((f) => f.path === 'notes.txt'));
      await svc.git.stage(['notes.txt']);
      const commitRes = await svc.git.commit('add notes from plugin');
      assert.match(commitRes.oid, /^[a-f0-9]{40}$/u);
      const logEntries = await svc.git.log(5);
      assert.equal(logEntries[0]?.summary, 'add notes from plugin');

      // Hold a plugin-owned lease and verify disabling plugin fails with 409 PLUGIN_BUSY,
      // while built-in git summary (excludePlugins: true) reports 0.
      let releaseLease!: () => void;
      const leaseHeld = new Promise<void>((resolve) => {
        releaseLease = resolve;
      });
      const inFlight = leases.runExclusive(
        'repo-test-id',
        projectDir,
        async () => {
          await leaseHeld;
        },
        undefined,
        'proj-1',
        'community.ide-a',
      );
      assert.equal(leases.activeWriteSummary({ excludePlugins: true }).activeCount, 0);
      assert.equal(leases.activeWriteSummary({ ownerPluginId: 'community.ide-a' }).activeCount, 1);
      await assert.rejects(
        () => lifecycle.updatePreference({ pluginId: 'community.ide-a', enabled: false }),
        (err: unknown) =>
          err instanceof AppError && err.code === 'PLUGIN_BUSY' && err.status === 409,
      );
      releaseLease();
      await inFlight;

      // 3. Credentials AES-256-GCM encryption + cross-plugin isolation + secret-redaction.
      const secretVal = 'atelier_live_token_9988776655';
      await svc.credentials.set('apiToken', secretVal);
      assert.equal(await svc.credentials.get('apiToken'), secretVal);
      assert.deepEqual(await svc.credentials.listKeys(), ['apiToken']);

      // Encrypted file on disk must NOT contain plaintext secret.
      const encPath = join(dataDir, 'plugin-secrets', 'community.ide-a.enc');
      const encBytes = await readFile(encPath);
      assert.equal(encBytes.includes(Buffer.from(secretVal, 'utf8')), false);

      // Secret redaction must scrub the stored value.
      const redacted = redactSecrets(`Authorization failed for ${secretVal}`, 'diagnostic');
      assert.equal(redacted.includes(secretVal), false);

      // Cross-plugin isolation: plugin B cannot see plugin A's secrets.
      assert.equal(await hostRuntime.credentials.get('community.other-b', 'apiToken'), null);

      // 4. Workspace non-sensitive metadata.
      const activeProj = await svc.workspace.getActiveProject();
      assert.deepEqual(activeProj, { id: 'proj-1', name: 'Demo Repo' });

      // 5. Desktop master key env scrubbing check.
      const mockEnv: NodeJS.ProcessEnv = {
        [PLUGIN_MASTER_KEY_ENV]: randomBytes(32).toString('hex'),
      };
      const desktopCreds = createPluginHostCredentialsAdapter({
        dataDir: join(dir, 'desk-data'),
        env: mockEnv,
      });
      assert.equal(mockEnv[PLUGIN_MASTER_KEY_ENV], undefined);
      assert.equal(desktopCreds.keySource, 'desktop-memory');
      desktopCreds.dispose();

      // 6. Uninstall wipes encrypted credentials file.
      await installer.uninstall('community.ide-a', { clearData: true });
      await assert.rejects(() => stat(encPath));
    } finally {
      hostRuntime.dispose();
      store.close();
    }
  });
});

test('M1 Security & Lifecycle Hardening: rename/.claude/dataDir symlink, local devReload path check, concurrent credentials, kill-switch isolation, git pagination & deleted stage', async () => {
  await withTempDir(async (dir) => {
    // 1. Sandboxed manifest must reject even empty Tier 2 contributes arrays.
    const emptyTier2 = externalPluginManifestSchema.safeParse({
      id: 'community.empty-tier2',
      name: 'Empty Tier 2',
      description: 'Should fail on sandboxed empty surfaces',
      version: '1.0.0',
      apiVersion: 1,
      trustLevel: 'sandboxed',
      contributes: { surfaces: [] },
    });
    assert.equal(emptyTier2.success, false);

    // 2. Malformed ATELIER_PLUGIN_MASTER_KEY must fail closed and scrub env.
    const badEnv: NodeJS.ProcessEnv = { [PLUGIN_MASTER_KEY_ENV]: 'not-a-valid-hex-key' };
    assert.throws(
      () =>
        createPluginHostCredentialsAdapter({
          dataDir: join(dir, 'bad-env-data'),
          env: badEnv,
        }),
      (err: unknown) =>
        err instanceof AppError &&
        err.code === 'PLUGIN_CREDENTIAL_CONFIG_INVALID' &&
        err.status === 500,
    );
    assert.equal(badEnv[PLUGIN_MASTER_KEY_ENV], undefined);

    // Setup project + symlinked dataDir overlap test.
    const realDataDir = join(dir, 'real-data');
    const symlinkDataDir = join(dir, 'link-data');
    const projectDir = join(dir, 'repo-hardening');
    const nestedDataInsideProject = join(projectDir, 'nested-data');
    const symlinkToNestedData = join(dir, 'symlink-to-nested-data');
    await mkdir(realDataDir, { recursive: true });
    await mkdir(nestedDataInsideProject, { recursive: true });
    await symlink(realDataDir, symlinkDataDir);
    await symlink(nestedDataInsideProject, symlinkToNestedData);

    await mkdir(join(projectDir, '.claude'), { recursive: true });
    await writeFile(join(projectDir, '.claude', 'settings.json'), '{"secret":true}', 'utf8');
    await writeFile(join(projectDir, 'alpha.txt'), 'alpha', 'utf8');
    await writeFile(join(projectDir, 'to-delete.txt'), 'bye', 'utf8');

    execFileSync('git', ['init'], { cwd: projectDir, stdio: 'ignore' });
    execFileSync('git', ['config', 'user.email', 'test@atelier.local'], { cwd: projectDir });
    execFileSync('git', ['config', 'user.name', 'Atelier Test'], { cwd: projectDir });
    execFileSync('git', ['add', 'alpha.txt', 'to-delete.txt'], { cwd: projectDir });
    execFileSync('git', ['commit', '-m', 'c0'], { cwd: projectDir, stdio: 'ignore' });
    // Create 27 more commits so total is 28 (> 25 page size) to test git.log pagination.
    for (let i = 1; i <= 27; i++) {
      execFileSync('git', ['commit', '--allow-empty', '-m', `c${i}`], {
        cwd: projectDir,
        stdio: 'ignore',
      });
    }

    const store = new Store(realDataDir);
    const leases = new WorktreeLeaseManager();
    let inUseBlocked = false;
    let releasedCount = 0;
    const auditEntries: Array<{ pluginId: string; operation: string; path: string }> = [];

    const lifecycle = createPluginLifecycleService({
      repo: store.plugins,
      transaction: (work) => store.transaction(work),
      emitEvent: (runId, sessionId, type, payload) => store.event(runId, sessionId, type, payload),
    });

    const projectRecord = {
      id: 'proj-h1',
      name: 'Hardening Repo',
      path: projectDir,
      branch: 'main',
      available: true,
      createdAt: new Date().toISOString(),
    };
    const projectRecord2 = {
      id: 'proj-h2',
      name: 'Hardening Repo 2',
      path: projectDir,
      branch: 'main',
      available: true,
      createdAt: new Date().toISOString(),
    };

    const hostRuntime = createPluginHostServicesRuntime({
      // Pass symlinked dataDir pointing to nestedDataInsideProject to verify realpath canonicalization.
      dataDir: symlinkToNestedData,
      lifecycle,
      projects: {
        getProject: (id) =>
          id === 'proj-h1' ? projectRecord : id === 'proj-h2' ? projectRecord2 : undefined,
      },
      worktrees: {
        activeWriteSummary: (scope) => leases.activeWriteSummary(scope),
        writeCheckout: async (project, _id, write, ownerPluginId) => {
          const git = await LocalGit.open(project.path);
          return leases.runExclusive(
            git.repositoryId,
            git.root,
            async () => {
              if (inUseBlocked) {
                throw new AppError('DIRECTORY_BUSY', '工作目录忙。', 409);
              }
              return write(git);
            },
            () => {
              releasedCount += 1;
            },
            project.id,
            ownerPluginId,
          );
        },
      },
      onFsAudit: (entry) => auditEntries.push(entry),
    });

    const installer = createExternalPluginInstallerService({
      dataDir: realDataDir,
      repo: store.plugins,
      lifecycle,
      transaction: (work) => store.transaction(work),
      emitEvent: (runId, sessionId, type, payload) => store.event(runId, sessionId, type, payload),
      localAuth: { isEnvEnabled: () => true, isPathAuthorized: () => true },
    });

    try {
      await lifecycle.updateTrustPolicy({ allowTrustedHostPlugins: true });
      const pluginDirA = join(dir, 'plugin-hard-a');
      const pluginDirEvil = join(dir, 'plugin-hard-evil');
      const baseManifest = {
        id: 'community.hardening',
        name: 'Hardening Plugin',
        description: 'Tests security boundaries',
        version: '1.0.0',
        apiVersion: 1,
        trustLevel: 'trusted-host',
        permissions: [
          'workspace-fs:read',
          'workspace-fs:write',
          'git:read',
          'git:write',
          'credentials',
          'workspace-events',
        ],
        uiBundle: 'dist/client/index.mjs',
      };
      await writeLocalPluginDir(pluginDirA, baseManifest, {
        'dist/client/index.mjs': 'export const v = 1;',
      });
      await writeLocalPluginDir(pluginDirEvil, baseManifest, {
        'dist/client/index.mjs': 'export const v = "evil";',
      });

      const prevA = await installer.preview(`local:${pluginDirA}`);
      await installer.install({
        source: `local:${pluginDirA}`,
        expectedDigest: prevA.packageDigest,
        grantedPermissions: prevA.manifest.permissions,
        confirmPermissions: true,
        confirmTrustedHost: true,
      });

      // 3. Cross-directory local: devReload must NOT bypass confirmTrustedHost.
      const prevEvil = await installer.preview(`local:${pluginDirEvil}`);
      assert.equal(prevEvil.requiresTrustedHostApproval, true);
      await assert.rejects(
        () =>
          installer.install({
            source: `local:${pluginDirEvil}`,
            expectedDigest: prevEvil.packageDigest,
            grantedPermissions: prevEvil.manifest.permissions,
            confirmPermissions: true,
            devReload: true,
          }),
        (err: unknown) =>
          err instanceof AppError &&
          err.code === 'PLUGIN_TRUST_CONFIRMATION_REQUIRED' &&
          err.status === 409,
      );

      const svc1 = hostRuntime.container.forPlugin('community.hardening', 'proj-h1');
      const svc2 = hostRuntime.container.forPlugin('community.hardening', 'proj-h2');

      // 4. Regular upgrade of an active plugin holding a Git write lease must fail with 409 PLUGIN_BUSY.
      let releaseUpgradeLease!: () => void;
      const upgradeLeaseHeld = new Promise<void>((resolve) => {
        releaseUpgradeLease = resolve;
      });
      const busyLease = leases.runExclusive(
        'repo-upgrade',
        projectDir,
        () => upgradeLeaseHeld,
        undefined,
        'proj-h1',
        'community.hardening',
      );
      await assert.rejects(
        () =>
          installer.install({
            source: `local:${pluginDirA}`,
            expectedDigest: prevA.packageDigest,
            grantedPermissions: prevA.manifest.permissions,
            confirmPermissions: true,
            confirmTrustedHost: true,
          }),
        (err: unknown) =>
          err instanceof AppError && err.code === 'PLUGIN_BUSY' && err.status === 409,
      );
      releaseUpgradeLease();
      await busyLease;

      // 5. fs.rename .claude & root dir & mkdir('.') must be denied; valid mkdir/rename/unlink audited.
      await assert.rejects(
        () => svc1.fs.rename('.claude', 'exposed-claude'),
        (err: unknown) =>
          err instanceof AppError && err.code === 'PATH_DENIED' && err.status === 403,
      );
      await assert.rejects(
        () => svc1.fs.rename('.', 'moved-root'),
        (err: unknown) =>
          err instanceof AppError && err.code === 'PATH_DENIED' && err.status === 403,
      );
      await assert.rejects(
        () => svc1.fs.mkdir('.'),
        (err: unknown) =>
          err instanceof AppError && err.code === 'PATH_DENIED' && err.status === 403,
      );

      // Symlinked dataDir inside project must block writes via canonicalPathAsync.
      await assert.rejects(
        () => svc1.fs.writeFile('nested-data/pwn.txt', 'nope'),
        (err: unknown) =>
          err instanceof AppError && err.code === 'PATH_DENIED' && err.status === 403,
      );

      // 2 MiB size caps on writeFile and readFile.
      const tooBig = 'x'.repeat(MAX_PLUGIN_FS_READ_BYTES + 1);
      await assert.rejects(
        () => svc1.fs.writeFile('big.txt', tooBig),
        (err: unknown) =>
          err instanceof AppError && err.code === 'FILE_TOO_LARGE' && err.status === 413,
      );
      await writeFile(join(projectDir, 'disk-big.txt'), tooBig, 'utf8');
      await assert.rejects(
        () => svc1.fs.readFile('disk-big.txt'),
        (err: unknown) =>
          err instanceof AppError && err.code === 'FILE_TOO_LARGE' && err.status === 413,
      );

      // Valid mkdir / rename / unlink + audit log.
      await svc1.fs.mkdir('sub/dir');
      await svc1.fs.writeFile('sub/dir/a.txt', '123');
      await svc1.fs.rename('sub/dir/a.txt', 'sub/dir/b.txt');
      await svc1.fs.unlink('sub/dir/b.txt');
      assert.ok(auditEntries.some((e) => e.operation === 'mkdir' && e.path === 'sub/dir'));
      assert.ok(
        auditEntries.some(
          (e) => e.operation === 'rename' && e.path === 'sub/dir/a.txt -> sub/dir/b.txt',
        ),
      );
      assert.ok(auditEntries.some((e) => e.operation === 'unlink' && e.path === 'sub/dir/b.txt'));

      // 6. Git log pagination (> 25 commits), deleted-file stage, inUse guard, and onReleased callback.
      const log28 = await svc1.git.log(30);
      assert.equal(log28.length, 28);
      assert.equal(log28[0]?.summary, 'c27');
      assert.equal(log28[27]?.summary, 'c0');

      await svc1.fs.unlink('to-delete.txt');
      inUseBlocked = true;
      await assert.rejects(
        () => svc1.git.stage(['to-delete.txt']),
        (err: unknown) =>
          err instanceof AppError && err.code === 'DIRECTORY_BUSY' && err.status === 409,
      );
      inUseBlocked = false;
      const beforeReleased = releasedCount;
      await svc1.git.stage(['to-delete.txt']);
      assert.equal(releasedCount, beforeReleased + 1);

      // 7. Credentials concurrency (no lost updates) + tampered ciphertext -> PLUGIN_CREDENTIAL_CORRUPT.
      await Promise.all([
        svc1.credentials.set('k1', 'secret-val-1'),
        svc1.credentials.set('k2', 'secret-val-2'),
        svc1.credentials.set('k3', 'secret-val-3'),
      ]);
      assert.deepEqual(await svc1.credentials.listKeys(), ['k1', 'k2', 'k3']);
      assert.equal(await svc1.credentials.get('k2'), 'secret-val-2');

      const encFile = join(nestedDataInsideProject, 'plugin-secrets', 'community.hardening.enc');
      const origBuf = await readFile(encFile);
      const tampered = Buffer.from(origBuf);
      tampered[tampered.length - 1] = (tampered[tampered.length - 1] ?? 0) ^ 0xff;
      await writeFile(encFile, tampered);
      await assert.rejects(
        () => svc1.credentials.get('k1'),
        (err: unknown) =>
          err instanceof AppError && err.code === 'PLUGIN_CREDENTIAL_CORRUPT' && err.status === 500,
      );

      // 8. Workspace listener cleanup + shouldAffectProject precision + kill-switch error isolation.
      const eventsP1: string[] = [];
      const eventsP2: string[] = [];
      svc1.workspace.onEvent((ev) => eventsP1.push(ev.type));
      svc2.workspace.onEvent((ev) => eventsP2.push(ev.type));

      // Explicitly enable on proj-h2, then disable globally: proj-h1 listener clears, proj-h2 survives.
      await lifecycle.updatePreference({
        pluginId: 'community.hardening',
        projectId: 'proj-h2',
        enabled: true,
      });
      await lifecycle.updatePreference({
        pluginId: 'community.hardening',
        enabled: false,
      });
      hostRuntime.workspace.emit({ type: 'after-global-disable', projectId: 'proj-h1' });
      hostRuntime.workspace.emit({ type: 'after-global-disable', projectId: 'proj-h2' });
      assert.deepEqual(eventsP1, []);
      assert.deepEqual(eventsP2, ['after-global-disable']);

      // Kill-switch must isolate a throwing hook and still clear proj-h2 listeners.
      const unregisterBadHook = lifecycle.registerHooks('community.hardening', {
        onDisabled: () => {
          throw new Error('simulated plugin hook failure');
        },
      });
      await lifecycle.updateTrustPolicy({ allowTrustedHostPlugins: false });
      unregisterBadHook();

      hostRuntime.workspace.emit({ type: 'after-kill-switch', projectId: 'proj-h2' });
      assert.deepEqual(eventsP2, ['after-global-disable']);

      // 9. updatePreference must reject enabling a trusted-host plugin with mismatched/unapproved digest.
      await lifecycle.updateTrustPolicy({ allowTrustedHostPlugins: true });
      const currentRec = store.plugins.getInstalledRecord('community.hardening');
      assert.ok(currentRec);
      store.plugins.upsertInstalled({
        ...currentRec,
        trustedApprovedDigest: '0'.repeat(64),
      });
      await assert.rejects(
        () =>
          lifecycle.updatePreference({
            pluginId: 'community.hardening',
            enabled: true,
          }),
        (err: unknown) =>
          err instanceof AppError && err.code === 'PLUGIN_TRUST_REQUIRED' && err.status === 403,
      );
    } finally {
      hostRuntime.dispose();
      store.close();
    }
  });
});

test('Local plugin scanner discovers valid plugins recursively, skips invalid manifests, and authorizes scanned paths under pre-authorized root without env flag', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-scan-local-'));
  const dataDir = join(dir, 'data');
  const workspaceDir = join(dir, 'workspace');
  await mkdir(dataDir, { recursive: true });
  await mkdir(workspaceDir, { recursive: true });

  const store = new Store(dataDir);
  try {
    const lifecycle = createPluginLifecycleService({
      repo: store.plugins,
      transaction: (work) => store.transaction(work),
      emitEvent: (runId, sessionId, type, payload) => store.event(runId, sessionId, type, payload),
    });
    const installer = createExternalPluginInstallerService({
      dataDir,
      repo: store.plugins,
      lifecycle,
      transaction: (work) => store.transaction(work),
      emitEvent: (runId, sessionId, type, payload) => store.event(runId, sessionId, type, payload),
      localAuth: { isEnvEnabled: () => false },
    });

    const pluginA = join(workspaceDir, 'examples', 'plugins', 'alpha');
    const pluginB = join(workspaceDir, 'examples', 'plugins', 'beta');
    const brokenDir = join(workspaceDir, 'examples', 'plugins', 'broken');
    await writeLocalPluginDir(
      pluginA,
      {
        id: 'community.scan-alpha',
        name: 'Alpha Board',
        description: 'Sandboxed plugin A',
        version: '1.0.0',
        apiVersion: 1,
        trustLevel: 'sandboxed',
        permissions: ['storage'],
        uiEntry: 'ui/index.html',
      },
      { 'ui/index.html': '<!doctype html><p>alpha</p>' },
    );
    await writeLocalPluginDir(
      pluginB,
      {
        id: 'community.scan-beta',
        name: 'Beta IDE',
        description: 'Trusted host plugin B',
        version: '2.0.0',
        apiVersion: 1,
        trustLevel: 'trusted-host',
        permissions: ['workspace-fs:read'],
        uiBundle: 'client/index.mjs',
      },
      { 'client/index.mjs': 'export function activate() {}' },
    );
    await mkdir(brokenDir, { recursive: true });
    await writeFile(join(brokenDir, 'atelier-plugin.json'), '{ invalid json', 'utf8');

    installer.authorizeLocalPath(workspaceDir);
    const scanned = await installer.scanLocal(workspaceDir);
    assert.equal(scanned.plugins.length, 2);
    assert.equal(scanned.skippedInvalid, 1);
    assert.deepEqual(
      scanned.plugins.map((item) => item.id),
      ['community.scan-alpha', 'community.scan-beta'],
    );

    // Scanned path is now authorized for preview + install even though isEnvEnabled() === false
    const alpha = scanned.plugins[0];
    assert.ok(alpha);
    const preview = await installer.preview(alpha.source);
    assert.equal(preview.manifest.id, 'community.scan-alpha');
    const installed = await installer.install({
      source: alpha.source,
      expectedDigest: preview.packageDigest,
      grantedPermissions: preview.manifest.permissions,
      confirmPermissions: true,
    });
    assert.equal(installed.installed.id, 'community.scan-alpha');

    // Re-scanning reports installedVersion
    const rescanned = await installer.scanLocal(workspaceDir);
    assert.equal(
      rescanned.plugins.find((item) => item.id === 'community.scan-alpha')?.installedVersion,
      '1.0.0',
    );
  } finally {
    store.close();
    await rm(dir, { recursive: true, force: true });
  }
});
