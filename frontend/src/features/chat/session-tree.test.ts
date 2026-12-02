/**
 * @file 验证侧栏中的会话分支归组、搜索、多维筛选及按任务处理状态/平铺视图构建。
 * @implementation 用固定会话关系检查嵌套、最近活动排序、运行/未读/定时任务/归档过滤、任务状态分桶与平铺聚合。
 * @updated 2026-12-02T05:07:00-06:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { Project, RunStatus, Session } from '@shared/types';
import {
  buildFlatSessionTree,
  buildSessionTree,
  buildStatusSessionGroups,
  findSessionPath,
  partitionPinnedSessions,
} from '@/app/session-tree';

function session(
  id: string,
  day: number,
  parent?: string,
  projectId: string | null = 'project',
  overrides: Partial<Session> = {},
): Session {
  const date = `2026-11-${String(day).padStart(2, '0')}T00:00:00.000Z`;
  return {
    id,
    title: id,
    projectId,
    ...(parent
      ? { fork: { sourceSessionId: parent, sourceMessageId: 'origin', sourceTitle: parent } }
      : {}),
    status: 'active',
    sdkSessionId: null,
    createdAt: date,
    updatedAt: date,
    draft: { text: '', mode: 'readonly', contextPaths: [], attachmentIds: [] },
    ...overrides,
  };
}

function rewind(id: string, day: number, source: string): Session {
  return {
    ...session(id, day),
    fork: {
      sourceSessionId: source,
      sourceMessageId: 'origin',
      sourceTitle: source,
      kind: 'rewind',
    },
  };
}

function project(id: string, name: string): Project {
  return {
    id,
    name,
    path: `/tmp/${id}`,
    branch: 'main',
    available: true,
    createdAt: '2026-11-01T00:00:00.000Z',
  };
}

const sessions = [
  session('Unrelated', 18),
  session('Parent', 12),
  session('Alternative A', 15, 'Parent'),
  session('Alternative B', 16, 'Parent'),
  session('Variant', 21, 'Alternative A'),
];

test('one root owns all nested branches and gets the newest descendant activity', () => {
  const tree = buildSessionTree(sessions, '');
  assert.deepEqual(
    tree.map((node) => node.session.id),
    ['Parent', 'Unrelated'],
  );
  assert.deepEqual(
    tree[0]?.children.map((node) => node.session.id),
    ['Alternative A', 'Alternative B'],
  );
  assert.deepEqual(findSessionPath(tree, 'Variant'), ['Parent', 'Alternative A', 'Variant']);
});

test('search for a branch retains its path and preserves the full tree after clearing the query', () => {
  const tree = buildSessionTree(sessions, '  VARIANT ');
  assert.equal(tree.length, 1);
  assert.deepEqual(findSessionPath(tree, 'Variant'), ['Parent', 'Alternative A', 'Variant']);
  assert.deepEqual(findSessionPath(tree, 'Alternative B'), []);
  assert.deepEqual(findSessionPath(buildSessionTree(sessions, ''), 'Alternative B'), [
    'Parent',
    'Alternative B',
  ]);
});

test('branches with removed or cross-project parents remain independently reachable', () => {
  const tree = buildSessionTree(
    [
      ...sessions,
      session('Orphan', 19, 'Removed parent'),
      session('Cross-project branch', 20, 'Parent', 'other-project'),
      session('Cycle A', 12, 'Cycle B'),
      session('Cycle B', 12, 'Cycle A'),
    ],
    '',
  );
  assert.deepEqual(findSessionPath(tree, 'Orphan'), ['Orphan']);
  assert.deepEqual(findSessionPath(tree, 'Cross-project branch'), ['Cross-project branch']);
  assert.deepEqual(findSessionPath(tree, 'Cycle B'), ['Cycle A', 'Cycle B']);
});

test('a rewind takes the original tree position and keeps older versions and alternatives reachable', () => {
  const tree = buildSessionTree(
    [
      ...sessions,
      rewind('A restarted', 22, 'Alternative A'),
      rewind('A restarted twice', 23, 'A restarted'),
    ],
    '',
  );
  assert.deepEqual(findSessionPath(tree, 'A restarted twice'), ['Parent', 'A restarted twice']);
  assert.deepEqual(findSessionPath(tree, 'Variant'), [
    'Parent',
    'A restarted twice',
    'A restarted',
    'Alternative A',
    'Variant',
  ]);
  assert.deepEqual(findSessionPath(tree, 'Alternative B'), ['Parent', 'Alternative B']);
  const head = tree[0]?.children.find(({ session }) => session.id === 'A restarted twice');
  assert.equal(head?.priorVersion, false);
  assert.equal(head?.children[0]?.priorVersion, true);
});

test('structured filters narrow by running, unread, scheduled origin, and archivedOnly while retaining ancestry', () => {
  const mixed = [
    session('Root', 10, undefined, 'p1'),
    session('Scheduled Child', 15, 'Root', 'p1', { origin: 'schedule' }),
    session('Running', 20, undefined, 'p1'),
    session('Unread', 19, undefined, 'p1'),
    session('Archived', 18, undefined, 'p1', { status: 'archived' }),
  ];

  const scheduledTree = buildSessionTree(mixed, '', { scheduled: true });
  assert.deepEqual(findSessionPath(scheduledTree, 'Scheduled Child'), ['Root', 'Scheduled Child']);
  assert.equal(scheduledTree.length, 1);

  const runningTree = buildSessionTree(mixed, '', {
    running: true,
    activeSessionIds: new Set(['Running']),
  });
  assert.deepEqual(
    runningTree.map((n) => n.session.id),
    ['Running'],
  );

  const unreadTree = buildSessionTree(mixed, '', {
    unread: true,
    unseenOutcomes: { Unread: 'completed', Running: 'completed' },
    selectedSessionId: 'Running',
  });
  assert.deepEqual(
    unreadTree.map((n) => n.session.id),
    ['Unread'],
  );

  const archivedTree = buildSessionTree(mixed, '', { archivedOnly: true });
  assert.deepEqual(
    archivedTree.map((n) => n.session.id),
    ['Archived'],
  );
});

test('buildStatusSessionGroups buckets sessions by canonical RunStatus, idle, and archived', () => {
  const projects = [project('p1', 'Alpha'), project('p2', 'Beta')];
  const mixed = [
    session('s-approval', 25, undefined, 'p1'),
    session('s-run', 24, undefined, 'p1'),
    session('s-fail', 23, undefined, 'p2'),
    session('s-done', 22, undefined, 'p2'),
    session('s-idle', 21, undefined, null),
    session('s-arch', 20, undefined, 'p1', { status: 'archived' }),
  ];
  const runStatusBySession = new Map<string, RunStatus>([
    ['s-approval', 'awaiting_permission'],
    ['s-run', 'running'],
    ['s-fail', 'failed'],
    ['s-done', 'completed'],
    ['s-arch', 'completed'],
  ]);
  const groups = buildStatusSessionGroups(mixed, projects, '', {
    activeSessionIds: new Set(['s-approval', 's-run']),
    runStatusBySession,
  });
  assert.deepEqual(
    groups.map((g) => [g.statusKey, g.nodes.map((n) => n.session.id)]),
    [
      ['awaiting_permission', ['s-approval']],
      ['running', ['s-run']],
      ['failed', ['s-fail']],
      ['completed', ['s-done']],
      ['idle', ['s-idle']],
      ['archived', ['s-arch']],
    ],
  );

  // Project name search works in status view
  const betaOnly = buildStatusSessionGroups(mixed, projects, 'beta', {
    activeSessionIds: new Set(['s-approval', 's-run']),
    runStatusBySession,
  });
  assert.deepEqual(
    betaOnly.map((g) => g.statusKey),
    ['failed', 'completed'],
  );
});

test('buildFlatSessionTree merges projects and standalone sessions and matches project names', () => {
  const projects = [project('p1', 'Atelier'), project('p2', 'Other')];
  const mixed = [
    session('s1', 22, undefined, 'p1'),
    session('s2', 21, undefined, null),
    session('s3', 20, undefined, 'p2'),
  ];
  const all = buildFlatSessionTree(mixed, projects, '');
  assert.deepEqual(
    all.map((n) => n.session.id),
    ['s1', 's2', 's3'],
  );
  const byProjectName = buildFlatSessionTree(mixed, projects, 'atelier');
  assert.deepEqual(
    byProjectName.map((n) => n.session.id),
    ['s1'],
  );
});

test('partitionPinnedSessions separates pinned roots in custom order and deduplicates remaining sessions', () => {
  const projects = [project('p1', 'Alpha'), project('p2', 'Beta')];
  const mixed = [
    session('p1-a', 20, undefined, 'p1'),
    session('p1-a-branch', 21, 'p1-a', 'p1'),
    session('p2-b', 22, undefined, 'p2'),
    session('p2-c', 23, undefined, 'p2'),
  ];

  const empty = partitionPinnedSessions(mixed, projects, [], '');
  assert.equal(empty.pinnedNodes.length, 0);
  assert.equal(empty.remainingSessions.length, 4);

  const part = partitionPinnedSessions(mixed, projects, ['p2-b', 'p1-a'], '');
  assert.deepEqual(
    part.pinnedNodes.map((n) => n.session.id),
    ['p2-b', 'p1-a'],
  );
  assert.deepEqual(
    part.pinnedNodes[1]?.children.map((c) => c.session.id),
    ['p1-a-branch'],
  );
  assert.deepEqual(
    part.remainingSessions.map((s) => s.id),
    ['p2-c'],
  );

  // Filtered out pinned sessions yield an empty pinned section
  const filtered = partitionPinnedSessions(mixed, projects, ['p2-b'], 'nonexistent');
  assert.equal(filtered.pinnedNodes.length, 0);
});
