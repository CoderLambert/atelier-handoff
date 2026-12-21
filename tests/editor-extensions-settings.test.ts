/**
 * @file 验证编辑器扩展双层配置（全局 + 项目覆盖）、项目特征推荐探测器与 LSP 启停/重启联动。
 * @implementation 使用隔离临时 $ATELIER_DATA_DIR 与临时项目目录，验证原子持久化、路径穿越消毒、推荐匹配与瞬态 SSE 广播。
 * @updated 2026-12-21T03:26:00-08:00
 */
import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { EditorExtensionsUpdatedEvent } from '#shared/editor-extensions/index.js';
import {
  clearRecommendationCache,
  createEditorExtensionService,
  createEditorExtensionSettingsStore,
} from '#server/modules/editor-extensions/index.js';

test('editor extensions dual-layer settings persist globally and per-project with safe segment hashing', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'atelier-ext-data-'));
  try {
    const store1 = createEditorExtensionSettingsStore(dataDir);
    assert.equal(store1.isExtensionEnabledSync('builtin.emmet', 'proj-a'), true);

    await store1.setEnabled({
      extensionId: 'builtin.emmet',
      enabled: false,
      scope: 'global',
      projectId: null,
    });
    assert.equal(store1.isExtensionEnabledSync('builtin.emmet', 'proj-a'), false);

    // Project override re-enables for a tricky projectId containing traversal chars
    const trickyProjectId = '../proj/a:test';
    await store1.setEnabled({
      extensionId: 'builtin.emmet',
      enabled: true,
      scope: 'project',
      projectId: trickyProjectId,
    });
    assert.equal(store1.isExtensionEnabledSync('builtin.emmet', trickyProjectId), true);
    assert.equal(store1.isExtensionEnabledSync('builtin.emmet', 'proj-other'), false);

    // Reload from disk in a fresh store instance
    const store2 = createEditorExtensionSettingsStore(dataDir);
    assert.equal(store2.isExtensionEnabledSync('builtin.emmet', trickyProjectId), true);
    assert.equal(store2.isExtensionEnabledSync('builtin.emmet', 'proj-other'), false);

    const projectFiles = await readdir(join(dataDir, 'editor-extensions', 'projects'));
    assert.equal(projectFiles.length, 1);
    assert.ok(!projectFiles[0]?.includes('..'));

    // Clear project override back to inherit global (false)
    await store2.setEnabled({
      extensionId: 'builtin.emmet',
      enabled: null,
      scope: 'project',
      projectId: trickyProjectId,
    });
    assert.equal(store2.isExtensionEnabledSync('builtin.emmet', trickyProjectId), false);
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
});

test('EditorExtensionService detects project recommendations, syncs LSP enablement, and emits SSE events', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'atelier-ext-svc-data-'));
  const projectRoot = await mkdtemp(join(tmpdir(), 'atelier-ext-proj-'));
  try {
    clearRecommendationCache();
    await writeFile(join(projectRoot, 'tsconfig.json'), '{}\n', 'utf8');
    await writeFile(
      join(projectRoot, 'package.json'),
      JSON.stringify({ dependencies: { react: '^19.0.0' } }),
      'utf8',
    );

    const events: EditorExtensionsUpdatedEvent[] = [];
    const syncCalls: { projectId: string | null; serverId: string; enabled: boolean }[] = [];
    const restartCalls: { projectId: string; serverId: string }[] = [];

    const service = createEditorExtensionService({
      dataDir,
      resolveProjectRoot: (id) => (id === 'p1' ? projectRoot : null),
      emitUpdated: (ev) => events.push(ev),
      getLspBridge: () => ({
        getStatus: (pid) => ({
          projectId: pid,
          servers: [
            {
              serverId: 'typescript',
              backend: 'stdio',
              languageIds: ['typescript'],
              root: '.',
              state: 'ready',
              errorCount: 0,
              warningCount: 0,
            },
          ],
          totalErrors: 0,
          totalWarnings: 0,
        }),
        async syncServerEnabled(projectId, serverId, enabled) {
          syncCalls.push({ projectId, serverId, enabled });
        },
        async restartServer(projectId, serverId) {
          restartCalls.push({ projectId, serverId });
        },
      }),
    });

    const snapshot = await service.list('p1');
    const tsItem = snapshot.items.find((i) => i.manifest.id === 'lsp.typescript');
    const reactSnippets = snapshot.items.find((i) => i.manifest.id === 'builtin.react-snippets');
    const goItem = snapshot.items.find((i) => i.manifest.id === 'lsp.go');
    assert.equal(tsItem?.recommended, true);
    assert.equal(tsItem?.runtimeState, 'ready');
    assert.equal(reactSnippets?.recommended, true);
    assert.equal(goItem?.recommended, false);

    // Disable lsp.typescript for project p1
    const updated = await service.setEnabled({
      extensionId: 'lsp.typescript',
      enabled: false,
      scope: 'project',
      projectId: 'p1',
    });
    assert.equal(updated.effectiveEnabled, false);
    assert.equal(updated.projectOverride, false);
    assert.equal(service.isLspServerEnabled('p1', 'typescript'), false);
    assert.deepEqual(syncCalls, [{ projectId: 'p1', serverId: 'typescript', enabled: false }]);
    assert.equal(events.at(-1)?.reason, 'toggle');

    // Restart lsp.typescript
    await service.restart({ extensionId: 'lsp.typescript', projectId: 'p1' });
    assert.deepEqual(restartCalls, [{ projectId: 'p1', serverId: 'typescript' }]);
    assert.equal(events.at(-1)?.reason, 'restart');
  } finally {
    await rm(dataDir, { recursive: true, force: true });
    await rm(projectRoot, { recursive: true, force: true });
  }
});

test('EditorExtensionSettingsStore serializes concurrent setEnabled writes without lost updates', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-ext-race-'));
  try {
    const store = createEditorExtensionSettingsStore(dir);
    await Promise.all([
      store.setEnabled({
        extensionId: 'builtin.emmet',
        enabled: false,
        scope: 'global',
        projectId: null,
      }),
      store.setEnabled({
        extensionId: 'builtin.jsx-auto-close',
        enabled: false,
        scope: 'global',
        projectId: null,
      }),
      store.setEnabled({
        extensionId: 'builtin.react-snippets',
        enabled: false,
        scope: 'global',
        projectId: null,
      }),
    ]);

    const reloaded = createEditorExtensionSettingsStore(dir);
    assert.equal(reloaded.isExtensionEnabledSync('builtin.emmet', null), false);
    assert.equal(reloaded.isExtensionEnabledSync('builtin.jsx-auto-close', null), false);
    assert.equal(reloaded.isExtensionEnabledSync('builtin.react-snippets', null), false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
