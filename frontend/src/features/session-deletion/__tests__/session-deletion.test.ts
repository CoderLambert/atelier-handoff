/**
 * @file 验证会话删除接受事件的查询缓存失效逻辑。
 * @implementation 使用纯 Node QueryClient 单元测试覆盖受影响快照、消息队列与侧边对话列表的定向清理。
 * @updated 2026-12-30T23:59:00+08:00
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { QueryClient } from '@tanstack/react-query';
import type { Bootstrap } from '@/api/types';
import { sessionDeletionKeys } from '@/use-query/session-deletions/keys';
import { sessionKeys } from '@/use-query/sessions/keys';
import { sideChatKeys } from '@/use-query/side-chats/keys';
import { keys } from '@/use-query/workspace/keys';
import { acceptSessionDeletionEvent } from '../acceptance';

const parent = '00000000-0000-4000-8000-000000000001';
const child = '00000000-0000-4000-8000-000000000002';
const next = '00000000-0000-4000-8000-000000000003';
const version = 'a'.repeat(64);

test('deletion acceptance removes only affected snapshot, queue and side-chat data', async () => {
  const client = new QueryClient();
  const otherSnapshot = sessionKeys.snapshot(next);
  const parentList = sideChatKeys.list(parent);
  const otherList = sideChatKeys.list(next);
  const parentPreview = sessionDeletionKeys.preview(parent);
  const otherPreview = sessionDeletionKeys.preview(next);
  try {
    for (const id of [parent, child, next]) {
      client.setQueryData(sessionKeys.snapshot(id), { session: { id }, runs: [] });
      client.setQueryData(sessionKeys.messageQueue(id), { items: [] });
    }
    client.setQueryData(keys.bootstrap, {
      sessions: [{ id: parent }, { id: child }, { id: next }],
      runs: [{ sessionId: child }, { sessionId: next }],
      artifacts: [{ sessionId: child }, { sessionId: next }],
      workspaceLocation: `/sessions/${child}/trace`,
      workspaceLastSession: child,
    });
    client.setQueryData(parentPreview, { version, sessionIds: [parent, child], impacts: [] });
    client.setQueryData(otherPreview, { version, sessionIds: [next], impacts: [] });
    client.setQueryData(parentList, { threads: [{ sessionId: child }] });
    client.setQueryData(otherList, { threads: [] });
    client.setQueryData(['config'], { preserve: true });
    const obsolete = client
      .fetchQuery({
        queryKey: parentList,
        queryFn: ({ signal }) =>
          new Promise((resolve) => {
            signal.addEventListener('abort', () => resolve({ threads: [{ sessionId: child }] }));
          }),
      })
      .catch(() => undefined);

    // The accepted frame identifies the deleted member in the payload, not the top-level event.
    acceptSessionDeletionEvent(client, { sessionId: child, parentSessionId: parent });
    await obsolete;
    assert.equal(client.getQueryData(sessionKeys.snapshot(child)), undefined);
    assert.equal(client.getQueryData(sessionKeys.messageQueue(child)), undefined);
    assert.ok(client.getQueryData(otherSnapshot));
    assert.ok(client.getQueryData(sessionKeys.snapshot(parent)));
    assert.deepEqual(client.getQueryData(parentList), { threads: [] });
    assert.equal(client.getQueryState(parentList)?.isInvalidated, true);
    assert.equal(client.getQueryState(otherList)?.isInvalidated, false);
    assert.equal(client.getQueryState(parentPreview)?.isInvalidated, true);
    assert.equal(client.getQueryState(otherPreview)?.isInvalidated, false);
    assert.equal(client.getQueryState(['config'])?.isInvalidated, false);
    const cache = client.getQueryData<Bootstrap>(keys.bootstrap);
    assert.deepEqual(
      cache?.sessions.map(({ id }) => id),
      [parent, next],
    );
    assert.deepEqual(cache?.runs, [{ sessionId: next }]);
    assert.deepEqual(cache?.artifacts, [{ sessionId: next }]);
    assert.equal(cache?.workspaceLocation, undefined);
    assert.equal(cache?.workspaceLastSession, undefined);
  } finally {
    client.clear();
  }
});
