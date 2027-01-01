/**
 * @file 验证跨引擎会话契约与独立事件流的边界。
 * @implementation 旧引擎选择、显式不可用、同名轮次交错、取消、审批与委派隔离均用离线夹具。
 * @updated 2027-01-01T01:51:00+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  delegationEnvelopeSchema,
  engineApprovalReplySchema,
  engineBindingSchema,
  engineCapabilitiesSchema,
  engineEventSchema,
  engineInputSchema,
  resolveSessionEngine,
} from '#shared/sessions/interop/index.js';
import {
  createReplayEngine,
  createTurnFixture,
} from '#server/modules/runs/engines/contract/replay.js';

async function collect<T>(stream: AsyncIterable<T>): Promise<T[]> {
  const events: T[] = [];
  for await (const event of stream) events.push(event);
  return events;
}

const route = { sessionId: 'a', runId: 'run1', generation: 2, turnId: 'turn1' };
const other = { ...route, sessionId: 'b' };
const { start, delta, end } = createTurnFixture(route, 'A');

test('Only an absent engine on a legacy session defaults to Claude', () => {
  assert.deepEqual(resolveSessionEngine({ sdkSessionId: 'sdk1', model: 'codex' }), {
    available: true,
    engine: 'claude',
  });
  for (const engine of ['codex', 'acp', 'claude'])
    assert.deepEqual(resolveSessionEngine({ engine }), { available: true, engine });
  for (const engine of ['other', '', ' ', null, undefined])
    assert.deepEqual(resolveSessionEngine({ engine }), {
      available: false,
      reason: 'engine_unavailable',
    });
  assert.throws(() => resolveSessionEngine(null));
});

test('Bindings only carry the profile reference and scope, input carries model selection', () => {
  const binding = {
    engine: 'codex',
    sessionId: 's',
    nativeSessionId: 'n',
    generation: 1,
    scope: { kind: 'workspace', projectId: 'p' },
    profileId: 'local',
  };
  assert.deepEqual(engineBindingSchema.parse(binding), binding);
  for (const extra of [
    { generation: -1 },
    { engine: 'unknown' },
    { apiKey: 'secret' },
    { model: 'm' },
  ]) {
    assert.equal(engineBindingSchema.safeParse({ ...binding, ...extra }).success, false);
  }
  const input = { type: 'start', messageId: 'msg', text: 'first', model: 'm' };
  assert.deepEqual(engineInputSchema.parse(input), input);
  assert.equal(engineInputSchema.safeParse({ ...input, type: 'steer' }).success, false);
  assert.equal(
    engineInputSchema.safeParse({ type: 'steer', messageId: 'msg2', text: 'more', turnId: 'turn1' })
      .success,
    true,
  );
  const supported = { resume: true, steer: false, approvals: true, mcp: ['stdio'] };
  assert.deepEqual(engineCapabilitiesSchema.parse(supported), supported);
  assert.equal(engineCapabilitiesSchema.safeParse({ ...supported, steer: 'false' }).success, false);
});

test('Replay isolates interleaved turns by session, run, generation and turn, first terminal wins', async () => {
  const otherEnd = { ...end, ...other, payload: { type: 'finished', status: 'failed' } };
  const engine = createReplayEngine([
    { ...start, ...other },
    start,
    { ...end, generation: 1 },
    { ...end, runId: 'older' },
    { ...end, turnId: 't0' },
    delta,
    delta,
    otherEnd,
    end,
    { ...end, seq: 4, payload: { type: 'finished', status: 'failed' } },
  ]);
  const [a, b] = await Promise.all([
    collect(engine.run(route, new AbortController().signal)),
    collect(engine.run(other, new AbortController().signal)),
  ]);
  assert.deepEqual(a, [start, delta, end]);
  assert.deepEqual(b, [{ ...start, ...other }, otherEnd]);
});

test('Cancellation terminates only the selected replay and never delivers a later success', async () => {
  const engine = createReplayEngine([start, delta, end]);
  const controller = new AbortController();
  const run = engine.run(route, controller.signal);
  assert.deepEqual((await run.next()).value, start);
  controller.abort();
  assert.deepEqual(await collect(run), [
    { ...route, seq: 2, payload: { type: 'finished', status: 'stopped' } },
  ]);
  assert.deepEqual(await collect(engine.run(route, new AbortController().signal)), [
    start,
    delta,
    end,
  ]);
});

test('Truncation is interrupted, pre-cancellation is stopped and malformed fixtures are rejected', async () => {
  const engine = createReplayEngine([start]);
  assert.deepEqual(await collect(engine.run(route, new AbortController().signal)), [
    start,
    { ...route, seq: 2, payload: { type: 'finished', status: 'interrupted' } },
  ]);
  assert.deepEqual(await collect(engine.run(route, AbortSignal.abort())), [
    { ...route, seq: 1, payload: { type: 'finished', status: 'stopped' } },
  ]);
  assert.throws(() =>
    createReplayEngine([{ ...end, payload: { type: 'finished', status: 'success' } }]),
  );
});

test('Approval replies are scoped and cannot introduce grants; usage preserves unknown costs', () => {
  const request = {
    ...route,
    seq: 4,
    payload: {
      type: 'approval.request',
      requestId: 'q',
      itemId: 'i',
      origin: 'native',
      summary: 'Run tests',
    },
  };
  assert.deepEqual(engineEventSchema.parse(request), request);
  const reply = { ...route, origin: 'native', itemId: 'i', requestId: 'q', decision: 'deny' };
  assert.deepEqual(engineApprovalReplySchema.parse(reply), reply);
  assert.equal(engineApprovalReplySchema.safeParse({ ...reply, allowAll: true }).success, false);
  assert.equal(
    engineApprovalReplySchema.safeParse({ ...reply, generation: undefined }).success,
    false,
  );
  assert.equal(engineApprovalReplySchema.safeParse({ ...reply, origin: undefined }).success, false);
  const usage = {
    ...route,
    seq: 2,
    payload: { type: 'usage', inputTokens: 1, outputTokens: 2, costUsd: null },
  };
  assert.deepEqual(engineEventSchema.parse(usage), usage);
  assert.equal(engineEventSchema.safeParse({ ...usage, seq: -1 }).success, false);
});

test('Delegation carries explicit references in one project without inherited authority', () => {
  const envelope = {
    taskId: 'task',
    messageId: 'msg',
    projectId: 'p',
    from: { sessionId: 'a', engine: 'claude' },
    to: { sessionId: 'b', engine: 'codex' },
    summary: 'Review',
    requestedTools: ['lsp_diagnostics'],
    artifactIds: ['file1'],
    deadline: '2027-01-05T00:00:00Z',
  };
  assert.deepEqual(delegationEnvelopeSchema.parse(envelope), envelope);
  for (const extra of [
    { to: envelope.from },
    { permissions: ['trusted'] },
    { to: { ...envelope.to, projectId: 'p2' } },
    { deadline: 'invalid' },
  ]) {
    assert.equal(delegationEnvelopeSchema.safeParse({ ...envelope, ...extra }).success, false);
  }
});
