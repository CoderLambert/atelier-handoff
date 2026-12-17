/**
 * @file 验证 T7 atelier.git 插件的服务端繁忙守卫（409 PLUGIN_BUSY）与作用域豁免语义。
 * @implementation 覆盖 CommitAnalysisSessions.activeSummary 与 registerBuiltinPluginLifecycleHooks 的全局/项目级停用拦截及空闲放行。
 * @updated 2026-12-17T21:40:00+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { AppError, type AppConfig } from '#shared/types.js';
import type { PluginPreferences } from '#shared/plugins/index.js';
import {
  CommitAnalysisSessions,
  type CommitAnalysisScope,
} from '#server/modules/git/commit-analysis-sessions.js';
import { createPluginLifecycleService } from '#server/modules/plugins/index.js';
import { registerBuiltinPluginLifecycleHooks } from '#server/runtime/plugin-hooks.js';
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
