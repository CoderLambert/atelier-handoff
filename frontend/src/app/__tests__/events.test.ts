/**
 * @file 验证 SSE 重连刷新判定与实时 UI 动作事件过滤边界。
 * @implementation 覆盖 shouldRefreshQueryOnSseReconnect 的 meta 显式开关与前缀回退规则，以及 shouldAcceptLiveUiActionEvent 的游标水位线、会话匹配、过期窗口与 schema 校验。
 * @updated 2026-12-26T04:35:00-06:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { Query } from '@tanstack/react-query';
import type { RunEvent } from '@shared/types';
import { shouldAcceptLiveUiActionEvent, shouldRefreshQueryOnSseReconnect } from '../events';

function makeQuery(queryKey: readonly unknown[], meta?: Record<string, unknown>): Query {
  return { queryKey, meta } as unknown as Query;
}

function makeRunEvent(overrides: Partial<RunEvent> = {}): RunEvent {
  return {
    id: 42,
    runId: 'run-1',
    sessionId: 'sess-1',
    projectId: 'proj-1',
    type: 'ui.action',
    at: '2026-12-26T10:00:00.000Z',
    payload: {
      actionId: 'workbench.openTerminal',
      projectId: 'proj-1',
      target: { kind: 'view', view: 'chat' },
    },
    ...overrides,
  } as RunEvent;
}

test('shouldRefreshQueryOnSseReconnect honors explicit meta flag and fallback prefixes', () => {
  assert.equal(
    shouldRefreshQueryOnSseReconnect(makeQuery(['custom'], { refreshOnSseReconnect: true })),
    true,
  );
  assert.equal(
    shouldRefreshQueryOnSseReconnect(makeQuery(['sessions'], { refreshOnSseReconnect: false })),
    false,
  );
  assert.equal(shouldRefreshQueryOnSseReconnect(makeQuery(['sessions', 'proj-1'])), true);
  assert.equal(shouldRefreshQueryOnSseReconnect(makeQuery(['snapshot', 'sess-1'])), true);
  assert.equal(shouldRefreshQueryOnSseReconnect(makeQuery(['unrelated-local-key'])), false);
});

test('shouldAcceptLiveUiActionEvent enforces live cursor, session match, freshness, and schema', () => {
  const nowMs = Date.parse('2026-12-26T10:00:05.000Z');
  const valid = makeRunEvent();

  const accepted = shouldAcceptLiveUiActionEvent(valid, {
    minLiveEventId: 41,
    viewedSessionId: 'sess-1',
    nowMs,
  });
  assert.ok(accepted);
  assert.equal(accepted.projectId, 'proj-1');

  // Replayed / pre-watermark event is rejected
  assert.equal(
    shouldAcceptLiveUiActionEvent(valid, {
      minLiveEventId: 42,
      viewedSessionId: 'sess-1',
      nowMs,
    }),
    null,
  );

  // Different session is rejected
  assert.equal(
    shouldAcceptLiveUiActionEvent(valid, {
      minLiveEventId: 10,
      viewedSessionId: 'sess-other',
      nowMs,
    }),
    null,
  );

  // Stale event beyond maxAgeMs is rejected
  assert.equal(
    shouldAcceptLiveUiActionEvent(valid, {
      minLiveEventId: 10,
      viewedSessionId: 'sess-1',
      nowMs: Date.parse('2026-12-26T10:01:00.000Z'),
      maxAgeMs: 15_000,
    }),
    null,
  );

  // Non-ui.action event is rejected
  assert.equal(
    shouldAcceptLiveUiActionEvent(makeRunEvent({ type: 'run.status' }), {
      minLiveEventId: 10,
      viewedSessionId: 'sess-1',
      nowMs,
    }),
    null,
  );

  // Invalid payload schema is rejected
  assert.equal(
    shouldAcceptLiveUiActionEvent(makeRunEvent({ payload: { invalid: true } }), {
      minLiveEventId: 10,
      viewedSessionId: 'sess-1',
      nowMs,
    }),
    null,
  );
});
