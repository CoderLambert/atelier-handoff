/**
 * @file 验证请求跨度接收器的认证边界、脱敏投影及无请求标识时的计时配对。
 * @implementation 向临时回环接收器发送 OTLP JSON 检查过滤与脱敏，并用确定性样例验证 RequestTiming 的精确标识优先、缺失 request-id 时的严格一对一兜底及歧义不猜配。
 * @updated 2027-01-02T11:25:00+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { SDKPartialAssistantMessage } from '@anthropic-ai/claude-agent-sdk';
import { RequestTiming } from '../../server/infra/agent/request-timing.js';
import { openSdkRequestTraces } from '../../server/infra/agent/sdk-request-traces.js';

test('SDK trace receiver authenticates bounded loopback requests and projects timing only', async () => {
  const receiver = await openSdkRequestTraces();
  const endpoint = receiver.env.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT;
  const header = receiver.env.OTEL_EXPORTER_OTLP_TRACES_HEADERS;
  assert.ok(endpoint && header);
  assert.equal(new URL(endpoint).hostname, '127.0.0.1');
  const [name, token] = header.split('=');
  assert.ok(name && token);
  const secret = 'SYNTHETIC_CONTENT_NOT_FOR_DIAGNOSTICS';
  const span = {
    name: 'claude_code.llm_request',
    traceId: '1'.repeat(32),
    spanId: '1'.repeat(16),
    startTimeUnixNano: '1700000000000000000',
    endTimeUnixNano: '1700000000123000000',
    attributes: [
      { key: 'user_prompt', value: { stringValue: secret } },
      { key: 'request_id', value: { stringValue: 'req_fixture_unique' } },
      { key: 'ttft_ms', value: { intValue: '42' } },
      { key: 'first_content_ms', value: { intValue: '55' } },
      { key: 'attempt', value: { intValue: '2' } },
      { key: 'status_code', value: { intValue: '200' } },
    ],
  };
  const body = JSON.stringify({
    resourceSpans: [{ scopeSpans: [{ spans: [span, span, { ...span, name: 'other' }] }] }],
  });
  const send = async (input: string, auth?: string) => {
    const contract = await fetch(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(auth && { [name]: auth }) },
      body: input,
    });
    await contract.arrayBuffer();
    return contract.status;
  };
  try {
    assert.equal(await send(body, 'wrong'), 404);
    assert.equal(await send('invalid', token), 400);
    assert.equal(await send(' '.repeat(1024 * 1024 + 1), token), 413);
    assert.equal(await send(body, token), 200);
  } finally {
    const observed = await receiver.close();
    assert.deepEqual(observed, {
      requests: [
        {
          requestId: 'req_fixture_unique',
          timing: {
            startedAt: 1_700_000_000_000,
            durationMs: 123,
            ttftMs: 42,
            firstContentMs: 55,
            attempts: 2,
            statusCode: 200,
            failed: undefined,
          },
        },
      ],
      omitted: 0,
    });
    assert.doesNotMatch(JSON.stringify(observed), /SYNTHETIC_CONTENT_NOT_FOR_DIAGNOSTICS/);
  }
  await assert.rejects(fetch(endpoint));
});

function partialStreamEvent(
  event: SDKPartialAssistantMessage['event'],
  extra: { sessionId?: string; parentToolUseId?: string | null; ttftMs?: number } = {},
): SDKPartialAssistantMessage {
  return {
    type: 'stream_event',
    event,
    parent_tool_use_id: extra.parentToolUseId ?? null,
    uuid: '00000000-0000-4000-8000-000000000001',
    session_id: extra.sessionId ?? 'sdk-session',
    ...(extra.ttftMs !== undefined ? { ttft_ms: extra.ttftMs } : {}),
  } as SDKPartialAssistantMessage;
}

function observeCompleteStream(
  timing: RequestTiming,
  opts: {
    responseId: string;
    firstEventAt: number;
    clockStart: number;
    durationMs: number;
    ttftMs: number;
    parentToolUseId?: string | null;
  },
) {
  timing.observe(
    partialStreamEvent(
      {
        type: 'message_start',
        message: { id: opts.responseId },
      } as SDKPartialAssistantMessage['event'],
      { parentToolUseId: opts.parentToolUseId, ttftMs: opts.ttftMs },
    ),
    opts.firstEventAt,
    opts.clockStart,
  );
  timing.observe(
    partialStreamEvent(
      {
        type: 'content_block_delta',
        index: 0,
        delta: { type: 'text_delta', text: 'ok' },
      } as SDKPartialAssistantMessage['event'],
      { parentToolUseId: opts.parentToolUseId },
    ),
    opts.firstEventAt,
    opts.clockStart,
  );
  timing.observe(
    partialStreamEvent({ type: 'message_stop' } as SDKPartialAssistantMessage['event'], {
      parentToolUseId: opts.parentToolUseId,
    }),
    opts.firstEventAt + opts.durationMs,
    opts.clockStart + opts.durationMs,
  );
}

test('RequestTiming correlates requests without request-id via exact ttft and strict 1-to-1 boundaries', () => {
  const timing = new RequestTiming();
  // Request 1: external gateway without request-id (e.g. Volcano Ark), stream closes slightly before HTTP span
  observeCompleteStream(timing, {
    responseId: 'msg_1',
    firstEventAt: 1_796_396_517_168,
    clockStart: 1000,
    durationMs: 33_051,
    ttftMs: 11_710,
  });
  // Request 2: after a main tool finishes
  timing.finishedMainTool(1_796_396_550_580);
  observeCompleteStream(timing, {
    responseId: 'msg_2',
    firstEventAt: 1_796_396_556_135,
    clockStart: 40_000,
    durationMs: 10_480,
    ttftMs: 5_519,
  });
  // Request 3: interrupted stream without a completed span
  timing.observe(
    partialStreamEvent(
      {
        type: 'message_start',
        message: { id: 'msg_interrupted' },
      } as SDKPartialAssistantMessage['event'],
      { ttftMs: 10_103 },
    ),
    1_796_396_580_000,
    60_000,
  );

  const result = timing.finish(70_646, [
    {
      timing: {
        startedAt: 1_796_396_505_452,
        durationMs: 44_776,
        ttftMs: 11_710,
        firstContentMs: 11_712,
        attempts: 1,
        failed: false,
      },
    },
    {
      timing: {
        startedAt: 1_796_396_550_613,
        durationMs: 16_004,
        ttftMs: 5_519,
        firstContentMs: 5_520,
        attempts: 1,
        failed: false,
      },
    },
    {
      // Failed request must stay unlinked
      timing: {
        startedAt: 1_796_396_570_000,
        durationMs: 1_000,
        ttftMs: 500,
        attempts: 1,
        failed: true,
      },
    },
  ]);

  assert.equal(result.records.length, 4);
  assert.equal(result.records[0]?.request?.ttftMs, 11_710);
  assert.equal(result.records[0]?.stream?.durationMs, 33_051);
  assert.equal(result.records[1]?.request?.ttftMs, 5_519);
  assert.equal(result.records[1]?.stream?.lastToolFinishedAt, 1_796_396_550_580);
  assert.equal(result.records[2]?.request?.failed, true);
  assert.equal(result.records[2]?.stream, undefined);
  assert.equal(result.records[3]?.request, undefined);
  assert.equal(result.records[3]?.stream?.outcome, 'interrupted');
});

test('RequestTiming leaves ambiguous or mismatched requests without request-id unlinked', () => {
  const timing = new RequestTiming();
  // Two overlapping streams with identical ttftMs and start within 10ms -> ambiguous, must NOT guess
  observeCompleteStream(timing, {
    responseId: 'msg_a',
    firstEventAt: 2_000_000_001_005,
    clockStart: 100,
    durationMs: 500,
    ttftMs: 1_000,
    parentToolUseId: 'tool_a',
  });
  observeCompleteStream(timing, {
    responseId: 'msg_b',
    firstEventAt: 2_000_000_001_008,
    clockStart: 105,
    durationMs: 500,
    ttftMs: 1_000,
    parentToolUseId: 'tool_b',
  });
  // Stream whose request has an explicit requestId that was never linked -> must NOT fall back
  observeCompleteStream(timing, {
    responseId: 'msg_explicit',
    firstEventAt: 2_000_000_011_002,
    clockStart: 10_000,
    durationMs: 200,
    ttftMs: 1_000,
  });

  const result = timing.finish(20_000, [
    {
      timing: {
        startedAt: 2_000_000_000_000,
        durationMs: 1_520,
        ttftMs: 1_000,
        failed: false,
      },
    },
    {
      timing: {
        startedAt: 2_000_000_000_005,
        durationMs: 1_520,
        ttftMs: 1_000,
        failed: false,
      },
    },
    {
      requestId: 'req_unlinked_explicit',
      timing: {
        startedAt: 2_000_000_010_000,
        durationMs: 1_210,
        ttftMs: 1_000,
        failed: false,
      },
    },
  ]);

  assert.equal(result.records.length, 6);
  assert.ok(result.records.every((record) => !(record.request && record.stream)));
});
