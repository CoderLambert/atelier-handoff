/**
 * @file 验证终端位置可恢复、不会接受任意子路径，以及工作台底部终端标签可见性判定。
 * @implementation 直接测试共享路由白名单与工作台底部槽位激活守卫，避免依赖运行时启动。
 * @updated 2026-12-22T18:05:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { isWorkspaceLocation, workspaceSessionId } from '@shared/workspace/workspace-location';
import { panelLocation } from '@/app/panels/panel-location';
import {
  isWorkbenchTerminalVisible,
  TERMINAL_BOTTOM_SLOT_KEY,
} from '@/app/plugins/builtin-terminal-adapter';

test('terminal restores its session route without accepting terminal subpaths', () => {
  const id = '11111111-1111-4111-8111-111111111111';
  assert.equal(isWorkspaceLocation(`/sessions/${id}/terminal`), true);
  assert.equal(workspaceSessionId(`/sessions/${id}/terminal`), id);
  assert.equal(isWorkspaceLocation(`/sessions/${id}/terminal/extra`), false);
});

test('tool routes retain their background conversation location and reject another session', () => {
  const sessionId = '11111111-1111-4111-8111-111111111111';
  const trace = `/sessions/${sessionId}/trace/22222222-2222-4222-8222-222222222222`;
  assert.equal(
    panelLocation(`/sessions/${sessionId}/terminal`, sessionId, { workspacePanelReturn: trace })
      .contentPath,
    trace,
  );
  assert.equal(
    panelLocation(`/sessions/${sessionId}/browser`, sessionId, { workspaceBrowserReturn: trace })
      .contentPath,
    trace,
  );
  assert.equal(
    panelLocation(`/sessions/${sessionId}/terminal`, sessionId, {
      workspacePanelReturn: '/sessions/33333333-3333-4333-8333-333333333333/trace',
    }).contentPath,
    `/sessions/${sessionId}`,
  );
  assert.equal(
    panelLocation(`/sessions/${sessionId}/terminal`, sessionId, {
      workspacePanelReturn: `/sessions/${sessionId}/browser`,
    }).contentPath,
    `/sessions/${sessionId}`,
  );
});

test('workbench terminal visibility requires workbench mode, open bottom panel, and active terminal tab', () => {
  const bottomItems = [
    { pluginId: 'code-explorer-ide', id: 'problems' },
    { pluginId: 'atelier.terminal', id: 'terminal' },
  ];

  // Hidden when not in workbench mode or bottom panel is collapsed.
  assert.equal(
    isWorkbenchTerminalVisible(
      { mode: 'chat', bottomPanelOpen: true, activeBottomPanelKey: TERMINAL_BOTTOM_SLOT_KEY },
      bottomItems,
    ),
    false,
  );
  assert.equal(
    isWorkbenchTerminalVisible(
      { mode: 'workbench', bottomPanelOpen: false, activeBottomPanelKey: TERMINAL_BOTTOM_SLOT_KEY },
      bottomItems,
    ),
    false,
  );

  // Hidden when another bottom tab is active (including default fallback to first item).
  assert.equal(
    isWorkbenchTerminalVisible(
      { mode: 'workbench', bottomPanelOpen: true, activeBottomPanelKey: null },
      bottomItems,
    ),
    false,
  );
  assert.equal(
    isWorkbenchTerminalVisible(
      {
        mode: 'workbench',
        bottomPanelOpen: true,
        activeBottomPanelKey: 'code-explorer-ide:problems',
      },
      bottomItems,
    ),
    false,
  );

  // Visible when terminal tab is explicitly active or is the sole bottom tab.
  assert.equal(
    isWorkbenchTerminalVisible(
      { mode: 'workbench', bottomPanelOpen: true, activeBottomPanelKey: TERMINAL_BOTTOM_SLOT_KEY },
      bottomItems,
    ),
    true,
  );
  assert.equal(
    isWorkbenchTerminalVisible(
      { mode: 'workbench', bottomPanelOpen: true, activeBottomPanelKey: null },
      [{ pluginId: 'atelier.terminal', id: 'terminal' }],
    ),
    true,
  );
});
