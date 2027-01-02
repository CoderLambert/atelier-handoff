/**
 * @file 验证 SdkNoticeGuard 的噪声过滤、内存态限频与终态汇总行为。
 * @implementation 覆盖纯单元测试及 consumeSdkStream 正常/异常结束路径，确保超限事件不写库且仅在终态输出一条汇总。
 * @updated 2027-01-02T11:25:00+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { SDKMessage } from '@anthropic-ai/claude-agent-sdk';
import { sanitizeSdkNotice, SdkNoticeGuard } from '../../server/modules/runs/sdk/notice-guard.js';
import {
  consumeSdkStream,
  type SdkStreamConsumerDeps,
} from '../../server/modules/runs/sdk/stream-consumer.js';

function createConsumerDeps(
  stream: AsyncGenerator<SDKMessage>,
  events: Array<{ type: string; payload: Record<string, unknown> }>,
): SdkStreamConsumerDeps {
  let finalResult: unknown = null;
  return {
    connection: stream as unknown as SdkStreamConsumerDeps['connection'],
    run: {
      id: 'run-1',
      mode: 'readonly',
      config: {
        model: 'claude-sonnet-4-5',
        gateway: 'http://127.0.0.1:1',
        maxTurns: 1,
        timeoutMs: 30_000,
      },
      createdAt: new Date().toISOString(),
    } as SdkStreamConsumerDeps['run'],
    sessionId: 'sess-1',
    configKey: 'cfg-1',
    resumeExisting: false,
    initialModel: 'claude-sonnet-4-5',
    initialCost: 0,
    signal: new AbortController().signal,
    live: { cancellation: new AbortController() },
    store: {
      event: (
        _runId: string,
        _sessionId: string,
        type: string,
        payload: Record<string, unknown>,
      ) => {
        events.push({ type, payload });
      },
      update: () => {},
      get: () => ({ startedAt: new Date().toISOString() }),
    } as unknown as SdkStreamConsumerDeps['store'],
    turn: {
      isDrainingInput: false,
      onFinalResult: (msg: unknown) => {
        finalResult = msg;
        return false;
      },
      afterResultRecorded: () => 'stop',
      unsettledInputFailure: () => null,
      get result() {
        return finalResult;
      },
    } as unknown as SdkStreamConsumerDeps['turn'],
    ledger: {
      fallback: () => {},
      flush: () => {},
      toolPosition: () => undefined,
      recordBlockedTool: () => {},
    } as unknown as SdkStreamConsumerDeps['ledger'],
    tasks: {} as SdkStreamConsumerDeps['tasks'],
    subagents: { active: false } as unknown as SdkStreamConsumerDeps['subagents'],
    requestTiming: {
      observe: () => {},
      linkAssistant: () => {},
    } as unknown as SdkStreamConsumerDeps['requestTiming'],
    candidates: new Map(),
    capturing: new Set<string>(),
    appToolId: (id: string) => id,
    finishTool: () => undefined,
    finishBashTask: async () => {},
    getAssistantId: () => 'asst-1',
    setAssistantAnchor: () => {},
    cleanError: (error: unknown) => String(error),
  };
}

test('SdkNoticeGuard silently filters status and thinking_tokens without suppression summary', () => {
  const guard = new SdkNoticeGuard();

  for (let i = 0; i < 10; i++) {
    assert.equal(guard.allow('system', 'status'), false);
    assert.equal(guard.allow('thinking_tokens', null), false);
    assert.equal(guard.allow('system', 'thinking_tokens'), false);
  }

  assert.equal(guard.summarize(), null);
});

test('SdkNoticeGuard allows first 3 unknown events per key and summarizes excess in memory', () => {
  const guard = new SdkNoticeGuard();

  assert.equal(guard.allow('system', 'rate_limit_hint'), true);
  assert.equal(guard.allow('system', 'rate_limit_hint'), true);
  assert.equal(guard.allow('system', 'rate_limit_hint'), true);
  assert.equal(guard.allow('system', 'rate_limit_hint'), false);
  assert.equal(guard.allow('system', 'rate_limit_hint'), false);

  assert.equal(guard.allow('custom_vendor_event', null), true);
  assert.equal(guard.allow('custom_vendor_event', null), true);
  assert.equal(guard.allow('custom_vendor_event', null), true);
  assert.equal(guard.allow('custom_vendor_event', null), false);

  assert.equal(guard.allow('system', 'one_off_notice'), true);

  assert.deepEqual(guard.summarize(), {
    type: 'suppressed_summary',
    subtype: null,
    suppressedTotal: 3,
    suppressedTypes: 2,
    counts: {
      'system:rate_limit_hint': 2,
      custom_vendor_event: 1,
    },
  });
});

test('consumeSdkStream rate-limits unknown events in memory and emits one summary at completion', async () => {
  const events: Array<{ type: string; payload: Record<string, unknown> }> = [];

  const messages: unknown[] = [
    { type: 'system', subtype: 'status', status: 'compacting' },
    { type: 'system', subtype: 'thinking_tokens', tokens: 120 },
    { type: 'thinking_tokens', tokens: 240 },
    ...Array.from({ length: 6 }, (_, i) => ({
      type: 'system',
      subtype: 'vendor_heartbeat',
      seq: i,
    })),
    {
      type: 'result',
      subtype: 'success',
      is_error: false,
      result: 'done',
      session_id: 'sdk-sess-1',
      duration_ms: 100,
      duration_api_ms: 80,
      num_turns: 1,
      stop_reason: 'end_turn',
      permission_denials: [],
      usage: { input_tokens: 10, output_tokens: 5 },
      total_cost_usd: 0.001,
    },
  ];

  async function* stream() {
    for (const msg of messages) yield msg as SDKMessage;
  }

  const outcome = await consumeSdkStream(createConsumerDeps(stream(), events));
  assert.equal(outcome.failure, null);

  const noticeEvents = events.filter((event) => event.type === 'sdk.notice');
  assert.equal(noticeEvents.length, 4);
  assert.deepEqual(noticeEvents.slice(0, 3), [
    { type: 'sdk.notice', payload: { type: 'system', subtype: 'vendor_heartbeat' } },
    { type: 'sdk.notice', payload: { type: 'system', subtype: 'vendor_heartbeat' } },
    { type: 'sdk.notice', payload: { type: 'system', subtype: 'vendor_heartbeat' } },
  ]);
  assert.deepEqual(noticeEvents[3], {
    type: 'sdk.notice',
    payload: {
      type: 'suppressed_summary',
      subtype: null,
      suppressedTotal: 3,
      suppressedTypes: 1,
      counts: { 'system:vendor_heartbeat': 3 },
    },
  });
  // Summary is written only after the run stream finishes (after sdk.result / usage.updated).
  assert.equal(events.at(-1)?.type, 'sdk.notice');
});

test('consumeSdkStream still emits one terminal summary when stream fails or aborts', async () => {
  const events: Array<{ type: string; payload: Record<string, unknown> }> = [];

  async function* failingStream(): AsyncGenerator<SDKMessage> {
    for (let i = 0; i < 5; i++) {
      yield { type: 'system', subtype: 'vendor_noise', seq: i } as unknown as SDKMessage;
    }
    throw new Error('stream aborted');
  }

  await assert.rejects(
    () => consumeSdkStream(createConsumerDeps(failingStream(), events)),
    /stream aborted/,
  );

  const noticeEvents = events.filter((event) => event.type === 'sdk.notice');
  assert.equal(noticeEvents.length, 4);
  assert.deepEqual(noticeEvents[3], {
    type: 'sdk.notice',
    payload: {
      type: 'suppressed_summary',
      subtype: null,
      suppressedTotal: 2,
      suppressedTypes: 1,
      counts: { 'system:vendor_noise': 2 },
    },
  });
});

test('SdkNoticeGuard enforces per-run total persistence budget and bounded key tracking across many distinct categories', () => {
  const guard = new SdkNoticeGuard({ maxPerKey: 3, maxTotalPersisted: 10, maxTrackedKeys: 12 });
  let persisted = 0;
  for (let i = 0; i < 50; i++) {
    if (guard.allow('system', `dynamic_subtype_${i}`)) persisted += 1;
  }

  assert.equal(persisted, 10);
  const summary = guard.summarize();
  assert.ok(summary);
  assert.equal(summary.suppressedTotal, 40);
  assert.equal(summary.suppressedTypes, 12);
  assert.equal(Object.keys(summary.counts).length, 12);
  assert.equal(summary.overflowSuppressed, 28);
});

test('SdkNoticeGuard truncates overly long type/subtype names to keep summary payload bounded', () => {
  const guard = new SdkNoticeGuard({ maxPerKey: 1 });
  const longType = 't'.repeat(200);
  const longSubtype = 's'.repeat(200);
  assert.equal(guard.allow(longType, longSubtype), true);
  assert.equal(guard.allow(longType, longSubtype), false);
  const summary = guard.summarize();
  assert.ok(summary);
  const keys = Object.keys(summary.counts);
  assert.equal(keys.length, 1);
  assert.ok((keys[0]?.length ?? 0) <= 129);
});

test('consumeSdkStream truncates sampled sdk.notice type and subtype fields to 64 chars', async () => {
  const events: Array<{ type: string; payload: Record<string, unknown> }> = [];
  const longType = 'vendor_' + 't'.repeat(120);
  const longSub = 'sub_' + 's'.repeat(120);
  async function* stream(): AsyncGenerator<SDKMessage> {
    yield { type: longType, subtype: longSub } as unknown as SDKMessage;
    yield {
      type: 'result',
      subtype: 'success',
      is_error: false,
      result: 'ok',
      stop_reason: 'end_turn',
      num_turns: 1,
      duration_ms: 10,
      duration_api_ms: 5,
      total_cost_usd: 0,
      permission_denials: [],
      usage: { input_tokens: 0, output_tokens: 0 },
    } as unknown as SDKMessage;
  }
  await consumeSdkStream(createConsumerDeps(stream(), events));
  const notice = events.find((event) => event.type === 'sdk.notice');
  assert.deepEqual(notice?.payload, sanitizeSdkNotice(longType, longSub));
  assert.equal((notice?.payload.type as string | undefined)?.length, 64);
  assert.equal((notice?.payload.subtype as string | undefined)?.length, 64);
});
