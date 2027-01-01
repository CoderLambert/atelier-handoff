/**
 * @file 提供输入反馈与文件选择，连接对话额度和插件扩展槽位。
 * @implementation 展示运行、输入与错误反馈，按引擎传递可用的快捷键说明。
 * @updated 2027-01-01T09:44:43+08:00
 */
import type { ComponentProps, RefObject } from 'react';
import { SessionControlSlot } from '@components/session-controls/session-control-slot';
import type { Run } from '@shared/types';
import { LazyPluginSlotHost } from '@/app/plugins';
import { useUiTranslation } from '@/i18n';
import { ContextUsagePopover } from '../context/usage-popover';
import type { ComposerMode } from '../run/mode';
import { ComposerInputHelp } from './help';
import { ComposerRunStatus } from './run-status';

export function ComposerUsage(props: ComponentProps<typeof ContextUsagePopover>) {
  return (
    <SessionControlSlot name="usage">
      <ContextUsagePopover {...props} />
    </SessionControlSlot>
  );
}

export function ComposerFeedback({
  external,
  scopedId,
  dragging,
  dropAllowed,
  submitting,
  busy,
  stopping,
  runStatus,
  discussion,
  mode,
  queueing,
  insertRunId,
  draftActionError,
  hasUnsupportedImageAttachment,
  quoteTooLong,
  voiceError,
  modeNotice,
  errorText,
  archived,
  projectUnavailable,
  fileInput,
  fileAccept,
  onFilesSelected,
}: {
  external: boolean;
  scopedId: (id: string) => string;
  dragging: boolean;
  dropAllowed: boolean;
  submitting: boolean;
  busy: boolean;
  stopping: boolean;
  runStatus: Run['status'] | undefined;
  discussion: boolean;
  mode: ComposerMode;
  queueing: boolean;
  insertRunId: string | undefined;
  draftActionError?: string;
  hasUnsupportedImageAttachment: boolean;
  quoteTooLong: boolean;
  voiceError?: string;
  modeNotice?: string;
  errorText?: string;
  archived: boolean;
  projectUnavailable: boolean;
  fileInput: RefObject<HTMLInputElement | null>;
  fileAccept: string;
  onFilesSelected: (files: FileList | null) => void;
}) {
  const { t } = useUiTranslation('chat');
  const message =
    draftActionError ||
    (hasUnsupportedImageAttachment ? t('composer.imageInputUnsupported') : '') ||
    (quoteTooLong ? t('composer.quoteTooLong') : '') ||
    voiceError ||
    errorText ||
    (archived
      ? t('composer.archivedError')
      : projectUnavailable
        ? t('composer.projectUnavailable')
        : '');

  return (
    <>
      <div className="composer-feedback">
        <ComposerRunStatus
          dragging={dragging}
          dropAllowed={dropAllowed}
          submitting={submitting}
          busy={busy}
          stopping={stopping}
          status={runStatus}
        />
        <SessionControlSlot name="plugins">
          <LazyPluginSlotHost slotId="composer-toolbar" />
        </SessionControlSlot>
      </div>
      <ComposerInputHelp
        external={external}
        id={scopedId('input-help')}
        discussion={discussion}
        mode={mode}
        queueing={queueing}
        insertRunId={insertRunId}
      />
      {modeNotice ? (
        <p className="composer-mode-notice" role="status">
          {modeNotice}
        </p>
      ) : null}
      <p id={scopedId('chat-composer-error')} className="chat-composer-error" role="alert">
        {message}
      </p>
      <input
        ref={fileInput}
        type="file"
        multiple
        accept={fileAccept}
        hidden
        onChange={(event) => {
          onFilesSelected(event.target.files);
          event.target.value = '';
        }}
      />
    </>
  );
}
