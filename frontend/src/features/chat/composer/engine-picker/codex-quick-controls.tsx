/**
 * @file 提供输入栏的 Codex 引擎、模型、推理强度和权限快捷菜单。
 * @implementation 快捷操作编辑下次提交的草稿，保留运行快照、引擎创建与权限确认流程。
 * @updated 2027-01-01T22:32:00+08:00
 */
import { useRef, type ReactNode, type Ref } from 'react';
import { Box, ChevronDown, Cpu, Gauge, Shield, type LucideIcon } from 'lucide-react';
import { Button } from '@components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@components/ui/dropdown-menu';
import { AppTooltip } from '@components/ui/tooltip';
import { useUiTranslation } from '@/i18n';
import type { InteropEngine } from '@shared/sessions/interop/http';
import { localEngineIds } from '@shared/sessions/interop/local';
import { codexAccessSchema } from '@shared/sessions/interop/codex';
import type { Draft, Run } from '@shared/types';
import type { DraftChange } from '../../hooks/use-composer-attachments';
import { accessLabel, effortLabel } from '../../interop/codex-labels';
import { CodexAccessConfirmation } from './codex-preferences';
import { engineNames } from './controls';
import { useCodexPreferences } from './use-codex-preferences';

const engines = ['claude', ...localEngineIds] as const;

export function CodexQuickControls({
  engineTrigger,
  entry,
  draft,
  run,
  preferencesDisabled,
  onDraftChange,
  openingNewEngine,
  onNewEngine,
}: {
  engineTrigger: Ref<HTMLButtonElement>;
  entry?: InteropEngine;
  draft: Draft;
  run?: Run;
  preferencesDisabled: boolean;
  onDraftChange: DraftChange;
  openingNewEngine: boolean;
  onNewEngine: (engine: InteropEngine['engine']) => void;
}) {
  const { t } = useUiTranslation('interop');
  const verified = entry?.available && entry.nativePolicy === 'codex';
  const disabled = preferencesDisabled || !verified;
  const preferences = useCodexPreferences({ entry, draft, disabled, onDraftChange });
  const { model, access, confirm } = preferences;
  const accessTrigger = useRef<HTMLButtonElement>(null);
  const next = run && (
    <>
      <DropdownMenuLabel>
        {t('codexActive', {
          model: run.config.model,
          effort: t(effortLabel(run.config.codexEffort)),
          access: t(accessLabel(run.config.codexAccess)),
        })}
      </DropdownMenuLabel>
      <DropdownMenuSeparator />
      <DropdownMenuLabel>{t('codexNext')}</DropdownMenuLabel>
    </>
  );
  return (
    <>
      <QuickMenu
        icon={Cpu}
        label={t('engine')}
        value={engineNames.codex}
        trigger={engineTrigger}
        handoffFocus={openingNewEngine}
      >
        <DropdownMenuLabel>{t('engine')}</DropdownMenuLabel>
        <DropdownMenuRadioGroup
          value="codex"
          onValueChange={(value) => {
            const target = engines.find((engine) => engine === value);
            if (target && target !== 'codex') onNewEngine(target);
          }}
        >
          {engines.map((value) => (
            <DropdownMenuRadioItem key={value} value={value}>
              {engineNames[value]}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuLabel>{t('description')}</DropdownMenuLabel>
      </QuickMenu>
      <QuickMenu icon={Box} label={t('model')} value={draft.model ?? '—'} disabled={disabled}>
        {next}
        <DropdownMenuRadioGroup value={draft.model} onValueChange={preferences.selectModel}>
          {entry?.models.map((value) => (
            <DropdownMenuRadioItem key={value} value={value} className="wrap-anywhere">
              {value}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </QuickMenu>
      <QuickMenu
        icon={Gauge}
        label={t('codexEffort')}
        value={t(effortLabel(draft.codexEffort))}
        disabled={disabled || (!model?.efforts.length && !draft.codexEffort)}
      >
        {next}
        <DropdownMenuRadioGroup
          value={draft.codexEffort ?? 'default'}
          onValueChange={preferences.selectEffort}
        >
          <DropdownMenuRadioItem value="default">
            {t('codexDefault')}
            {model?.defaultEffort ? ' · ' + t(effortLabel(model.defaultEffort)) : ''}
          </DropdownMenuRadioItem>
          {model?.efforts.map((value) => (
            <DropdownMenuRadioItem key={value} value={value}>
              {t(effortLabel(value))}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </QuickMenu>
      <QuickMenu
        icon={Shield}
        label={t('codexAccess')}
        value={t(accessLabel(access))}
        disabled={disabled}
        trigger={accessTrigger}
        handoffFocus={!!confirm}
      >
        {next}
        <DropdownMenuRadioGroup
          value={access}
          onValueChange={(value) => {
            const parsed = codexAccessSchema.safeParse(value);
            if (parsed.success) preferences.selectAccess(parsed.data);
          }}
        >
          {codexAccessSchema.options.map((value) => (
            <DropdownMenuRadioItem key={value} value={value}>
              {t(accessLabel(value))}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </QuickMenu>
      <CodexAccessConfirmation
        access={confirm}
        disabled={disabled}
        onCancel={preferences.cancelAccess}
        onConfirm={preferences.confirmAccess}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          accessTrigger.current?.focus();
        }}
      />
    </>
  );
}

function QuickMenu({
  icon: Icon,
  label,
  value,
  disabled,
  trigger,
  handoffFocus,
  children,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  disabled?: boolean;
  trigger?: Ref<HTMLButtonElement>;
  handoffFocus?: boolean;
  children: ReactNode;
}) {
  const { t } = useUiTranslation('interop');
  const name = t('quickValue', { label, value });
  return (
    <DropdownMenu modal={false}>
      <AppTooltip content={name} side="top">
        <DropdownMenuTrigger asChild>
          <Button
            ref={trigger}
            variant="ghost"
            size="xs"
            className="composer-model-trigger max-w-32 gap-1"
            aria-label={name}
            disabled={disabled}
          >
            <Icon className="composer-model-icon" aria-hidden="true" />
            <span className="truncate">{value}</span>
            <ChevronDown aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
      </AppTooltip>
      <DropdownMenuContent
        side="top"
        align="end"
        aria-label={label}
        className="max-h-(--radix-dropdown-menu-content-available-height) max-w-[min(18rem,calc(100vw-24px))] overflow-y-auto wrap-anywhere"
        onCloseAutoFocus={(event) => {
          if (handoffFocus) event.preventDefault();
        }}
      >
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
