/**
 * @file 验证前端 SSE 事件订阅的重连全域刷新、无忙等补刷、重连回放通知水位线与空 lastEventId 边界。
 * @implementation 使用 happy-dom 挂载真实 useRunEvents 与 QueryClient，注入可控 FakeEventSource 检验 TanStack Query meta predicate 失效、dirtyAfterInflight 单次补发、重连回放防弹窗/TTS 与空 lastEventId 处理。
 * @updated 2026-12-25T20:15:00-08:00
 */
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { Window } from 'happy-dom';
import {
  subscribeLiveRunFinished,
  type LiveRunFinishedEvent,
} from '@features/voice-tts/live-events';
import { setUiNotifications } from '@/notifications';
import { pluginKeys } from '@/use-query/plugins/keys';
import { ticketKeys } from '@/use-query/tickets/keys';
import { ticketsQuery } from '@/use-query/tickets/use-tickets';
import { useRunEvents } from '@/app/events';

interface FakeMessageEvent {
  readonly data: string;
  readonly lastEventId: string;
}

class FakeEventSource {
  static instances: FakeEventSource[] = [];
  readonly url: string;
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onmessage: ((event: FakeMessageEvent) => void) | null = null;
  closed = false;
  private readonly listeners = new Map<string, Set<(event: FakeMessageEvent) => void>>();

  constructor(url: string) {
    this.url = url;
    FakeEventSource.instances.push(this);
  }

  addEventListener(type: string, listener: (event: FakeMessageEvent) => void): void {
    let bucket = this.listeners.get(type);
    if (!bucket) {
      bucket = new Set();
      this.listeners.set(type, bucket);
    }
    bucket.add(listener);
  }

  removeEventListener(type: string, listener: (event: FakeMessageEvent) => void): void {
    this.listeners.get(type)?.delete(listener);
  }

  close(): void {
    this.closed = true;
  }

  emitOpen(): void {
    this.onopen?.();
  }

  emitError(): void {
    this.onerror?.();
  }

  emitMessage(data: unknown, lastEventId: string): void {
    this.onmessage?.({
      data: typeof data === 'string' ? data : JSON.stringify(data),
      lastEventId,
    });
  }

  emitNamed(type: string, data: unknown, lastEventId = ''): void {
    const event: FakeMessageEvent = {
      data: typeof data === 'string' ? data : JSON.stringify(data),
      lastEventId,
    };
    for (const listener of this.listeners.get(type) ?? []) {
      listener(event);
    }
  }
}

class FakeNotification {
  static permission: NotificationPermission = 'granted';
  static created: Array<{ title: string; body?: string }> = [];
  onclick: (() => void) | null = null;

  constructor(title: string, options?: NotificationOptions) {
    FakeNotification.created.push({ title, body: options?.body });
  }
}

let happyWindow: Window | null = null;
let originalWindow: typeof globalThis.window | undefined;
let originalDocument: typeof globalThis.document | undefined;
let originalLocalStorage: typeof globalThis.localStorage | undefined;
let originalEventSource: typeof globalThis.EventSource | undefined;
let originalNotification: typeof globalThis.Notification | undefined;
let originalCustomEvent: typeof globalThis.CustomEvent | undefined;
let originalActFlag: unknown;
let mountedRoots: Root[] = [];
let activeClients: QueryClient[] = [];

function createQueryClient(): QueryClient {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
  activeClients.push(client);
  return client;
}

async function waitMs(ms: number): Promise<void> {
  await new Promise<void>((resolve) => setTimeout(resolve, ms));
}

async function flushMicrotasks(turns = 6): Promise<void> {
  for (let i = 0; i < turns; i += 1) {
    await Promise.resolve();
  }
}

function getLatestSource(): FakeEventSource {
  const source = FakeEventSource.instances.at(-1);
  assert.ok(source, 'expected FakeEventSource instance to be created');
  return source;
}

beforeEach(() => {
  FakeEventSource.instances = [];
  FakeNotification.created = [];
  FakeNotification.permission = 'granted';

  originalWindow = globalThis.window;
  originalDocument = globalThis.document;
  originalLocalStorage = globalThis.localStorage;
  originalEventSource = globalThis.EventSource;
  originalNotification = globalThis.Notification;
  originalCustomEvent = globalThis.CustomEvent;
  originalActFlag = Reflect.get(globalThis, 'IS_REACT_ACT_ENVIRONMENT');

  happyWindow = new Window({ url: 'http://localhost/' });
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    writable: true,
    value: happyWindow,
  });
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    writable: true,
    value: happyWindow.document,
  });
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    writable: true,
    value: happyWindow.localStorage,
  });
  Object.defineProperty(globalThis, 'CustomEvent', {
    configurable: true,
    writable: true,
    value: happyWindow.CustomEvent,
  });
  Object.defineProperty(globalThis, 'EventSource', {
    configurable: true,
    writable: true,
    value: FakeEventSource,
  });
  Object.defineProperty(globalThis, 'Notification', {
    configurable: true,
    writable: true,
    value: FakeNotification,
  });
  Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

  setUiNotifications({
    completionSound: false,
    failureSound: false,
    focusOnCompletion: true,
    systemNotifications: true,
  });
});

afterEach(async () => {
  for (const root of mountedRoots) {
    await act(async () => {
      root.unmount();
    });
  }
  mountedRoots = [];
  for (const client of activeClients) {
    client.clear();
  }
  activeClients = [];

  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    writable: true,
    value: originalWindow,
  });
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    writable: true,
    value: originalDocument,
  });
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    writable: true,
    value: originalLocalStorage,
  });
  Object.defineProperty(globalThis, 'EventSource', {
    configurable: true,
    writable: true,
    value: originalEventSource,
  });
  Object.defineProperty(globalThis, 'Notification', {
    configurable: true,
    writable: true,
    value: originalNotification,
  });
  Object.defineProperty(globalThis, 'CustomEvent', {
    configurable: true,
    writable: true,
    value: originalCustomEvent,
  });
  Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', originalActFlag);
  if (happyWindow) {
    await happyWindow.close();
    happyWindow = null;
  }
});

describe('useRunEvents SSE reconnect & coalescing', () => {
  test('invalidates ticketKeys, pluginKeys, and meta.refreshOnSseReconnect queries on reconnect while skipping opted-out/unrelated queries', async () => {
    const client = createQueryClient();
    let ticketFetches = 0;
    let pluginFetches = 0;
    let customMetaFetches = 0;
    let optedOutTicketFetches = 0;
    let unrelatedFetches = 0;

    // Verify ticketsQuery itself declares meta.refreshOnSseReconnect
    assert.equal(ticketsQuery('proj-1').meta?.refreshOnSseReconnect, true);

    function Harness() {
      useRunEvents(client, 10, 'session-1');
      useQuery({
        queryKey: ticketKeys.list('proj-1'),
        queryFn: async () => {
          ticketFetches += 1;
          return { items: [], attentionCount: 0 };
        },
        meta: { refreshOnSseReconnect: true },
      });
      useQuery({
        queryKey: pluginKeys.settings,
        queryFn: async () => {
          pluginFetches += 1;
          return { preferences: {}, installed: [] };
        },
        meta: { refreshOnSseReconnect: true },
      });
      useQuery({
        queryKey: ['custom-future-domain', 'detail'],
        queryFn: async () => {
          customMetaFetches += 1;
          return { ok: true };
        },
        meta: { refreshOnSseReconnect: true },
      });
      useQuery({
        queryKey: ticketKeys.list('opt-out'),
        queryFn: async () => {
          optedOutTicketFetches += 1;
          return { items: [], attentionCount: 0 };
        },
        meta: { refreshOnSseReconnect: false },
      });
      useQuery({
        queryKey: ['unrelated-local-only'],
        queryFn: async () => {
          unrelatedFetches += 1;
          return { ok: true };
        },
      });
      return null;
    }

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    mountedRoots.push(root);

    await act(async () => {
      root.render(createElement(QueryClientProvider, { client }, createElement(Harness)));
    });
    await flushMicrotasks();

    assert.equal(ticketFetches, 1);
    assert.equal(pluginFetches, 1);
    assert.equal(customMetaFetches, 1);
    assert.equal(optedOutTicketFetches, 1);
    assert.equal(unrelatedFetches, 1);

    const source = getLatestSource();
    await act(async () => {
      source.emitOpen();
      await waitMs(260);
    });
    await flushMicrotasks();

    assert.equal(ticketFetches, 2, 'ticketKeys query should refresh on SSE open/reconnect');
    assert.equal(pluginFetches, 2, 'pluginKeys query should refresh on SSE open/reconnect');
    assert.equal(
      customMetaFetches,
      2,
      'custom query with meta.refreshOnSseReconnect=true should refresh on SSE open/reconnect',
    );
    assert.equal(
      optedOutTicketFetches,
      1,
      'query with meta.refreshOnSseReconnect=false must opt out even if its prefix is in fallback list',
    );
    assert.equal(
      unrelatedFetches,
      1,
      'unrelated query without refreshOnSseReconnect meta should not refresh on SSE open/reconnect',
    );
  });

  test('does not busy-loop every 180ms on a slow in-flight query, and only issues 1 follow-up when new SSE arrives during inflight', async () => {
    const client = createQueryClient();
    let releaseSlowFetch: (() => void) | undefined;
    const slowFetchStarted = new Promise<void>((resolve) => {
      void client.fetchQuery({
        queryKey: ticketKeys.list('slow-proj'),
        queryFn: async () => {
          resolve();
          await new Promise<void>((done) => {
            releaseSlowFetch = done;
          });
          return { items: [], attentionCount: 0 };
        },
      });
    });
    await slowFetchStarted;
    try {
      let invalidateCalls = 0;
      let releaseFirstInvalidate: (() => void) | undefined;
      const originalInvalidate = client.invalidateQueries.bind(client);
      client.invalidateQueries = ((filters, options) => {
        invalidateCalls += 1;
        if (invalidateCalls === 1) {
          return new Promise<void>((resolve) => {
            releaseFirstInvalidate = () => {
              void originalInvalidate(filters, options).finally(resolve);
            };
          });
        }
        return originalInvalidate(filters, options);
      }) as typeof client.invalidateQueries;

      function Harness() {
        useRunEvents(client, 1, 'session-1');
        return null;
      }

      const container = document.createElement('div');
      document.body.appendChild(container);
      const root = createRoot(container);
      mountedRoots.push(root);

      await act(async () => {
        root.render(createElement(QueryClientProvider, { client }, createElement(Harness)));
      });

      const source = getLatestSource();
      // First ticket.updated arrives while slowFetch is still in-flight (client.isFetching > 0)
      source.emitMessage(
        { id: 2, type: 'ticket.updated', at: new Date().toISOString(), payload: {} },
        '2',
      );
      await waitMs(250);
      // ticketKeys.all + keys.bootstrap -> 2 invalidate calls (first is held in-flight)
      const callsAfterFirstFlush = invalidateCalls;
      assert.ok(callsAfterFirstFlush >= 1);

      // Release first invalidate while slowFetch is STILL running; no new SSE arrived -> must NOT busy-loop!
      releaseFirstInvalidate?.();
      await flushMicrotasks();
      await waitMs(450);
      assert.equal(
        invalidateCalls,
        callsAfterFirstFlush,
        'must not busy-wait every 180ms when query is still fetching and no new SSE arrived',
      );

      // Now test dirtyAfterInflight: hold next invalidation in-flight and send 3 SSE events during it
      let releaseHeldInvalidate: (() => void) | undefined;
      let ticketInvalidateCount = 0;
      client.invalidateQueries = ((filters, options) => {
        const key = filters?.queryKey;
        if (Array.isArray(key) && key[0] === 'tickets') {
          ticketInvalidateCount += 1;
          if (ticketInvalidateCount === 1) {
            return new Promise<void>((resolve) => {
              releaseHeldInvalidate = () => {
                void originalInvalidate(filters, options).finally(resolve);
              };
            });
          }
        }
        return originalInvalidate(filters, options);
      }) as typeof client.invalidateQueries;

      source.emitMessage(
        { id: 3, type: 'ticket.updated', at: new Date().toISOString(), payload: {} },
        '3',
      );
      await waitMs(230);
      assert.equal(ticketInvalidateCount, 1);

      // 3 more SSE events arrive while ticketKeys invalidation is in-flight
      source.emitMessage(
        { id: 4, type: 'ticket.updated', at: new Date().toISOString(), payload: {} },
        '4',
      );
      source.emitMessage(
        { id: 5, type: 'ticket.updated', at: new Date().toISOString(), payload: {} },
        '5',
      );
      source.emitMessage(
        { id: 6, type: 'ticket.updated', at: new Date().toISOString(), payload: {} },
        '6',
      );
      assert.equal(ticketInvalidateCount, 1, 'should not overlap while inflight');

      releaseHeldInvalidate?.();
      await waitMs(260);
      assert.equal(
        ticketInvalidateCount,
        2,
        'should issue exactly 1 follow-up invalidation after inflight settles',
      );

      await waitMs(260);
      assert.equal(ticketInvalidateCount, 2, 'should stop cleanly after the single follow-up');
    } finally {
      releaseSlowFetch?.();
      await flushMicrotasks();
    }
  });

  test('suppresses notifyRunFinished, notifyScheduledTaskResult, and TTS for offline replayed events after reconnect while allowing subsequent live events', async () => {
    const client = createQueryClient();
    const runFinishedWindowEvents: Array<unknown> = [];
    const ttsEvents: LiveRunFinishedEvent[] = [];

    const onRunFinished = (ev: Event) => {
      runFinishedWindowEvents.push((ev as CustomEvent).detail);
    };
    window.addEventListener('atelier:run-finished', onRunFinished);
    const unsubTts = subscribeLiveRunFinished((ev) => ttsEvents.push(ev));

    try {
      function Harness() {
        useRunEvents(client, 10, 'session-1');
        return null;
      }

      const container = document.createElement('div');
      document.body.appendChild(container);
      const root = createRoot(container);
      mountedRoots.push(root);

      await act(async () => {
        root.render(createElement(QueryClientProvider, { client }, createElement(Harness)));
      });

      const source = getLatestSource();
      // Initial connection opens
      source.emitOpen();

      // Live run.finished on initial connection -> should notify + TTS
      source.emitMessage(
        {
          id: 11,
          type: 'run.finished',
          sessionId: 'session-1',
          runId: 'run-11',
          at: new Date().toISOString(),
          payload: { status: 'completed' },
        },
        '11',
      );
      assert.equal(runFinishedWindowEvents.length, 1);
      assert.equal(ttsEvents.length, 1);

      // Disconnect and reconnect
      source.emitError();
      const reconnectTimeMs = Date.now();
      source.emitOpen();

      // Offline replayed events (created before reconnect) arrive after onopen
      const offlineAt = new Date(reconnectTimeMs - 30_000).toISOString();
      source.emitMessage(
        {
          id: 12,
          type: 'run.finished',
          sessionId: 'session-1',
          runId: 'run-12',
          at: offlineAt,
          payload: { status: 'completed' },
        },
        '12',
      );
      source.emitMessage(
        {
          id: 13,
          type: 'schedule.run.updated',
          sessionId: 'session-1',
          at: offlineAt,
          payload: {
            status: 'completed',
            notify: true,
            taskTitle: 'Offline Nightly Job',
          },
        },
        '13',
      );

      assert.equal(
        runFinishedWindowEvents.length,
        1,
        'replayed run.finished and schedule.run.updated must not fire notifyRunFinished/notifyScheduledTaskResult',
      );
      assert.equal(
        FakeNotification.created.length,
        0,
        'replayed schedule.run.updated must not pop up system notifications',
      );
      assert.equal(ttsEvents.length, 1, 'replayed run.finished must not trigger TTS playback');

      // Genuine live events AFTER reconnect -> should notify + TTS again
      const liveAfterReconnectAt = new Date(reconnectTimeMs + 5_000).toISOString();
      source.emitMessage(
        {
          id: 14,
          type: 'run.finished',
          sessionId: 'session-1',
          runId: 'run-14',
          at: liveAfterReconnectAt,
          payload: { status: 'completed' },
        },
        '14',
      );
      source.emitMessage(
        {
          id: 15,
          type: 'schedule.run.updated',
          sessionId: 'session-1',
          at: liveAfterReconnectAt,
          payload: {
            status: 'completed',
            notify: true,
            taskTitle: 'Live Nightly Job',
          },
        },
        '15',
      );

      assert.equal(runFinishedWindowEvents.length, 3);
      assert.equal(ttsEvents.length, 2);
      assert.equal(FakeNotification.created.length, 1);
      assert.ok(FakeNotification.created[0]?.title.includes('Live Nightly Job'));
    } finally {
      window.removeEventListener('atelier:run-finished', onRunFinished);
      unsubTts();
    }
  });

  test('does not silently drop events with empty lastEventId when latest === 0, while still deduplicating numeric IDs', async () => {
    const client = createQueryClient();
    let ticketFetches = 0;

    function Harness() {
      useRunEvents(client, 0, 'session-1');
      useQuery({
        queryKey: ticketKeys.list('proj-empty-id'),
        queryFn: async () => {
          ticketFetches += 1;
          return { items: [], attentionCount: 0 };
        },
      });
      return null;
    }

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    mountedRoots.push(root);

    await act(async () => {
      root.render(createElement(QueryClientProvider, { client }, createElement(Harness)));
    });
    await flushMicrotasks();
    assert.equal(ticketFetches, 1);

    const source = getLatestSource();
    // Empty lastEventId with id=0 when latest===0 must NOT be silently dropped
    await act(async () => {
      source.emitMessage(
        { id: 0, type: 'ticket.updated', at: new Date().toISOString(), payload: {} },
        '',
      );
      await waitMs(250);
    });
    await flushMicrotasks();
    assert.equal(
      ticketFetches,
      2,
      'event with empty lastEventId when latest === 0 must not be silently dropped',
    );

    // Numeric ID 5 advances latest to 5
    await act(async () => {
      source.emitMessage(
        { id: 5, type: 'ticket.updated', at: new Date().toISOString(), payload: {} },
        '5',
      );
      await waitMs(250);
    });
    await flushMicrotasks();
    assert.equal(ticketFetches, 3);

    // Duplicate numeric ID 5 must still be deduplicated
    await act(async () => {
      source.emitMessage(
        { id: 5, type: 'ticket.updated', at: new Date().toISOString(), payload: {} },
        '5',
      );
      await waitMs(250);
    });
    await flushMicrotasks();
    assert.equal(ticketFetches, 3, 'duplicate numeric lastEventId must remain deduplicated');
  });

  test('tolerates lagging server clock on reconnect and accepts live events after offset-calibrated watermark', async () => {
    const client = createQueryClient();
    const runFinishedWindowEvents: unknown[] = [];
    const onRunFinished = (event: Event) => {
      runFinishedWindowEvents.push((event as CustomEvent).detail);
    };
    window.addEventListener('atelier:run-finished', onRunFinished);

    try {
      function Harness() {
        useRunEvents(client, 10, 'session-1');
        return null;
      }

      const container = document.createElement('div');
      document.body.appendChild(container);
      const root = createRoot(container);
      mountedRoots.push(root);

      await act(async () => {
        root.render(createElement(QueryClientProvider, { client }, createElement(Harness)));
      });
      await flushMicrotasks();

      const source = getLatestSource();
      source.emitOpen();

      // Server clock lags client clock by 30 seconds
      const serverLagMs = 30_000;
      const beforeDisconnectServerNow = Date.now() - serverLagMs;
      source.emitMessage(
        {
          id: 11,
          type: 'run.finished',
          sessionId: 'session-1',
          runId: 'run-11',
          at: new Date(beforeDisconnectServerNow).toISOString(),
          payload: { status: 'completed' },
        },
        '11',
      );
      assert.equal(runFinishedWindowEvents.length, 1);

      // Reconnect while server clock is still 30s behind client wall clock
      source.emitError();
      const reconnectServerNow = Date.now() - serverLagMs;
      source.emitOpen();

      // Replayed offline event from 5s before reconnect (server clock) -> suppressed
      source.emitMessage(
        {
          id: 12,
          type: 'run.finished',
          sessionId: 'session-1',
          runId: 'run-12',
          at: new Date(reconnectServerNow - 5_000).toISOString(),
          payload: { status: 'completed' },
        },
        '12',
      );
      assert.equal(runFinishedWindowEvents.length, 1, 'replayed offline event must be suppressed');

      // Genuine live event 1s AFTER reconnect on server clock (still 29s behind client Date.now()!) -> must notify
      source.emitMessage(
        {
          id: 13,
          type: 'run.finished',
          sessionId: 'session-1',
          runId: 'run-13',
          at: new Date(reconnectServerNow + 1_000).toISOString(),
          payload: { status: 'completed' },
        },
        '13',
      );
      assert.equal(
        runFinishedWindowEvents.length,
        2,
        'live event after reconnect must not be permanently suppressed when server clock lags client clock',
      );
    } finally {
      window.removeEventListener('atelier:run-finished', onRunFinished);
    }
  });

  test('cursor-reset with empty lastEventId falls back to payload cursor instead of resetting to 0', async () => {
    const client = createQueryClient();
    let ticketFetches = 0;

    function Harness() {
      useRunEvents(client, 10, 'session-1');
      useQuery({
        queryKey: ticketKeys.list('proj-cursor-reset'),
        queryFn: async () => {
          ticketFetches += 1;
          return { items: [], attentionCount: 0 };
        },
        meta: { refreshOnSseReconnect: false },
      });
      return null;
    }

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    mountedRoots.push(root);

    await act(async () => {
      root.render(createElement(QueryClientProvider, { client }, createElement(Harness)));
    });
    await flushMicrotasks();
    assert.equal(ticketFetches, 1);

    const source = getLatestSource();
    source.emitNamed('cursor-reset', { cursor: 42 }, '');

    // Event with id=20 (<= 42) must be deduplicated because cursor-reset advanced latest to 42
    await act(async () => {
      source.emitMessage(
        { id: 20, type: 'ticket.updated', at: new Date().toISOString(), payload: {} },
        '20',
      );
      await waitMs(250);
    });
    await flushMicrotasks();
    assert.equal(
      ticketFetches,
      1,
      'event with id <= cursor-reset payload cursor must be ignored even when lastEventId was empty',
    );

    // Event with id=43 (> 42) must be processed
    await act(async () => {
      source.emitMessage(
        { id: 43, type: 'ticket.updated', at: new Date().toISOString(), payload: {} },
        '43',
      );
      await waitMs(250);
    });
    await flushMicrotasks();
    assert.equal(ticketFetches, 2);
  });

  test('event with invalid timestamp after reconnect does not clear reconnect watermark prematurely', async () => {
    const client = createQueryClient();
    const runFinishedEvents: Event[] = [];
    const onRunFinished = (ev: Event) => {
      runFinishedEvents.push(ev);
    };
    window.addEventListener('atelier:run-finished', onRunFinished);

    function Harness() {
      useRunEvents(client, 10, 'session-1');
      return null;
    }

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    mountedRoots.push(root);

    try {
      await act(async () => {
        root.render(createElement(QueryClientProvider, { client }, createElement(Harness)));
      });
      await flushMicrotasks();

      const source = getLatestSource();
      // Establish initial open, then trigger reconnect (sets reconnectWatermarkMs)
      source.emitOpen();
      source.emitError();
      source.emitOpen();

      // Arrive an event with an unparseable timestamp; must NOT clear reconnectWatermarkMs
      await act(async () => {
        source.emitMessage(
          { id: 11, type: 'ticket.updated', at: 'invalid-timestamp', payload: {} },
          '11',
        );
      });
      await flushMicrotasks();

      // A subsequent replayed offline run.completed event from 60s ago must STILL be suppressed
      const oldAt = new Date(Date.now() - 60_000).toISOString();
      await act(async () => {
        source.emitMessage(
          {
            id: 12,
            type: 'run.finished',
            sessionId: 'session-other',
            runId: 'run-old',
            at: oldAt,
            payload: { status: 'completed' },
          },
          '12',
        );
      });
      await flushMicrotasks();

      assert.equal(
        runFinishedEvents.length,
        0,
        'offline replayed run.finished must remain suppressed after an untimestamped event',
      );
    } finally {
      window.removeEventListener('atelier:run-finished', onRunFinished);
    }
  });
});
