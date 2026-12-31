/**
 * @file 提供会话运行模式选择。
 * @implementation 根据本机能力与会话约束展示可用选项，并在紧凑输入栏用工具提示说明当前模式。
 * @updated 2027-01-01T02:14:35+08:00
 */
import { useUiTranslation } from '@/i18n';
import { BookOpen, FilePenLine, Lock, Monitor, Shield, Sparkles } from 'lucide-react';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@components/ui/select';
import { isLiveApprovalMode, type ComposerMode } from './run/mode';
import { AppTooltip } from '@components/ui/tooltip';

const modes = {
  native: { labelKey: 'mode.native', descriptionKey: 'mode.nativeDescription', icon: Monitor },
  readonly: {
    labelKey: 'mode.readonly',
    descriptionKey: 'mode.readonlyDescription',
    icon: BookOpen,
  },
  edit: {
    labelKey: 'mode.controlled',
    descriptionKey: 'mode.controlledDescription',
    icon: Shield,
  },
  auto_edits: {
    labelKey: 'mode.autoEdits',
    descriptionKey: 'mode.autoEditsDescription',
    icon: FilePenLine,
  },
  automatic: {
    labelKey: 'mode.automatic',
    descriptionKey: 'mode.automaticDescription',
    icon: Sparkles,
  },
} as const satisfies Record<
  ComposerMode,
  { labelKey: string; descriptionKey: string; icon: typeof BookOpen }
>;

export function ComposerModeSelector({
  mode,
  nativeExecution = false,
  readonlyProfile,
  controlledOnly = false,
  editUnavailable = false,
  advisoryLocked = false,
  liveSwitchable = false,
  helpId = 'composer-mode-help',
  disabled,
  onModeChange,
}: {
  mode: ComposerMode;
  nativeExecution?: boolean;
  readonlyProfile: boolean;
  controlledOnly?: boolean;
  editUnavailable?: boolean;
  advisoryLocked?: boolean;
  liveSwitchable?: boolean;
  helpId?: string;
  disabled: boolean;
  onModeChange: (mode: ComposerMode) => void;
}) {
  const { t } = useUiTranslation('chat');
  const selected = modes[mode];
  const Icon = selected.icon;
  if (advisoryLocked) {
    const lockedTooltip = t('mode.advisoryLockedTooltip', { mode: t(selected.labelKey) });
    return (
      <div className="flex max-w-full items-center gap-2">
        <AppTooltip content={lockedTooltip} side="top">
          <button
            type="button"
            aria-disabled="true"
            className="composer-mode-trigger composer-mode-locked"
            data-mode="advisory-locked"
            aria-label={`${t('mode.advisoryLocked')} · ${lockedTooltip}`}
            aria-describedby={helpId}
            onClick={(event) => event.preventDefault()}
          >
            <Lock className="size-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">{t('mode.advisoryLocked')}</span>
          </button>
        </AppTooltip>
      </div>
    );
  }
  return (
    <div className="flex max-w-full items-center gap-2">
      <Select
        value={mode}
        disabled={disabled}
        onValueChange={(value) => {
          if (
            value === 'readonly' ||
            (value === 'edit' && !editUnavailable) ||
            (value === 'auto_edits' && !controlledOnly && !editUnavailable) ||
            (value === 'automatic' && !controlledOnly) ||
            (value === 'native' && nativeExecution && !readonlyProfile)
          )
            onModeChange(value);
        }}
      >
        <AppTooltip content={t(selected.labelKey)} side="top">
          <SelectTrigger
            size="sm"
            className="composer-mode-trigger"
            data-mode={mode}
            aria-label={t('mode.label')}
            aria-describedby={helpId}
          >
            <SelectValue>
              <Icon data-icon="inline-start" aria-hidden="true" />
              {t(selected.labelKey)}
            </SelectValue>
          </SelectTrigger>
        </AppTooltip>
        <SelectContent position="popper" align="end" sideOffset={4}>
          <SelectGroup>
            <SelectLabel>{t('mode.saved')}</SelectLabel>
            {(['native', 'readonly', 'edit', 'auto_edits', 'automatic'] as const)
              .filter((value) => value !== 'native' || (nativeExecution && !readonlyProfile))
              .filter(
                (value) =>
                  !controlledOnly ||
                  (value !== 'native' && value !== 'automatic' && value !== 'auto_edits'),
              )
              .map((value) => {
                const option = modes[value];
                const OptionIcon = option.icon;
                return (
                  <SelectItem
                    key={value}
                    value={value}
                    textValue={t(option.labelKey)}
                    disabled={
                      (readonlyProfile && value !== 'readonly') ||
                      (editUnavailable && value !== 'readonly')
                    }
                  >
                    <OptionIcon data-icon="inline-start" aria-hidden="true" />
                    <span className="flex flex-col gap-0.5">
                      <span className="flex items-center gap-1.5">
                        <span>{t(option.labelKey)}</span>
                        {liveSwitchable ? (
                          <span className="rounded bg-muted px-1.5 py-0.5 text-2xs font-normal text-muted-foreground">
                            {t(
                              isLiveApprovalMode(value)
                                ? 'composer.modeLive'
                                : 'composer.modeNextRun',
                            )}
                          </span>
                        ) : null}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {editUnavailable && value === 'edit'
                          ? t('sideChat.worktreeRequired')
                          : readonlyProfile && value !== 'readonly'
                            ? t('mode.agentReadonly')
                            : t(option.descriptionKey)}
                      </span>
                    </span>
                  </SelectItem>
                );
              })}
          </SelectGroup>
        </SelectContent>
      </Select>
    </div>
  );
}
