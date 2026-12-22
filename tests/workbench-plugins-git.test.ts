/**
 * @file 验证 T7 atelier.git 插件的服务端繁忙守卫（409 PLUGIN_BUSY）与作用域豁免语义。
 * @implementation 覆盖 CommitAnalysisSessions.activeSummary 与 registerBuiltinPluginLifecycleHooks 的全局/项目级停用拦截及空闲放行。
 * @updated 2026-12-22T07:58:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AppError, type AppConfig, type Project } from '#shared/types.js';
import { Store } from '#server/store.js';
import { DevelopmentWorktrees } from '#server/modules/git/development-worktrees.js';
import type { PluginPreferences } from '#shared/plugins/index.js';
import { WorktreeLeaseManager } from '#server/modules/git/worktree/lease-manager.js';
import {
  CommitAnalysisSessions,
  type CommitAnalysisScope,
} from '#server/modules/git/commit-analysis-sessions.js';
import { createPluginLifecycleService } from '#server/modules/plugins/index.js';
import { registerBuiltinPluginLifecycleHooks } from '#server/runtime/plugin-hooks.js';
import { createPluginHostGitAdapter } from '#server/runtime/plugin-host-services.js';
import type { TerminalManager } from '#server/modules/terminal/manager.js';

function createMemoryPluginHarness(initial?: PluginPreferences) {
  let prefs: PluginPreferences = initial ?? { version: 1, global: {}, byProject: {} };
  const events: Array<{ type: string; payload: unknown }> = [];
  const pluginLifecycle = createPluginLifecycleService({
    repo: {
      readPreferences: () => ({
        version: 1 as const,
        global: { ...prefs.global },
        byProject: Object.fromEntries(
          Object.entries(prefs.byProject).map(([pid, entry]) => [pid, { ...entry }]),
        ),
      }),
      savePreferences: (next) => {
        prefs = {
          version: 1 as const,
          global: { ...next.global },
          byProject: Object.fromEntries(
            Object.entries(next.byProject).map(([pid, entry]) => [pid, { ...entry }]),
          ),
        };
        return prefs;
      },
      listInstalled: () => [],
      getInstalled: () => undefined,
    },
    emitEvent: (_id, _sessionId, type, payload) => {
      events.push({ type, payload });
    },
    transaction: (fn) => fn(),
  });
  return { pluginLifecycle, events };
}

const stubTerminals = {
  activeSummary: () => ({ activeCount: 0 }),
  closeByScope: async () => 0,
} as unknown as TerminalManager;

function makeScope(projectId: string): CommitAnalysisScope {
  return {
    projectId,
    worktreeId: 'wt-1',
    version: 'v1',
    repositoryId: 'repo-1',
    rootIdentity: 'root-1',
    adminIdentity: 'admin-1',
  };
}

const dummyConfig = { model: 'test-model' } as unknown as AppConfig;

test('atelier.git checkDisable rejects with 409 PLUGIN_BUSY while commit analysis is running', async () => {
  let releasePlanner!: () => void;
  const plannerStarted = new Promise<void>((resolve) => {
    releasePlanner = resolve;
  });
  let finishPlanner!: () => void;
  const plannerGate = new Promise<void>((resolve) => {
    finishPlanner = resolve;
  });

  const commitAnalyses = new CommitAnalysisSessions({
    planner: async () => {
      releasePlanner();
      await plannerGate;
      return {
        status: 'ready',
        groups: [],
        unassignedUnitIds: [],
        coverage: {
          batchCount: 1,
          completedBatchCount: 1,
          completedUnitIds: [],
          globalPass: 'not-needed',
          diffUnitIds: [],
          metadataOnlyUnitIds: [],
        },
      };
    },
  });

  const { pluginLifecycle } = createMemoryPluginHarness();
  registerBuiltinPluginLifecycleHooks({
    pluginLifecycle,
    terminals: stubTerminals,
    commitAnalyses,
    disposeBrowser: () => true,
    syncBrowserPolicy: () => true,
  });

  const controller = new AbortController();
  const runningPromise = commitAnalyses.analyze({
    scope: makeScope('proj-a'),
    config: dummyConfig,
    locale: 'zh-CN',
    candidates: [{ id: 'u1', path: 'a.ts', layer: 'unstaged', description: 'edit' }],
    generate: true,
    signal: controller.signal,
  });

  await plannerStarted;

  try {
    assert.deepEqual(commitAnalyses.activeSummary(), { activeCount: 1 });
    assert.deepEqual(commitAnalyses.activeSummary({ projectId: 'proj-a' }), { activeCount: 1 });
    assert.deepEqual(commitAnalyses.activeSummary({ projectId: 'proj-b' }), { activeCount: 0 });

    // Global disable is rejected with 409 PLUGIN_BUSY even with confirm=true
    await assert.rejects(
      () =>
        pluginLifecycle.updatePreference({
          pluginId: 'atelier.git',
          enabled: false,
          confirm: true,
        }),
      (error: unknown) =>
        error instanceof AppError &&
        error.code === 'PLUGIN_BUSY' &&
        error.status === 409 &&
        error.details?.activeCount === 1,
    );

    // Project-scoped disable for the busy project is rejected with 409 PLUGIN_BUSY
    await assert.rejects(
      () =>
        pluginLifecycle.updatePreference({
          pluginId: 'atelier.git',
          projectId: 'proj-a',
          enabled: false,
          confirm: true,
        }),
      (error: unknown) =>
        error instanceof AppError && error.code === 'PLUGIN_BUSY' && error.status === 409,
    );

    // Project-scoped disable for an unrelated idle project succeeds
    const idleResult = await pluginLifecycle.updatePreference({
      pluginId: 'atelier.git',
      projectId: 'proj-b',
      enabled: false,
    });
    assert.equal(idleResult.preferences.byProject['proj-b']?.['atelier.git'], false);

    // If proj-a explicitly opts in (byProject['proj-a']['atelier.git'] = true),
    // global disable does NOT affect proj-a and therefore succeeds without PLUGIN_BUSY
    await pluginLifecycle.updatePreference({
      pluginId: 'atelier.git',
      projectId: 'proj-a',
      enabled: true,
    });
    const globalWithOverride = await pluginLifecycle.updatePreference({
      pluginId: 'atelier.git',
      enabled: false,
    });
    assert.equal(globalWithOverride.preferences.global['atelier.git'], false);

    // Clearing proj-a's override (inherit -> disabled) while proj-a is still busy is rejected
    await assert.rejects(
      () =>
        pluginLifecycle.updatePreference({
          pluginId: 'atelier.git',
          projectId: 'proj-a',
          enabled: null,
        }),
      (error: unknown) =>
        error instanceof AppError && error.code === 'PLUGIN_BUSY' && error.status === 409,
    );
  } finally {
    finishPlanner();
    await runningPromise;
  }

  // Once analysis finishes, disabling proj-a succeeds
  assert.deepEqual(commitAnalyses.activeSummary({ projectId: 'proj-a' }), { activeCount: 0 });
  const afterFinish = await pluginLifecycle.updatePreference({
    pluginId: 'atelier.git',
    projectId: 'proj-a',
    enabled: null,
  });
  assert.equal(afterFinish.preferences.byProject['proj-a']?.['atelier.git'], undefined);

  commitAnalyses.close();
});

test('atelier.git checkDisable blocks with 409 PLUGIN_BUSY while a WorktreeLeaseManager write lease is active', async () => {
  const { pluginLifecycle } = createMemoryPluginHarness();
  const leaseManager = new WorktreeLeaseManager();
  registerBuiltinPluginLifecycleHooks({
    pluginLifecycle,
    terminals: {
      activeSummary: () => ({ activeCount: 0, projectIds: [] }),
      closeByScope: async () => 0,
    } as never,
    worktrees: leaseManager,
    disposeBrowser: () => false,
    syncBrowserPolicy: () => false,
  });

  let releaseWrite!: () => void;
  const writeStarted = new Promise<void>((resolve) => {
    void leaseManager.runExclusive(
      'repo-a',
      '/tmp/proj-a',
      async () => {
        resolve();
        await new Promise<void>((done) => {
          releaseWrite = done;
        });
      },
      undefined,
      'proj-a',
    );
  });
  await writeStarted;

  try {
    assert.deepEqual(leaseManager.activeWriteSummary(), {
      activeCount: 1,
      projectIds: ['proj-a'],
    });
    assert.deepEqual(leaseManager.activeWriteSummary({ projectId: 'proj-b' }), {
      activeCount: 0,
      projectIds: [],
    });

    // Global disable rejected with 409 PLUGIN_BUSY
    await assert.rejects(
      () => pluginLifecycle.updatePreference({ pluginId: 'atelier.git', enabled: false }),
      (error: unknown) =>
        error instanceof AppError && error.code === 'PLUGIN_BUSY' && error.status === 409,
    );

    // Busy project disable rejected with 409 PLUGIN_BUSY
    await assert.rejects(
      () =>
        pluginLifecycle.updatePreference({
          pluginId: 'atelier.git',
          projectId: 'proj-a',
          enabled: false,
          confirm: true,
        }),
      (error: unknown) =>
        error instanceof AppError && error.code === 'PLUGIN_BUSY' && error.status === 409,
    );

    // Idle project disable succeeds
    const idleResult = await pluginLifecycle.updatePreference({
      pluginId: 'atelier.git',
      projectId: 'proj-b',
      enabled: false,
    });
    assert.equal(idleResult.preferences.byProject['proj-b']?.['atelier.git'], false);

    // Exempting proj-a lets global disable succeed
    await pluginLifecycle.updatePreference({
      pluginId: 'atelier.git',
      projectId: 'proj-a',
      enabled: true,
    });
    const globalResult = await pluginLifecycle.updatePreference({
      pluginId: 'atelier.git',
      enabled: false,
    });
    assert.equal(globalResult.preferences.global['atelier.git'], false);
  } finally {
    releaseWrite();
  }

  // Wait a microtask for finally() inside runExclusive to release the lease
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(leaseManager.activeWriteSummary(), { activeCount: 0, projectIds: [] });

  const afterRelease = await pluginLifecycle.updatePreference({
    pluginId: 'atelier.git',
    projectId: 'proj-a',
    enabled: null,
  });
  assert.equal(afterRelease.preferences.byProject['proj-a']?.['atelier.git'], undefined);
});

test('atelier.git checkDisable tracks projectId for DevelopmentWorktrees managed linked-worktree writes', async () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'atelier-plugin-wt-')));
  const dataDir = join(root, 'data');
  const repoDir = join(root, 'repo');
  mkdirSync(dataDir, { recursive: true });
  mkdirSync(repoDir, { recursive: true });
  const runGit = (args: string[]) =>
    execFileSync('git', args, {
      cwd: repoDir,
      env: {
        ...process.env,
        GIT_AUTHOR_NAME: 'Test',
        GIT_AUTHOR_EMAIL: 'test@example.com',
        GIT_COMMITTER_NAME: 'Test',
        GIT_COMMITTER_EMAIL: 'test@example.com',
      },
      stdio: 'pipe',
    });

  runGit(['init', '-b', 'main']);
  writeFileSync(join(repoDir, 'README.md'), '# demo\n');
  runGit(['add', 'README.md']);
  runGit(['commit', '-m', 'init']);

  const store = new Store(dataDir);
  let releaseClose: (() => void) | undefined;
  let onCloseEntered: (() => void) | undefined;
  const closeEntered = new Promise<void>((resolve) => {
    onCloseEntered = resolve;
  });

  const worktrees = new DevelopmentWorktrees(store, dataDir, {
    inUse: () => false,
    closeDirectory: async () => {
      onCloseEntered?.();
      await new Promise<void>((resolve) => {
        releaseClose = resolve;
      });
    },
    released: () => {},
  });

  const project: Project = {
    id: randomUUID(),
    name: 'demo',
    path: repoDir,
    branch: 'main',
    available: true,
    createdAt: '2026-12-16T00:00:00Z',
  };
  store.put('projects', project);

  const { pluginLifecycle } = createMemoryPluginHarness();
  registerBuiltinPluginLifecycleHooks({
    pluginLifecycle,
    terminals: {
      activeSummary: () => ({ activeCount: 0, projectIds: [] }),
      closeByScope: async () => 0,
    } as never,
    worktrees,
    disposeBrowser: () => false,
    syncBrowserPolicy: () => false,
  });

  try {
    const expectedOid = runGit(['rev-parse', 'HEAD']).toString('utf8').trim();
    const session = await worktrees.create(project, {
      requestId: randomUUID(),
      mode: 'linked',
      branch: 'feat/plugin-busy-test',
      base: { kind: 'head' },
      expectedOid,
    });
    const wt = store.gitWorktrees.forSession(session.id);
    assert.ok(wt, 'linked worktree record should exist');

    store.put('sessions', { ...session, status: 'archived' });
    const reclaimPromise = worktrees.reclaim(project, wt.id, randomUUID());
    await closeEntered;

    // 1. Project-scoped disable must be blocked (no false negative on managed path outside project.path)
    assert.deepEqual(worktrees.activeWriteSummary({ projectId: project.id }), {
      activeCount: 1,
      projectIds: [project.id],
    });
    await assert.rejects(
      () =>
        pluginLifecycle.updatePreference({
          pluginId: 'atelier.git',
          projectId: project.id,
          enabled: false,
          confirm: true,
        }),
      (error: unknown) =>
        error instanceof AppError && error.code === 'PLUGIN_BUSY' && error.status === 409,
    );

    // 2. Explicit byProject exemption lets global disable succeed (no false positive)
    await pluginLifecycle.updatePreference({
      pluginId: 'atelier.git',
      projectId: project.id,
      enabled: true,
    });
    const globalResult = await pluginLifecycle.updatePreference({
      pluginId: 'atelier.git',
      enabled: false,
    });
    assert.equal(globalResult.preferences.global['atelier.git'], false);

    releaseClose?.();
    await reclaimPromise;
    assert.deepEqual(worktrees.activeWriteSummary(), { activeCount: 0, projectIds: [] });
  } finally {
    releaseClose?.();
    store.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test('plugin host git.status degrades cleanly on non-Git project without throwing 500', async () => {
  const nonGitDir = mkdtempSync(join(tmpdir(), 'atelier-plugin-nongit-'));
  const gitDir = mkdtempSync(join(tmpdir(), 'atelier-plugin-git-'));
  try {
    execFileSync('git', ['init', '-q'], { cwd: gitDir });
    const adapter = createPluginHostGitAdapter({
      projects: {
        getProject: (id: string) =>
          id === 'p-nongit'
            ? {
                id: 'p-nongit',
                name: 'NonGit',
                path: nonGitDir,
                branch: null,
                available: true,
                createdAt: '2026-12-22T00:00:00Z',
              }
            : id === 'p-git'
              ? {
                  id: 'p-git',
                  name: 'Git',
                  path: gitDir,
                  branch: 'main',
                  available: true,
                  createdAt: '2026-12-22T00:00:00Z',
                }
              : undefined,
      },
      worktrees: {
        activeWriteSummary: () => ({ activeCount: 0, projectIds: [] }),
        writeCheckout: async () => {
          throw new Error('not used');
        },
      },
    });

    const nonGitStatus = await adapter.status('p-nongit');
    assert.equal(nonGitStatus.isRepository, false);
    assert.equal(nonGitStatus.branch, '');
    assert.deepEqual(nonGitStatus.files, []);

    const gitStatus = await adapter.status('p-git');
    assert.equal(gitStatus.isRepository, true);
    assert.ok(Array.isArray(gitStatus.files));
  } finally {
    rmSync(nonGitDir, { recursive: true, force: true });
    rmSync(gitDir, { recursive: true, force: true });
  }
});
