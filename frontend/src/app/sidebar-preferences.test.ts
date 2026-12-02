/**
 * @file 验证侧栏会话折叠切片、项目拖动排序与分组内会话手动排序逻辑。
 * @implementation 覆盖默认 6 条截断、选中/运行中会话保底、搜索全量展开、项目重排与会话置顶排序还原。
 * @updated 2026-12-02T02:55:00-06:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { Session } from '@shared/types';
import type { ProjectSessionGroup, SessionNode } from './session-tree';
import {
  applyProjectOrder,
  applySessionOrder,
  computeNextGroupSessionOrder,
  DEFAULT_SIDEBAR_VISIBLE_SESSIONS,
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

test('default sidebar visible limit is 6 and clamps invalid inputs', () => {
  assert.equal(DEFAULT_SIDEBAR_VISIBLE_SESSIONS, 6);
  assert.equal(parseSidebarPreferences(null).defaultVisibleSessions, 6);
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

test('applyProjectOrder and applySessionOrder prioritize manual order while keeping unlisted items by recency', () => {
  const groups: ProjectSessionGroup[] = [
    { projectId: 'a', nodes: [], sessionCount: 1, archivedCount: 0, latestActivity: '2026-12-03' },
    { projectId: 'b', nodes: [], sessionCount: 1, archivedCount: 0, latestActivity: '2026-12-02' },
    { projectId: 'c', nodes: [], sessionCount: 1, archivedCount: 0, latestActivity: '2026-12-01' },
  ];
  assert.deepEqual(
    applyProjectOrder(groups, ['c', 'a']).map((g) => g.projectId),
    ['c', 'a', 'b'],
  );

  const nodes = [
    makeNode('s1', '2026-12-04'),
    makeNode('s2', '2026-12-03'),
    makeNode('s3', '2026-12-02'),
    makeNode('s4', '2026-12-01'),
  ];
  const nextManual = computeNextGroupSessionOrder(
    nodes.map((n) => n.session.id),
    [],
    's3',
    's1',
    'before',
  );
  assert.deepEqual(nextManual, ['s3']);
  assert.deepEqual(
    applySessionOrder(nodes, nextManual).map((n) => n.session.id),
    ['s3', 's1', 's2', 's4'],
  );
});
