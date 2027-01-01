/**
 * @file 设置 Codex 下一次提交的原生权限、模型及推理强度。
 * @implementation 根据模型能力显示档位，允许将旧强度恢复为默认值。新增权限经明确确认后写入草稿，当前运行和队列不变。
 * @updated 2027-01-01T22:32:00+08:00
 */
import { useId } from 'react';
import type { Draft, Run } from '@shared/types';
import { codexAccessSchema, type CodexAccess } from '@shared/sessions/interop/codex';
import type { InteropEngine } from '@shared/sessions/interop/http';
import { Button } from '@components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@components/ui/dialog';
import { Field, FieldLabel, FieldDescription } from '@components/ui/field';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@components/ui/select';
import { SegmentedRadioGroup } from '@components/ui/segmented-radio-group';
import { useUiTranslation } from '@/i18n';
import type { DraftChange } from '../../hooks/use-composer-attachments';
import { accessLabel, effortLabel } from '../../interop/codex-labels';
import { ModelField } from './controls';
import { useCodexPreferences } from './use-codex-preferences';

const descriptions = {
  'read-only': 'codexReadInfo',
  auto: 'codexAutoInfo',
  'full-access': 'codexFullInfo',
} as const;

export function CodexPreferences({
  entry,
  draft,
  disabled,
  onDraftChange,
  run,
}: {
  entry: InteropEngine;
  draft: Draft;
  disabled: boolean;
  onDraftChange: DraftChange;
  run?: Run;
}) {
  const { t } = useUiTranslation('interop');
  const id = useId();
  const preferences = useCodexPreferences({ entry, draft, disabled, onDraftChange });
  const { model, access } = preferences;
  return (
    <>
      {run && (
        <p role="status">
          {t('codexActive', {
            model: run.config.model,
            effort: t(effortLabel(run.config.codexEffort)),
            access: t(accessLabel(run.config.codexAccess)),
          })}
        </p>
      )}
      <div className="flex flex-col gap-1">
        <strong>{t('codexNext')}</strong>
        <FieldDescription>{t('codexScope')}</FieldDescription>
      </div>
      <div className="grid min-w-0 grid-cols-2 gap-3">
        <ModelField
          entry={entry}
          model={draft.model}
          disabled={disabled}
          onChange={preferences.selectModel}
        />
        <Field>
          <FieldLabel htmlFor={id}>{t('codexEffort')}</FieldLabel>
          <Select
            value={draft.codexEffort ?? 'default'}
            disabled={disabled || (!model?.efforts.length && !draft.codexEffort)}
            onValueChange={preferences.selectEffort}
          >
            <SelectTrigger id={id} className="w-full">
              <SelectValue placeholder={t('codexDefault')}>
                {draft.codexEffort ? t(effortLabel(draft.codexEffort)) : undefined}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                <SelectItem value="default">
                  {t('codexDefault')}
                  {model?.defaultEffort ? ' · ' + t(effortLabel(model.defaultEffort)) : ''}
                </SelectItem>
                {model?.efforts.map((value) => (
                  <SelectItem key={value} value={value}>
                    {t(effortLabel(value))}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </Field>
      </div>
      <Field>
        <span>{t('codexAccess')}</span>
        <SegmentedRadioGroup
          ariaLabel={t('codexAccess')}
          value={access}
          onChange={preferences.selectAccess}
          disabled={disabled}
          options={codexAccessSchema.options.map((value) => ({
            value,
            label: t(accessLabel(value)),
          }))}
        />
        <FieldDescription>{t(descriptions[access])}</FieldDescription>
      </Field>
      <CodexAccessConfirmation
        access={preferences.confirm}
        disabled={disabled}
        onCancel={preferences.cancelAccess}
        onConfirm={preferences.confirmAccess}
      />
    </>
  );
}

export function CodexAccessConfirmation({
  access,
  disabled,
  onCancel,
  onConfirm,
  onCloseAutoFocus,
}: {
  access?: CodexAccess;
  disabled: boolean;
  onCancel: () => void;
  onConfirm: () => void;
  onCloseAutoFocus?: (event: Event) => void;
}) {
  const { t } = useUiTranslation('interop');
  return (
    <Dialog
      open={!!access}
      onOpenChange={(open) => {
        if (!open) onCancel();
      }}
    >
      {access && (
        <DialogContent onCloseAutoFocus={onCloseAutoFocus}>
          <DialogHeader>
            <DialogTitle>{t('codexConfirm', { access: t(accessLabel(access)) })}</DialogTitle>
            <DialogDescription>
              {t(descriptions[access])} {t('codexScope')}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={onCancel}>
              {t('codexCancel')}
            </Button>
            <Button
              variant={access === 'full-access' ? 'destructive' : 'default'}
              disabled={disabled}
              onClick={onConfirm}
            >
              {t('codexAccept')}
            </Button>
          </DialogFooter>
        </DialogContent>
      )}
    </Dialog>
  );
}
