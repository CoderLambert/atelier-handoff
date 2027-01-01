/**
 * @file 验证会话查询的取消、追赶、重建与回收。
 * @implementation 使用真实 TanStack Query 观察者和受控 HTTP 响应模拟切换、断线与迟到回包。
 * @updated 2027-01-01T13:00:00+08:00
 */
import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import test from 'node:test';
import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { getCachedTranscript, transcriptOptions, wakeTranscript } from '../transcript-query';
import type { TranscriptScope } from '@shared/sessions/performance/identity';
import type { TranscriptChanges } from '@shared/sessions/performance/change-feed';
import type { TranscriptPage } from '@shared/sessions/performance/reads';

function scope(
  sessionId: string,
  projectId: string | null = null,
  generation = 'g1',
): TranscriptScope {
  return { sessionId, projectId, instanceId: 'instance', generation };
}

function initial(scope: TranscriptScope, watermark = 0): TranscriptPage {
  return {
    version: 1,
    scope,
    watermark,
    nextBefore: null,
    nextAfter: null,
    entries: [
      {
        id: 'message:' + scope.sessionId,
        messageId: scope.sessionId,
        kind: 'message',
        role: 'assistant',
        position: 1,
        revision: watermark,
        createdAt: '2027-01-01T00:00:00Z',
        runId: null,
        text: { format: 'inline', text: scope.generation },
      },
    ],
  };
}

function changes(
  scope: TranscriptScope,
  after: number,
  changes: TranscriptChanges['changes'] = [],
  hasMore = false,
): TranscriptChanges {
  return { version: 1, scope, after, through: after + changes.length, changes, hasMore };
}

function expired(): Response {
  return Response.json({ error: { code: 'SESSION_TRANSCRIPT_CURSOR_EXPIRED' } }, { status: 410 });
}

function request(input: string | URL | Request) {
  const url = new URL(input instanceof Request ? input.url : input, 'http://localhost');
  const sessionId = decodeURIComponent(url.pathname.split('/')[3] ?? '');
  return {
    sessionId,
    isReplay: url.pathname.endsWith('/changes'),
    after: Number(url.searchParams.get('after')),
    scope: scope(
      sessionId,
      url.searchParams.get('projectId'),
      url.searchParams.get('generation') ?? undefined,
    ),
  };
}

function deferredResponse() {
  let resolve: (result: Response) => void = () => undefined;
  const promise = new Promise<Response>((complete) => {
    resolve = complete;
  });
  return { promise, resolve };
}

async function until(condition: () => boolean): Promise<void> {
  for (let attempts = 0; attempts < 50; attempts++) {
    if (condition()) return;
    await setImmediate();
  }
  assert.ok(condition(), 'query did not reach expected state');
}

test('cold start covers an in-flight SSE wake and warm reactivation only catches up', async (t) => {
  const client = new QueryClient();
  t.after(() => client.clear());
  const pending = deferredResponse();
  const calls: string[] = [];
  const incoming = scope('a', 'project');
  t.mock.method(globalThis, 'fetch', (input: string) => {
    const { isReplay, after } = request(input);
    calls.push(isReplay ? 'after:' + after : 'initial');
    if (!isReplay) return pending.promise;
    if (after > 0) return Promise.resolve(Response.json(changes(incoming, after)));
    return Promise.resolve(
      Response.json(
        changes(
          incoming,
          0,
          [
            {
              type: 'text.append',
              seq: 1,
              target: 'message',
              entryId: 'message:a',
              start: 2,
              baseRevision: 0,
              text: '!',
            },
          ],
          true,
        ),
      ),
    );
  });

  const observe = () => new QueryObserver(client, transcriptOptions('a', 'project'));
  const observer = observe();
  const unsubscribe = observer.subscribe(() => undefined);
  wakeTranscript(client, 'a');
  pending.resolve(Response.json(initial(incoming)));
  await until(() => calls.length === 3 && !observer.getCurrentResult().isFetching);
  assert.deepEqual(calls, ['initial', 'after:0', 'after:1']);
  const cached = getCachedTranscript(client, 'a', 'project');
  assert.equal(cached?.watermark, 1);
  assert.equal(cached?.entries[0]?.revision, 1);
  unsubscribe();

  const warm = observe();
  const stop = warm.subscribe(() => undefined);
  assert.equal(warm.getCurrentResult().data?.window, cached);
  await until(() => calls.length === 4 && !warm.getCurrentResult().isFetching);
  assert.equal(calls.at(-1), 'after:1');
  assert.equal(getCachedTranscript(client, 'a', 'project'), cached);
  assert.equal(getCachedTranscript(client, 'a', null), undefined);
  stop();
});

test('100 selections keep only six inactive scopes and drop a delayed success and 410 during A/B/A', async (t) => {
  const client = new QueryClient();
  t.after(() => client.clear());
  const firstRead = deferredResponse();
  const firstReplay = deferredResponse();
  let firstSignal: AbortSignal | null | undefined;
  let once = true;
  let holdReplay = true;
  t.mock.method(globalThis, 'fetch', (input: string, init?: RequestInit) => {
    const { sessionId, isReplay, after, scope: target } = request(input);
    if (sessionId === 'a' && !isReplay && once) {
      once = false;
      firstSignal = init?.signal;
      return firstRead.promise;
    }
    if (sessionId === 'a' && isReplay && holdReplay) {
      holdReplay = false;
      return firstReplay.promise;
    }
    const current = sessionId === 'a' ? { ...target, generation: 'g2' } : target;
    return Promise.resolve(Response.json(isReplay ? changes(current, after) : initial(current)));
  });

  const observer = new QueryObserver(client, transcriptOptions('a', null));
  const stop = observer.subscribe(() => undefined);
  observer.setOptions(transcriptOptions('b', null));
  assert.equal(firstSignal?.aborted, true);
  observer.setOptions(transcriptOptions('a', null));
  firstRead.resolve(Response.json(initial(scope('a'))));
  await until(() => !holdReplay);
  assert.equal(getCachedTranscript(client, 'a', null)?.scope.generation, 'g2');
  observer.setOptions(transcriptOptions('b', null));
  observer.setOptions(transcriptOptions('a', null));
  firstReplay.resolve(expired());
  await until(() => !observer.getCurrentResult().isFetching);
  assert.equal(getCachedTranscript(client, 'a', null)?.scope.generation, 'g2');
  assert.equal(observer.getCurrentResult().data?.error, undefined);
  for (let index = 0; index < 100; index++) {
    const id = 'session-' + index;
    observer.setOptions(transcriptOptions(id, 'project'));
    await until(() => !observer.getCurrentResult().isFetching);
    assert.equal(observer.getCurrentResult().data?.window?.scope.sessionId, id);
    assert.ok(client.getQueryCache().findAll({ queryKey: ['session-transcript'] }).length <= 7);
  }
  assert.equal(getCachedTranscript(client, 'a', null), undefined);
  stop();
  assert.ok(client.getQueryCache().findAll({ queryKey: ['session-transcript'] }).length <= 6);
});

test('an expired replay rebuilds once, stops automatically, and revoked scope drops its cache', async (t) => {
  const client = new QueryClient();
  t.after(() => client.clear());
  let initialReads = 0;
  let replays = 0;
  let revoked = false;
  t.mock.method(globalThis, 'fetch', (input: string) => {
    const { isReplay, scope: target } = request(input);
    if (revoked)
      return Promise.resolve(
        Response.json(
          {
            error: { code: 'SESSION_TRANSCRIPT_UNAVAILABLE' },
          },
          { status: 404 },
        ),
      );
    if (isReplay) {
      replays++;
      return Promise.resolve(expired());
    }
    initialReads++;
    return Promise.resolve(Response.json(initial({ ...target, generation: 'g' + initialReads })));
  });

  const observer = new QueryObserver(client, transcriptOptions('a', null));
  const stop = observer.subscribe(() => undefined);
  await until(() => observer.getCurrentResult().data?.stopped === true);
  assert.deepEqual([initialReads, replays], [2, 2]);
  wakeTranscript(client);
  await setImmediate();
  assert.deepEqual([initialReads, replays], [2, 2]);

  revoked = true;
  wakeTranscript(client, 'a', true);
  assert.equal(getCachedTranscript(client, 'a', null), undefined);
  await until(() => observer.getCurrentResult().data?.revoked === true);
  assert.equal(getCachedTranscript(client, 'a', null), undefined);
  stop();
  wakeTranscript(client, 'a', true);
  assert.equal(client.getQueryCache().getAll().length, 0);
});
