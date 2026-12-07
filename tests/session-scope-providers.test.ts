/**
 * @file 验证可插拔 ScopeProvider 授权与列表可见性扩展点。
 * @implementation 模拟未来工单消费方在不写入 project_session_refs 的前提下授权工作区并默认从工作台列表隐藏，且保持存量规则不变。
 * @updated 2026-12-07T06:07:00-06:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { Project, Session } from '#shared/types.js';
import {
  listHiddenSessionIds,
  registerSessionScopeProvider,
  requireConsumerWorkspace,
  resolveAuthorizedMemberships,
  resolveConsumerRunScope,
  type ConsumerScopeStore,
  type SessionScopeProvider,
} from '#server/infra/store/consumer-scope.js';

function createMockStore(opts: {
  projects?: Record<string, Project>;
  sessions?: Record<string, Session>;
  projectRefs?: Record<string, string[]>;
  hiddenSideChats?: string[];
}): ConsumerScopeStore {
  const projects = opts.projects ?? {};
  const sessions = opts.sessions ?? {};
  const projectRefs = opts.projectRefs ?? {};
  const hiddenSideChats = opts.hiddenSideChats ?? [];
  return {
    get(table: string, id: string) {
      if (table === 'projects' && projects[id]) return projects[id];
      if (table === 'sessions' && sessions[id]) return sessions[id];
      throw new Error(`NOT_FOUND:${table}:${id}`);
    },
    sideChats: {
      get: () => undefined,
      listHiddenSessionIds: () => hiddenSideChats,
    },
    gitWorktrees: {
      forSession: () => undefined,
    },
    repos: {
      projectSessionRefs: {
        listProjectIdsBySession: (sessionId: string) => projectRefs[sessionId] ?? [],
        has: (projectId: string, sessionId: string) =>
          (projectRefs[sessionId] ?? []).includes(projectId),
      },
    },
  } as unknown as ConsumerScopeStore;
}

const sampleProject: Project = {
  id: 'proj-1',
  name: 'atelier-handoff',
  path: '/tmp/repo',
  branch: 'main',
  available: true,
  createdAt: '2026-12-07T00:00:00Z',
};

const ticketSession: Session = {
  id: 'sess-ticket-1',
  projectId: null,
  title: 'T-001 Implement',
  status: 'active',
  sdkSessionId: null,
  createdAt: '2026-12-07T00:00:00Z',
  updatedAt: '2026-12-07T00:00:00Z',
  draft: { text: '', contextPaths: [], attachmentIds: [], mode: 'readonly' },
};

test('custom ScopeProvider authorizes workspace execution without polluting project_session_refs', () => {
  const store = createMockStore({
    projects: { [sampleProject.id]: sampleProject },
    sessions: { [ticketSession.id]: ticketSession },
    projectRefs: {},
    hiddenSideChats: ['sess-side-1'],
  });

  // Without provider, ticketSession has no project membership -> workspace_free
  assert.deepEqual(resolveAuthorizedMemberships(store, ticketSession.id), []);
  assert.deepEqual(resolveConsumerRunScope(store, ticketSession.id), { kind: 'workspace_free' });
  assert.deepEqual([...listHiddenSessionIds(store)], ['sess-side-1']);

  const mockTicketProvider: SessionScopeProvider = {
    name: 'mock_tickets',
    listAuthorizedProjects: (_store, sessionId) =>
      sessionId === ticketSession.id ? [sampleProject.id] : [],
    listHiddenSessionIds: () => [ticketSession.id],
  };

  const unregister = registerSessionScopeProvider(mockTicketProvider);
  try {
    assert.deepEqual(resolveAuthorizedMemberships(store, ticketSession.id), [sampleProject.id]);
    assert.deepEqual(requireConsumerWorkspace(store, ticketSession.id), {
      kind: 'workspace',
      projectId: sampleProject.id,
      worktreeId: null,
    });
    const hidden = listHiddenSessionIds(store);
    assert.equal(hidden.has('sess-side-1'), true);
    assert.equal(hidden.has(ticketSession.id), true);
  } finally {
    unregister();
  }

  // After unregister, default behavior is restored
  assert.deepEqual(resolveAuthorizedMemberships(store, ticketSession.id), []);
  assert.equal(listHiddenSessionIds(store).has(ticketSession.id), false);
});
