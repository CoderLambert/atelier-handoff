/**
 * @file 展示诊断接受回执并按原路径复查。
 * @implementation 只向原运行提供服务端允许的插话，不重投未知回执。按用户消息定位，并区分缓存、未核实和新鲜语言服务结果。
 * @updated 2027-01-01T03:23:00+08:00
 */
import { useRef } from 'react';
import type { SendSessionMessageResult } from '@shared/types';
import { Button } from '@components/ui/button';
import { DialogFooter } from '@components/ui/dialog';
import { useUiTranslation } from '@/i18n';
import { useSessionSnapshot } from '@/use-query/sessions/use-session-snapshot';
import { useInsertQueuedMessage } from '@/use-query/sessions/use-insert-queued-message';
import { useDiagnosticFile } from '@/use-query/diagnostic-handoff/use-diagnostic-file';
import type { DiagnosticPreview } from './store';

export function Receipt({
  preview,
  sessionId,
  originalRun,
  receipt,
  editorOnly,
  open,
  close,
}: {
  preview: DiagnosticPreview;
  sessionId: string;
  originalRun?: string;
  receipt: SendSessionMessageResult;
  editorOnly: boolean;
  open: (session: string, message?: string) => void;
  close: () => void;
}) {
  const { t } = useUiTranslation('diagnosticHandoff');
  const snapshot = useSessionSnapshot(sessionId);
  const insert = useInsertQueuedMessage(sessionId);
  const attempted = useRef(false);
  const result = useDiagnosticFile(
    preview.eventId,
    preview.projectId,
    preview.filePath,
    preview.hash,
    true,
  );
  const item = receipt.queuedMessage;
  const queued = item && snapshot.data?.messageQueue?.items.find((x) => x.id === item.id);
  const message = snapshot.data?.messages.find(
    (m) => m.role === 'user' && (item ? m.id === item.id : m.runId === receipt.run?.id),
  );
  const eligible =
    originalRun &&
    snapshot.data?.runs.some(
      (r) => r.id === originalRun && (r.status === 'running' || r.status === 'awaiting_permission'),
    );
  function status() {
    if (receipt.run) return receipt.run.status === 'failed' ? t('runFailed') : t('accepted');
    if (message) return t('inserted');
    if (insert.isPending) return t('inserting');
    if (!insert.isIdle || queued?.delivery === 'unknown') return t('uncertain');
    return t('queued');
  }
  const proof = result.data;
  function evidence() {
    if (result.isFetching) return t('reviewing');
    if (result.isError) return t('noProof');
    if (!proof) return null;
    if (proof.freshness === 'fresh' && proof.total !== undefined)
      return t('fresh', { total: proof.total });
    if (proof.freshness === 'cached' || proof.freshness === 'stale') return t('outdated');
    return t('noProof');
  }
  return (
    <>
      <div className="flex flex-col gap-2 text-sm" role="status">
        <p className="font-medium">{status()}</p>
        {editorOnly && <p>{t('editorOnly')}</p>}
        {evidence()}
      </div>
      <DialogFooter>
        <Button variant="ghost" onClick={close}>
          {t('close')}
        </Button>
        <Button
          variant="outline"
          disabled={result.isFetching}
          onClick={() => void result.refetch()}
        >
          {t('recheck')}
        </Button>
        {item?.insertion === 'live' &&
          eligible &&
          originalRun &&
          !message &&
          !queued?.delivery &&
          insert.isIdle && (
            <Button
              variant="outline"
              onClick={() => {
                if (attempted.current) return;
                attempted.current = true;
                insert.mutate({ runId: originalRun, itemId: item.id, mode: 'live' });
              }}
            >
              {t('live')}
            </Button>
          )}
        <Button onClick={() => open(sessionId, message?.id)}>{t('open')}</Button>
      </DialogFooter>
    </>
  );
}
