/**
 * @file 验证侧聊标签恢复和前端查询契约。
 * @implementation 以父子会话夹具检查历史与标签分离、父会话缓存隔离及旧命令退出。
 * @updated 2026-11-30T00:32+08:00
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { QueryClient } from '@tanstack/react-query';
import type { SideChatInfo } from '@shared/sessions/side-chat';
import { listSideChatsOptions } from '@/use-query/side-chats/use-list-side-chats';
import {
  isTransientCommandText,
  parseComposerCommand,
  parsePlanCommand,
} from '../../chat/commands/model';
import {
  closeSideChatTab,
  openSideChatTab,
  parseSideChatTabs,
  restoreSideChatTabs,
} from '../tab-state';

const parentId = '00000000-0000-4000-8000-000000000001';
const firstId = '00000000-0000-4000-8000-000000000002';
const secondId = '00000000-0000-4000-8000-000000000003';
const first: SideChatInfo = {
  sessionId: firstId,
  parentSessionId: parentId,
  projectId: 'project',
  title: 'First',
  mode: 'discussion',
  createdAt: '2026-11-29T10:00:00.000Z',
  anchorMessageId: null,
  contextState: 'none',
};
const second: SideChatInfo = { ...first, sessionId: secondId, title: 'Second' };

test('restores the latest by default, but closing is retained separately from history', () => {
  const threads = [first, second];
  const initial = restoreSideChatTabs(undefined, threads);
  assert.deepEqual(initial, { openIds: [firstId], selectedId: firstId });
  const multi = openSideChatTab(initial, secondId);
  assert.deepEqual(multi, { openIds: [firstId, secondId], selectedId: secondId });
  const closed = closeSideChatTab(closeSideChatTab(multi, secondId), firstId);
  const restored = restoreSideChatTabs(parseSideChatTabs(JSON.stringify(closed)), threads);
  assert.deepEqual(restored, { openIds: [], selectedId: undefined });
  assert.deepEqual(openSideChatTab(restored, secondId), {
    openIds: [secondId],
    selectedId: secondId,
  });
});

test('restored tabs discard missing or promoted children without taking over another parent', () => {
  const stored = parseSideChatTabs(
    JSON.stringify({ openIds: [firstId, firstId, secondId], selectedId: secondId }),
  );
  assert.deepEqual(restoreSideChatTabs(stored, [first]), {
    openIds: [firstId],
    selectedId: firstId,
  });
  assert.deepEqual(restoreSideChatTabs(stored, []), { openIds: [], selectedId: undefined });
  assert.equal(parseSideChatTabs('["not a tab preference"]'), undefined);
  assert.equal(parseSideChatTabs('{'), undefined);
});

test('side chat list is parsed and scoped to the originating session', async (t) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  t.after(() => client.clear());
  t.mock.method(globalThis, 'fetch', async (input: unknown, init?: RequestInit) => {
    assert.equal(String(input), `/api/sessions/${parentId}/side-chats`);
    assert.equal(init?.method ?? 'GET', 'GET');
    return Response.json({ threads: [first, second] });
  });
  assert.deepEqual(await client.fetchQuery(listSideChatsOptions(parentId)), {
    threads: [first, second],
  });
  assert.equal(client.getQueryData(listSideChatsOptions(secondId).queryKey), undefined);
});

test('/plan and /compact remain transient while /btw is no longer a frontend command', () => {
  assert.deepEqual(parsePlanCommand('/plan compare alternatives'), {
    name: 'plan',
    argument: 'compare alternatives',
  });
  assert.deepEqual(parseComposerCommand('/compact keep key facts'), {
    name: 'compact',
    argument: 'keep key facts',
  });
  assert.equal(isTransientCommandText('/pla'), true);
  assert.equal(isTransientCommandText('/comp'), true);
  assert.equal(parsePlanCommand('/btw unrelated'), null);
  assert.equal(isTransientCommandText('/btw unrelated'), false);
});
