/**
 * @file 验证侧栏会话折叠切片、项目/会话拖动与菜单重排及异常数据容错。
 * @implementation 覆盖默认 6 条截断、选中/运行中会话保底、仅固定被拖会话、已有手动区重排、上移/下移与损坏 JSON 容错。
 * @updated 2026-12-02T03:40:00-06:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { Session } from '@shared/types';
import type { ProjectSessionGroup, SessionNode } from '@/app/session-tree';
import {
  applyProjectOrder,
  applySessionOrder,
  computeNextGroupSessionOrder,
  DEFAULT_SIDEBAR_VISIBLE_SESSIONS,
  moveIdByStep,
  parseSidebarPreferences,
  sliceVisibleSessionNodes,
} from './sidebar-preferences';

function makeNode(id: string, updatedAt: string, children: SessionNode[] = []): SessionNode {
  const session: Session = {
    id,
    projectId: 'p1',
    title: id,
    status: 'active',
    sdkSessionId: null,
    createdAt: updatedAt,
    updatedAt,
    draft: { text: '', mode: 'readonly', contextPaths: [], attachmentIds: [] },
  };
  return { session, children, latestActivity: updatedAt, priorVersion: false };
}

test('default sidebar visible limit is 6 and malformed JSON falls back safely', () => {
  assert.equal(DEFAULT_SIDEBAR_VISIBLE_SESSIONS, 6);
  assert.equal(parseSidebarPreferences(null).defaultVisibleSessions, 6);
  assert.equal(parseSidebarPreferences('{not-json').defaultVisibleSessions, 6);
  assert.equal(parseSidebarPreferences('[]').defaultVisibleSessions, 6);
  assert.equal(
    parseSidebarPreferences(JSON.stringify({ defaultVisibleSessions: 0 })).defaultVisibleSessions,
    1,
  );
  assert.equal(
    parseSidebarPreferences(JSON.stringify({ defaultVisibleSessions: 999 })).defaultVisibleSessions,
    50,
  );
});

test('sliceVisibleSessionNodes keeps 6 recent sessions plus selected, active, and manually pinned items', () => {
  const nodes = Array.from({ length: 12 }, (_, idx) =>
    makeNode(`s-${idx}`, `2026-12-${String(20 - idx).padStart(2, '0')}T00:00:00Z`),
  );
  const result = sliceVisibleSessionNodes(nodes, {
    limit: 6,
    expanded: false,
    filter: '',
    selected: 's-9',
    activeSessionIds: new Set(['s-11']),
    manualOrder: ['s-8'],
  });
  assert.deepEqual(
    result.visibleNodes.map((n) => n.session.id),
    ['s-0', 's-1', 's-2', 's-3', 's-4', 's-5', 's-8', 's-9', 's-11'],
  );
  assert.equal(result.hiddenCount, 3);
  assert.equal(result.overflowSelectedId, 's-9');
  assert.equal(result.canCollapse, false);

  const expanded = sliceVisibleSessionNodes(nodes, {
    limit: 6,
    expanded: true,
    filter: '',
    selected: undefined,
    activeSessionIds: new Set(),
    manualOrder: undefined,
  });
  assert.equal(expanded.visibleNodes.length, 12);
  assert.equal(expanded.hiddenCount, 0);
  assert.equal(expanded.canCollapse, true);
});

test('applyProjectOrder, computeNextGroupSessionOrder, and moveIdByStep pin only dragged items without locking unrelated rows', () => {
  const groups: ProjectSessionGroup[] = [
    { projectId: 'a', nodes: [], sessionCount: 1, archivedCount: 0, latestActivity: '2026-12-03' },
    { projectId: 'b', nodes: [], sessionCount: 1, archivedCount: 0, latestActivity: '2026-12-02' },
    { projectId: 'c', nodes: [], sessionCount: 1, archivedCount: 0, latestActivity: '2026-12-01' },
  ];
  assert.deepEqual(
    applyProjectOrder(groups, ['c', 'a']).map((g) => g.projectId),
    ['c', 'a', 'b'],
  );
  assert.deepEqual(moveIdByStep(['a', 'b', 'c'], 'b', 'up'), ['b', 'a', 'c']);
  assert.deepEqual(moveIdByStep(['a', 'b', 'c'], 'b', 'down'), ['a', 'c', 'b']);

  const nodes = [
    makeNode('s1', '2026-12-04'),
    makeNode('s2', '2026-12-03'),
    makeNode('s3', '2026-12-02'),
    makeNode('s4', '2026-12-01'),
  ];
  const ids = nodes.map((n) => n.session.id);
  const firstManual = computeNextGroupSessionOrder(ids, [], 's3', 's1', 'before');
  assert.deepEqual(firstManual, ['s3']);

  // Dropping s4 after already-pinned s3 inserts into pinned list without locking s1 or s2
  const secondManual = computeNextGroupSessionOrder(ids, firstManual, 's4', 's3', 'after');
  assert.deepEqual(secondManual, ['s3', 's4']);
  assert.deepEqual(
    applySessionOrder(nodes, secondManual).map((n) => n.session.id),
    ['s3', 's4', 's1', 's2'],
  );
});
