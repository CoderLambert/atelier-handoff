/**
 * @file 复放十路会话跨页、流断线、重建、授权与版本混用。
 * @implementation 挂载生产 React 查询与工作区事件订阅，逐项比较真实 TanStack 缓存和独立权威记录。
 * @updated 2027-01-01T16:19:00+08:00
 */
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { test, type TestContext } from 'node:test';
import { act, createElement, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Window } from 'happy-dom';
import type { Bootstrap } from '@/api/types';
import { useRunEvents } from '@/app/events';
import {
  getCachedTranscript,
  transcriptQueryKey,
  useTranscriptQuery,
} from '@/use-query/sessions/transcript-query';
import { useSessionSnapshot } from '@/use-query/sessions/use-session-snapshot';
import { useWorkspaceTranscript } from '@/use-query/sessions/use-workspace-transcript';
import {
  deferred,
  TranscriptAuthority,
  transcriptTransport,
  unavailable,
} from './consistency-fixture.js';

class ControlledEvents extends EventTarget {
  static current: ControlledEvents | undefined;
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  closed = false;

  constructor() {
    super();
    ControlledEvents.current = this;
  }

  close() {
    this.closed = true;
  }

  emit(type: string, session: TranscriptAuthority, id = 0) {
    assert.ok(!this.closed);
    const payload = { sessionId: session.scope.sessionId };
    const init = { lastEventId: String(id), data: JSON.stringify({ type, payload }) };
    if (type === 'session.deletion.accepted') this.onmessage?.(new MessageEvent('message', init));
    else this.dispatchEvent(new MessageEvent(type, init));
  }
}

function mount(t: TestContext, sessions: TranscriptAuthority[]) {
  const dom = new Window({ url: 'http://localhost/' });
  let nextFrame = 0;
  const frames = new Map<number, FrameRequestCallback>();
  const globals = {
    window: dom,
    document: dom.document,
    localStorage: dom.localStorage,
    EventSource: ControlledEvents,
    requestAnimationFrame: (callback: FrameRequestCallback) => {
      const id = ++nextFrame;
      frames.set(id, callback);
      return id;
    },
    cancelAnimationFrame: (id: number) => frames.delete(id),
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  const original = Object.keys(globals).map(
    (name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const,
  );
  for (const [name, value] of Object.entries(globals)) {
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
  t.mock.method(globalThis, 'fetch', transcriptTransport(sessions));
  const client = new QueryClient();
  const root = createRoot(document.createElement('div'));
  function Subscribe() {
    useRunEvents(client, 0);
    return null;
  }
  t.after(async () => {
    await act(async () => root.unmount());
    client.clear();
    await dom.close();
    ControlledEvents.current = undefined;
    for (const [name, descriptor] of original) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  });
  return {
    client,
    flushFrame: () => {
      const pending = [...frames.values()];
      frames.clear();
      for (const run of pending) run(performance.now());
    },
    render: (children: ReactNode) =>
      act(async () =>
        root.render(
          createElement(QueryClientProvider, { client }, createElement(Subscribe), children),
        ),
      ),
  };
}

async function until(check: () => boolean, description: string) {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (check()) return;
    await act(async () => delay(5));
  }
  assert.ok(check(), description);
}

function windowFor(client: QueryClient, session: TranscriptAuthority) {
  return getCachedTranscript(client, session.scope.sessionId, session.scope.projectId);
}

function fetching(client: QueryClient, session: TranscriptAuthority) {
  return client.isFetching({
    queryKey: transcriptQueryKey(session.scope.sessionId, session.scope.projectId),
    exact: true,
  });
}

async function verifyAll(
  client: QueryClient,
  sessions: TranscriptAuthority[],
  full: Set<TranscriptAuthority>,
) {
  await until(
    () =>
      sessions.every(
        (session) =>
          windowFor(client, session)?.watermark === session.watermark && !fetching(client, session),
      ),
    'all session windows reached the authoritative watermark',
  );
  for (const session of sessions) {
    const cached = windowFor(client, session);
    assert.ok(cached);
    assert.deepEqual(cached.scope, session.scope);
    assert.equal(cached.watermark, session.watermark);
    const expected = full.has(session)
      ? session.sorted()
      : session.sorted().filter(({ position }) => position >= 5);
    assert.deepEqual(cached.entries, expected, session.scope.sessionId);
  }
}

test(
  'ten interleaved host streams converge through paging, out-of-order replay, reconnect and authorization changes',
  { timeout: 15_000 },
  async (t) => {
    const sessions = Array.from(
      { length: 10 },
      (_, index) => new TranscriptAuthority(index, 'project-' + (index % 3)),
    );
    const [paged, expired, restarted, stopped, revoked, deleted, ...unaffected] = sessions;
    assert.ok(paged && expired && restarted && stopped && revoked && deleted);
    const { client, render, flushFrame } = mount(t, sessions);
    const readers = new Map<TranscriptAuthority, ReturnType<typeof useTranscriptQuery>>();
    const byId = new Map(sessions.map((session) => [session.scope.sessionId, session]));
    const cleared = new Set<TranscriptAuthority>();
    const leaked: string[] = [];
    const stopWatching = client.getQueryCache().subscribe(({ query, type }) => {
      const [kind, id] = query.queryKey;
      if (type !== 'updated' || kind !== 'session-transcript' || typeof id !== 'string') return;
      const session = byId.get(id);
      if (!session) return;
      const cached = windowFor(client, session);
      if (!cached) return;
      const prefix = session.label + ':';
      if (
        cleared.has(session) ||
        cached.scope.sessionId !== id ||
        cached.scope.projectId !== session.scope.projectId ||
        cached.entries.some(
          (row) =>
            row.kind !== 'message' ||
            row.text.format !== 'inline' ||
            !row.text.text.startsWith(prefix),
        )
      )
        leaked.push(id);
    });
    t.after(stopWatching);
    function Reader({ session }: { session: TranscriptAuthority }) {
      readers.set(session, useTranscriptQuery(session.scope.sessionId, session.scope.projectId));
      return null;
    }
    await render(
      sessions.map((session) => createElement(Reader, { key: session.scope.sessionId, session })),
    );
    const events = ControlledEvents.current;
    assert.ok(events);
    await act(async () => events.onopen?.());
    const full = new Set<TranscriptAuthority>();
    await verifyAll(client, sessions, full);

    const first = sessions.map((session) => {
      const gate = deferred<Response>();
      session.append(7, 'first');
      session.append(8, 'second');
      const response = Response.json(session.changes(8));
      session.inject('changes', ({ after }) => {
        assert.equal(after, 8);
        return gate.promise;
      });
      return { session, gate, response };
    });
    await act(async () => {
      for (const { session } of first) events.emit('transcript.changed', session, 90);
      for (const { session } of [...first].reverse())
        events.emit('transcript.changed', session, 89);
      flushFrame();
      assert.equal(client.isFetching({ queryKey: ['session-transcript'] }), 10);
      for (const { gate, response } of [...first].reverse()) gate.complete(response);
    });
    await verifyAll(client, sessions, full);
    t.diagnostic(
      '10 scopes crossed two ordered revisions with ten simultaneous reads and reverse release',
    );

    const history = deferred<Response>();
    const enteredHistory = deferred<void>();
    paged.inject('history', () => {
      enteredHistory.complete();
      return history.promise;
    });
    const reader = readers.get(paged);
    assert.ok(reader?.hasOlder);
    await act(async () => {
      const navigation = reader.loadOlder();
      await enteredHistory.promise;
      paged.replace(2, 'older-correction');
      paged.replace(7, 'tail-correction');
      paged.remove(3);
      history.complete(Response.json(paged.page(5)));
      events.emit('transcript.changed', paged);
      flushFrame();
      await navigation;
    });
    full.add(paged);
    await verifyAll(client, sessions, full);
    assert.equal(windowFor(client, paged)?.segments.length, 2);
    t.diagnostic('cross-page replay merged newer history without resurrecting a removed row');

    const beforeGap = paged.watermark;
    const previous = paged.changes(beforeGap - 1);
    paged.append(2, 'gap-one');
    paged.append(7, 'gap-two');
    const beforeRequests = paged.calls.length;
    const recovered = deferred<void>();
    paged.inject('changes', () => Response.json(paged.changes(beforeGap + 1)));
    paged.inject('changes', () => {
      recovered.complete();
      return Response.json(paged.changes(beforeGap));
    });
    await act(async () => {
      events.emit('transcript.changed', paged);
      flushFrame();
      await recovered.promise;
    });
    await verifyAll(client, sessions, full);
    assert.deepEqual(
      paged.calls.slice(beforeRequests).map(({ after }) => after),
      [beforeGap, beforeGap, beforeGap + 1],
    );
    const settled = windowFor(client, paged);
    paged.inject('changes', () => Response.json(previous));
    await act(async () => {
      events.emit('transcript.changed', paged);
      flushFrame();
    });
    await until(() => !fetching(client, paged), 'duplicate replay settled');
    assert.equal(windowFor(client, paged), settled);
    t.diagnostic('future replay retried the prior cursor and duplicate replay preserved the cache');

    const beforeDisconnect = sessions.map((session) => windowFor(client, session));
    await act(async () => {
      events.onerror?.();
      for (const session of [...sessions].reverse()) session.append(8, 'offline');
    });
    assert.deepEqual(
      sessions.map((session) => windowFor(client, session)),
      beforeDisconnect,
    );
    await act(async () => events.onopen?.());
    await verifyAll(client, sessions, full);
    t.diagnostic('real SSE reconnect caught up ten scopes after notifications were withheld');

    const recoverySessions = [expired, restarted, stopped];
    const readStarts = recoverySessions.map((session) => session.calls.length);
    expired.append(7, 'past-retention');
    expired.expire();
    restarted.replace(8, 'new-instance');
    restarted.rotateInstance();
    stopped.inject('changes', () => unavailable(410));
    stopped.inject('changes', () => unavailable(410));
    await act(async () => {
      for (const session of recoverySessions) events.emit('transcript.changed', session);
      flushFrame();
    });
    const recoveredSessions = sessions.filter((session) => session !== stopped);
    await verifyAll(client, recoveredSessions, full);
    await until(
      () => readers.get(stopped)?.isDegraded === true,
      'repeated 410 reached degraded state',
    );
    assert.equal(windowFor(client, stopped), undefined);
    const sequences = recoverySessions.map((session, index) =>
      session.calls.slice(readStarts[index]).map(({ endpoint }) => endpoint),
    );
    assert.deepEqual(
      sequences,
      Array.from({ length: 3 }, () => ['changes', 'tail', 'changes']),
    );
    const stoppedReadCount = stopped.calls.length;
    await act(async () => {
      events.emit('transcript.changed', stopped);
      flushFrame();
    });
    assert.equal(stopped.calls.length, stoppedReadCount);
    t.diagnostic(
      'retention expiry and instance replacement each rebuilt once, repeated 410 stopped',
    );

    const targets = [revoked, deleted];
    const late = targets.map((session) => {
      const gate = deferred<Response>();
      const id = session.scope.sessionId;
      const body = ['transcript-body', id, session.scope.projectId, 'old-content'];
      const questions = ['transcript-questions', id, session.scope.projectId];
      for (const key of [body, questions]) client.setQueryData(key, id);
      session.append(8, 'pending-sensitive');
      const response = Response.json(session.changes(session.watermark - 1));
      session.inject('changes', () => gate.promise);
      return { session, gate, response, keys: [body, questions] };
    });
    await act(async () => {
      for (const { session } of late) events.emit('transcript.changed', session);
      flushFrame();
      for (const { session } of late) assert.equal(fetching(client, session), 1);
      revoked.access = 'revoked';
      deleted.access = 'deleted';
      events.emit('transcript.authorization-changed', revoked);
      events.emit('session.deletion.accepted', deleted, 101);
      for (const session of targets) cleared.add(session);
      assert.equal(
        client.getQueryState(transcriptQueryKey(deleted.scope.sessionId, deleted.scope.projectId)),
        undefined,
      );
      for (const { gate, response } of late) gate.complete(response);
    });
    for (const { session, keys } of late) {
      const request = session.calls.findLast(({ endpoint }) => endpoint === 'changes');
      assert.equal(request?.signal?.aborted, true);
      assert.equal(windowFor(client, session), undefined);
      for (const key of keys) assert.equal(client.getQueryData(key), undefined);
    }
    // A mounted reader can re-observe an empty query after removal. Any fresh
    // read must be refused, and neither removed window can be restored.
    for (const session of targets) {
      const state = client.getQueryData<{ revoked?: boolean }>(
        transcriptQueryKey(session.scope.sessionId, session.scope.projectId),
      );
      assert.ok(state === undefined || state.revoked === true);
    }
    await verifyAll(client, [paged, expired, restarted, ...unaffected], full);
    assert.ok(
      sessions.every((session) => session.calls.every(({ endpoint }) => endpoint !== 'legacy')),
    );
    assert.deepEqual(
      leaked,
      [],
      'no transient cache publication crossed sessions or restored purged content',
    );
    t.diagnostic('revocation and accepted deletion cleared target caches and aborted late replies');
  },
);

function bootstrapFor(session: TranscriptAuthority, version?: number): Bootstrap {
  const capability = version === undefined ? {} : { sessionTranscriptVersion: version };
  return {
    ...capability,
    config: { gateway: 'http://localhost', model: 'fixture', maxTurns: 1, timeoutMs: 1000 },
    capabilities: { commands: false },
    connection: { available: true, message: '' },
    csrfToken: 'consistency',
    workspaceLocation: undefined,
    cursor: 0,
    projects: [],
    sessions: [session.snapshot().session],
    runs: [],
    artifacts: [],
  };
}

test('mixed host and server versions select exclusive query paths, and a v1 denial never falls back', async (t) => {
  const oldServer = new TranscriptAuthority(10, null);
  const newServer = new TranscriptAuthority(11, null);
  const { client, render } = mount(t, [oldServer, newServer]);
  const paths = new Map<string, ReturnType<typeof useWorkspaceTranscript>['data']>();
  function CurrentClient({ session, version }: { session: TranscriptAuthority; version?: number }) {
    const key = 'current-' + session.scope.sessionId;
    const query = useWorkspaceTranscript(
      bootstrapFor(session, version),
      session.scope.sessionId,
      undefined,
    );
    paths.set(key, query.data);
    return null;
  }
  function LegacyClient() {
    const query = useSessionSnapshot(newServer.scope.sessionId);
    paths.set('legacy', query.data);
    return null;
  }
  const current = (session: TranscriptAuthority, version?: number) =>
    createElement(CurrentClient, { key: session.scope.sessionId, session, version });
  await render([
    current(oldServer),
    current(newServer, 1),
    createElement(LegacyClient, { key: 'legacy' }),
  ]);
  await until(
    () => paths.size === 3 && [...paths.values()].every(Boolean),
    'all version paths produced data',
  );
  const oldPath = paths.get('current-' + oldServer.scope.sessionId);
  const newPath = paths.get('current-' + newServer.scope.sessionId);
  const legacyPath = paths.get('legacy');
  assert.deepEqual(oldPath?.messages, oldServer.snapshot().messages);
  assert.deepEqual(legacyPath?.messages, newServer.snapshot().messages);
  assert.deepEqual(
    newPath?.messages.map(({ id, text }) => [id, text]),
    newServer
      .snapshot()
      .messages.slice(-4)
      .map(({ id, text }) => [id, text]),
  );
  assert.deepEqual(
    oldServer.calls.map(({ endpoint }) => endpoint),
    ['legacy'],
  );
  assert.equal(newServer.calls.filter(({ endpoint }) => endpoint === 'legacy').length, 1);
  assert.ok(newServer.calls.some(({ endpoint }) => endpoint === 'context'));
  await render(current(oldServer, 2));
  assert.deepEqual(paths.get('current-' + oldServer.scope.sessionId)?.messages, oldPath?.messages);
  assert.ok(oldServer.calls.every(({ endpoint }) => endpoint === 'legacy'));

  await render(current(newServer, 1));
  const events = ControlledEvents.current;
  assert.ok(events);
  newServer.access = 'revoked';
  const start = newServer.calls.length;
  await act(async () => events.emit('transcript.authorization-changed', newServer));
  await until(
    () => !fetching(client, newServer) && !paths.get('current-' + newServer.scope.sessionId),
    'v1 denial removed visible messages',
  );
  assert.deepEqual(
    newServer.calls.slice(start).map(({ endpoint }) => endpoint),
    ['tail'],
  );
  t.diagnostic(
    'old and unknown capabilities used the legacy query, v1 used bounded history and context, denial did not fall back',
  );
});
