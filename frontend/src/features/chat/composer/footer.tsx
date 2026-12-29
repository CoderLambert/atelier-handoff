/**
 * @file 渲染输入框底部的状态栏、右下角对话额度条、插件扩展工具槽位、快捷键说明、错误提示与隐藏文件选择器。
 * @implementation 聚合输入框下方辅助区域，左侧展示运行状态与插件槽位，右侧挂载 ContextUsagePopover 对话额度条。
 * @updated 2026-12-29T00:28:00-08:00
 */
import type { RefObject } from 'react';
import type { Run } from '@shared/types';
import { LazyPluginSlotHost } from '@/app/plugins';
import { useUiTranslation } from '@/i18n';
import type { SessionUsageSummary } from '../context/session-quota';
import { ContextUsagePopover, type ContextUsageSample } from '../context/usage-popover';
import type { ComposerMode } from '../run/mode';
import { ComposerInputHelp } from './help';
import { ComposerRunStatus } from './run-status';

export function ComposerFooter({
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
  sessionId,
  contextSample,
  sessionUsage,
  compactDisabled = false,
  fileInput,
  fileAccept,
  onFilesSelected,
}: {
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
  sessionId?: string;
  contextSample?: ContextUsageSample;
  sessionUsage?: SessionUsageSummary;
  compactDisabled?: boolean;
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
      <div className="composer-status-dock">
        <div className="composer-status-dock-left">
          <ComposerRunStatus
            dragging={dragging}
            dropAllowed={dropAllowed}
            submitting={submitting}
            busy={busy}
            stopping={stopping}
            status={runStatus}
          />
          <LazyPluginSlotHost slotId="composer-toolbar" />
        </div>
        {contextSample || sessionUsage ? (
          <ContextUsagePopover
            sample={contextSample}
            sessionUsage={sessionUsage}
            sessionId={sessionId}
            compactDisabled={compactDisabled}
          />
        ) : null}
      </div>
      <ComposerInputHelp
        id={scopedId('input-help')}
        discussion={discussion}
        mode={mode}
        queueing={queueing}
        insertRunId={insertRunId}
      />
      {modeNotice ? (
        <p className="mt-1 px-1 text-xs text-muted-foreground" role="status">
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
