/**
 * @file 验证受信程序使用外置 Gemini MCP 时的本地轮次约束。
 * @implementation 注入工具替身，验证指定作业续问、幂等、会话隔离及只读恢复。
 * @updated 2027-01-02T11:25:00+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  mcpGeminiTransport,
  type GeminiMcpCall,
} from '../../server/modules/cloud-sessions/gemini-mcp-transport.js';
import { AppError } from '../../shared/errors.js';

const firstJob = '20270101-234600-abcdef';
const nextJob = '20270101-234601-abcdef';
const sessionUrl = 'https://gemini.google.com/u/1/app/thread-1234';
const start = { requestId: 'start', promptText: 'First task', branchName: 'branch' };

function job(status: string, properties: Record<string, unknown> = {}) {
  return { job_id: firstJob, status, mode_requested: 'task', ...properties };
}

function done(properties: Record<string, unknown> = {}) {
  return job('done', {
    mode_verified: 'task',
    conversation_url: sessionUrl,
    response_markdown: 'Delivered',
    ...properties,
  });
}

function harness(...responses: Array<() => unknown>) {
  const calls: { name: string; args: Record<string, unknown>; signal?: AbortSignal }[] = [];
  const call: GeminiMcpCall = async (name, args, signal) => {
    calls.push({ name, args, signal });
    const response = responses.shift();
    assert.ok(response, 'unexpected MCP call');
    return response();
  };
  return { transport: mcpGeminiTransport(call), calls };
}

function deferred() {
  let resolve: (value: unknown) => void = () => {};
  const promise = new Promise<unknown>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

function hasCode(code: string) {
  return (error: unknown) => error instanceof AppError && error.code === code;
}

test('waits for the specified job and follows up using its completed job ID', async () => {
  const { transport, calls } = harness(
    () => JSON.stringify(job('queued')),
    () => job('running'),
    () => ({ content: [{ type: 'text', text: JSON.stringify(done()) }] }),
    () => done({ job_id: nextJob }),
  );
  const initial = await transport.submit(start);
  assert.equal(initial.status, 'waiting');
  assert.equal((await transport.read(initial.turnId)).status, 'waiting');
  const completed = await transport.read(initial.turnId);
  assert.equal(completed.status, 'completed');
  assert.equal(completed.sessionUrl, sessionUrl);
  assert.equal(completed.replyText, 'Delivered');

  const follow = await transport.submit({
    ...start,
    turnId: initial.turnId,
    requestId: 'follow',
    promptText: 'Second task',
  });
  assert.equal(follow.status, 'completed');
  assert.equal(follow.turnCount, 2);
  assert.equal(follow.sessionUrl, sessionUrl);
  assert.equal((await transport.read(initial.turnId)).canFollowUp, false);
  assert.deepEqual(
    calls.map(({ name }) => name),
    ['gemini_send', 'gemini_result', 'gemini_result', 'gemini_send'],
  );
  assert.equal(calls[1]?.args.job_id, firstJob);
  assert.equal(calls[2]?.args.job_id, firstJob);
  assert.equal(calls[3]?.args.continue_job_id, firstJob);
  assert.equal(calls[3]?.args.continue_last, false);
  assert.equal(calls[3]?.args.reuse_current, false);
  assert.equal(calls[3]?.args.mode, 'task');
});

test('never retries an ambiguous send and rejects reused request IDs with changed input', async () => {
  const { transport, calls } = harness(() => {
    throw new Error('connection lost with sensitive path /private/browser');
  });
  const result = await transport.submit(start);
  assert.equal(result.status, 'uncertain');
  assert.equal(result.message, 'submission_unconfirmed');
  assert.deepEqual(await transport.submit(start), result);
  assert.deepEqual(await transport.recheck(result.turnId), result);
  await assert.rejects(
    transport.submit({ ...start, promptText: 'changed' }),
    hasCode('CLOUD_REQUEST_CONFLICT'),
  );
  await assert.rejects(
    transport.submit({ ...start, requestId: 'follow', turnId: result.turnId }),
    hasCode('CLOUD_TURN_NOT_READY'),
  );
  assert.equal(calls.length, 1);
});

test('rejects duplicate jobs and cross-session follow-up results', async () => {
  const { transport, calls } = harness(
    () => done(),
    () => done(),
    () => done({ job_id: nextJob, conversation_url: 'https://gemini.google.com/app/other-thread' }),
  );
  const first = await transport.submit(start);
  const duplicateJob = await transport.submit({ ...start, requestId: 'other' });
  assert.equal(duplicateJob.status, 'uncertain');
  const follow = await transport.submit({ ...start, requestId: 'follow', turnId: first.turnId });
  assert.equal(follow.status, 'uncertain');
  assert.equal(follow.replyText, undefined);
  await transport.recheck(follow.turnId);
  assert.equal(calls.length, 3);
});

test('quarantines an unrelated job returned to a status read', async () => {
  const { transport, calls } = harness(
    () => job('running'),
    () => done({ job_id: nextJob }),
  );
  const first = await transport.submit(start);
  assert.equal((await transport.read(first.turnId)).status, 'uncertain');
  assert.equal((await transport.recheck(first.turnId)).replyText, undefined);
  assert.equal(calls.length, 2);
});

test('requires verified task mode and a canonical Gemini session for a completed result', async () => {
  for (const response of [
    done({ mode_verified: 'chat' }),
    done({ mode_verified: undefined }),
    done({ conversation_url: 'https://gemini.google.com.evil.test/app/thread-1234' }),
    done({ conversation_url: sessionUrl + '?authuser=2' }),
  ]) {
    const { transport } = harness(() => response);
    const result = await transport.submit(start);
    assert.equal(result.status, 'uncertain');
    assert.equal(result.replyText, undefined);
  }
});

test('keeps a stopped turn stable when a late result arrives and recovers only by read', async () => {
  const delayed = deferred();
  const { transport, calls } = harness(
    () => job('running'),
    () => delayed.promise,
    () => done(),
  );
  const first = await transport.submit(start);
  const pending = transport.read(first.turnId);
  assert.equal((await transport.stop(first.turnId)).status, 'stopped');
  assert.equal(calls[1]?.signal?.aborted, true);
  delayed.resolve(done());
  assert.equal((await pending).status, 'stopped');
  assert.equal((await transport.read(first.turnId)).status, 'stopped');
  assert.equal(calls.length, 2);
  assert.equal((await transport.recheck(first.turnId)).status, 'completed');
  assert.equal(calls[2]?.name, 'gemini_result');
  assert.equal(calls[2]?.args.job_id, firstJob);
});

test('a simultaneous duplicate send shares the same submitting turn', async () => {
  const delayed = deferred();
  const { transport, calls } = harness(() => delayed.promise);
  const first = transport.submit(start);
  const duplicate = await transport.submit(start);
  assert.equal(duplicate.status, 'submitting');
  delayed.resolve(job('queued'));
  assert.equal((await first).turnId, duplicate.turnId);
  assert.equal(calls.length, 1);
});

test(
  'aborts a blocked submit locally and retains the receipt by request ID',
  { timeout: 1_000 },
  async () => {
    const delayed = deferred();
    const { transport, calls } = harness(() => delayed.promise);
    const abort = new AbortController();
    const pending = transport.submit(start, abort.signal);
    abort.abort();
    const receipt = await pending;
    assert.equal(receipt.status, 'uncertain');
    delayed.resolve(done());
    assert.deepEqual(await transport.findRequest?.(start.requestId), receipt);
    assert.equal((await transport.read(receipt.turnId)).status, 'uncertain');
    assert.equal(calls.length, 1);
  },
);

test('unbound active jobs can briefly report their entry page without binding it', async () => {
  const entry = 'https://gemini.google.com/u/1/app';
  const { transport } = harness(
    () => job('running', { conversation_url: entry }),
    () => done(),
  );
  const turn = await transport.submit(start);
  assert.equal(turn.status, 'waiting');
  assert.equal(turn.sessionUrl, undefined);
  assert.equal((await transport.read(turn.turnId)).status, 'completed');
  for (const unexpected of [
    done({ conversation_url: entry }),
    job('running', { conversation_url: entry + '?authuser=2' }),
  ]) {
    const h = harness(() => unexpected);
    assert.equal((await h.transport.submit(start)).status, 'uncertain');
  }
  const other = harness(
    () => job('pending', { conversation_url: entry }),
    () => done({ conversation_url: 'https://gemini.google.com/u/2/app/thread-2222' }),
  );
  const pending = await other.transport.submit(start);
  assert.equal((await other.transport.read(pending.turnId)).status, 'uncertain');
});
