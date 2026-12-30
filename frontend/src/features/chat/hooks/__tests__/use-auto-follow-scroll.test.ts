/**
 * @file 验证对话自动滚动 Hook 与会话提问目录模型的边界逻辑。
 * @implementation 覆盖流式内容撑高不脱钩、向上滚动离底提示、新增用户消息回底及提问目录提取与上下跳转索引。
 * @updated 2026-12-10T08:48:00-08:00
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Message } from '@shared/types';
import {
  hasAppendedUserMessage,
  latestUserMessageId,
  resolveFollowStateOnScroll,
} from '../../use-auto-follow-scroll';
import {
  adjacentTurnIndex,
  buildTurnOutlineItems,
  formatTurnCounter,
  formatTurnIndex,
} from '../../transcript/turn-navigator-model';

function makeMessage(id: string, role: Message['role'], text = id): Message {
  return {
    id,
    sessionId: 'session-1',
    runId: 'run-1',
    role,
    text,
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
  assert.equal(
    hasAppendedUserMessage({ count: 0, lastUserId: undefined }, { count: 1, lastUserId: 'u1' }),
    true,
  );
  assert.equal(
    hasAppendedUserMessage({ count: 2, lastUserId: 'u1' }, { count: 3, lastUserId: 'u2' }),
    true,
  );
  assert.equal(
    hasAppendedUserMessage({ count: 3, lastUserId: 'u2' }, { count: 4, lastUserId: 'u2' }),
    false,
  );
  assert.equal(
    hasAppendedUserMessage({ count: 4, lastUserId: 'u2' }, { count: 2, lastUserId: 'u1' }),
    false,
  );
});

test('resolveFollowStateOnScroll keeps streaming locked on downward growth and detects upward user scroll', () => {
  // Streaming appends 500px while scrollTop stays at 1200 -> must stay locked
  assert.deepEqual(
    resolveFollowStateOnScroll(true, 1200, {
      scrollTop: 1200,
      scrollHeight: 2500,
      clientHeight: 800,
    }),
    { nearBottom: true, awayFromBottom: false },
  );

  // User scrolls up 150px from bottom -> unlocks follow, below 200px away threshold
  assert.deepEqual(
    resolveFollowStateOnScroll(true, 1200, {
      scrollTop: 1050,
      scrollHeight: 2000,
      clientHeight: 800,
    }),
    { nearBottom: false, awayFromBottom: false },
  );

  // User scrolls up 260px from bottom -> shows scroll-to-bottom button
  assert.deepEqual(
    resolveFollowStateOnScroll(true, 1200, {
      scrollTop: 940,
      scrollHeight: 2000,
      clientHeight: 800,
    }),
    { nearBottom: false, awayFromBottom: true },
  );

  // Already unlocked: content grows further -> stays unlocked and away
  assert.deepEqual(
    resolveFollowStateOnScroll(false, 940, {
      scrollTop: 940,
      scrollHeight: 2600,
      clientHeight: 800,
    }),
    { nearBottom: false, awayFromBottom: true },
  );

  // Upward programmatic jump leaving bottom stays unlocked while still within 100px of bottom
  assert.deepEqual(
    resolveFollowStateOnScroll(false, 1200, {
      scrollTop: 1180,
      scrollHeight: 2000,
      clientHeight: 800,
    }),
    { nearBottom: false, awayFromBottom: false },
  );

  // User scrolls back within 100px of bottom -> re-locks follow and hides button
  assert.deepEqual(
    resolveFollowStateOnScroll(false, 940, {
      scrollTop: 1750,
      scrollHeight: 2600,
      clientHeight: 800,
    }),
    { nearBottom: true, awayFromBottom: false },
  );
});

test('buildTurnOutlineItems extracts normalized user prompts and adjacentTurnIndex clamps bounds', () => {
  const items = buildTurnOutlineItems([
    makeMessage('u1', 'user', '> quoted line\n第一条   提问内容'),
    makeMessage('a1', 'assistant', '助手回复'),
    makeMessage('u2', 'user', '   '),
    makeMessage('u3', 'user', 'a'.repeat(100)),
  ]);
  assert.equal(items.length, 3);
  assert.equal(items[0]?.index, 1);
  assert.equal(items[0]?.preview, 'quoted line 第一条 提问内容');
  assert.equal(items[1]?.preview, '');
  assert.equal(items[2]?.preview.length, 72);
  assert.ok(items[2]?.preview.endsWith('…'));

  assert.equal(adjacentTurnIndex(0, 3, -1), undefined);
  assert.equal(adjacentTurnIndex(0, 3, 1), 1);
  assert.equal(adjacentTurnIndex(2, 3, 1), undefined);
  assert.equal(adjacentTurnIndex(2, 3, -1), 1);
  assert.equal(formatTurnIndex(2), '#2');
  assert.equal(formatTurnCounter(2, 5), '2/5');
});
