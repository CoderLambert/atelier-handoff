/**
 * @file 提供会话输入的键盘与执行模式说明。
 * @implementation 按会话能力提供无障碍说明，外部引擎保留键盘操作并隐藏命令、文件和 MCP 选择提示。
 * @updated 2027-01-01T09:44:43+08:00
 */
import { Button } from '@components/ui/button';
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
  external = false,
  discussion = false,
}: {
  mode: ComposerMode;
  queueing: boolean;
  insertRunId?: string;
  id?: string;
  discussion?: boolean;
  external?: boolean;
}) {
  const { t } = useUiTranslation('chat');
  return (
    <p id={id} className="sr-only">
      {t('composer.keyboardHelp', {
        action: t(queueing ? 'composer.queueAction' : 'composer.sendAction'),
        insertHelp: insertRunId ? t('composer.insertShortcut') : '',
      })}{' '}
      {!external && (
        <>
          {t('composer.inputHint')} {t(discussion ? 'sideChat.discussionHelp' : modeFooter[mode])}
        </>
      )}
    </p>
  );
}

export function ComposerStarters({
  starters,
  onPick,
}: {
  starters: readonly string[];
  onPick: (starter: string) => void;
}) {
  const { t } = useUiTranslation('chat');
  return (
    <div className="composer-starters" aria-label={t('composer.starters')}>
      {starters.map((starter) => (
        <Button
          key={starter}
          size="sm"
          variant="outline"
          className="composer-starter-btn"
          onClick={() => onPick(starter)}
        >
          {starter}
        </Button>
      ))}
    </div>
  );
}

export function ComposerAgentIssues({
  issues,
  canUpgrade,
}: {
  issues: readonly string[];
  canUpgrade?: boolean;
}) {
  const { t } = useUiTranslation('chat');
  if (!issues.length) return null;
  return (
    <p className="text-sm text-destructive" role="status">
      {t('composer.agentIssues', { issues: issues.join(t('composer.issueSeparator')) })}
      {canUpgrade ? t('composer.upgradeAgent') : t('composer.checkAgent')}
    </p>
  );
}
