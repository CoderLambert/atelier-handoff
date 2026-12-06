/**
 * @file 提供会话运行模式选择。
 * @implementation 根据桌面本机能力和智能体约束显示可用选项。
 * @updated 2026-11-24T01:00:00+08:00
 */
import { useUiTranslation } from '@/i18n';
import { BookOpen, FilePenLine, Monitor, Shield, Sparkles } from 'lucide-react';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@components/ui/select';
import type { ComposerMode } from './run/mode';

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
  helpId = 'composer-mode-help',
  disabled,
  onModeChange,
}: {
  mode: ComposerMode;
  nativeExecution?: boolean;
  readonlyProfile: boolean;
  controlledOnly?: boolean;
  editUnavailable?: boolean;
  helpId?: string;
  disabled: boolean;
  onModeChange: (mode: ComposerMode) => void;
}) {
  const { t } = useUiTranslation('chat');
  const selected = modes[mode];
  const Icon = selected.icon;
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
                      <span>{t(option.labelKey)}</span>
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
