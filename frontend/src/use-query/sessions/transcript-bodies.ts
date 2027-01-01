/**
 * @file 按会话窗口装配可分页正文与思考引用。
 * @implementation 限制后台预读、请求并发和保留文本，保留失败前的进度并支持继续到任意长度。
 * @updated 2027-01-01T14:00:00+08:00
 */
import { useCallback, useMemo, useState } from 'react';
import {
  queryOptions,
  useQueries,
  useQueryClient,
  type QueryClient,
  type UseQueryResult,
} from '@tanstack/react-query';
import { ApiError } from '@/api/client';
import { transcriptLimits } from '@shared/sessions/performance/bounds';
import type { TranscriptScope } from '@shared/sessions/performance/identity';
import {
  isTranscriptContentContinuation,
  type TranscriptContentPage,
} from '@shared/sessions/performance/reads';
import { transcriptBodyKeyPrefix, wakeTranscript } from './transcript-query';
import type { TranscriptContentReference } from './transcript-receipt-binding';
import { transcriptReceiptChanged } from './transcript-receipt-http';
import { fetchTranscriptContentPage } from './use-transcript-content-page';
import type { TranscriptWindow } from './transcript-window';

const autoBodies = 4;
const maxParallel = 3;
const maxInactive = 8;
const maxPagesPerBatch = 4;
const chunkLength = 256 * 1024;
const gcTime = 30_000;
const requestTimeout = 8_000;

type BodyState = {
  status: 'preview' | 'partial' | 'complete' | 'limit' | 'error';
  text: string;
  start: number;
  loadedLength: number;
  utf16Length: number;
  error?: Error;
};

type BodyBatch = {
  body: BodyState;
  previous?: TranscriptContentPage;
};

type Gate = {
  running: number;
  waiting: Set<() => void>;
};

const gates = new WeakMap<QueryClient, Gate>();

async function withBodySlot<T>(client: QueryClient, signal: AbortSignal, read: () => Promise<T>) {
  const gate = gates.get(client) ?? { running: 0, waiting: new Set<() => void>() };
  gates.set(client, gate);
  while (gate.running >= maxParallel) {
    signal.throwIfAborted();
    await new Promise<void>((resolve, reject) => {
      const ready = () => {
        gate.waiting.delete(ready);
        signal.removeEventListener('abort', cancel);
        resolve();
      };
      const cancel = () => {
        gate.waiting.delete(ready);
        reject(signal.reason);
      };
      gate.waiting.add(ready);
      signal.addEventListener('abort', cancel, { once: true });
    });
  }
  try {
    signal.throwIfAborted();
    gate.running++;
    try {
      return await read();
    } finally {
      gate.running--;
    }
  } finally {
    if (gate.running < maxParallel) gate.waiting.values().next().value?.();
  }
}

const cacheListeners = new WeakSet<QueryClient>();

function trackBodyCache(client: QueryClient) {
  if (cacheListeners.has(client)) return;
  cacheListeners.add(client);
  client.getQueryCache().subscribe((event) => {
    if (
      event.type !== 'observerRemoved' ||
      event.query.queryKey[0] !== transcriptBodyKeyPrefix ||
      event.query.getObserversCount()
    )
      return;
    const inactive = client
      .getQueryCache()
      .findAll({ queryKey: [transcriptBodyKeyPrefix], type: 'inactive' })
      .filter((query) => query.getObserversCount() === 0)
      .sort((left, right) => right.state.dataUpdatedAt - left.state.dataUpdatedAt);
    for (const query of inactive.slice(maxInactive)) {
      client.removeQueries({ queryKey: query.queryKey, exact: true });
    }
  });
}

function bodyKey(scope: TranscriptScope, ref: TranscriptContentReference) {
  return [
    transcriptBodyKeyPrefix,
    scope.sessionId,
    scope.projectId,
    scope.instanceId,
    scope.generation,
    ref.contentId,
    ref.revision,
    ref.utf16Length,
  ] as const;
}

function preview(ref: TranscriptContentReference): BodyState {
  return {
    status: 'preview',
    text: ref.preview,
    start: 0,
    loadedLength: 0,
    utf16Length: ref.utf16Length,
  };
}

function canReuseError(error: Error | undefined) {
  return !(
    error instanceof ApiError &&
    (error.status === 404 || error.status === 409 || error.status === 410)
  );
}

export function transcriptBodyOptions(scope: TranscriptScope, ref: TranscriptContentReference) {
  const queryKey = bodyKey(scope, ref);
  return queryOptions({
    queryKey,
    retry: false,
    networkMode: 'always',
    staleTime: Infinity,
    gcTime,
    queryFn: async ({ client, signal }): Promise<BodyBatch> => {
      trackBodyCache(client);
      const cached = client.getQueryData<BodyBatch>(queryKey);
      const last = cached?.body;
      if (cached && (last?.status === 'complete' || !canReuseError(last?.error))) return cached;

      let previous = cached?.previous;
      let loadedLength = last?.loadedLength ?? 0;
      const start = last?.status === 'limit' ? loadedLength : (last?.start ?? 0);
      const chunks = last && last.loadedLength > start ? [last.text] : [];
      const body = (status: BodyState['status'], error?: Error): BodyBatch => ({
        previous,
        body: {
          status,
          text: chunks.length ? chunks.join('') : start === 0 ? ref.preview : '',
          start,
          loadedLength,
          utf16Length: ref.utf16Length,
          error,
        },
      });

      try {
        for (let count = 0; count < maxPagesPerBatch; count++) {
          const possibleNext = Math.min(
            transcriptLimits.contentBytes,
            ref.utf16Length - loadedLength,
          );
          if (loadedLength - start + possibleNext > chunkLength) return body('limit');
          const page = await withBodySlot(client, signal, () =>
            fetchTranscriptContentPage(
              scope,
              ref,
              loadedLength,
              AbortSignal.any([signal, AbortSignal.timeout(requestTimeout)]),
            ),
          );
          signal.throwIfAborted();
          if (previous && !isTranscriptContentContinuation(previous, page))
            throw transcriptReceiptChanged();
          previous = page;
          chunks.push(page.text);
          loadedLength += page.text.length;
          if (page.nextOffset === null) return body('complete');
        }
        return body(
          loadedLength -
            start +
            Math.min(transcriptLimits.contentBytes, ref.utf16Length - loadedLength) >
            chunkLength
            ? 'limit'
            : 'partial',
        );
      } catch (failure) {
        signal.throwIfAborted();
        const error = failure instanceof Error ? failure : new Error(String(failure));
        if (error instanceof ApiError) {
          if (
            error.code === 'SESSION_TRANSCRIPT_UNAVAILABLE' ||
            error.status === 401 ||
            error.status === 403
          ) {
            queueMicrotask(() => {
              if (!signal.aborted) wakeTranscript(client, scope.sessionId, true);
            });
            return { body: { ...preview(ref), status: 'error', error } };
          }
          if (
            error.code === 'SESSION_TRANSCRIPT_CURSOR_EXPIRED' ||
            error.code === 'SESSION_TRANSCRIPT_CONTENT_CHANGED'
          ) {
            wakeTranscript(client, scope.sessionId);
            return { body: { ...preview(ref), status: 'error', error } };
          }
          if (error.status === 404) return { body: { ...preview(ref), status: 'error', error } };
        }
        return body('error', error);
      }
    },
  });
}

function windowReferences(entries: TranscriptWindow['entries'] | undefined) {
  const references = new Map<string, TranscriptContentReference>();
  for (const entry of entries ?? []) {
    if (
      (entry.kind === 'message' || entry.kind === 'thinking') &&
      entry.text.format === 'reference'
    ) {
      references.set(entry.text.contentId, entry.text);
    }
  }
  return references;
}

export function useWindowText(window?: TranscriptWindow) {
  const client = useQueryClient();
  const scope = window?.scope;
  const entries = window?.entries;
  const references = useMemo(() => windowReferences(entries), [entries]);
  const [focus, setFocus] = useState<{ scope: TranscriptScope; id: string }>();
  const options = useMemo(() => {
    if (!scope) return [];
    const refs = Array.from(references.values()).slice(-autoBodies);
    const focused = focus?.scope === scope && references.get(focus.id);
    if (focused && !refs.includes(focused)) refs.push(focused);
    return refs.map((ref) => ({
      ...transcriptBodyOptions(scope, ref),
      refetchOnMount: focused === ref ? ('always' as const) : true,
    }));
  }, [scope, references, focus]);
  const combine = useCallback(
    (queries: UseQueryResult<BodyBatch>[]) => {
      const bodies = new Map<string, BodyState & { isFetching: boolean; canRetry: boolean }>();
      const texts: Array<[string, string]> = [];
      const observed = new Map(options.map(({ queryKey }, index) => [queryKey[5], queries[index]]));
      for (const ref of references.values()) {
        const query = observed.get(ref.contentId);
        const cached = scope && client.getQueryData<BodyBatch>(bodyKey(scope, ref));
        const state = query?.data?.body ?? cached?.body ?? preview(ref);
        bodies.set(ref.contentId, {
          ...state,
          isFetching: query?.isFetching ?? false,
          canRetry: canReuseError(state.error),
        });
        if (state.status === 'complete' && state.start === 0)
          texts.push([ref.contentId, state.text]);
      }
      return { bodies, texts };
    },
    [client, options, references, scope],
  );
  const result = useQueries({ queries: options, combine });
  // The adapter depends only on complete text, independent of progress.
  const texts = useMemo(() => new Map(result.texts), [result.texts]);

  const loadMore = useCallback(
    async (contentId: string) => {
      const ref = references.get(contentId);
      if (!scope || !ref) return;
      const request = transcriptBodyOptions(scope, ref);
      const query = client.getQueryCache().find({ queryKey: request.queryKey, exact: true });
      if (!query?.isActive()) {
        setFocus({ scope, id: contentId });
        return;
      }
      if (query.state.fetchStatus === 'idle') {
        await client.fetchQuery({ ...request, staleTime: 0 }).catch(() => undefined);
      }
    },
    [client, references, scope],
  );

  const restart = useCallback(
    async (contentId: string) => {
      const ref = references.get(contentId);
      if (!scope || !ref) return;
      const queryKey = bodyKey(scope, ref);
      if (!client.getQueryCache().find({ queryKey, exact: true })?.isActive())
        setFocus({ scope, id: contentId });
      await client.resetQueries({ queryKey, exact: true });
    },
    [client, references, scope],
  );

  return { bodies: result.bodies, texts, loadMore, retry: loadMore, restart };
}
