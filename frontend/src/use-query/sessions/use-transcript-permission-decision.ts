/**
 * @file 提交作用域内已复核的审批决定。
 * @implementation 沿用摘要的权威版本并在暂停使用时取消客户端请求。
 * @updated 2027-01-01T14:00:00+08:00
 */
import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '@/api/client';
import { z } from 'zod';
import { transcriptPermissionDecisionSchema } from '@shared/sessions/performance/reads';
import type { TranscriptPermissionBinding } from './transcript-receipt-binding';
import { receiptEpoch, subscribeReceiptEpoch } from './transcript-receipt-cache';
import { transcriptPath } from './transcript-receipt-http';
import { receiptRead } from './transcript-receipt-queries';
import { wakeTranscript } from './transcript-query';

export async function decideTranscriptPermission(
  { scope, entry }: TranscriptPermissionBinding,
  decision: 'allow' | 'deny',
  signal: AbortSignal,
) {
  const body = transcriptPermissionDecisionSchema.parse({
    decision,
    version: entry.decisionVersion,
  });
  await api(
    transcriptPath(
      scope,
      `tool-calls/${encodeURIComponent(entry.toolCallId)}/permissions/${encodeURIComponent(entry.permissionId)}/decision`,
    ),
    { method: 'POST', body, signal, schema: z.undefined() },
  );
  signal.throwIfAborted();
}

export function useTranscriptPermissionDecision(binding: TranscriptPermissionBinding) {
  const client = useQueryClient();
  const { scope, entry, epoch } = binding;
  const request = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState<'allow' | 'deny' | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [decisionError, setDecisionError] = useState<unknown>();
  useEffect(() => {
    const unsubscribe = subscribeReceiptEpoch(() => {
      if (receiptEpoch(scope, entry.toolCallId) !== epoch) request.current?.abort();
    });
    return () => {
      unsubscribe();
      request.current?.abort();
    };
  }, [scope, entry.toolCallId, epoch]);

  async function decide(value: 'allow' | 'deny', canDecide: boolean, checkExpired: () => boolean) {
    if (
      !canDecide ||
      request.current ||
      receiptEpoch(scope, entry.toolCallId) !== epoch ||
      checkExpired()
    )
      return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(value);
    try {
      await receiptRead(client, binding, controller.signal, () =>
        decideTranscriptPermission(binding, value, controller.signal),
      );
      setSubmitted(true);
      wakeTranscript(client, scope.sessionId);
    } catch (error) {
      if (!controller.signal.aborted) setDecisionError(error);
    } finally {
      if (request.current === controller) request.current = null;
      if (!controller.signal.aborted) setBusy(null);
    }
  }

  return { busy, submitted, decisionError, clearError: () => setDecisionError(undefined), decide };
}
