/**
 * @file 提供会话历史窗口、分页与有界增量缓存。
 * @implementation TanStack Query 串行提交同范围读结果，SSE 按可见性唤醒基于已应用水位的追赶。
 * @updated 2027-01-01T16:17:27+08:00
 */
import {
  queryOptions,
  useQuery,
  useQueryClient,
  type Query,
  type QueryClient,
} from '@tanstack/react-query';
import { useCallback, useEffect, useState } from 'react';
import { ApiError } from '@/api/client';
import { transcriptErrorCodeSchema } from '@shared/sessions/performance/errors';
import { isSameTranscriptScope, type TranscriptScope } from '@shared/sessions/performance/identity';
import {
  classifyTranscriptReplay,
  transcriptRecoveryAction,
} from '@shared/sessions/performance/recovery';
import {
  extendTranscriptWindow,
  replayTranscriptWindow,
  transcriptWindow,
  type TranscriptWindow,
} from './transcript-window';
import { readTranscriptChanges } from './use-transcript-changes';
import { readTranscriptPage } from './use-transcript-page';
import { sessionKeys } from './keys';
import { TranscriptWakeScheduler, type TranscriptVisibility } from './transcript-wake-scheduler';

const keyPrefix = 'session-transcript';
export const transcriptBodyKeyPrefix = 'transcript-body';
const gcTime = 60_000;
const maxInactive = 6;
const requestTimeout = 8_000;

export const transcriptQueryKey = (sessionId?: string, projectId: string | null = null) =>
  [keyPrefix, sessionId, projectId] as const;

export const transcriptMetadataKey = (sessionId?: string) =>
  [...sessionKeys.snapshot(sessionId), 'window'] as const;

type CacheState = {
  window?: TranscriptWindow;
  error?: Error;
  rebuilding?: boolean;
  stopped?: boolean;
  revoked?: boolean;
};

type Intent =
  | { type: 'older' | 'newer'; cursor: string }
  | { type: 'locate'; messageId: string }
  | { type: 'tail' | 'retry' };

type RequestState = {
  epoch: number;
  dirty: boolean;
  intent?: Intent;
  gapAfter?: number;
  visited: number;
};

const requestStates = new WeakMap<Query, RequestState>();
const trackedClients = new WeakSet<QueryClient>();
const wakeSchedulers = new WeakMap<QueryClient, TranscriptWakeScheduler>();
let visitClock = 0;

function requestState(query: Query): RequestState {
  let state = requestStates.get(query);
  if (!state) {
    state = { epoch: 0, dirty: false, visited: ++visitClock };
    requestStates.set(query, state);
  }
  return state;
}

function trimInactive(client: QueryClient) {
  const inactive = client
    .getQueryCache()
    .findAll({ queryKey: [keyPrefix], type: 'inactive' })
    .filter((query) => typeof query.queryKey[1] === 'string' && query.getObserversCount() === 0)
    .sort((left, right) => requestState(right).visited - requestState(left).visited);
  for (const query of inactive.slice(maxInactive))
    client.removeQueries({ queryKey: query.queryKey, exact: true });
}

function fetchDirty(client: QueryClient, query: Query, state: RequestState) {
  if (!query.isActive() || !state.dirty || query.state.fetchStatus !== 'idle') return;
  const [, sessionId, projectId] = query.queryKey;
  if (typeof sessionId !== 'string' || (projectId !== null && typeof projectId !== 'string'))
    return;
  const cached = client.getQueryData<CacheState>(query.queryKey);
  state.dirty = false;
  if (cached?.stopped || cached?.revoked) return;
  void client.fetchQuery(transcriptOptions(sessionId, projectId)).catch(() => undefined);
}

function wakeActiveTranscript(client: QueryClient, query: Query) {
  if (!query.isActive()) return;
  const state = requestState(query);
  state.dirty = true;
  fetchDirty(client, query, state);
}

function wakeScheduler(client: QueryClient) {
  let scheduler = wakeSchedulers.get(client);
  if (!scheduler) {
    scheduler = new TranscriptWakeScheduler((query) => wakeActiveTranscript(client, query));
    wakeSchedulers.set(client, scheduler);
  }
  return scheduler;
}

function trackClient(client: QueryClient) {
  if (trackedClients.has(client)) return;
  trackedClients.add(client);
  client.getQueryCache().subscribe((event) => {
    const { query } = event;
    if (query.queryKey[0] !== keyPrefix) return;
    const state = requestState(query);
    if (event.type === 'removed') wakeSchedulers.get(client)?.discard(query);
    if (event.type === 'observerAdded') state.visited = ++visitClock;
    if (event.type === 'observerRemoved' && query.getObserversCount() === 0) {
      wakeSchedulers.get(client)?.discard(query);
      state.epoch++;
      state.intent = undefined;
      state.gapAfter = undefined;
      state.dirty = false;
      trimInactive(client);
    }
    if (event.type === 'updated' && query.state.fetchStatus === 'idle' && state.dirty) {
      queueMicrotask(() => fetchDirty(client, query, state));
    }
  });
}

function clearTranscriptBodies(client: QueryClient, sessionId: string, projectId: string | null) {
  client.removeQueries({ queryKey: [transcriptBodyKeyPrefix, sessionId, projectId] });
}

function handleReadError(
  previous: CacheState | undefined,
  state: RequestState,
  error: unknown,
): CacheState {
  const failure = error instanceof Error ? error : new Error(String(error));
  const code = transcriptErrorCodeSchema.safeParse(
    error instanceof ApiError ? error.code : undefined,
  );
  if (!code.success) {
    if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
      state.dirty = false;
      return { revoked: true, error: failure };
    }
    return { ...previous, error: failure };
  }
  const action = transcriptRecoveryAction(code.data, previous?.rebuilding === true, {
    issued: state.epoch,
    active: state.epoch,
  });
  if (action === 'clear-scope') {
    state.dirty = false;
    return { revoked: true, error: failure };
  }
  if (action === 'rebuild') {
    state.epoch++;
    state.gapAfter = undefined;
    state.dirty = true;
    return { rebuilding: true, error: failure };
  }
  if (action === 'stop') {
    state.dirty = false;
    return { stopped: true, error: failure };
  }
  return { ...previous, error: failure };
}

function expired() {
  return new ApiError(
    'Session transcript position expired',
    410,
    'SESSION_TRANSCRIPT_CURSOR_EXPIRED',
  );
}

function validateSelection(scope: TranscriptScope, sessionId: string, projectId: string | null) {
  if (scope.sessionId !== sessionId || scope.projectId !== projectId) {
    throw new ApiError('Unexpected transcript scope', 404, 'SESSION_TRANSCRIPT_UNAVAILABLE');
  }
}

async function readTranscript(
  client: QueryClient,
  sessionId: string,
  projectId: string | null,
  signal: AbortSignal,
): Promise<CacheState> {
  trackClient(client);
  const key = transcriptQueryKey(sessionId, projectId);
  const query = client.getQueryCache().find({ queryKey: key, exact: true });
  if (!query) throw new Error('Missing transcript query');
  const state = requestState(query);
  const { intent, epoch } = state;
  state.intent = undefined;
  state.dirty = false;
  const cached = client.getQueryData<CacheState>(key);
  const retry = intent?.type === 'retry';
  const previous = retry && (cached?.stopped || cached?.revoked) ? undefined : cached;
  const window = previous?.window;
  const path = '/api/sessions/' + encodeURIComponent(sessionId) + '/transcript';
  const params = new URLSearchParams();
  if (projectId !== null) params.set('projectId', projectId);
  const requestSignal = AbortSignal.any([signal, AbortSignal.timeout(requestTimeout)]);

  function assertCurrent() {
    signal.throwIfAborted();
    if (state.epoch !== epoch) throw new DOMException('Superseded transcript read', 'AbortError');
  }

  if (previous?.revoked || previous?.stopped) return previous;
  try {
    if (window && (!intent || retry)) {
      params.set('instanceId', window.scope.instanceId);
      params.set('generation', window.scope.generation);
      params.set('after', String(window.watermark));
      const page = await readTranscriptChanges(path, params, requestSignal);
      assertCurrent();
      requestSignal.throwIfAborted();
      validateSelection(page.scope, sessionId, projectId);
      switch (
        classifyTranscriptReplay(window.scope, window.watermark, page, {
          issued: epoch,
          active: state.epoch,
        })
      ) {
        case 'discard':
        case 'duplicate':
          return previous;
        case 'catch-up':
          if (state.gapAfter === window.watermark) throw expired();
          state.gapAfter = window.watermark;
          state.dirty = true;
          return previous;
        case 'current':
        case 'apply': {
          state.gapAfter = undefined;
          const next = replayTranscriptWindow(window, page);
          if (!next) throw expired();
          state.dirty ||= page.hasMore;
          if (next === window && !previous.error && !previous.rebuilding) return previous;
          return { window: next };
        }
      }
    }

    if (intent?.type === 'older' || intent?.type === 'newer') {
      params.set(intent.type === 'older' ? 'before' : 'after', intent.cursor);
    }
    if (intent?.type === 'locate') params.set('messageId', intent.messageId);
    const page = await readTranscriptPage(path, params, requestSignal);
    assertCurrent();
    requestSignal.throwIfAborted();
    validateSelection(page.scope, sessionId, projectId);
    if (window) {
      const sameScope = isSameTranscriptScope(window.scope, page.scope);
      if (
        (!sameScope && intent?.type !== 'tail') ||
        (sameScope && page.watermark < window.watermark)
      ) {
        throw expired();
      }
      if (!sameScope) clearTranscriptBodies(client, sessionId, projectId);
    }
    if (
      intent?.type === 'locate' &&
      !page.entries.some(
        (entry) => entry.kind === 'message' && entry.messageId === intent.messageId,
      )
    ) {
      throw new ApiError('Missing transcript anchor', 404, 'SESSION_TRANSCRIPT_TARGET_UNAVAILABLE');
    }

    const next =
      window && (intent?.type === 'older' || intent?.type === 'newer')
        ? extendTranscriptWindow(window, page, intent.type)
        : transcriptWindow(page, window);
    if (!next) throw expired();
    state.dirty = true;
    return { window: next, rebuilding: previous?.rebuilding };
  } catch (error) {
    assertCurrent();
    const result = handleReadError(previous, state, error);
    if (result.revoked || result.rebuilding || result.stopped) {
      clearTranscriptBodies(client, sessionId, projectId);
    }
    return result;
  }
}

export function transcriptOptions(sessionId: string | undefined, projectId: string | null) {
  return queryOptions({
    queryKey: transcriptQueryKey(sessionId, projectId),
    queryFn: ({ client, signal }) => readTranscript(client, sessionId ?? '', projectId, signal),
    enabled: sessionId !== undefined,
    gcTime,
    retry: false,
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    networkMode: 'always',
    structuralSharing: false,
  });
}

async function navigateTranscript(
  client: QueryClient,
  sessionId: string | undefined,
  projectId: string | null,
  intent: Intent,
) {
  if (sessionId === undefined) return undefined;
  const options = transcriptOptions(sessionId, projectId);
  const query = client.getQueryCache().find({ queryKey: options.queryKey, exact: true });
  if (!query?.isActive()) return undefined;
  const state = requestState(query);
  const epoch = state.epoch;
  // The query itself serializes SSE, paging and navigation. Waiting uses the
  // activation epoch so an earlier A -> B -> A selection cannot enqueue work.
  while (query.state.fetchStatus !== 'idle' && query.promise) {
    await query.promise.catch(() => undefined);
    if (epoch !== state.epoch || !query.isActive()) return undefined;
  }
  const current = getCachedTranscript(client, sessionId, projectId);
  if (intent.type === 'older' && current?.segments[0]?.nextBefore !== intent.cursor)
    return undefined;
  if (intent.type === 'newer' && current?.segments.at(-1)?.nextAfter !== intent.cursor)
    return undefined;
  state.intent = intent;
  return client.fetchQuery(options).catch(() => undefined);
}

export function getCachedTranscript(
  client: QueryClient,
  sessionId: string,
  projectId: string | null,
) {
  return client.getQueryData<CacheState>(transcriptQueryKey(sessionId, projectId))?.window;
}

function matchingTranscriptKey(sessionId?: string) {
  return sessionId === undefined ? [keyPrefix] : [keyPrefix, sessionId];
}

export function scheduleTranscriptWake(client: QueryClient, sessionId?: string): void {
  const active = client
    .getQueryCache()
    .findAll({ queryKey: matchingTranscriptKey(sessionId), type: 'active' });
  for (const query of active) {
    const cached = client.getQueryData<CacheState>(query.queryKey);
    if (!cached?.stopped && !cached?.revoked) wakeScheduler(client).enqueue(query);
  }
}

export function setTranscriptVisibility(
  client: QueryClient,
  sessionId: string,
  projectId: string | null,
  observer: symbol,
  visibility?: TranscriptVisibility,
) {
  const query = client
    .getQueryCache()
    .find({ queryKey: transcriptQueryKey(sessionId, projectId), exact: true });
  if (query) wakeScheduler(client).setVisibility(query, observer, visibility);
}

export function wakeTranscript(client: QueryClient, sessionId?: string, revoked = false): void {
  const queryKey = matchingTranscriptKey(sessionId);
  if (revoked) {
    const bodyKey =
      sessionId === undefined ? [transcriptBodyKeyPrefix] : [transcriptBodyKeyPrefix, sessionId];
    client.removeQueries({ queryKey: bodyKey });
  }
  const scheduler = wakeSchedulers.get(client);
  for (const query of client.getQueryCache().findAll({ queryKey })) {
    scheduler?.discard(query);
    if (revoked) {
      const state = requestState(query);
      state.epoch++;
      state.dirty = false;
      state.gapAfter = undefined;
      state.intent = undefined;
      if (query.isActive()) void client.resetQueries({ queryKey: query.queryKey, exact: true });
      else client.removeQueries({ queryKey: query.queryKey, exact: true });
    } else if (scheduler?.visibility(query) !== 'hidden') {
      wakeActiveTranscript(client, query);
    }
  }
}

export function useTranscriptQuery(
  sessionId: string | undefined,
  projectId: string | null,
  visibility: Exclude<TranscriptVisibility, 'hidden'> = 'focused',
) {
  const client = useQueryClient();
  const query = useQuery(transcriptOptions(sessionId, projectId));
  const [observer] = useState(() => Symbol());
  useEffect(() => {
    if (sessionId === undefined) return;
    return () => setTranscriptVisibility(client, sessionId, projectId, observer);
  }, [client, sessionId, projectId, observer]);
  useEffect(() => {
    if (sessionId !== undefined)
      setTranscriptVisibility(client, sessionId, projectId, observer, visibility);
  }, [client, sessionId, projectId, observer, visibility]);
  const data = query.data?.window;
  const older = data?.segments[0]?.nextBefore;
  const newer = data?.segments.at(-1)?.nextAfter;
  const loadOlder = useCallback(async () => {
    if (older)
      await navigateTranscript(client, sessionId, projectId, { type: 'older', cursor: older });
  }, [client, sessionId, projectId, older]);
  const loadNewer = useCallback(async () => {
    if (newer)
      await navigateTranscript(client, sessionId, projectId, { type: 'newer', cursor: newer });
  }, [client, sessionId, projectId, newer]);
  const refetch = useCallback(async () => {
    await navigateTranscript(client, sessionId, projectId, { type: 'retry' });
  }, [client, sessionId, projectId]);
  const refreshTail = useCallback(async () => {
    await navigateTranscript(client, sessionId, projectId, { type: 'tail' });
  }, [client, sessionId, projectId]);
  const locate = useCallback(
    async (messageId: string) => {
      if (sessionId === undefined) return false;
      const hasMessage = (window?: TranscriptWindow) =>
        window?.entries.some(
          (entry) => entry.kind === 'message' && entry.messageId === messageId,
        ) ?? false;
      if (hasMessage(getCachedTranscript(client, sessionId, projectId))) return true;
      const result = await navigateTranscript(client, sessionId, projectId, {
        type: 'locate',
        messageId,
      });
      return !result?.error && hasMessage(result?.window);
    },
    [client, sessionId, projectId],
  );

  return {
    data,
    error: query.data?.error ?? query.error,
    isPending: query.isPending || (data === undefined && query.isFetching),
    isFetching: query.isFetching,
    isDegraded: query.data?.stopped === true,
    hasOlder: Boolean(older),
    hasNewer: Boolean(newer),
    refetch,
    refreshTail,
    loadOlder,
    loadNewer,
    locate,
  };
}
