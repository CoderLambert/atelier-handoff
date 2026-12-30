/**
 * @file 验证 Batch 2 P1 工作台能力桥接（File Preview / Git / Browser）输入安全消毒、冻结 SDK 暴露、冷启动 sync 标记与卸载中止语义。
 * @implementation 覆盖路径遍历/.git（含 NTFS 尾随空格点与编码形式）拒止、Git ref 参数注入拒止、非 http(s) 及带凭证 URL 拒止、行号边界、冻结 SDK 生命周期保护、hasSynced 状态流转及 GitBoardRequest 同仓/跨仓文件请求语义。
 * @updated 2026-12-26T01:19:00-06:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { AtelierHostSDK, InstalledExternalPlugin } from '@shared/plugins';
import { HostToastStore } from '@components/ui/toast-store';
import { resolveNextGitBoardRequest } from '../../panels/git-board-request';
import { TrustedPluginContributionRegistry } from '../host-sdk/slot-registry';
import { TrustedHostPluginLoader } from '../host-sdk/trusted-loader';
import {
  sanitizeWorkbenchBrowserUrl,
  sanitizeWorkbenchFilePath,
  sanitizeWorkbenchGitRef,
  workbenchPluginBridge,
} from '../host-sdk/workbench-bridge';
import { PluginSurfaceRegistry } from '../surfaces/surface-store';

const DIGEST = 'c'.repeat(64);

function makePlugin(): InstalledExternalPlugin {
  return {
    id: 'community.p1-bridge-test',
    trustLevel: 'trusted-host',
    packageDigest: DIGEST,
    trustedApprovedDigest: DIGEST,
    trustedApprovedAt: '2026-12-20T00:00:00.000Z',
    grantedPermissions: ['storage', 'workspace-fs:read', 'git:read', 'network'],
    installedAt: '2026-12-20T00:00:00.000Z',
    updatedAt: '2026-12-20T00:00:00.000Z',
    source: { kind: 'local', path: '/tmp/p1-bridge-test' },
    manifest: {
      id: 'community.p1-bridge-test',
      name: 'P1 Bridge Test',
      description: 'Tests P1 workbench bridge capabilities.',
      version: '1.0.0',
      apiVersion: 1,
      trustLevel: 'trusted-host',
      icon: 'puzzle',
      defaultEnabled: true,
      permissions: ['storage', 'workspace-fs:read', 'git:read', 'network'],
      uiEntry: 'ui/index.html',
      uiBundle: 'dist/client/index.mjs',
      contributes: {},
    },
  };
}

test('P1 sanitizers reject path traversal, .git variants, encoded segments, git flag injection, and unsafe/credentialed URLs', () => {
  // File path sanitizer
  assert.equal(sanitizeWorkbenchFilePath('src/app/index.ts'), 'src/app/index.ts');
  assert.equal(sanitizeWorkbenchFilePath('./src/app/index.ts'), 'src/app/index.ts');
  assert.equal(sanitizeWorkbenchFilePath('../etc/passwd'), null);
  assert.equal(sanitizeWorkbenchFilePath('src/../../etc/passwd'), null);
  assert.equal(sanitizeWorkbenchFilePath('/etc/passwd'), null);
  assert.equal(sanitizeWorkbenchFilePath('\\\\server\\share\\a.txt'), null);
  assert.equal(sanitizeWorkbenchFilePath('C:\\Windows\\win.ini'), null);
  assert.equal(sanitizeWorkbenchFilePath('.git/config'), null);
  assert.equal(sanitizeWorkbenchFilePath('nested/.GIT/HEAD'), null);
  assert.equal(sanitizeWorkbenchFilePath('.git /config'), null);
  assert.equal(sanitizeWorkbenchFilePath('.git./config'), null);
  assert.equal(sanitizeWorkbenchFilePath('%2e%2e/etc/passwd'), null);
  assert.equal(sanitizeWorkbenchFilePath('src/a%2fb.ts'), null);
  assert.equal(sanitizeWorkbenchFilePath('src/a\0b.ts'), null);
  assert.equal(sanitizeWorkbenchFilePath('src/a\nb.ts'), null);
  assert.equal(sanitizeWorkbenchFilePath('.'), null);
  assert.equal(sanitizeWorkbenchFilePath('./'), null);
  assert.equal(sanitizeWorkbenchFilePath('a'.repeat(501)), null);

  // Git ref sanitizer
  const sha1 = 'a'.repeat(40);
  const sha256 = 'B'.repeat(64);
  assert.equal(sanitizeWorkbenchGitRef(sha1), sha1);
  assert.equal(sanitizeWorkbenchGitRef(sha256), sha256.toLowerCase());
  assert.equal(sanitizeWorkbenchGitRef('main'), null);
  assert.equal(sanitizeWorkbenchGitRef('feat/plugin-p1'), null);
  assert.equal(sanitizeWorkbenchGitRef('8c180b4d'), null);
  assert.equal(sanitizeWorkbenchGitRef('--exec=whoami'), null);
  assert.equal(sanitizeWorkbenchGitRef('-n'), null);
  assert.equal(sanitizeWorkbenchGitRef('main..HEAD'), null);
  assert.equal(sanitizeWorkbenchGitRef('HEAD@{1}'), null);
  assert.equal(sanitizeWorkbenchGitRef('refs/heads/main.lock'), null);
  assert.equal(sanitizeWorkbenchGitRef('bad ref'), null);
  assert.equal(sanitizeWorkbenchGitRef('/leading'), null);
  assert.equal(sanitizeWorkbenchGitRef('trailing/'), null);

  // Browser URL sanitizer
  assert.equal(
    sanitizeWorkbenchBrowserUrl('https://example.com/docs?q=1'),
    'https://example.com/docs?q=1',
  );
  assert.equal(
    sanitizeWorkbenchBrowserUrl('http://localhost:3000/api'),
    'http://localhost:3000/api',
  );
  assert.equal(sanitizeWorkbenchBrowserUrl('javascript:alert(1)'), null);
  assert.equal(sanitizeWorkbenchBrowserUrl('file:///etc/passwd'), null);
  assert.equal(sanitizeWorkbenchBrowserUrl('data:text/html,<script>alert(1)</script>'), null);
  assert.equal(sanitizeWorkbenchBrowserUrl('about:blank'), null);
  assert.equal(sanitizeWorkbenchBrowserUrl('https://user:pass@example.com/phish'), null);
  assert.equal(sanitizeWorkbenchBrowserUrl('https://user@example.com/phish'), null);
  assert.equal(sanitizeWorkbenchBrowserUrl('https://example.com/\nfoo'), null);
  assert.equal(sanitizeWorkbenchBrowserUrl(`https://example.com/${'a'.repeat(2048)}`), null);
});

test('P1 workbenchPluginBridge enforces input validation before invoking provider and forwards sanitized values', async () => {
  const calls: Array<{ method: string; arg: unknown }> = [];

  const unregister = workbenchPluginBridge.register({
    getActiveSessionId: () => 'sess-1',
    getActiveProjectId: () => 'proj-1',
    getModuleStatus: () => ({ enabled: true, availability: 'available' }),
    openPanel: async () => ({ ok: true, data: undefined }),
    insertToComposer: async () => ({ ok: true, data: undefined }),
    runInTerminal: async () => ({ ok: false, reason: 'module-unavailable' }),
    openFilePreview: async (req) => {
      calls.push({ method: 'openFilePreview', arg: req });
      return { ok: true, data: undefined };
    },
    openGitPanel: async (req) => {
      calls.push({ method: 'openGitPanel', arg: req });
      return { ok: true, data: undefined };
    },
    openGitDiff: async (req) => {
      calls.push({ method: 'openGitDiff', arg: req });
      return { ok: true, data: undefined };
    },
    openBrowserUrl: async (req) => {
      calls.push({ method: 'openBrowserUrl', arg: req });
      return { ok: true, data: undefined };
    },
  });

  try {
    // Rejected inputs never reach provider
    assert.deepEqual(await workbenchPluginBridge.openFilePreview({ path: '../secret.txt' }), {
      ok: false,
      reason: 'invalid-target',
      message: 'File path must be a safe workspace-relative path.',
    });
    assert.equal(
      (await workbenchPluginBridge.openFilePreview({ path: 'src/a.ts', line: 0 })).ok,
      false,
    );
    assert.equal(
      (await workbenchPluginBridge.openFilePreview({ path: 'src/a.ts', column: 1.5 })).ok,
      false,
    );
    assert.equal((await workbenchPluginBridge.openGitDiff({ ref: '--upload-pack=sh' })).ok, false);
    assert.equal(
      (await workbenchPluginBridge.openBrowserUrl({ url: 'javascript:alert(1)' })).ok,
      false,
    );
    assert.equal(calls.length, 0);

    // Valid inputs are normalized and forwarded
    assert.deepEqual(
      await workbenchPluginBridge.openFilePreview({ path: './src/index.ts', line: 42, column: 3 }),
      { ok: true, data: undefined },
    );
    assert.deepEqual(await workbenchPluginBridge.openGitPanel({ tab: 'history' }), {
      ok: true,
      data: undefined,
    });
    assert.deepEqual(
      await workbenchPluginBridge.openGitDiff({ path: './src/index.ts', ref: 'a'.repeat(40) }),
      { ok: true, data: undefined },
    );
    assert.deepEqual(
      await workbenchPluginBridge.openBrowserUrl({
        url: 'https://example.com',
        target: 'internal',
      }),
      { ok: true, data: undefined },
    );

    assert.deepEqual(calls, [
      { method: 'openFilePreview', arg: { path: 'src/index.ts', line: 42, column: 3 } },
      { method: 'openGitPanel', arg: { tab: 'history' } },
      { method: 'openGitDiff', arg: { path: 'src/index.ts', ref: 'a'.repeat(40) } },
      {
        method: 'openBrowserUrl',
        arg: { url: 'https://example.com/', target: 'internal' },
      },
    ]);
  } finally {
    unregister();
  }

  // After unregister, bridge fails closed with module-unavailable
  assert.equal((await workbenchPluginBridge.openFilePreview({ path: 'src/index.ts' })).ok, false);
});

test('P1 frozen sdk.workbench.{files,git,browser} honors availability gates, tracks hasSynced, and aborts after unload', async () => {
  const registry = new TrustedPluginContributionRegistry();
  const surfaceRegistry = new PluginSurfaceRegistry();
  const toastStore = new HostToastStore();
  let capturedSdk: AtelierHostSDK | undefined;

  const unregister = workbenchPluginBridge.register({
    getActiveSessionId: () => 'sess-1',
    getActiveProjectId: () => 'proj-1',
    getModuleStatus: (moduleId) => ({
      enabled: moduleId === 'atelier.git' || moduleId === 'atelier.browser',
      availability: 'available',
    }),
    openPanel: async () => ({ ok: true, data: undefined }),
    insertToComposer: async () => ({ ok: true, data: undefined }),
    runInTerminal: async () => ({ ok: false, reason: 'module-unavailable' }),
    openFilePreview: async () => ({ ok: true, data: undefined }),
    openGitPanel: async () => ({ ok: true, data: undefined }),
    openGitDiff: async () => ({ ok: true, data: undefined }),
    openBrowserUrl: async () => ({ ok: true, data: undefined }),
  });

  const loader = new TrustedHostPluginLoader({
    registry,
    surfaceRegistry,
    toastStore,
    hostVersion: '0.2.0',
    importModule: async () => ({
      activate(sdk) {
        capturedSdk = sdk;
      },
    }),
    onRequestReload: () => undefined,
  });

  try {
    assert.equal(loader.hasSynced(), false);
    await loader.sync({
      allowTrustedHostPlugins: true,
      activeProjectId: 'proj-1',
      isStreamingRun: false,
      targets: [{ plugin: makePlugin(), enabled: true }],
    });
    assert.equal(loader.hasSynced(), true);

    assert.ok(capturedSdk);
    assert.equal(Object.isFrozen(capturedSdk.workbench.files), true);
    assert.equal(Object.isFrozen(capturedSdk.workbench.git), true);
    assert.equal(Object.isFrozen(capturedSdk.workbench.browser), true);
    assert.equal(capturedSdk.workbench.git.isAvailable(), true);
    assert.equal(capturedSdk.workbench.browser.isAvailable(), true);

    assert.equal((await capturedSdk.workbench.files.openPreview({ path: 'README.md' })).ok, true);
    assert.equal((await capturedSdk.workbench.git.openPanel({ tab: 'files' })).ok, true);
    assert.equal((await capturedSdk.workbench.git.openDiff({ path: 'README.md' })).ok, true);
    assert.equal(
      (await capturedSdk.workbench.browser.openUrl({ url: 'https://example.com' })).ok,
      true,
    );

    await loader.disposeAll();
    assert.equal(loader.hasSynced(), false);

    // Post-dispose calls abort cleanly
    assert.equal(capturedSdk.workbench.git.isAvailable(), false);
    assert.equal(capturedSdk.workbench.browser.isAvailable(), false);
    assert.deepEqual(await capturedSdk.workbench.files.openPreview({ path: 'README.md' }), {
      ok: false,
      reason: 'aborted',
    });
    assert.deepEqual(await capturedSdk.workbench.git.openPanel(), {
      ok: false,
      reason: 'aborted',
    });
    assert.deepEqual(await capturedSdk.workbench.git.openDiff(), {
      ok: false,
      reason: 'aborted',
    });
    assert.deepEqual(await capturedSdk.workbench.browser.openUrl({ url: 'https://example.com' }), {
      ok: false,
      reason: 'aborted',
    });
    // Verify Fail-Closed denial for a storage-only plugin
    let deniedSdk: AtelierHostSDK | undefined;
    const deniedLoader = new TrustedHostPluginLoader({
      registry: new TrustedPluginContributionRegistry(),
      surfaceRegistry: new PluginSurfaceRegistry(),
      toastStore: new HostToastStore(),
      hostVersion: '0.2.0',
      importModule: async () => ({
        activate(sdk) {
          deniedSdk = sdk;
        },
      }),
      onRequestReload: () => undefined,
    });
    const basePlugin = makePlugin();
    const storageOnlyPlugin: InstalledExternalPlugin = {
      ...basePlugin,
      id: 'community.p1-bridge-denied',
      grantedPermissions: ['storage'],
      manifest: {
        ...basePlugin.manifest,
        id: 'community.p1-bridge-denied',
        permissions: ['storage'],
      },
    };
    await deniedLoader.sync({
      allowTrustedHostPlugins: true,
      activeProjectId: 'proj-1',
      isStreamingRun: false,
      targets: [{ plugin: storageOnlyPlugin, enabled: true }],
    });
    assert.ok(deniedSdk);
    assert.equal(deniedSdk.workbench.git.isAvailable(), false);
    assert.equal(deniedSdk.workbench.browser.isAvailable(), false);
    assert.equal((await deniedSdk.workbench.files.openPreview({ path: 'README.md' })).ok, false);
    await deniedLoader.disposeAll();
  } finally {
    unregister();
  }
});

test('resolveNextGitBoardRequest preserves selectionId on same repo and clears stale fileRequest across repos', () => {
  const repoA = {
    id: 'repo-a',
    name: 'Repo A',
    path: '/tmp/a',
    available: true,
    branch: 'main',
    createdAt: '2026-12-20T00:00:00.000Z',
  };
  const repoB = {
    id: 'repo-b',
    name: 'Repo B',
    path: '/tmp/b',
    available: true,
    branch: 'main',
    createdAt: '2026-12-20T00:00:00.000Z',
  };
  let idSeq = 0;
  const nextId = () => `id-${++idSeq}`;

  const first = resolveNextGitBoardRequest(undefined, repoA, 'files', undefined, nextId, {
    path: 'src/a.ts',
    line: 12,
    column: 4,
  });
  assert.equal(first.reusedSelection, false);
  assert.deepEqual(first.next.fileRequest, { path: 'src/a.ts', line: 12, column: 4, seq: 1 });

  const second = resolveNextGitBoardRequest(first.next, repoA, 'history', undefined, nextId, {
    path: 'src/b.ts',
    ref: 'main',
  });
  assert.equal(second.reusedSelection, true);
  assert.equal(second.next.selectionId, first.next.selectionId);
  assert.deepEqual(second.next.fileRequest, { path: 'src/b.ts', ref: 'main', seq: 2 });

  const switched = resolveNextGitBoardRequest(second.next, repoB, 'files', undefined, nextId);
  assert.equal(switched.reusedSelection, false);
  assert.notEqual(switched.next.selectionId, second.next.selectionId);
  assert.equal(switched.next.fileRequest, undefined);
});

test('resolveNextGitBoardRequest tracks commitRequest seq on same repo and clears it across repos', () => {
  const repoA = {
    id: 'repo-a',
    name: 'Repo A',
    path: '/tmp/a',
    available: true,
    branch: 'main',
    createdAt: '2026-12-20T00:00:00.000Z',
  };
  const repoB = {
    id: 'repo-b',
    name: 'Repo B',
    path: '/tmp/b',
    available: true,
    branch: 'main',
    createdAt: '2026-12-20T00:00:00.000Z',
  };
  let idSeq = 0;
  const nextId = () => `id-${++idSeq}`;
  const oid1 = '1'.repeat(40);
  const oid2 = '2'.repeat(40);

  const first = resolveNextGitBoardRequest(
    undefined,
    repoA,
    'history',
    undefined,
    nextId,
    undefined,
    oid1,
  );
  assert.equal(first.reusedSelection, false);
  assert.deepEqual(first.next.commitRequest, { oid: oid1, seq: 1 });

  const second = resolveNextGitBoardRequest(
    first.next,
    repoA,
    'history',
    undefined,
    nextId,
    undefined,
    oid2,
  );
  assert.equal(second.reusedSelection, true);
  assert.equal(second.next.selectionId, first.next.selectionId);
  assert.deepEqual(second.next.commitRequest, { oid: oid2, seq: 2 });

  const switched = resolveNextGitBoardRequest(second.next, repoB, 'files', undefined, nextId);
  assert.equal(switched.reusedSelection, false);
  assert.equal(switched.next.commitRequest, undefined);
});

test('P1 workbenchPluginBridge validates and forwards structured file quotes in insertToComposer', async () => {
  const received: unknown[] = [];
  const unregister = workbenchPluginBridge.register({
    getActiveSessionId: () => 'sess-1',
    getActiveProjectId: () => 'proj-1',
    getModuleStatus: () => ({ enabled: true, availability: 'available' }),
    openPanel: async () => ({ ok: true, data: undefined }),
    insertToComposer: async (req) => {
      received.push(req);
      return { ok: true, data: undefined };
    },
    runInTerminal: async () => ({ ok: false, reason: 'module-unavailable' }),
    openFilePreview: async () => ({ ok: true, data: undefined }),
    openGitPanel: async () => ({ ok: true, data: undefined }),
    openGitDiff: async () => ({ ok: true, data: undefined }),
    openBrowserUrl: async () => ({ ok: true, data: undefined }),
  });

  try {
    // Reject unsafe path, invalid line range, and empty snippet
    assert.equal(
      (
        await workbenchPluginBridge.insertToComposer({
          quote: { path: '../secret.ts', startLine: 1, endLine: 2, text: 'const x = 1;' },
        })
      ).ok,
      false,
    );
    assert.equal(
      (
        await workbenchPluginBridge.insertToComposer({
          quote: { path: 'src/a.ts', startLine: 10, endLine: 5, text: 'const x = 1;' },
        })
      ).ok,
      false,
    );
    assert.equal(
      (
        await workbenchPluginBridge.insertToComposer({
          quote: { path: 'src/a.ts', startLine: 1, endLine: 1, text: '   ' },
        })
      ).ok,
      false,
    );
    assert.equal((await workbenchPluginBridge.insertToComposer({ text: '   ' })).ok, false);
    assert.equal(received.length, 0);

    // Valid structured quote is sanitized and forwarded without dumping raw text
    const ok = await workbenchPluginBridge.insertToComposer({
      quote: {
        path: './desktop/browser/cdp-snapshot.mts',
        startLine: 22,
        endLine: 36,
        text: 'const axNodeSchema = z.object({\r\n  nodeId: z.string(),\r\n});  \r\n',
      },
      focus: true,
    });
    assert.deepEqual(ok, { ok: true, data: undefined });
    assert.deepEqual(received, [
      {
        quote: {
          path: 'desktop/browser/cdp-snapshot.mts',
          startLine: 22,
          endLine: 36,
          text: 'const axNodeSchema = z.object({\n  nodeId: z.string(),\n});',
          version: 'worktree',
        },
        mode: undefined,
        focus: true,
      },
    ]);
  } finally {
    unregister();
  }
});

test('P1 workbenchPluginBridge insertToComposer validates, deduplicates, and forwards structured contextPaths', async () => {
  const received: unknown[] = [];
  const unregister = workbenchPluginBridge.register({
    getActiveSessionId: () => 'sess-1',
    getActiveProjectId: () => 'proj-1',
    getModuleStatus: () => ({ enabled: true, availability: 'available' }),
    openPanel: async () => ({ ok: true, data: undefined }),
    insertToComposer: async (req) => {
      received.push(req);
      return { ok: true, data: undefined };
    },
    runInTerminal: async () => ({ ok: false, reason: 'module-unavailable' }),
    openFilePreview: async () => ({ ok: true, data: undefined }),
    openGitPanel: async () => ({ ok: true, data: undefined }),
    openGitDiff: async () => ({ ok: true, data: undefined }),
    openBrowserUrl: async () => ({ ok: true, data: undefined }),
  });

  try {
    // Rejects unsafe path in contextPaths before reaching provider
    const bad = await workbenchPluginBridge.insertToComposer({
      contextPaths: ['../secret.env'],
    });
    assert.equal(bad.ok, false);
    assert.equal(bad.reason, 'invalid-target');
    assert.equal(received.length, 0);

    // Rejects empty contextPaths without text or quote
    const empty = await workbenchPluginBridge.insertToComposer({
      contextPaths: [],
    });
    assert.equal(empty.ok, false);
    assert.equal(empty.reason, 'invalid-target');

    // Accepts, normalizes, and deduplicates contextPaths without requiring raw text
    const ok = await workbenchPluginBridge.insertToComposer({
      contextPaths: ['./src/app.ts', 'src/app.ts', '.dependency-cruiser.cjs'],
      focus: true,
    });
    assert.equal(ok.ok, true);
    assert.deepEqual(received, [
      {
        contextPaths: ['src/app.ts', '.dependency-cruiser.cjs'],
        mode: undefined,
        focus: true,
      },
    ]);
  } finally {
    unregister();
  }
});
