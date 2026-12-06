/**
 * @file 提供会话输入的键盘与执行模式说明。
 * @implementation 沿用输入框和模式选择器引用的无障碍说明 ID。
 * @updated 2026-11-29T16:50:00+08:00
 */
import { useUiTranslation } from '@/i18n';
import type { ComposerMode } from '../run/mode';

const modeFooter = {
  native: 'composer.nativeFooter',
  auto_edits: 'composer.autoEditsFooter',
  automatic: 'composer.automaticFooter',
  edit: 'composer.controlledFooter',
  readonly: 'composer.readonlyFooter',
} as const satisfies Record<ComposerMode, string>;

const modeHelp = {
  native: 'composer.nativeHelp',
  auto_edits: 'composer.autoEditsHelp',
  automatic: 'composer.automaticHelp',
  edit: 'composer.controlledHelp',
  readonly: 'composer.readonlyHelp',
} as const satisfies Record<ComposerMode, string>;

export function ComposerModeHelp({
  mode,
  readonlyProfile,
  id = 'composer-mode-help',
}: {
  mode: ComposerMode;
  readonlyProfile: boolean;
  id?: string;
}) {
  const { t } = useUiTranslation('chat');
  return (
    <p id={id} className="sr-only">
      {t(readonlyProfile ? 'composer.readonlyAgentHelp' : modeHelp[mode])}
    </p>
  );
}

export function ComposerInputHelp({
  mode,
  queueing,
  insertRunId,
  id = 'input-help',
  discussion = false,
}: {
  mode: ComposerMode;
  queueing: boolean;
  insertRunId?: string;
  id?: string;
  discussion?: boolean;
}) {
  const { t } = useUiTranslation('chat');
  return (
    <p id={id} className="sr-only">
      {t('composer.keyboardHelp', {
        action: t(queueing ? 'composer.queueAction' : 'composer.sendAction'),
        insertHelp: insertRunId ? t('composer.insertShortcut') : '',
      })}{' '}
      {t('composer.inputHint')} {t(discussion ? 'sideChat.discussionHelp' : modeFooter[mode])}
    </p>
  );
}
