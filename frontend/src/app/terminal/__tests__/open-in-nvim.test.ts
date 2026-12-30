/**
 * @file 验证 openFileInTerminalNvim 在对话模式、无活跃会话回退工作台模式与非法路径下的行为。
 * @implementation 通过注册临时 workbenchPluginBridge provider 与订阅 workbenchTerminalRunBus 覆盖核心分支。
 * @updated 2026-12-29T00:58:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  builtinTerminalSlotContext,
  TERMINAL_BOTTOM_SLOT_KEY,
} from '../../plugins/builtin-terminal-adapter';
import { workbenchTerminalRunBus } from '../../plugins/host-sdk/terminal-run-bus';
import {
  workbenchPluginBridge,
  type WorkbenchPluginBridgeProvider,
} from '../../plugins/host-sdk/workbench-bridge';
import { workbenchNavigationStore } from '../../plugins/workbench/workbench-navigation-store';
import { openFileInTerminalNvim } from '../open-in-nvim';

function createMockProvider(
  runInTerminal: WorkbenchPluginBridgeProvider['runInTerminal'],
): WorkbenchPluginBridgeProvider {
  return {
    getActiveSessionId: () => 'sess-active',
    getActiveProjectId: () => 'proj-1',
    getModuleStatus: () => ({ enabled: true, availability: 'available' }),
    openPanel: async () => ({ ok: true, data: undefined }),
    insertToComposer: async () => ({ ok: true, data: undefined }),
    runInTerminal,
  };
}

test('openFileInTerminalNvim delegates to workbenchPluginBridge.runInTerminal in chat mode', async () => {
  const captured: Array<{ pluginId: string; command: string; title?: string }> = [];
  const unregister = workbenchPluginBridge.register(
    createMockProvider(async (pluginId, request) => {
      captured.push({ pluginId, command: request.command, title: request.title });
      return { ok: true, data: { terminalId: 'term-1', reused: false } };
    }),
  );

  try {
    const ok = await openFileInTerminalNvim({
      projectId: 'proj-1',
      path: 'frontend/src/features/git/diff.tsx',
      line: 42,
    });
    assert.equal(ok, true);
    assert.equal(captured.length, 1);
    assert.equal(captured[0]?.pluginId, 'atelier.terminal');
    assert.equal(captured[0]?.title, 'nvim');
    assert.match(
      captured[0]?.command ?? '',
      /nvim \+42 -- 'frontend\/src\/features\/git\/diff\.tsx'/,
    );
  } finally {
    unregister();
  }
});

test('openFileInTerminalNvim falls back to workbench bottom terminal when chat mode has no active session', async () => {
  workbenchNavigationStore.returnToChat();
  builtinTerminalSlotContext.update({
    sessionId: 'sess-fallback',
    projectId: 'proj-1',
    workspaceId: null,
    archived: false,
  });

  const unregister = workbenchPluginBridge.register(
    createMockProvider(async () => ({ ok: false, reason: 'no-active-session' })),
  );

  const unsubscribeBus = workbenchTerminalRunBus.subscribe(() => {
    const next = workbenchTerminalRunBus.takeNextForSession('sess-fallback', 'proj-1');
    if (next) {
      next.resolve({ ok: true, data: { terminalId: 'term-1', reused: false } });
    }
  });

  try {
    const ok = await openFileInTerminalNvim({
      projectId: 'proj-1',
      path: 'README.md',
    });
    assert.equal(ok, true);
    assert.equal(workbenchNavigationStore.getSnapshot().mode, 'workbench');
    assert.equal(
      workbenchNavigationStore.getSnapshot().activeBottomPanelKey,
      TERMINAL_BOTTOM_SLOT_KEY,
    );
  } finally {
    unsubscribeBus();
    unregister();
    workbenchNavigationStore.returnToChat();
    builtinTerminalSlotContext.update({
      sessionId: null,
      projectId: null,
      workspaceId: null,
      archived: false,
    });
  }
});

test('openFileInTerminalNvim returns false when path is invalid or module is disabled', async () => {
  const unregister = workbenchPluginBridge.register(
    createMockProvider(async () => ({ ok: false, reason: 'module-disabled' })),
  );

  try {
    assert.equal(await openFileInTerminalNvim({ projectId: 'proj-1', path: '' }), false);
    assert.equal(await openFileInTerminalNvim({ projectId: 'proj-1', path: 'README.md' }), false);
  } finally {
    unregister();
  }
});
