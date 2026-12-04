/**
 * @file 呈现会话输入区的发送、附件与运行状态。
 * @implementation 从输入和 Run 状态派生即时提示；执行中仅为辅助技术保留文字。
 * @updated 2026-11-30T03:36:00+08:00
 */
import type { Run } from '@shared/types';
import { useUiTranslation } from '@/i18n';

export function ComposerRunStatus({
  dragging,
  dropAllowed,
  submitting,
  busy,
  stopping,
  status,
}: {
  dragging: boolean;
  dropAllowed: boolean;
  submitting: boolean;
  busy: boolean;
  stopping: boolean;
  status?: Run['status'];
}) {
  const { t } = useUiTranslation('chat');
  const text = dragging ? (
    t(dropAllowed ? 'composer.dropToAdd' : 'composer.cannotAdd')
  ) : submitting ? (
    t('composer.sending')
  ) : busy ? (
    t('composer.processingAttachments')
  ) : stopping ? (
    t('composer.stoppingStatus')
  ) : status === 'queued' ? (
    t('composer.queued')
  ) : status === 'awaiting_permission' ? (
    t('composer.awaitingPermission')
  ) : status === 'running' ? (
    <span className="sr-only">{t('composer.running')}</span>
  ) : null;
  return (
    <span
      className="composer-run-status"
      data-status={stopping ? 'stopping' : status}
      role="status"
    >
      {text}
    </span>
  );
}
