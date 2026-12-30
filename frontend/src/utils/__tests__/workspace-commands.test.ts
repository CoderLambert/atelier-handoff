/**
 * @file 验证工作台强类型命令通道与跨视图上下文项目推导逻辑。
 * @implementation 覆盖工单页无 sessionId 时按最近会话/草稿还原上下文项目、无上下文不回落 projects[0] 以及非法事件过滤。
 * @updated 2026-12-14T23:21:00-08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  dispatchWorkspaceCommand,
  resolveContextProjectId,
  subscribeWorkspaceCommand,
  type WorkspaceCommand,
} from '../workspace-commands';

test('resolveContextProjectId recovers recent session project on /tickets without falling back to projects[0]', () => {
  const sessions = [
    { id: 's-alpha', projectId: 'proj-a' },
    { id: 's-beta', projectId: 'proj-b' },
    { id: 's-standalone', projectId: null },
  ];

  // On /tickets: sessionId and snapshotProjectId are undefined; must use lastSessionId -> proj-b
  assert.equal(
    resolveContextProjectId({
      lastSessionId: 's-beta',
      sessions,
    }),
    'proj-b',
  );

  // Active draft takes priority over older session
  assert.equal(
    resolveContextProjectId({
      draftProjectId: 'proj-c',
      lastSessionId: 's-beta',
      sessions,
    }),
    'proj-c',
  );

  // Recent project draft preserved when entering /tickets
  assert.equal(
    resolveContextProjectId({
      lastDraftProjectId: 'proj-c',
      lastSessionId: 's-beta',
      sessions,
    }),
    'proj-c',
  );

  // Standalone session or empty history returns undefined (never projects[0])
  assert.equal(
    resolveContextProjectId({
      lastSessionId: 's-standalone',
      sessions,
    }),
    undefined,
  );
  assert.equal(resolveContextProjectId({ sessions }), undefined);
});

test('workspace command channel delivers valid commands and ignores unknown payloads', () => {
  const bus = new EventTarget();
  const received: WorkspaceCommand[] = [];
  const unsubscribe = subscribeWorkspaceCommand((command) => received.push(command), bus);
  try {
    dispatchWorkspaceCommand('view.tickets', bus);
    dispatchWorkspaceCommand('tickets.create', bus);
    bus.dispatchEvent(new CustomEvent('atelier-workspace-command', { detail: 'invalid.cmd' }));
    bus.dispatchEvent(new Event('atelier-workspace-command'));
    assert.deepEqual(received, ['view.tickets', 'tickets.create']);
  } finally {
    unsubscribe();
  }
});
