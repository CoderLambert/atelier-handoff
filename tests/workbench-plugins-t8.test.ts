/**
 * @file 验证 T8 工单与定时任务 MCP 工具的插件门控及按项目覆写继承语义。
 * @implementation 测试 registerTicketTools 与 registerScheduleTools 在插件禁用时裁剪注册，以及运行中动态停用时返回 403 PLUGIN_DISABLED。
 * @updated 2026-12-17T22:10:00+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { AppError } from '#shared/errors.js';
import { createPluginLifecycleService } from '#server/modules/plugins/index.js';
import { registerBuiltinPluginLifecycleHooks } from '#server/runtime/plugin-hooks.js';
import type { TerminalManager } from '#server/modules/terminal/manager.js';
import type { PluginPreferences } from '#shared/plugins/index.js';
import { registerTicketTools } from '#server/modules/runs/mcp-tools/ticket-tools.js';
import { registerScheduleTools } from '#server/modules/runs/mcp-tools/schedule-tools.js';
import type { RunMcpToolHost, ToolRegistration } from '#server/modules/runs/mcp-tools/types.js';

interface RegisteredTool {
  name: string;
  handler: (args: Record<string, unknown>, toolCallId: string) => Promise<unknown>;
}

function createToolRegistration() {
  const registered: RegisteredTool[] = [];
  const registration = {
    custom: (name: string, _description: string, _shape: unknown, handler: unknown) => {
      const entry: RegisteredTool = {
        name,
        handler: handler as RegisteredTool['handler'],
      };
      return entry as unknown as ReturnType<ToolRegistration['custom']>;
    },
    mcpTools: {
      push: (...items: unknown[]) => {
        for (const item of items) registered.push(item as RegisteredTool);
        return registered.length;
      },
    } as unknown as ToolRegistration['mcpTools'],
  } as unknown as ToolRegistration;
  return { registered, registration };
}

test('registerTicketTools prunes tools when atelier.tickets is disabled and blocks mid-run disable', async () => {
  let enabled = false;
  const host = {
    projectId: 'proj-1',
    run: { id: 'run-1', sessionId: 'sess-1', prompt: 'hello' },
    tickets: {
      isTicketSession: () => false,
      list: () => [],
      create: async () => {
        throw new Error('should not be called');
      },
    },
    verifyCurrent: () => {},
    isPluginEnabled: (pluginId: string) => (pluginId === 'atelier.tickets' ? enabled : true),
  } as unknown as RunMcpToolHost;

  // Disabled at registration time -> zero tools registered
  const disabledReg = createToolRegistration();
  registerTicketTools(host, disabledReg.registration);
  assert.equal(disabledReg.registered.length, 0);

  // Enabled at registration time -> both tools registered
  enabled = true;
  const enabledReg = createToolRegistration();
  registerTicketTools(host, enabledReg.registration);
  assert.deepEqual(
    enabledReg.registered.map((tool) => tool.name),
    ['list_tickets', 'create_ticket'],
  );

  // Mid-run disable -> execution throws 403 PLUGIN_DISABLED
  enabled = false;
  for (const tool of enabledReg.registered) {
    await assert.rejects(
      () => tool.handler({ title: 'Demo ticket' }, 'call-1'),
      (error: unknown) =>
        error instanceof AppError && error.code === 'PLUGIN_DISABLED' && error.status === 403,
    );
  }
});

test('registerScheduleTools prunes tools when atelier.schedules is disabled and blocks mid-run disable before approval', async () => {
  let enabled = false;
  let approveCalled = false;
  const host = {
    projectId: 'proj-1',
    native: false,
    run: { id: 'run-1', sessionId: 'sess-1', prompt: '每天定时检查构建' },
    schedules: {
      list: () => [],
      get: () => ({ id: 't1', projectId: 'proj-1', title: 'Daily', executorKind: 'agent' }),
      resolve: () => ({ id: 't1', projectId: 'proj-1', title: 'Daily', executorKind: 'script' }),
      create: () => {
        throw new Error('should not be called');
      },
      update: () => {
        throw new Error('should not be called');
      },
      remove: () => {
        throw new Error('should not be called');
      },
      trigger: async () => {
        throw new Error('should not be called');
      },
      getRun: () => {
        throw new Error('should not be called');
      },
    },
    approve: async () => {
      approveCalled = true;
    },
    automaticApproval: false,
    toolSignal: () => new AbortController().signal,
    verifyCurrent: () => {},
    isPluginEnabled: (pluginId: string) => (pluginId === 'atelier.schedules' ? enabled : true),
  } as unknown as RunMcpToolHost;

  // Disabled at registration time -> zero tools registered
  const disabledReg = createToolRegistration();
  registerScheduleTools(host, disabledReg.registration);
  assert.equal(disabledReg.registered.length, 0);

  // Enabled at registration time -> all 6 schedule tools registered
  enabled = true;
  const enabledReg = createToolRegistration();
  registerScheduleTools(host, enabledReg.registration);
  assert.deepEqual(
    enabledReg.registered.map((tool) => tool.name),
    [
      'list_scheduled_tasks',
      'create_scheduled_task',
      'update_scheduled_task',
      'delete_scheduled_task',
      'trigger_scheduled_task',
      'get_scheduled_task_run',
    ],
  );

  // Mid-run disable -> all tools throw 403 PLUGIN_DISABLED without triggering manual approval
  enabled = false;
  for (const tool of enabledReg.registered) {
    await assert.rejects(
      () =>
        tool.handler(
          {
            id: 't1',
            target: 'daily',
            runRecordId: 'r1',
            executorKind: 'script',
            title: 'Test',
            prompt: 'echo hi',
          },
          'call-1',
        ),
      (error: unknown) =>
        error instanceof AppError && error.code === 'PLUGIN_DISABLED' && error.status === 403,
    );
  }
  assert.equal(approveCalled, false);
});

test('registerScheduleTools re-checks plugin enablement after manual approval resolves (TOCTOU guard)', async () => {
  let enabled = true;
  let createCalled = false;
  let approveCalled = false;
  const host = {
    projectId: 'proj-1',
    native: true,
    run: { id: 'run-1', sessionId: 'sess-1', prompt: '创建一个每天执行的脚本任务' },
    schedules: {
      list: () => [],
      get: () => ({ id: 't1', projectId: 'proj-1', title: 'Daily', executorKind: 'script' }),
      resolve: () => ({ id: 't1', projectId: 'proj-1', title: 'Daily', executorKind: 'script' }),
      create: () => {
        createCalled = true;
        return { id: 't-new' };
      },
      update: () => {
        throw new Error('should not be called');
      },
      remove: () => {
        throw new Error('should not be called');
      },
      trigger: async () => {
        throw new Error('should not be called');
      },
      getRun: () => {
        throw new Error('should not be called');
      },
    },
    approve: async () => {
      approveCalled = true;
      // Simulate user disabling atelier.schedules while manual approval is pending
      enabled = false;
    },
    automaticApproval: false,
    toolSignal: () => new AbortController().signal,
    verifyCurrent: () => {},
    isPluginEnabled: (pluginId: string) => (pluginId === 'atelier.schedules' ? enabled : true),
  } as unknown as RunMcpToolHost;

  const reg = createToolRegistration();
  registerScheduleTools(host, reg.registration);
  const createTool = reg.registered.find((tool) => tool.name === 'create_scheduled_task');
  assert.ok(createTool);

  await assert.rejects(
    () =>
      createTool.handler(
        {
          executorKind: 'script',
          title: 'Daily Check',
          prompt: 'echo ok',
          schedule: { kind: 'daily', time: '09:00', timezone: 'UTC' },
        },
        'call-toctou',
      ),
    (error: unknown) =>
      error instanceof AppError && error.code === 'PLUGIN_DISABLED' && error.status === 403,
  );
  assert.equal(approveCalled, true);
  assert.equal(createCalled, false);

  // Also verify update_scheduled_task & trigger_scheduled_task TOCTOU guards
  enabled = true;
  approveCalled = false;
  const updateTool = reg.registered.find((tool) => tool.name === 'update_scheduled_task');
  assert.ok(updateTool);
  await assert.rejects(
    () =>
      updateTool.handler(
        {
          id: 't1',
          prompt: 'echo updated',
        },
        'call-toctou-update',
      ),
    (error: unknown) =>
      error instanceof AppError && error.code === 'PLUGIN_DISABLED' && error.status === 403,
  );
  assert.equal(approveCalled, true);

  enabled = true;
  approveCalled = false;
  const triggerTool = reg.registered.find((tool) => tool.name === 'trigger_scheduled_task');
  assert.ok(triggerTool);
  await assert.rejects(
    () => triggerTool.handler({ target: 'daily' }, 'call-toctou-trigger'),
    (error: unknown) =>
      error instanceof AppError && error.code === 'PLUGIN_DISABLED' && error.status === 403,
  );
  assert.equal(approveCalled, true);
});

test('registerBuiltinPluginLifecycleHooks enforces atelier.schedules checkDisable confirmation guard', async () => {
  let preferences: PluginPreferences = { version: 1, global: {}, byProject: {} };
  const lifecycle = createPluginLifecycleService({
    repo: {
      readPreferences: () => ({
        version: 1 as const,
        global: { ...preferences.global },
        byProject: Object.fromEntries(
          Object.entries(preferences.byProject).map(([pid, entry]) => [pid, { ...entry }]),
        ),
      }),
      savePreferences: (next) => {
        preferences = {
          version: 1 as const,
          global: { ...next.global },
          byProject: Object.fromEntries(
            Object.entries(next.byProject).map(([pid, entry]) => [pid, { ...entry }]),
          ),
        };
        return preferences;
      },
      listInstalled: () => [],
      getInstalled: () => undefined,
    },
    emitEvent: () => {},
    transaction: (fn) => fn(),
  });
  const tasks: { status: string; projectId?: string }[] = [
    { status: 'active', projectId: 'proj-a' },
    { status: 'paused', projectId: 'proj-a' },
    { status: 'active', projectId: 'proj-b' },
  ];
  const fakeTerminals = {
    activeSummary: () => ({ activeCount: 0 }),
    closeByScope: async () => {},
  } as unknown as TerminalManager;

  registerBuiltinPluginLifecycleHooks({
    pluginLifecycle: lifecycle,
    terminals: fakeTerminals,
    schedules: { list: () => tasks },
    disposeBrowser: () => true,
    syncBrowserPolicy: () => true,
  });

  // Global disable without confirm -> 409 CONFIRMATION_REQUIRED with activeCount = 2
  await assert.rejects(
    () => lifecycle.updatePreference({ pluginId: 'atelier.schedules', enabled: false }),
    (error: unknown) =>
      error instanceof AppError &&
      error.code === 'CONFIRMATION_REQUIRED' &&
      error.status === 409 &&
      (error.details as { activeCount?: number } | undefined)?.activeCount === 2,
  );

  // Project-scoped disable on proj-c (no active tasks) -> allowed without confirm
  await lifecycle.updatePreference({
    pluginId: 'atelier.schedules',
    projectId: 'proj-c',
    enabled: false,
  });
  assert.equal(preferences.byProject['proj-c']?.['atelier.schedules'], false);

  // Project-scoped disable on proj-a (1 active task) without confirm -> 409 CONFIRMATION_REQUIRED
  await assert.rejects(
    () =>
      lifecycle.updatePreference({
        pluginId: 'atelier.schedules',
        projectId: 'proj-a',
        enabled: false,
      }),
    (error: unknown) =>
      error instanceof AppError &&
      error.code === 'CONFIRMATION_REQUIRED' &&
      error.status === 409 &&
      (error.details as { activeCount?: number } | undefined)?.activeCount === 1,
  );

  // Global disable when both proj-a and proj-b explicitly override enabled=true -> allowed without confirm
  preferences = {
    version: 1,
    global: {},
    byProject: {
      'proj-a': { 'atelier.schedules': true },
      'proj-b': { 'atelier.schedules': true },
    },
  };
  await lifecycle.updatePreference({ pluginId: 'atelier.schedules', enabled: false });
  assert.equal(preferences.global['atelier.schedules'], false);

  // Re-enable globally, remove overrides, then disable with confirm: true -> allowed
  preferences = { version: 1, global: {}, byProject: {} };
  await lifecycle.updatePreference({
    pluginId: 'atelier.schedules',
    enabled: false,
    confirm: true,
  });
  assert.equal(preferences.global['atelier.schedules'], false);
});
