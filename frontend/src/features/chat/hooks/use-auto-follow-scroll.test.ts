/**
 * @file 验证对话自动滚动 Hook 对新增用户消息与回退场景的判定逻辑。
 * @implementation 覆盖空会话首条发送、追问新增用户消息、助手流式追加和会话回退等边界。
 * @updated 2026-12-09T11:55:00+08:00
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Message } from '@shared/types';
import { hasAppendedUserMessage, latestUserMessageId } from '../use-auto-follow-scroll';

function makeMessage(id: string, role: Message['role']): Message {
  return {
    id,
    sessionId: 'session-1',
    runId: 'run-1',
    role,
    text: id,
    createdAt: '2026-12-09T03:00:00.000Z',
  };
}

test('latestUserMessageId returns the newest user message id or undefined', () => {
  assert.equal(latestUserMessageId([]), undefined);
  assert.equal(latestUserMessageId([makeMessage('a1', 'assistant')]), undefined);
  assert.equal(
    latestUserMessageId([
      makeMessage('u1', 'user'),
      makeMessage('a1', 'assistant'),
      makeMessage('u2', 'user'),
      makeMessage('a2', 'assistant'),
    ]),
    'u2',
  );
});

test('hasAppendedUserMessage triggers on new user messages but not on assistant replies or rewinds', () => {
  // First message in an empty session
  assert.equal(
    hasAppendedUserMessage({ count: 0, lastUserId: undefined }, { count: 1, lastUserId: 'u1' }),
    true,
  );
  // Follow-up user message appended
  assert.equal(
    hasAppendedUserMessage({ count: 2, lastUserId: 'u1' }, { count: 3, lastUserId: 'u2' }),
    true,
  );
  // Assistant reply appended (lastUserId unchanged)
  assert.equal(
    hasAppendedUserMessage({ count: 3, lastUserId: 'u2' }, { count: 4, lastUserId: 'u2' }),
    false,
  );
  // Rewind shrinks messages back to an earlier user message
  assert.equal(
    hasAppendedUserMessage({ count: 4, lastUserId: 'u2' }, { count: 2, lastUserId: 'u1' }),
    false,
  );
});
