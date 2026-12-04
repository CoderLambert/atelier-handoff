/**
 * @file 验证侧边栏项目分组、会话树排序与搜索祖先保留逻辑。
 * @implementation 覆盖项目内会话树隔离、归档筛选与回退历史保留的单元测试用例。
 * @updated 2026-12-03T23:32:00-06:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { Project, Session } from '@shared/types';
import { buildProjectSessionGroups, findSessionPath } from '@/app/session/tree';

function project(id: string, name: string): Project {
  return {
    id,
    name,
    path: `/tmp/${id}`,
    branch: 'main',
    available: true,
    createdAt: '2026-11-01T00:00:00Z',
  };
}
function session(id: string, projectId: string, updatedAt: string, parent?: string): Session {
  return {
    id,
    projectId,
    title: id,
    status: 'active',
    sdkSessionId: null,
    createdAt: updatedAt,
    updatedAt,
    draft: { text: '', mode: 'readonly', contextPaths: [], attachmentIds: [] },
    ...(parent
      ? { fork: { sourceSessionId: parent, sourceMessageId: 'origin', sourceTitle: parent } }
      : {}),
  };
}
const projects = [project('a', 'Alpha'), project('b', 'Beta'), project('empty', 'Empty')];
const sessions = [
  session('source', 'a', '2026-11-10'),
  session('needle branch', 'a', '2026-11-22', 'source'),
  session('separate', 'b', '2026-11-20', 'source'),
  { ...session('archive', 'b', '2026-11-19'), status: 'archived' as const },
  session('orphan', 'missing', '2026-11-18'),
];

test('projects contain only their own full trees, sorted by newest descendant activity', () => {
  const groups = buildProjectSessionGroups(sessions, projects, '');
  assert.deepEqual(
    groups.map((group) => group.projectId),
    ['a', 'b', 'missing', 'empty'],
  );
  assert.deepEqual(
    groups[0]?.nodes.map((node) => node.session.id),
    ['source'],
  );
  assert.deepEqual(findSessionPath(groups[1]?.nodes ?? [], 'separate'), ['separate']);
  assert.equal(groups[0]?.sessionCount, 2);
  assert.equal(groups[1]?.archivedCount, 1);
  assert.equal(groups[2]?.project, undefined);
  assert.equal(groups[2]?.nodes[0]?.session.id, 'orphan');
  assert.deepEqual(groups[3]?.nodes, []);
});

test('session search retains its project and source ancestry without mixing projects', () => {
  const groups = buildProjectSessionGroups(sessions, projects, ' NEEDLE ');
  assert.deepEqual(
    groups.map((group) => group.projectId),
    ['a'],
  );
  assert.deepEqual(findSessionPath(groups[0]?.nodes ?? [], 'needle branch'), [
    'source',
    'needle branch',
  ]);
  assert.equal(buildProjectSessionGroups(sessions, projects, 'unmatched').length, 0);
});

test('project-name search shows the complete project and archived sessions remain searchable', () => {
  const beta = buildProjectSessionGroups(sessions, projects, 'beta');
  assert.deepEqual(
    beta.map((group) => group.projectId),
    ['b'],
  );
  assert.deepEqual(
    beta[0]?.nodes.map((node) => node.session.id),
    ['separate', 'archive'],
  );
  const archive = buildProjectSessionGroups(sessions, projects, 'archive');
  assert.equal(archive[0]?.nodes[0]?.session.status, 'archived');
});

test('searching a rewind history keeps the newest head and its prior version reachable', () => {
  const source = session('earlier draft', 'a', '2026-11-10');
  const head: Session = {
    ...session('rewound', 'a', '2026-11-22'),
    fork: {
      sourceSessionId: source.id,
      sourceMessageId: 'origin',
      sourceTitle: source.title,
      kind: 'rewind',
    },
  };
  const groups = buildProjectSessionGroups([source, head], projects, 'earlier');
  assert.deepEqual(findSessionPath(groups[0]?.nodes ?? [], source.id), [head.id, source.id]);
  assert.equal(groups[0]?.nodes[0]?.children[0]?.priorVersion, true);
});
