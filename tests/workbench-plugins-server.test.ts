/**
 * @file 验证 Phase 1 服务端插件生命周期协调器（保持 SQLite v29 零迁移）与 workbench-action-tools 双层门控。
 * @implementation 使用真实临时 SQLite Store 测试增量 PATCH 合并、核心模块锁定、二次确认/忙态门禁、SSE 广播，以及 UI 动作工具注册期裁剪与执行期复检拦截。
 * @updated 2026-12-17T11:34:00+08:00
 */
import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { z } from 'zod';
import { AppError } from '#shared/errors.js';
import type { Run, RunEvent } from '#shared/types.js';
import { createPluginLifecycleService } from '#server/modules/plugins/index.js';
import { registerWorkbenchActionTools } from '#server/modules/runs/mcp-tools/workbench-action-tools.js';
import type {
  McpTools,
  RunMcpToolHost,
  ToolRegistration,
} from '#server/modules/runs/mcp-tools/types.js';
import { LATEST_SCHEMA_VERSION, Store } from '../server/store.js';

function withTempStore(fn: (store: Store) => Promise<void> | void) {
  return async () => {
    const dir = mkdtempSync(join(tmpdir(), 'atelier-plugins-test-'));
    const store = new Store(dir);
    try {
      await fn(store);
    } finally {
      store.close();
      rmSync(dir, { recursive: true, force: true });
    }
  };
}

test(
  'Store preserves LATEST_SCHEMA_VERSION=29 in Phase 1–2 for lossless pure-code rollback',
  withTempStore((store) => {
    const version = store.db.prepare('PRAGMA user_version').get()?.user_version;
    assert.equal(version, 29);
    assert.equal(LATEST_SCHEMA_VERSION, 29);

    const lifecycle = createPluginLifecycleService({
      repo: store.plugins,
      transaction: (work) => store.transaction(work),
      emitEvent: (runId, sessionId, type, payload) => store.event(runId, sessionId, type, payload),
    });

    assert.equal(lifecycle.isEnabled('atelier.git'), true);
    assert.equal(lifecycle.isEnabled('atelier.chat'), true);
  }),
);

test(
  'PluginLifecycleService enforces core locks, checkDisable confirmation/busy guards, and runs onDisabled',
  withTempStore(async (store) => {
    const events: RunEvent[] = [];
    store.events.on('event', (event: RunEvent) => events.push(event));

    const lifecycle = createPluginLifecycleService({
      repo: store.plugins,
      transaction: (work) => store.transaction(work),
      emitEvent: (runId, sessionId, type, payload) => store.event(runId, sessionId, type, payload),
    });

    await assert.rejects(
      () => lifecycle.updatePreference({ pluginId: 'atelier.chat', enabled: false }),
      (err: unknown) => err instanceof AppError && err.code === 'CORE_PLUGIN_LOCKED',
    );

    const disabledScopes: Array<string | undefined> = [];
    lifecycle.registerHooks('atelier.terminal', {
      checkDisable: ({ confirm }) =>
        confirm
          ? { allowed: true }
          : {
              allowed: false,
              code: 'CONFIRMATION_REQUIRED',
              message: '2 active terminals require confirmation.',
              activeCount: 2,
            },
      onDisabled: ({ projectId }) => {
        disabledScopes.push(projectId);
      },
    });

    await assert.rejects(
      () =>
        lifecycle.updatePreference({
          pluginId: 'atelier.terminal',
          projectId: 'proj-a',
          enabled: false,
        }),
      (err: unknown) =>
        err instanceof AppError &&
        err.code === 'CONFIRMATION_REQUIRED' &&
        err.details?.activeCount === 2,
    );
    assert.equal(lifecycle.isEnabled('atelier.terminal', 'proj-a'), true);

    const updated = await lifecycle.updatePreference({
      pluginId: 'atelier.terminal',
      projectId: 'proj-a',
      enabled: false,
      confirm: true,
    });
    assert.equal(updated.preferences.byProject['proj-a']?.['atelier.terminal'], false);
    assert.equal(lifecycle.isEnabled('atelier.terminal', 'proj-a'), false);
    assert.equal(lifecycle.isEnabled('atelier.terminal', 'proj-b'), true);
    assert.deepEqual(disabledScopes, ['proj-a']);
    assert.equal(
      events.some((e) => e.type === 'settings.plugins.updated'),
      true,
    );

    // Global disable must spare projects that explicitly overrode enabled=true
    await lifecycle.updatePreference({
      pluginId: 'atelier.browser',
      projectId: 'proj-keep',
      enabled: true,
    });
    const affected: { keep?: boolean; regular?: boolean } = {};
    lifecycle.registerHooks('atelier.browser', {
      onDisabled: ({ shouldAffectProject }) => {
        affected.keep = shouldAffectProject('proj-keep');
        affected.regular = shouldAffectProject('proj-regular');
      },
    });
    await lifecycle.updatePreference({
      pluginId: 'atelier.browser',
      enabled: false,
    });
    assert.deepEqual(affected, { keep: false, regular: true });
  }),
);

test(
  'registerWorkbenchActionTools prunes disabled static plugin tools and blocks mid-run disabled panel surfaces',
  withTempStore(async (store) => {
    const lifecycle = createPluginLifecycleService({
      repo: store.plugins,
      transaction: (work) => store.transaction(work),
      emitEvent: (runId, sessionId, type, payload) => store.event(runId, sessionId, type, payload),
    });

    // Disable atelier.git for proj-1 before run registration
    await lifecycle.updatePreference({
      pluginId: 'atelier.git',
      projectId: 'proj-1',
      enabled: false,
    });

    const handlers = new Map<string, (args: Record<string, unknown>) => Promise<unknown>>();
    const emitted: Array<{ type: string; payload: Record<string, unknown> }> = [];
    const controller = new AbortController();

    const mockHost = {
      run: { id: 'run-1', sessionId: 'sess-1', mode: 'edit' } as Run,
      projectId: 'proj-1',
      workingDirectory: '/tmp',
      native: true,
      automaticApproval: true,
      allowed: () => true,
      verifyCurrent: () => {},
      verifyDispatch: async () => {},
      signal: controller.signal,
      toolSignal: () => controller.signal,
      branchSignal: () => undefined,
      toolContext: new AsyncLocalStorage<AbortSignal>(),
      toolWork: new Map(),
      sendInsertion: () => {},
      claimTool: () => undefined,
      finishTool: () => undefined,
      cleanError: (e) => String(e),
      pagedOutputIds: new Set(),
      updatePlan: () => {},
      requestClarification: () => '',
      getTool: () => {
        throw new Error('unused');
      },
      getExtension: () => {
        throw new Error('unused');
      },
      event: (type, payload) => emitted.push({ type, payload }),
      hasActiveUiClient: () => true,
      isPluginEnabled: (pluginId, pid) => lifecycle.isEnabled(pluginId, pid),
      approve: async () => undefined,
      writeProject: async (fn) => fn(),
      artifacts: {
        publish: async () => {
          throw new Error('unused');
        },
        publishScreenshot: async () => {
          throw new Error('unused');
        },
        toolOutput: async () => '',
      },
      mcp: [],
      skillBindings: [],
      readSkillBindings: () => [],
      weatherEnabled: false,
      packages: new Map(),
      storage: '/tmp',
      executePackage: async () => undefined,
    } satisfies RunMcpToolHost;

    const dummyTool = { name: 'dummy' } as unknown as McpTools[number];
    const registration: ToolRegistration = {
      mcpTools: [],
      path: z.string(),
      reason: z.string(),
      custom: <S extends z.ZodRawShape>(
        name: string,
        _desc: string,
        shape: S,
        handler: (args: z.infer<z.ZodObject<S>>, id: string) => Promise<unknown>,
      ) => {
        const schema = z.strictObject(shape);
        handlers.set(name, (raw) => handler(schema.parse(raw), 'tc-1'));
        return dummyTool;
      },
    };

    registerWorkbenchActionTools(mockHost, registration);

    // open_git_ai_commit has static pluginId='atelier.git', so it is pruned at registration!
    assert.equal(handlers.has('open_git_ai_commit'), false);
    // open_workbench_panel is polymorphic across surfaces, so it registers...
    assert.equal(handlers.has('open_workbench_panel'), true);

    const openPanel = handlers.get('open_workbench_panel');
    assert.ok(openPanel);
    // ...but invoking it with disabled 'git_changes' surface is blocked at execution time!
    const blockedGit = (await openPanel({ surface: 'git_changes' })) as {
      executed: boolean;
      reason: string;
    };
    assert.equal(blockedGit.executed, false);
    assert.match(blockedGit.reason, /atelier\.git/);

    // Enabled 'browser' surface succeeds, until atelier.browser is disabled mid-run!
    const okBrowser = (await openPanel({ surface: 'browser' })) as { executed: boolean };
    assert.equal(okBrowser.executed, true);
    assert.equal(emitted.length, 1);

    await lifecycle.updatePreference({
      pluginId: 'atelier.browser',
      projectId: 'proj-1',
      enabled: false,
    });
    const blockedBrowser = (await openPanel({ surface: 'browser' })) as {
      executed: boolean;
      reason: string;
    };
    assert.equal(blockedBrowser.executed, false);
    assert.match(blockedBrowser.reason, /atelier\.browser/);
  }),
);
