/**
 * @file 验证 SSE 可见性调度和聚焦后的窗口追赶。
 * @implementation 用真实事件适配器、查询观察者和受控 HTTP 读数核对批次、即时控制与回收。
 * @updated 2027-01-01T16:17:27+08:00
 */
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { QueryClient, QueryObserver } from '@tanstack/react-query';
import type { TranscriptChanges } from '@shared/sessions/performance/change-feed';
import type { TranscriptEntry } from '@shared/sessions/performance/projection';
import type { TranscriptPage } from '@shared/sessions/performance/reads';
import { listenTranscriptEvents, notifyTranscriptRunEvent } from '../transcript-events';
import {
  getCachedTranscript,
  scheduleTranscriptWake,
  setTranscriptVisibility,
  transcriptMetadataKey,
  transcriptOptions,
} from '../transcript-query';

const projectId = 'project';

function fixture(t: TestContext) {
  const client = new QueryClient();
  const source = new EventTarget();
  const serverWatermark = new Map<string, number>();
  const calls: { sessionId: string; after: number | null }[] = [];
  const alive = new Map<string, () => void>();
  const visits = new Map<string, symbol>();
  let windowCommits = 0;
  t.mock.timers.enable({ apis: ['setTimeout'] });
  t.after(() => {
    for (const end of alive.values()) end();
    client.clear();
  });
  listenTranscriptEvents(source, client, () => undefined);
  t.mock.method(globalThis, 'fetch', async (input: string) => {
    const url = new URL(input, 'http://localhost');
    const sessionId = decodeURIComponent(url.pathname.split('/')[3] ?? '');
    const scope = { sessionId, projectId, instanceId: 'instance', generation: 'generation' };
    const watermark = serverWatermark.get(sessionId) ?? 0;
    const entry = (revision: number): TranscriptEntry => ({
      id: 'message:' + sessionId,
      messageId: sessionId,
      kind: 'message',
      role: 'assistant',
      position: 1,
      revision,
      createdAt: '2027-01-01T00:00:00Z',
      runId: null,
      text: { format: 'inline', text: String(revision) },
    });
    const after = url.searchParams.get('after');
    calls.push({ sessionId, after: after === null ? null : Number(after) });
    if (!url.pathname.endsWith('/changes')) {
      return Response.json({
        version: 1,
        scope,
        watermark,
        nextBefore: null,
        nextAfter: null,
        entries: [entry(watermark)],
      } satisfies TranscriptPage);
    }
    const applied = Number(after);
    const changes: TranscriptChanges['changes'] = [];
    for (let seq = applied + 1; seq <= watermark; seq++) {
      changes.push({ type: 'upsert', seq, entry: entry(seq) });
    }
    return Response.json({
      version: 1,
      scope,
      after: applied,
      through: watermark,
      changes,
      hasMore: false,
    } satisfies TranscriptChanges);
  });

  function show(sessionId: string, visibility: 'focused' | 'visible') {
    const previous = visits.get(sessionId);
    if (previous) {
      setTranscriptVisibility(client, sessionId, projectId, previous, visibility);
      return;
    }
    const observer = new QueryObserver(client, transcriptOptions(sessionId, projectId));
    const owner = Symbol();
    let window = observer.getCurrentResult().data?.window;
    const unsubscribe = observer.subscribe(({ data }) => {
      if (data?.window && data.window !== window) windowCommits++;
      window = data?.window;
    });
    setTranscriptVisibility(client, sessionId, projectId, owner, visibility);
    visits.set(sessionId, owner);
    alive.set(sessionId, () => {
      unsubscribe();
      setTranscriptVisibility(client, sessionId, projectId, owner);
      visits.delete(sessionId);
      alive.delete(sessionId);
    });
  }

  function stream(sessionId: string, writes = 1) {
    for (let count = 0; count < writes; count++) {
      serverWatermark.set(sessionId, (serverWatermark.get(sessionId) ?? 0) + 1);
      notifyTranscriptRunEvent(client, { sessionId, type: 'message.delta', payload: {} });
      source.dispatchEvent(
        new MessageEvent('transcript.changed', {
          data: JSON.stringify({ payload: { sessionId } }),
        }),
      );
    }
  }

  async function tick(ms: number) {
    t.mock.timers.tick(ms);
    await setImmediate();
  }

  return {
    client,
    calls,
    alive,
    show,
    stream,
    tick,
    serverWatermark,
    commits: () => windowCommits,
  };
}

test('focus coalesces per frame, visible sessions flush at the first deadline, inactive sessions stay idle', async (t) => {
  const { client, calls, alive, show, stream, tick } = fixture(t);
  show('focus', 'focused');
  show('visible', 'visible');
  show('hidden', 'visible');
  await setImmediate();
  alive.get('hidden')?.();
  calls.length = 0;

  for (const sessionId of ['focus', 'visible', 'hidden']) stream(sessionId, 10);
  await tick(15);
  assert.deepEqual(calls, []);
  await tick(1);
  assert.deepEqual(calls, [{ sessionId: 'focus', after: 0 }]);
  await tick(100);
  stream('visible', 10);
  await tick(33);
  assert.equal(calls.length, 1);
  await tick(1);
  assert.deepEqual(calls.at(-1), { sessionId: 'visible', after: 0 });
  assert.equal(getCachedTranscript(client, 'visible', projectId)?.watermark, 20);

  stream('visible');
  show('visible', 'focused');
  assert.deepEqual(calls.at(-1), { sessionId: 'visible', after: 20 });
  await setImmediate();
  assert.equal(getCachedTranscript(client, 'visible', projectId)?.watermark, 21);
  show('hidden', 'focused');
  await setImmediate();
  assert.deepEqual(calls.at(-1), { sessionId: 'hidden', after: 0 });
  assert.equal(getCachedTranscript(client, 'hidden', projectId)?.watermark, 10);

  stream('focus');
  alive.get('focus')?.();
  stream('visible');
  alive.get('visible')?.();
  const before = calls.length;
  await tick(150);
  assert.equal(calls.length, before);
});

test('browser focus uses one animation frame with a bounded fallback when frames are paused', async (t) => {
  const { calls, show, stream, tick } = fixture(t);
  const frames = new Map<number, FrameRequestCallback>();
  let nextFrame = 0;
  const originals = ['requestAnimationFrame', 'cancelAnimationFrame'].map(
    (key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const,
  );
  t.after(() => {
    for (const [key, original] of originals) {
      if (original) Object.defineProperty(globalThis, key, original);
      else Reflect.deleteProperty(globalThis, key);
    }
  });
  Object.defineProperties(globalThis, {
    requestAnimationFrame: {
      configurable: true,
      value: (callback: FrameRequestCallback) => {
        frames.set(++nextFrame, callback);
        return nextFrame;
      },
    },
    cancelAnimationFrame: {
      configurable: true,
      value: (id: number) => frames.delete(id),
    },
  });
  show('focus', 'focused');
  await setImmediate();
  calls.length = 0;
  stream('focus', 8);
  assert.equal(frames.size, 1);
  await tick(10);
  assert.equal(calls.length, 0);
  frames.get(nextFrame)?.(10);
  await setImmediate();
  assert.deepEqual(calls, [{ sessionId: 'focus', after: 0 }]);
  assert.equal(frames.size, 0);
  await tick(150);
  assert.equal(calls.length, 1);
  stream('focus', 8);
  await tick(150);
  assert.deepEqual(calls.at(-1), { sessionId: 'focus', after: 8 });
  assert.equal(calls.length, 2);
  assert.equal(frames.size, 0);
});

test('critical run signals bypass batching and replace an older in-flight context read', async (t) => {
  const { client, calls, show, stream, tick } = fixture(t);
  show('visible', 'visible');
  await setImmediate();
  calls.length = 0;

  let oldSignal: AbortSignal | undefined;
  let replyOld = (_data: string) => {};
  let reads = 0;
  const context = new QueryObserver(client, {
    queryKey: transcriptMetadataKey('visible'),
    queryFn: ({ signal }) => {
      reads++;
      if (reads !== 1) return Promise.resolve('current');
      oldSignal = signal;
      return new Promise<string>((resolve) => {
        replyOld = resolve;
      });
    },
  });
  const stop = context.subscribe(() => undefined);
  t.after(stop);
  for (const [type, payload] of [
    ['permission.requested', {}],
    ['permission.resolved', {}],
    ['run.status_changed', { status: 'stopping' }],
    ['run.finished', { status: 'completed' }],
    ['sdk.error', {}],
  ] as const) {
    stream('visible');
    const before = calls.length;
    assert.equal(notifyTranscriptRunEvent(client, { sessionId: 'visible', type, payload }), true);
    assert.equal(calls.length, before + 1);
    await setImmediate();
  }

  assert.equal(oldSignal?.aborted, true);
  replyOld('obsolete');
  await tick(150);
  assert.equal(context.getCurrentResult().data, 'current');
  assert.equal(reads, 6);
  assert.deepEqual(
    calls.map(({ after }) => after),
    [0, 1, 2, 3, 4],
  );
  assert.equal(getCachedTranscript(client, 'visible', projectId)?.watermark, 5);
});

test('10 streaming sessions and 100 focus switches leave hidden sessions without reads', async (t) => {
  const { client, calls, alive, show, stream, tick, serverWatermark, commits } = fixture(t);
  const sessions = Array.from({ length: 10 }, (_, index) => 'session-' + index);
  let notifications = 0;
  let hiddenReads = 0;
  let focusStale = 0;
  for (let index = 0; index < 100; index++) {
    const ordered = [...sessions.slice(index % 10), ...sessions.slice(0, index % 10)];
    const [focus, ...others] = ordered.slice(0, 6);
    assert.ok(focus);
    for (const sessionId of alive.keys()) {
      if (!ordered.slice(0, 6).includes(sessionId)) alive.get(sessionId)?.();
    }
    for (const sessionId of others) show(sessionId, 'visible');
    show(focus, 'focused');
    const before = calls.length;
    for (const sessionId of sessions) {
      stream(sessionId, 4);
      notifications += 8;
    }
    await tick(16);
    const reads = calls.slice(before);
    hiddenReads += reads.filter(({ sessionId }) => !alive.has(sessionId)).length;
    if (getCachedTranscript(client, focus, projectId)?.watermark !== serverWatermark.get(focus))
      focusStale++;
    assert.equal(alive.size, 6);
  }
  scheduleTranscriptWake(client);
  await tick(150);
  for (const sessionId of alive.keys()) {
    assert.equal(
      getCachedTranscript(client, sessionId, projectId)?.watermark,
      serverWatermark.get(sessionId),
    );
  }
  const initialReads = calls.filter(({ after }) => after === null).length;
  const incrementalReads = calls.length - initialReads;
  t.diagnostic(
    JSON.stringify({
      notifications,
      initialReads,
      incrementalReads,
      hiddenReads,
      focusStale,
      windowCommits: commits(),
    }),
  );
  assert.equal(initialReads, 10);
  assert.equal(notifications, 8_000);
  assert.equal(hiddenReads, 0);
  assert.equal(focusStale, 0);
  assert.ok(incrementalReads < 400);
  assert.ok(commits() < 400);
});
