/**
 * @file 编排回执索引、分页、媒体和审批的查询生命周期。
 * @implementation 根据作用域与局部修订取消读写，限制缓存并处理权限撤销。
 * @updated 2027-01-01T14:00:00+08:00
 */
import { useEffect, useSyncExternalStore } from 'react';
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { ApiError } from '@/api/client';
import {
  isTranscriptContentContinuation,
  type TranscriptContentPage,
} from '@shared/sessions/performance/reads';
import type { TranscriptText } from '@shared/sessions/performance/projection';
import {
  clearTranscriptReceipts,
  pruneTranscriptReceiptCache,
  receiptEpoch,
  receiptQueryKey,
  subscribeReceiptEpoch,
} from './transcript-receipt-cache';
import type {
  TranscriptContentReference,
  TranscriptPermissionBinding,
  TranscriptToolBinding,
} from './transcript-receipt-binding';
import { transcriptReceiptChanged } from './transcript-receipt-http';
import { fetchTranscriptContentPage } from './use-transcript-content-page';
import { fetchTranscriptReceipt } from './use-transcript-receipt-detail';
import { fetchTranscriptReceiptMedia } from './use-transcript-receipt-media';
import { wakeTranscript } from './transcript-query';
import { purgeTranscript } from './transcript-purge';

type Binding = TranscriptToolBinding | TranscriptPermissionBinding;

function useReceiptCurrent(binding: Binding) {
  const { scope, entry, epoch } = binding;
  return useSyncExternalStore(
    subscribeReceiptEpoch,
    () => receiptEpoch(scope, entry.toolCallId) === epoch,
  );
}

export function isTranscriptTargetUnavailable(error: unknown) {
  return error instanceof ApiError && error.code === 'SESSION_TRANSCRIPT_TARGET_UNAVAILABLE';
}

export function canRetryTranscriptReceipt(error: unknown) {
  return !(
    error instanceof ApiError &&
    (error.status === 404 || error.status === 410 || error.status === 409)
  );
}

function handleReceiptError(
  client: QueryClient,
  binding: Binding,
  error: unknown,
  signal: AbortSignal,
) {
  const { scope, entry, epoch } = binding;
  if (
    signal.aborted ||
    receiptEpoch(scope, entry.toolCallId) !== epoch ||
    !(error instanceof ApiError)
  )
    return;
  if (
    error.code === 'SESSION_TRANSCRIPT_UNAVAILABLE' ||
    error.code === 'SESSION_TRANSCRIPT_CURSOR_EXPIRED'
  ) {
    purgeTranscript(client, scope.sessionId, 'recheck');
  } else if (isTranscriptTargetUnavailable(error)) {
    clearTranscriptReceipts(client, scope, { toolCallId: entry.toolCallId });
  } else if (error.code === 'SESSION_TRANSCRIPT_CONTENT_CHANGED') {
    wakeTranscript(client, scope.sessionId);
  }
}

export function receiptRead<T>(
  client: QueryClient,
  binding: Binding,
  signal: AbortSignal,
  read: () => Promise<T>,
): Promise<T> {
  return read().catch((error: unknown) => {
    handleReceiptError(client, binding, error, signal);
    throw error;
  });
}

export function useTranscriptReceipt(binding: Binding) {
  const client = useQueryClient();
  const { scope, entry, epoch } = binding;
  const current = useReceiptCurrent(binding);
  const query = useQuery({
    queryKey: [
      ...receiptQueryKey(scope, entry.toolCallId, epoch),
      'detail',
      entry.revision,
      entry.kind === 'permission' ? entry.permissionId : null,
    ],
    enabled: current,
    retry: false,
    staleTime: Infinity,
    gcTime: 30_000,
    queryFn: ({ signal }) =>
      receiptRead(client, binding, signal, () => fetchTranscriptReceipt(binding, signal)),
  });
  useEffect(() => () => queueMicrotask(() => pruneTranscriptReceiptCache(client)), [client]);
  return { query, current };
}

export function useTranscriptReceiptPage(
  binding: Binding,
  reference: TranscriptContentReference | undefined,
  offset: number,
  previous?: TranscriptContentPage,
) {
  const client = useQueryClient();
  const { scope, entry, epoch } = binding;
  const current = useReceiptCurrent(binding);
  const query = useQuery({
    queryKey: [
      ...receiptQueryKey(scope, entry.toolCallId, epoch),
      'page',
      reference?.contentId,
      reference?.revision,
      offset,
    ],
    enabled: current && Boolean(reference),
    retry: false,
    gcTime: 0,
    staleTime: Infinity,
    queryFn: ({ signal }) =>
      receiptRead(client, binding, signal, async () => {
        if (!reference) throw transcriptReceiptChanged();
        const page = await fetchTranscriptContentPage(scope, reference, offset, signal);
        if (previous && !isTranscriptContentContinuation(previous, page))
          throw transcriptReceiptChanged();
        return page;
      }),
  });
  return { query, current };
}

export function useTranscriptReceiptMedia(
  binding: TranscriptToolBinding,
  view: 'image' | 'bash-log',
) {
  const client = useQueryClient();
  const { scope, entry, epoch } = binding;
  const current = useReceiptCurrent(binding);
  const query = useQuery({
    queryKey: [...receiptQueryKey(scope, entry.toolCallId, epoch), 'media', entry.revision, view],
    enabled: current,
    retry: false,
    gcTime: 0,
    staleTime: Infinity,
    queryFn: ({ signal }) =>
      receiptRead(client, binding, signal, () =>
        fetchTranscriptReceiptMedia(binding, view, signal),
      ),
  });
  return { query, current };
}

const maxReceiptRenderLength = 256 * 1024;

async function readTranscriptReceiptText(
  scope: Binding['scope'],
  text: TranscriptText,
  signal: AbortSignal,
): Promise<string | undefined> {
  if (text.format === 'inline') return text.text;
  if (text.utf16Length > maxReceiptRenderLength) return undefined;
  const parts = [];
  let current = await fetchTranscriptContentPage(scope, text, 0, signal);
  parts.push(current.text);
  while (current.nextOffset !== null) {
    const next = await fetchTranscriptContentPage(scope, text, current.nextOffset, signal);
    if (!isTranscriptContentContinuation(current, next)) throw transcriptReceiptChanged();
    parts.push(next.text);
    current = next;
  }
  return parts.join('');
}

export function useTranscriptRenderedOutput(binding: TranscriptToolBinding) {
  const client = useQueryClient();
  const { scope, entry, epoch } = binding;
  const current = useReceiptCurrent(binding);
  const query = useQuery({
    queryKey: [
      ...receiptQueryKey(scope, entry.toolCallId, epoch),
      'rendered-output',
      entry.revision,
    ],
    enabled: current,
    retry: false,
    gcTime: 0,
    staleTime: Infinity,
    queryFn: ({ signal }) =>
      receiptRead(client, binding, signal, async () => {
        const detail = await fetchTranscriptReceipt(binding, signal);
        const output = detail.sections.find((section) => section.kind === 'output')?.content;
        const input = detail.sections.find((section) => section.kind === 'input')?.content;
        return {
          output: output ? await readTranscriptReceiptText(scope, output, signal) : undefined,
          input: input?.format === 'inline' ? input.text : input?.preview,
        };
      }),
  });
  return { query, current };
}
