/**
 * @file 测试插件宿主文件系统受控删除原语（fs.rm）的路径安全、符号链接防护、权限门禁与 Worker 桥接路由。
 * @implementation 覆盖单文件删除、空目录/非空目录递归删除、根目录/.claude/dataDir 拦截、子树符号链接与敏感文件防穿透、workspace-fs:write 权限门禁及 worker-host-calls 参数校验。
 * @updated 2026-12-20T22:20:00-08:00
 */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import type { ExternalPluginPermission } from '#shared/plugins/index.js';
import type {
  InstalledExternalPluginRecord,
  PluginLifecycleService,
} from '#server/modules/plugins/types.js';
import { createWorkerHostCallSession } from '#server/modules/plugins/external/worker-host-calls.js';
import { createHostServiceContainer } from '#server/modules/plugins/host-services/container.js';
import type { PluginHostServiceBindings } from '#server/modules/plugins/host-services/types.js';
import {
  createPluginHostFsAdapter,
  type PluginHostFsAuditEntry,
} from '#server/runtime/plugin-host-services.js';

const DIGEST_64 = 'a'.repeat(64);

function createTempProjectFixture() {
  return mkdtemp(join(tmpdir(), 'atelier-plugin-fs-rm-'));
}

function makeTrustedRecord(
  id: string,
  installDir: string,
  grantedPermissions: readonly ExternalPluginPermission[],
): InstalledExternalPluginRecord {
  return {
    id,
    manifest: {
      id,
      name: `Plugin ${id}`,
      description: 'Tier 2 test plugin',
      version: '1.0.0',
      apiVersion: 1,
      trustLevel: 'trusted-host',
      icon: 'puzzle',
      defaultEnabled: true,
      permissions: [...grantedPermissions],
      uiEntry: 'ui/index.html',
      uiBundle: 'dist/client/index.mjs',
      serverEntry: 'worker/index.mjs',
      contributes: {},
    },
    source: { kind: 'local', path: installDir },
    packageDigest: DIGEST_64,
    grantedPermissions: [...grantedPermissions],
    trustLevel: 'trusted-host',
    trustedApprovedAt: '2026-12-20T00:00:00.000Z',
    trustedApprovedDigest: DIGEST_64,
    installedAt: '2026-12-20T00:00:00.000Z',
    updatedAt: '2026-12-20T00:00:00.000Z',
    installDir,
  };
}

function createStubLifecycle(
  records: Map<string, InstalledExternalPluginRecord>,
): PluginLifecycleService {
  return {
    getInstalledRecord: (id: string) => records.get(id),
    readPreferences: () => ({
      version: 1 as const,
      allowTrustedHostPlugins: true,
      global: {},
      byProject: {},
    }),
    isTrustedHostAllowed: () => true,
    isEnabled: (id: string) => records.has(id),
    registerHooks: () => () => undefined,
    registerTrustedHostKillSwitch: () => () => undefined,
  } as unknown as PluginLifecycleService;
}

test('createPluginHostFsAdapter.rm deletes files, empty dirs, and recursive dirs while enforcing non-empty check and audit logs', async () => {
  const rootDir = await createTempProjectFixture();
  const projectDir = join(rootDir, 'project');
  const dataDir = join(rootDir, 'app-data');
  await mkdir(projectDir, { recursive: true });
  await mkdir(dataDir, { recursive: true });

  const audits: PluginHostFsAuditEntry[] = [];
  const adapter = createPluginHostFsAdapter({
    projects: {
      getProject: (id) =>
        id === 'p1'
          ? {
              id: 'p1',
              path: projectDir,
              name: 'P1',
              branch: 'main',
              available: true,
              createdAt: '2026-12-20T00:00:00.000Z',
            }
          : undefined,
    },
    dataDir,
    onAudit: (entry) => audits.push(entry),
  });

  try {
    // 1. Delete single file
    await writeFile(join(projectDir, 'hello.txt'), 'world', 'utf8');
    await adapter.rm('community.code-explorer-ide', 'p1', 'hello.txt');
    assert.equal(existsSync(join(projectDir, 'hello.txt')), false);
    assert.equal(audits.at(-1)?.operation, 'rm');

    // 2. Delete empty directory with recursive=false
    await mkdir(join(projectDir, 'empty-dir'));
    await adapter.rm('community.code-explorer-ide', 'p1', 'empty-dir', { recursive: false });
    assert.equal(existsSync(join(projectDir, 'empty-dir')), false);

    // 3. Reject non-empty directory when recursive=false
    await mkdir(join(projectDir, 'nested/sub'), { recursive: true });
    await writeFile(join(projectDir, 'nested/sub/a.ts'), 'export const a = 1;\n', 'utf8');
    await assert.rejects(
      () => adapter.rm('community.code-explorer-ide', 'p1', 'nested', { recursive: false }),
      (err: { code?: string; status?: number }) =>
        err.code === 'DIR_NOT_EMPTY' && err.status === 409,
    );
    assert.equal(existsSync(join(projectDir, 'nested/sub/a.ts')), true);

    // 4. Recursively delete non-empty directory when recursive=true
    await adapter.rm('community.code-explorer-ide', 'p1', 'nested', { recursive: true });
    assert.equal(existsSync(join(projectDir, 'nested')), false);
    assert.equal(audits.filter((a) => a.operation === 'rm').length, 3);
  } finally {
    await rm(rootDir, { recursive: true, force: true });
  }
});

test('createPluginHostFsAdapter.rm blocks root, .claude, dataDir containment, symlink subtrees, and sensitive files', async () => {
  const rootDir = await createTempProjectFixture();
  const projectDir = join(rootDir, 'project');
  const dataDir = join(projectDir, 'internal-data-holder', 'data');
  const outsideFile = join(rootDir, 'outside.txt');
  await mkdir(dataDir, { recursive: true });
  await mkdir(join(projectDir, '.claude'), { recursive: true });
  await writeFile(join(projectDir, '.claude', 'settings.json'), '{}', 'utf8');
  await writeFile(outsideFile, 'do-not-delete', 'utf8');

  const adapter = createPluginHostFsAdapter({
    projects: {
      getProject: (id) =>
        id === 'p1'
          ? {
              id: 'p1',
              path: projectDir,
              name: 'P1',
              branch: 'main',
              available: true,
              createdAt: '2026-12-20T00:00:00.000Z',
            }
          : undefined,
    },
    dataDir,
  });

  try {
    // Root path blocked
    await assert.rejects(
      () => adapter.rm('community.code-explorer-ide', 'p1', '', { recursive: true }),
      (err: { code?: string }) => err.code === 'PATH_DENIED',
    );
    await assert.rejects(
      () => adapter.rm('community.code-explorer-ide', 'p1', '.', { recursive: true }),
      (err: { code?: string }) => err.code === 'PATH_DENIED',
    );

    // .claude blocked
    await assert.rejects(
      () => adapter.rm('community.code-explorer-ide', 'p1', '.claude', { recursive: true }),
      (err: { code?: string }) => err.code === 'PATH_DENIED',
    );

    // Ancestor containing dataDir blocked
    await assert.rejects(
      () =>
        adapter.rm('community.code-explorer-ide', 'p1', 'internal-data-holder', {
          recursive: true,
        }),
      (err: { code?: string }) => err.code === 'PATH_DENIED',
    );
    assert.equal(existsSync(dataDir), true);

    // Subtree containing symlink blocked
    await mkdir(join(projectDir, 'with-link'), { recursive: true });
    await symlink(outsideFile, join(projectDir, 'with-link', 'escape.txt'));
    await assert.rejects(
      () => adapter.rm('community.code-explorer-ide', 'p1', 'with-link', { recursive: true }),
      (err: { code?: string }) => err.code === 'PATH_DENIED',
    );
    assert.equal(existsSync(outsideFile), true);
    assert.equal(existsSync(join(projectDir, 'with-link')), true);

    // Subtree containing sensitive file (.env) blocked
    await mkdir(join(projectDir, 'with-secret'), { recursive: true });
    await writeFile(join(projectDir, 'with-secret', '.env'), 'SECRET=1\n', 'utf8');
    await assert.rejects(
      () => adapter.rm('community.code-explorer-ide', 'p1', 'with-secret', { recursive: true }),
      (err: { code?: string }) => err.code === 'PATH_DENIED',
    );
    assert.equal(existsSync(join(projectDir, 'with-secret', '.env')), true);
  } finally {
    await rm(rootDir, { recursive: true, force: true });
  }
});

test('createHostServiceContainer enforces workspace-fs:write for fs.rm and worker-host-calls validates params', async () => {
  const rootDir = await createTempProjectFixture();
  const projectDir = join(rootDir, 'project');
  const dataDir = join(rootDir, 'data');
  await mkdir(join(projectDir, 'folder'), { recursive: true });
  await mkdir(dataDir, { recursive: true });
  await writeFile(join(projectDir, 'folder', 'demo.ts'), 'export {};\n', 'utf8');

  const fsAdapter = createPluginHostFsAdapter({
    projects: {
      getProject: (id) =>
        id === 'p1'
          ? {
              id: 'p1',
              path: projectDir,
              name: 'P1',
              branch: 'main',
              available: true,
              createdAt: '2026-12-20T00:00:00.000Z',
            }
          : undefined,
    },
    dataDir,
  });

  const bindings: PluginHostServiceBindings = {
    fs: fsAdapter,
    git: {
      status: async () => ({ branch: 'main', files: [] }),
      diff: async () => '',
      log: async () => [],
      stage: async () => undefined,
      unstage: async () => undefined,
      commit: async () => ({ hash: '0000000', summary: '' }),
      activeWriteCount: () => 0,
    } as unknown as PluginHostServiceBindings['git'],
    credentials: {
      get: async () => null,
      set: async () => undefined,
      delete: async () => false,
      listKeys: async () => [],
      clearPlugin: async () => undefined,
    },
    workspace: {
      getActiveProject: async () => ({ id: 'p1', name: 'P1' }),
      onEvent: () => () => undefined,
      clearListenersForPlugin: () => undefined,
      clearAllListeners: () => undefined,
    },
  };

  const records = new Map<string, InstalledExternalPluginRecord>([
    ['community.readonly', makeTrustedRecord('community.readonly', rootDir, ['workspace-fs:read'])],
    [
      'community.code-explorer-ide',
      makeTrustedRecord('community.code-explorer-ide', rootDir, [
        'workspace-fs:read',
        'workspace-fs:write',
      ]),
    ],
  ]);

  const container = createHostServiceContainer({
    lifecycle: createStubLifecycle(records),
    bindings,
  });

  try {
    // Missing workspace-fs:write permission -> denied
    const readOnlyScoped = container.forPlugin('community.readonly', 'p1');
    await assert.rejects(
      async () => readOnlyScoped.fs.rm('folder', { recursive: true }),
      (err: { code?: string }) => err.code === 'PLUGIN_PERMISSION_DENIED',
    );
    assert.equal(existsSync(join(projectDir, 'folder', 'demo.ts')), true);

    // Granted workspace-fs:write -> routed via worker-host-calls
    const sent: Record<string, unknown>[] = [];
    const session = createWorkerHostCallSession({
      pluginId: 'community.code-explorer-ide',
      projectId: 'p1',
      getHostServices: () => container,
      sendToWorker: (msg) => sent.push(msg),
      streamWindowBytes: 65536,
    });

    // Invalid recursive type -> INVALID_PARAMS
    await session.handleCall({
      kind: 'host-call',
      id: 'rm-bad',
      service: 'fs',
      method: 'rm',
      params: { path: 'folder', recursive: 'yes' },
    });
    const badResult = sent.find((m) => m.id === 'rm-bad') as
      | { ok?: boolean; error?: { code?: string } }
      | undefined;
    assert.equal(badResult?.ok, false);
    assert.equal(badResult?.error?.code, 'INVALID_INPUT');

    // Valid recursive delete -> succeeds
    await session.handleCall({
      kind: 'host-call',
      id: 'rm-ok',
      service: 'fs',
      method: 'rm',
      params: { path: 'folder', recursive: true },
    });
    const okResult = sent.find((m) => m.id === 'rm-ok') as { ok?: boolean } | undefined;
    assert.equal(okResult?.ok, true);
    assert.equal(existsSync(join(projectDir, 'folder')), false);

    session.dispose();
    container.disposeAll();
  } finally {
    await rm(rootDir, { recursive: true, force: true });
  }
});
