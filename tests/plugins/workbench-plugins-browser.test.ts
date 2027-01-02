/**
 * @file 验证 atelier.browser 插件的桌面 IPC 销毁协议、发送端作用域计算与 MCP 工具注册/执行双重门控。
 * @implementation 覆盖 desktopBrowserDisposeSchema 校验、disposeDesktopBrowser IPC 发送、PluginLifecycleService 作用域排除计算与 registerBrowserTools 双重门控。
 * @updated 2026-12-17T15:15:00+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { z } from 'zod';
import { join } from 'node:path';
import {
  desktopBrowserDisposeSchema,
  desktopBrowserErrorCodeSchema,
  desktopBrowserPluginPolicySchema,
  desktopBrowserProtocolVersion,
} from '../../shared/desktop/browser.js';
import {
  callDesktopBrowser,
  disposeDesktopBrowser,
  syncDesktopBrowserPolicy,
} from '../../server/infra/desktop/browser.js';
import { createPluginLifecycleService } from '../../server/modules/plugins/lifecycle-service.js';
import type { TerminalManager } from '../../server/modules/terminal/manager.js';
import { registerBuiltinPluginLifecycleHooks } from '../../server/runtime/plugin-hooks.js';
import { registerBrowserTools } from '../../server/modules/runs/mcp-tools/browser-tools.js';
import type {
  RunMcpToolHost,
  ToolRegistration,
} from '../../server/modules/runs/mcp-tools/types.js';
import { Store } from '../../server/store.js';
import type { Run } from '../../shared/types.js';

test('desktopBrowserDisposeSchema validates scoped and global dispose messages', () => {
  const projectA = randomUUID();
  const projectB = randomUUID();

  assert.deepEqual(
    desktopBrowserDisposeSchema.parse({
      type: 'desktop-browser-dispose',
      protocolVersion: desktopBrowserProtocolVersion,
    }),
    {
      type: 'desktop-browser-dispose',
      protocolVersion: desktopBrowserProtocolVersion,
    },
  );

  assert.deepEqual(
    desktopBrowserDisposeSchema.parse({
      type: 'desktop-browser-dispose',
      protocolVersion: desktopBrowserProtocolVersion,
      projectId: projectA,
    }),
    {
      type: 'desktop-browser-dispose',
      protocolVersion: desktopBrowserProtocolVersion,
      projectId: projectA,
    },
  );

  assert.deepEqual(
    desktopBrowserDisposeSchema.parse({
      type: 'desktop-browser-dispose',
      protocolVersion: desktopBrowserProtocolVersion,
      excludeProjectIds: [projectB],
    }),
    {
      type: 'desktop-browser-dispose',
      protocolVersion: desktopBrowserProtocolVersion,
      excludeProjectIds: [projectB],
    },
  );

  assert.throws(() =>
    desktopBrowserDisposeSchema.parse({
      type: 'desktop-browser-dispose',
      protocolVersion: desktopBrowserProtocolVersion,
      projectId: 'not-a-uuid',
    }),
  );
});

test('disposeDesktopBrowser sends validated IPC messages and respects desktop bridge availability', () => {
  const projectA = randomUUID();
  const projectB = randomUUID();
  const sent: unknown[] = [];

  const prevEnv = process.env.ATELIER_DESKTOP_BROWSER;
  const prevSendDesc = Object.getOwnPropertyDescriptor(process, 'send');
  const prevConnectedDesc = Object.getOwnPropertyDescriptor(process, 'connected');

  try {
    process.env.ATELIER_DESKTOP_BROWSER = '0';
    assert.equal(disposeDesktopBrowser({ projectId: projectA }), false);

    process.env.ATELIER_DESKTOP_BROWSER = '1';
    Object.defineProperty(process, 'connected', { value: true, configurable: true });
    Object.defineProperty(process, 'send', {
      value: (msg: unknown, cb?: (err: Error | null) => void) => {
        sent.push(msg);
        cb?.(null);
        return true;
      },
      configurable: true,
    });

    assert.equal(disposeDesktopBrowser({ projectId: projectA }), true);
    assert.equal(disposeDesktopBrowser({ excludeProjectIds: [projectB] }), true);
    assert.equal(
      syncDesktopBrowserPolicy({
        globalEnabled: false,
        byProject: { [projectB]: true },
      }),
      true,
    );
    assert.equal(desktopBrowserErrorCodeSchema.parse('PLUGIN_DISABLED'), 'PLUGIN_DISABLED');
    assert.equal(
      desktopBrowserPluginPolicySchema.parse({
        type: 'desktop-browser-plugin-policy',
        protocolVersion: desktopBrowserProtocolVersion,
        globalEnabled: false,
        byProject: { [projectB]: true },
      }).globalEnabled,
      false,
    );

    assert.deepEqual(sent, [
      {
        type: 'desktop-browser-dispose',
        protocolVersion: desktopBrowserProtocolVersion,
        projectId: projectA,
      },
      {
        type: 'desktop-browser-dispose',
        protocolVersion: desktopBrowserProtocolVersion,
        excludeProjectIds: [projectB],
      },
      {
        type: 'desktop-browser-plugin-policy',
        protocolVersion: desktopBrowserProtocolVersion,
        globalEnabled: false,
        byProject: { [projectB]: true },
      },
    ]);
  } finally {
    if (prevEnv === undefined) delete process.env.ATELIER_DESKTOP_BROWSER;
    else process.env.ATELIER_DESKTOP_BROWSER = prevEnv;
    if (prevSendDesc) Object.defineProperty(process, 'send', prevSendDesc);
    else delete (process as { send?: unknown }).send;
    if (prevConnectedDesc) Object.defineProperty(process, 'connected', prevConnectedDesc);
    else delete (process as { connected?: unknown }).connected;
  }
});

test('registerBuiltinPluginLifecycleHooks defers startup policy sync, filters excludeProjectIds, and ignores non-UUID projectId', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'atelier-plugin-browser-'));
  const store = new Store(dir);
  try {
    const projectA = randomUUID();
    const projectB = randomUUID();
    const projectC = randomUUID();
    const projectD = randomUUID();
    const received: Array<{ projectId?: string; excludeProjectIds?: string[] }> = [];
    const policyUpdates: Array<{ globalEnabled: boolean; byProject: Record<string, boolean> }> = [];

    const lifecycle = createPluginLifecycleService({
      repo: store.plugins,
      transaction: (work) => store.transaction(work),
      emitEvent: (runId, sessionId, type, payload) => store.event(runId, sessionId, type, payload),
    });

    const stubTerminals = {
      activeSummary: () => ({ activeCount: 0 }),
      closeByScope: async () => 0,
    } as unknown as TerminalManager;

    const { syncDesktopPluginPolicies } = registerBuiltinPluginLifecycleHooks({
      pluginLifecycle: lifecycle,
      terminals: stubTerminals,
      disposeBrowser: (scope) => {
        received.push(scope ?? {});
        return true;
      },
      syncBrowserPolicy: (policy) => {
        policyUpdates.push(policy);
        return true;
      },
    });

    // Registration must not send IPC before atelier-host:ready handshake completes.
    assert.equal(policyUpdates.length, 0);

    syncDesktopPluginPolicies();
    assert.deepEqual(policyUpdates, [{ globalEnabled: true, byProject: {} }]);

    await lifecycle.updatePreference({
      pluginId: 'atelier.browser',
      enabled: true,
      projectId: projectB,
    });
    await lifecycle.updatePreference({
      pluginId: 'atelier.browser',
      enabled: false,
      projectId: projectC,
    });
    await lifecycle.updatePreference({
      pluginId: 'atelier.terminal',
      enabled: true,
      projectId: projectD,
    });
    // Non-UUID projectId (e.g. channel-assistant) must not trigger disposeBrowser or throw ZodError.
    await lifecycle.updatePreference({
      pluginId: 'atelier.browser',
      enabled: false,
      projectId: 'channel-assistant',
    });
    await lifecycle.updatePreference({
      pluginId: 'atelier.browser',
      enabled: false,
    });
    await lifecycle.updatePreference({
      pluginId: 'atelier.browser',
      enabled: false,
      projectId: projectA,
    });
    await lifecycle.updatePreference({
      pluginId: 'atelier.browser',
      enabled: false,
      projectId: projectB,
    });
    await lifecycle.updatePreference({
      pluginId: 'atelier.browser',
      enabled: true,
    });

    // Only projectB (explicitly enabled) is excluded on global disable; projectC, projectD, and non-UUID are not.
    assert.deepEqual(received, [
      { projectId: projectC },
      { excludeProjectIds: [projectB] },
      { projectId: projectB },
    ]);
    assert.equal(policyUpdates[policyUpdates.length - 1]?.globalEnabled, true);
    assert.equal(
      'channel-assistant' in (policyUpdates[policyUpdates.length - 1]?.byProject ?? {}),
      false,
    );
  } finally {
    store.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('desktopBrowserPluginPolicySchema enforces 512-entry cap on byProject', () => {
  const tooMany: Record<string, boolean> = {};
  for (let i = 0; i < 513; i += 1) {
    tooMany[randomUUID()] = true;
  }
  assert.equal(
    desktopBrowserPluginPolicySchema.safeParse({
      type: 'desktop-browser-plugin-policy',
      protocolVersion: desktopBrowserProtocolVersion,
      globalEnabled: false,
      byProject: tooMany,
    }).success,
    false,
  );
});

test('registerBrowserTools prunes tools when atelier.browser is disabled and blocks mid-run disable', async () => {
  const projectId = randomUUID();
  const browserRevision = randomUUID();
  let browserPluginEnabled = false;
  let approveCalled = false;

  const handlers = new Map<
    string,
    (args: Record<string, unknown>, id: string) => Promise<unknown>
  >();
  const custom: ToolRegistration['custom'] = (name, _description, _shape, handler) => {
    handlers.set(name, (args, id) => handler(args as never, id));
    return { name } as unknown as ToolRegistration['mcpTools'][number];
  };

  const makeHost = (): RunMcpToolHost =>
    ({
      run: { id: randomUUID(), mode: 'edit', browserRevision } as unknown as Run,
      projectId,
      allowed: () => true,
      isPluginEnabled: (pluginId: string) =>
        pluginId === 'atelier.browser' ? browserPluginEnabled : true,
      toolSignal: () => new AbortController().signal,
      verifyCurrent: () => {},
      approve: async () => {
        approveCalled = true;
      },
      browserAccess: {
        signal: () => new AbortController().signal,
        verify: () => {},
      },
    }) as unknown as RunMcpToolHost;

  const makeRegistration = (mcpTools: ToolRegistration['mcpTools']): ToolRegistration => ({
    custom,
    mcpTools,
    path: z.string(),
    reason: z.string(),
  });

  const disabledTools: ToolRegistration['mcpTools'] = [];
  registerBrowserTools(makeHost(), makeRegistration(disabledTools));
  assert.equal(disabledTools.length, 0);

  browserPluginEnabled = true;
  const enabledTools: ToolRegistration['mcpTools'] = [];
  registerBrowserTools(makeHost(), makeRegistration(enabledTools));
  assert.ok(enabledTools.length > 0);
  const navigate = handlers.get('browser_navigate');
  const click = handlers.get('browser_click');
  assert.ok(navigate && click);

  browserPluginEnabled = false;
  await assert.rejects(navigate({ url: 'https://example.com' }, 'call-1'), {
    code: 'PLUGIN_DISABLED',
    status: 403,
  });
  await assert.rejects(click({ target: 'r1-1' }, 'call-2'), {
    code: 'PLUGIN_DISABLED',
    status: 403,
  });
  assert.equal(approveCalled, false);
});

test('callDesktopBrowser maps PLUGIN_DISABLED IPC error to HTTP 403 AppError', async () => {
  const prevEnv = process.env.ATELIER_DESKTOP_BROWSER;
  const prevSendDesc = Object.getOwnPropertyDescriptor(process, 'send');
  const prevConnectedDesc = Object.getOwnPropertyDescriptor(process, 'connected');
  try {
    process.env.ATELIER_DESKTOP_BROWSER = '1';
    Object.defineProperty(process, 'connected', { value: true, configurable: true });
    Object.defineProperty(process, 'send', {
      value: (message: { id?: string }, cb?: (error: Error | null) => void) => {
        cb?.(null);
        queueMicrotask(() => {
          process.emit(
            'message' as never,
            {
              type: 'desktop-browser-result',
              protocolVersion: desktopBrowserProtocolVersion,
              id: message.id,
              error: '内置浏览器插件已停用。',
              errorCode: 'PLUGIN_DISABLED',
            } as never,
          );
        });
        return true;
      },
      configurable: true,
    });

    await assert.rejects(
      callDesktopBrowser(
        randomUUID(),
        randomUUID(),
        'browser_snapshot',
        {},
        new AbortController().signal,
      ),
      {
        code: 'PLUGIN_DISABLED',
        status: 403,
      },
    );
  } finally {
    if (prevEnv === undefined) delete process.env.ATELIER_DESKTOP_BROWSER;
    else process.env.ATELIER_DESKTOP_BROWSER = prevEnv;
    if (prevSendDesc) Object.defineProperty(process, 'send', prevSendDesc);
    else delete (process as { send?: unknown }).send;
    if (prevConnectedDesc) Object.defineProperty(process, 'connected', prevConnectedDesc);
    else delete (process as { connected?: unknown }).connected;
  }
});
