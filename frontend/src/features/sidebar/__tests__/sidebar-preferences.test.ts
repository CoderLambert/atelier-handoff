/**
 * @file 验证侧栏偏好解析、分组与会话/项目排序、自动置顶、渐进折叠切片、拖拽重排及全部已读状态。
 * @implementation 覆盖默认 6 条截断、showAll 模式、多维排序、Auto Pin 置顶、项目排序、筛选标记、损坏 JSON 容错及 store.acknowledgeAllRunOutcomes。
 * @updated 2026-12-02T06:12:00-06:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { Project, Session } from '@shared/types';
import type { ProjectSessionGroup, SessionNode } from '@/app/session/tree';
import { actions, createWorkspaceStore } from '@/app/store';
import {
  applyProjectOrder,
  applySessionOrder,
  computeNextGroupSessionOrder,
  DEFAULT_SIDEBAR_PREFERENCES,
  DEFAULT_SIDEBAR_VISIBLE_SESSIONS,
  hasActiveSidebarFilters,
  hasCustomSidebarPreferences,
  moveIdByStep,
  parseSidebarPreferences,
  sliceVisibleSessionNodes,
  sortProjectGroups,
  sortSessionNodes,
} from '../sidebar-preferences';

function makeNode(
  id: string,
  updatedAt: string,
  children: SessionNode[] = [],
  overrides: Partial<Session> = {},
): SessionNode {
  const session: Session = {
    id,
    projectId: 'p1',
    title: id,
    status: 'active',
    sdkSessionId: null,
    createdAt: updatedAt,
    updatedAt,
    draft: { text: '', mode: 'readonly', contextPaths: [], attachmentIds: [] },
    ...overrides,
  };
  return { session, children, latestActivity: updatedAt, priorVersion: false };
}

function makeProject(id: string, name: string): Project {
  return {
    id,
    name,
    path: `/tmp/${id}`,
    branch: 'main',
    available: true,
    createdAt: '2026-11-01T00:00:00Z',
  };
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

test('parseSidebarPreferences validates view control fields and falls back on invalid values', () => {
  const parsed = parseSidebarPreferences(
    JSON.stringify({
      defaultVisibleSessions: 10,
      showAllSessions: true,
      groupBy: 'status',
      sessionSort: 'title',
      projectSort: 'name',
      filters: { running: true, unread: false, scheduled: true },
      showRelativeTime: false,
      showProjectSubtitle: false,
      autoPinActive: true,
      archivedOnly: true,
    }),
  );
  assert.equal(parsed.defaultVisibleSessions, 10);
  assert.equal(parsed.showAllSessions, true);
  assert.equal(parsed.groupBy, 'status');
  assert.equal(parsed.sessionSort, 'title');
  assert.equal(parsed.projectSort, 'name');
  assert.deepEqual(parsed.filters, { running: true, unread: false, scheduled: true });
  assert.equal(parsed.showRelativeTime, false);
  assert.equal(parsed.showProjectSubtitle, false);
  assert.equal(parsed.autoPinActive, true);
  assert.equal(parsed.archivedOnly, true);
  assert.equal(hasActiveSidebarFilters(parsed), true);
  assert.equal(hasCustomSidebarPreferences(parsed), true);

  const fallback = parseSidebarPreferences(
    JSON.stringify({
      groupBy: 'unknown',
      sessionSort: 'invalid',
      projectSort: 42,
      filters: 'bad',
    }),
  );
  assert.equal(fallback.groupBy, 'project');
  assert.equal(fallback.sessionSort, 'created');
  assert.equal(fallback.projectSort, 'custom');
  assert.deepEqual(fallback.filters, DEFAULT_SIDEBAR_PREFERENCES.filters);
  assert.equal(hasActiveSidebarFilters(fallback), false);
  assert.equal(hasCustomSidebarPreferences(fallback), false);
});

test('sliceVisibleSessionNodes keeps 6 recent sessions plus selected, active, and manually pinned items, and honors showAll', () => {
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

  const showAll = sliceVisibleSessionNodes(nodes, {
    limit: 3,
    showAll: true,
    expanded: false,
    filter: '',
    selected: undefined,
    activeSessionIds: new Set(),
    manualOrder: undefined,
  });
  assert.equal(showAll.visibleNodes.length, 12);
  assert.equal(showAll.hiddenCount, 0);
  assert.equal(showAll.canCollapse, false);
});

test('sortSessionNodes supports updated, created, title, manual, and autoPinActive', () => {
  const nodes = [
    makeNode('s1', '2026-12-01T10:00:00Z', [], {
      title: 'Zebra',
      createdAt: '2026-12-03T00:00:00Z',
    }),
    makeNode('s2', '2026-12-03T10:00:00Z', [], {
      title: 'Alpha',
      createdAt: '2026-12-01T00:00:00Z',
    }),
    makeNode('s3', '2026-12-02T10:00:00Z', [], {
      title: 'Mango',
      createdAt: '2026-12-02T00:00:00Z',
    }),
  ];

  assert.deepEqual(
    sortSessionNodes(nodes, { sortBy: 'updated' }).map((n) => n.session.id),
    ['s2', 's3', 's1'],
  );
  assert.deepEqual(
    sortSessionNodes(nodes, { sortBy: 'created' }).map((n) => n.session.id),
    ['s1', 's3', 's2'],
  );
  assert.deepEqual(
    sortSessionNodes(nodes, { sortBy: 'title', locale: 'en' }).map((n) => n.session.id),
    ['s2', 's3', 's1'],
  );
  assert.deepEqual(
    sortSessionNodes(nodes, { sortBy: 'manual', manualOrder: ['s1'] }).map((n) => n.session.id),
    ['s1', 's2', 's3'],
  );
  assert.deepEqual(
    sortSessionNodes(nodes, {
      sortBy: 'updated',
      autoPinActive: true,
      activeSessionIds: new Set(['s1']),
      selected: 's3',
    }).map((n) => n.session.id),
    ['s3', 's1', 's2'],
  );
});

test('sortProjectGroups supports custom, recent, and name sorting', () => {
  const groups: ProjectSessionGroup[] = [
    {
      projectId: 'p1',
      project: makeProject('p1', 'Zephyr'),
      nodes: [],
      sessionCount: 1,
      archivedCount: 0,
      latestActivity: '2026-12-03',
    },
    {
      projectId: 'p2',
      project: makeProject('p2', 'Alpha'),
      nodes: [],
      sessionCount: 1,
      archivedCount: 0,
      latestActivity: '2026-12-01',
    },
    {
      projectId: 'p3',
      project: makeProject('p3', 'Middle'),
      nodes: [],
      sessionCount: 1,
      archivedCount: 0,
      latestActivity: '2026-12-02',
    },
  ];
  assert.deepEqual(
    sortProjectGroups(groups, { projectSort: 'custom', projectOrder: ['p2', 'p1'] }).map(
      (g) => g.projectId,
    ),
    ['p2', 'p1', 'p3'],
  );
  assert.deepEqual(
    sortProjectGroups(groups, { projectSort: 'recent', projectOrder: ['p2', 'p1'] }).map(
      (g) => g.projectId,
    ),
    ['p1', 'p3', 'p2'],
  );
  assert.deepEqual(
    sortProjectGroups(groups, { projectSort: 'name', projectOrder: [], locale: 'en' }).map(
      (g) => g.projectId,
    ),
    ['p2', 'p3', 'p1'],
  );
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

test('workspace store acknowledgeAllRunOutcomes clears all unseen run outcomes', () => {
  const testStore = createWorkspaceStore();
  testStore.dispatch(actions.markRunOutcome({ sessionId: 's1', status: 'completed' }));
  testStore.dispatch(actions.markRunOutcome({ sessionId: 's2', status: 'failed' }));
  assert.equal(Object.keys(testStore.getState().workspace.unseenRunOutcomes).length, 2);
  testStore.dispatch(actions.acknowledgeAllRunOutcomes());
  assert.deepEqual(testStore.getState().workspace.unseenRunOutcomes, {});
});

test('parseSidebarPreferences normalizes pinnedSessionIds and marks custom preferences', () => {
  const parsed = parseSidebarPreferences(
    JSON.stringify({ pinnedSessionIds: ['s2', 's1', 's2', '', 123] }),
  );
  assert.deepEqual(parsed.pinnedSessionIds, ['s2', 's1']);
  assert.equal(hasCustomSidebarPreferences(parsed), true);
});
