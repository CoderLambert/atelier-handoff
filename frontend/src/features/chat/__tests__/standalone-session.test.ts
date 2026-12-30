/**
 * @file 验证无项目独立会话分组隔离、会话切换兼容与 Composer 策略判定。
 * @implementation 断言仅 projectId 为 null 的会话进入独立分组，channel-assistant 与孤儿会话不被误吸纳，且无项目会话禁用本机执行。
 * @updated 2026-11-30T15:30:00+08:00
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { channelAssistantProjectId } from '@shared/channels/channels';
import { isWorkspaceLocation } from '@shared/workspace/workspace-location';
import { emptyDraft, now, type Project, type Session } from '@shared/types';
import { sessionSwitchItems } from '@/app/session/switcher-model';
import { buildProjectSessionGroups, buildStandaloneSessionGroup } from '@/app/session/tree';
import { isDirectoryAvailable, isNativeAvailable } from '../composer/policy';

function makeSession(
  overrides: Partial<Session> & { id: string; projectId: string | null },
): Session {
  const at = now();
  return {
    title: 'Session',
    status: 'active',
    sdkSessionId: null,
    createdAt: at,
    updatedAt: at,
    draft: emptyDraft(),
    ...overrides,
  };
}

test('buildStandaloneSessionGroup strictly isolates projectId === null and never absorbs channel-assistant or orphan sessions', () => {
  const projectA: Project = {
    id: randomUUID(),
    name: 'Project A',
    path: '/tmp/a',
    branch: 'main',
    available: true,
    createdAt: now(),
  };
  const orphanProjectId = randomUUID();

  const standalone1 = makeSession({
    id: randomUUID(),
    projectId: null,
    title: 'Standalone Active',
    updatedAt: '2026-11-30T12:00:00.000Z',
  });
  const standaloneArchived = makeSession({
    id: randomUUID(),
    projectId: null,
    title: 'Standalone Archived',
    status: 'archived',
    updatedAt: '2026-11-30T11:00:00.000Z',
  });
  const projectSession = makeSession({
    id: randomUUID(),
    projectId: projectA.id,
    title: 'Project Session',
  });
  const assistantSession = makeSession({
    id: randomUUID(),
    projectId: channelAssistantProjectId,
    title: 'Telegram Assistant',
  });
  const orphanSession = makeSession({
    id: randomUUID(),
    projectId: orphanProjectId,
    title: 'Orphan Session',
  });

  const allSessions = [
    standalone1,
    standaloneArchived,
    projectSession,
    assistantSession,
    orphanSession,
  ];

  const standaloneGroup = buildStandaloneSessionGroup(allSessions, '');
  assert.equal(standaloneGroup.sessionCount, 2);
  assert.equal(standaloneGroup.archivedCount, 1);
  assert.deepEqual(
    standaloneGroup.nodes.map((n) => n.session.id),
    [standalone1.id, standaloneArchived.id],
  );

  // Filtered search matches standalone titles without pulling in non-null sessions
  const filtered = buildStandaloneSessionGroup(allSessions, 'Active');
  assert.deepEqual(
    filtered.nodes.map((n) => n.session.id),
    [standalone1.id],
  );

  // Project groups never include projectId === null
  const projectGroups = buildProjectSessionGroups(allSessions, [projectA], '');
  const groupedIds = new Set(projectGroups.flatMap((g) => g.nodes.map((n) => n.session.id)));
  assert.equal(groupedIds.has(standalone1.id), false);
  assert.equal(groupedIds.has(standaloneArchived.id), false);
  assert.equal(groupedIds.has(projectSession.id), true);

  // Switcher handles projectId === null with empty projectName
  const switched = sessionSwitchItems([standalone1, projectSession], [projectA], '');
  const standaloneItem = switched.find((item) => item.session.id === standalone1.id);
  assert.equal(standaloneItem?.projectName, '');
});

test('composer policy disables native execution and keeps directory available for workspace_free sessions', () => {
  assert.equal(
    isNativeAvailable({ session: { id: 's1', projectId: null, agentRevisionId: undefined } }, true),
    false,
  );
  assert.equal(
    isNativeAvailable(
      { session: { id: 's2', projectId: 'proj-1', agentRevisionId: undefined } },
      true,
    ),
    true,
  );
  assert.equal(isDirectoryAvailable({ project: null }), true);
  assert.equal(isDirectoryAvailable({ project: { available: false } }), false);
});

test('/drafts/standalone is excluded from persisted workspaceLocation so draft navigation never triggers 400', () => {
  assert.equal(isWorkspaceLocation('/drafts/standalone'), false);
});
