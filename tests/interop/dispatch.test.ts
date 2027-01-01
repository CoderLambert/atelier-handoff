/**
 * @file 验证原生钩子与标准 MCP 共享的运行时派发边界。
 * @implementation 以临时审批服务、受控连接及可计数执行器覆盖撤销、取消、分页和重放。
 * @updated 2027-01-01T02:29:32+08:00
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { AppError } from '#shared/errors.js';
import { ToolInvocationGate } from '#server/modules/runs/tools/invocation-gate.js';

import { setImmediate as tick, setTimeout as delay } from 'node:timers/promises';
import { receiptSchema } from '#server/modules/runs/capabilities/dispatch/types.js';
import { fixture } from './fixtures/dispatch.js';

test('replayed Claude hooks cannot mint a second usable ticket for the same call', () => {
  const gate = new ToolInvocationGate();
  const args = { path: 'x' };
  const token = gate.issue('call', 'edit', args, 'branch', 'prompt');
  assert.equal(gate.issue('call', 'edit', args, 'branch', 'prompt'), token);
  assert.throws(() => gate.issue('call', 'edit', { path: 'y' }, 'branch', 'prompt'));
  assert.throws(() => gate.issue('call', 'edit', args, 'other', 'prompt'));
  assert.throws(() => gate.issue('call', 'edit', args, 'branch', 'other'));
  assert.equal(gate.claim(token, 'edit', { path: 'y' }), undefined);
  assert.equal(gate.claim(token, 'edit', args)?.id, 'call');
  assert.throws(() => gate.issue('call', 'edit', args, 'branch', 'prompt'));
});

const request = { requestId: 1, name: 'change', arguments: { text: 'file' } };

test('strict transport prevents forged context, unknown keys and oversized plugin input', async (t) => {
  const f = await fixture(t);
  let next = 0;
  for (const input of [
    { ...request, actor: { kind: 'main' } },
    { ...request, arguments: { text: 'file', actor: 'other' } },
    { ...request, arguments: { text: 'file', extra: true } },
    { ...request, arguments: { text: ' '.repeat(65536) + 'file' } },
    { ...request, name: 'other' },
  ])
    assert.equal((await f.dispatch.call({ ...input, requestId: ++next })).status, 'denied');
  assert.equal(f.store.list('permissions').length, 0);
  assert.equal(f.effects.length, 0);
  assert.ok(f.events.length > 0);
});

test('concurrent replays share one permission, one effect and one terminal record', async (t) => {
  const f = await fixture(t);
  const first = f.dispatch.call(request);
  const second = f.dispatch.call(request);
  const decide = await f.pending();
  assert.equal(
    (await f.dispatch.call({ ...request, arguments: { text: 'other' } })).status,
    'denied',
  );
  await decide('allow');
  const result = await first;
  assert.equal(result.status, 'succeeded');
  assert.equal(result.summary, 'file');
  assert.deepEqual(receiptSchema.parse(JSON.parse(JSON.stringify(result))), result);
  assert.equal(receiptSchema.safeParse({ ...result, atelierTicket: 'private' }).success, false);
  assert.deepEqual(await second, result);
  assert.deepEqual(await f.dispatch.call(request), result);
  assert.equal(f.store.list('permissions').length, 1);
  assert.equal(f.effects.length, 1);
  assert.equal(f.effects[0]?.generation, 3);
  assert.equal(f.effects[0]?.toolCallId, result.toolCallId);
  assert.deepEqual(f.finished, [true]);
  f.granted.active = false;
  assert.equal((await f.dispatch.call(request)).status, 'denied');
});

test('post-approval rechecks pin actor, run, scope, revision, source, target and live grants', async (t) => {
  for (const change of [
    'actor',
    'generation',
    'run',
    'scope',
    'revision',
    'source',
    'target',
    'revoke',
    'readonly',
    'handler',
  ]) {
    const f = await fixture(t, { handlerApproval: change === 'handler' });
    const result = f.dispatch.call(request);
    const decide = await f.pending();
    switch (change) {
      case 'actor':
        f.connection.actor = { kind: 'unknown' };
        break;
      case 'generation':
        f.connection.generation++;
        break;
      case 'run':
        f.connection.runId = 'r2';
        break;
      case 'scope':
        f.connection.scope.projectId = 'p2';
        break;
      case 'revision':
      case 'handler':
        f.granted.revision = 'v2';
        break;
      case 'source':
        f.granted.ownerId = 'other';
        break;
      case 'target':
        f.granted.baseline = 'attached:2';
        break;
      case 'revoke':
        f.granted.active = false;
        break;
      case 'readonly':
        f.store.update('runs', 'r', { mode: 'readonly' });
        break;
    }
    await decide('allow');
    assert.equal((await result).status, 'denied', change);
    assert.equal(f.effects.length, 0, change);
    assert.equal(f.finished.length, 1, change);
  }
});

test('denial, expiry, explicit cancellation and disconnect discard late approvals', async (t) => {
  for (const action of ['deny', 'timeout', 'cancel', 'close', 'abort']) {
    const f = await fixture(t, { ttlMs: action === 'timeout' ? 30 : undefined });
    const result = f.dispatch.call(request);
    const decide = await f.pending();
    if (action === 'deny') await decide('deny');
    if (action === 'cancel') f.dispatch.cancel(1);
    if (action === 'close') f.dispatch.close();
    if (action === 'abort') f.stop.abort();
    const receipt = await result;
    assert.equal(
      receipt.status,
      action === 'deny' ? 'denied' : action === 'timeout' ? 'timed_out' : 'canceled',
    );
    await assert.rejects(decide('allow'));
    assert.equal(f.effects.length, 0);
    assert.equal(f.finished.length, 1);
  }
});

test('disconnect after an unconfirmed write never replays or overwrites the uncertain outcome', async (t) => {
  const f = await fixture(t, { handlerApproval: true });
  const work = lateResult();
  f.response.work = () => work.promise;
  const result = f.dispatch.call(request);
  const decide = await f.pending();
  await decide('allow');
  await tick();
  assert.equal(f.effects.length, 1);
  f.dispatch.close();
  assert.equal((await result).status, 'unknown');
  assert.equal(f.effects[0]?.signal.aborted, true);
  work.resolve('late-secret');
  await tick();
  assert.deepEqual(f.finished, ['unknown']);
  assert.equal((await f.dispatch.call(request)).status, 'denied');
  assert.equal(f.effects.length, 1);
  assert.doesNotMatch(JSON.stringify(f.events), /late-secret/);
});

test('an unresponsive reader times out and cannot finish a second time', async (t) => {
  const f = await fixture(t, { access: 'read', timeoutMs: 10 });
  const work = lateResult();
  f.response.work = () => work.promise;
  const result = await Promise.race([f.dispatch.call(request), delay(300, { status: 'late' })]);
  assert.equal(result.status, 'timed_out');
  work.resolve('too late');
  await tick();
  assert.equal(f.finished.length, 1);
});

test('redact before persisting or paging and honor UTF-8 budgets', async (t) => {
  const f = await fixture(t, { access: 'read', budget: 7001, reader: true });
  f.response.work = async () => 'Authorization: Bearer never-show\n' + '🐈'.repeat(4000);
  const receipt = await f.dispatch.call({
    ...request,
    arguments: { text: 'password=do-not-save' },
  });
  assert.equal(receipt.status, 'succeeded');
  assert.equal(receipt.truncated, true);
  assert.equal(receipt.page?.toolCallId, receipt.toolCallId);
  assert.ok(f.pagedOutputIds.has(receipt.toolCallId));
  const page = { requestId: 2, name: 'read_tool_output', arguments: receipt.page };
  const next = await f.dispatch.call(page);
  assert.equal(next.status, 'succeeded');
  f.granted.active = false;
  assert.equal((await f.dispatch.call(page)).status, 'denied');
  assert.equal((await f.dispatch.call({ ...page, requestId: 3 })).status, 'denied');
  f.dispatch.close();
  assert.equal(f.pagedOutputIds.size, 0);
  const saved = f.store.get('tools', receipt.toolCallId);
  assert.ok(Buffer.byteLength(saved.output) <= 7001);
  assert.equal(receipt.summary + next.summary, saved.output);
  assert.equal(Buffer.from(saved.output).toString(), saved.output);
  assert.equal(saved.output.slice(0, receipt.page?.offset), receipt.summary);
  assert.doesNotMatch(
    JSON.stringify({ saved, receipt, events: f.events }),
    /never-show|do-not-save/,
  );
});

test('unknown actors and read-only runs cannot invoke write handlers', async (t) => {
  const unknown = await fixture(t, { actor: { kind: 'unknown' } });
  const readonly = await fixture(t);
  readonly.store.update('runs', 'r', { mode: 'readonly' });
  for (const f of [unknown, readonly]) {
    assert.equal((await f.dispatch.call(request)).status, 'denied');
    assert.equal(f.effects.length, 0);
    assert.equal(f.store.list('permissions').length, 0);
  }
});

function lateResult() {
  let resolve = (_result: string): void => {};
  const promise = new Promise<string>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

test('a full replay ledger rejects new calls without eviction or opening unavailable pages', async (t) => {
  const f = await fixture(t, { access: 'read', maxRequests: 2 });
  f.response.work = async () => 'a'.repeat(20000);
  const first = await f.dispatch.call(request);
  const second = await f.dispatch.call({ ...request, requestId: '1' });
  assert.equal(second.status, 'succeeded');
  assert.notEqual(second.toolCallId, first.toolCallId);
  assert.equal((await f.dispatch.call({ ...request, requestId: 3 })).status, 'denied');
  assert.deepEqual(await f.dispatch.call(request), first);
  assert.equal(first.page, undefined);
  assert.equal(f.effects.length, 2);
});

test('revocation while a write is in flight suppresses its content and marks it uncertain', async (t) => {
  const f = await fixture(t);
  const work = lateResult();
  f.response.work = () => work.promise;
  const result = f.dispatch.call(request);
  const decide = await f.pending();
  await decide('allow');
  await tick();
  f.granted.active = false;
  work.resolve('private');
  assert.equal((await result).status, 'unknown');
  assert.deepEqual(f.finished, ['unknown']);
  assert.equal(f.effects.length, 1);
  assert.doesNotMatch(JSON.stringify(f.store.list('tools')), /private/);
});

test('failure to save a completed write never reports a safe denial or permits a retry', async (t) => {
  const f = await fixture(t, { loseReceipt: true });
  const result = f.dispatch.call(request);
  const decide = await f.pending();
  await decide('allow');
  const receipt = await result;
  assert.equal(receipt.status, 'unknown');
  assert.deepEqual(await f.dispatch.call(request), receipt);
  assert.equal(f.effects.length, 1);
  assert.equal(f.finished.length, 1);
});

test('approval and tool history omit credentials while the approved handler receives its input', async (t) => {
  const f = await fixture(t);
  let received = '';
  f.response.work = async (text) => {
    received = text;
    return { token: 'secret-value' };
  };
  const result = f.dispatch.call({ ...request, arguments: { text: 'password=secret-value' } });
  const decide = await f.pending();
  await decide('allow');
  const receipt = await result;
  assert.equal(receipt.status, 'succeeded');
  assert.equal(received, 'password=secret-value');
  assert.doesNotMatch(
    JSON.stringify([receipt, f.store.list('permissions'), f.store.list('tools')]),
    /secret-value/,
  );
});

test('a rejected request cannot be replayed after permissions broaden', async (t) => {
  const f = await fixture(t, { access: 'read' });
  f.granted.active = false;
  const denial = await f.dispatch.call(request);
  assert.equal(denial.status, 'denied');
  f.granted.active = true;
  assert.deepEqual(await f.dispatch.call(request), denial);
  assert.equal(f.effects.length, 0);
});

test('worker RPC and heartbeat timeouts classify reads and unconfirmed writes separately', async (t) => {
  for (const access of ['approval', 'read'] as const) {
    for (const code of ['PLUGIN_WORKER_TIMEOUT', 'PLUGIN_WORKER_HEARTBEAT_TIMEOUT']) {
      const f = await fixture(t, { access, handlerApproval: access === 'approval' });
      f.response.work = async () => {
        throw new AppError(code, 'timeout', 504);
      };
      const result = f.dispatch.call(request);
      if (access === 'approval') {
        const decide = await f.pending();
        await decide('allow');
      }
      const receipt = await result;
      const expected = access === 'read' ? 'timed_out' : 'unknown';
      assert.equal(receipt.status, expected);
      assert.deepEqual(f.finished, [expected]);
      assert.deepEqual(await f.dispatch.call(request), receipt);
      assert.equal(f.effects.length, 1);
    }
  }
});

test('persisted refusal or cancellation supersedes a late success and never grants paging', async (t) => {
  for (const status of ['denied', 'canceled'] as const) {
    const f = await fixture(t, { reader: true });
    f.response.work = async () => {
      const ctx = f.effects[0];
      assert.ok(ctx);
      f.store.update('tools', ctx.toolCallId, { status });
      return 'private'.repeat(1000);
    };
    const result = f.dispatch.call(request);
    const decide = await f.pending();
    await decide('allow');
    const receipt = await result;
    assert.equal(receipt.status, status);
    assert.equal(receipt.page, undefined);
    assert.equal(f.pagedOutputIds.size, 0);
    assert.doesNotMatch(receipt.summary, /private/);
    assert.deepEqual(await f.dispatch.call(request), receipt);
    assert.equal(f.finished.length, 1);
  }
});
