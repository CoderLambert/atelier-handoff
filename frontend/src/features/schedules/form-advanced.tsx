/**
 * @file AI 定时任务表单的可折叠高级设置区块。
 * @implementation 集中承载 slug、模型与推理档位覆盖、执行模式/审批策略，以及错峰、重叠与通知策略选择。
 * @updated 2026-12-04T08:00:00Z
 */
import { ChevronDown, SlidersHorizontal } from 'lucide-react';
import type {
  ReasoningEffort,
  ScheduleExecutionPreference,
  ScheduleMisfirePolicy,
  ScheduleNotifyPolicy,
  ScheduleOverlapPolicy,
} from '@shared/types';
import { reasoningEfforts } from '@shared/types';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useUiTranslation } from '@/i18n';

const DEFAULT_OPTION = '__default__';

export interface ScheduleCatalogModelOption {
  id: string;
  displayName?: string;
  effort?: string;
  supportedEfforts?: readonly ReasoningEffort[];
}

export interface ScheduleFormAdvancedProps {
  open: boolean;
  onToggleOpen: () => void;
  slug: string;
  onSlugChange: (value: string) => void;
  model: string;
  onModelChange: (value: string) => void;
  effort: ReasoningEffort | '';
  onEffortChange: (value: ReasoningEffort | '') => void;
  catalogModels: readonly ScheduleCatalogModelOption[];
  inheritedModel: string;
  defaultModelLabel: string;
  permissionMode: 'readonly' | 'edit';
  executionPreference: ScheduleExecutionPreference;
  nativeExecution: boolean;
  automaticApproval: boolean;
  onPermissionChange: (
    mode: 'readonly' | 'edit',
    execution: ScheduleExecutionPreference,
    automatic: boolean,
  ) => void;
  onAutomaticApprovalChange: (value: boolean) => void;
  misfirePolicy: ScheduleMisfirePolicy;
  onMisfirePolicyChange: (value: ScheduleMisfirePolicy) => void;
  overlapPolicy: ScheduleOverlapPolicy;
  onOverlapPolicyChange: (value: ScheduleOverlapPolicy) => void;
  notifyPolicy: ScheduleNotifyPolicy;
  onNotifyPolicyChange: (value: ScheduleNotifyPolicy) => void;
}

export function ScheduleFormAdvanced({
  open,
  onToggleOpen,
  slug,
  onSlugChange,
  model,
  onModelChange,
  effort,
  onEffortChange,
  catalogModels,
  inheritedModel,
  defaultModelLabel,
  permissionMode,
  executionPreference,
  nativeExecution,
  automaticApproval,
  onPermissionChange,
  onAutomaticApprovalChange,
  misfirePolicy,
  onMisfirePolicyChange,
  overlapPolicy,
  onOverlapPolicyChange,
  notifyPolicy,
  onNotifyPolicyChange,
}: ScheduleFormAdvancedProps) {
  const { t } = useUiTranslation('schedules');

  const notifyLabel =
    notifyPolicy === 'always'
      ? t('notify.always')
      : notifyPolicy === 'on_attention'
        ? t('notify.onAttention')
        : notifyPolicy === 'never'
          ? t('notify.never')
          : t('notify.onError');

  const modeLabel =
    permissionMode === 'edit' && executionPreference === 'native-v1'
      ? t('mode.native')
      : permissionMode === 'edit'
        ? t('mode.edit')
        : t('mode.readonly');

  const effectiveModelId = model || inheritedModel;
  const currentRoute = catalogModels.find((entry) => entry.id === effectiveModelId);
  const fixedEffort = currentRoute?.effort;
  const supportedEfforts = reasoningEfforts.filter(
    (level) => !currentRoute?.supportedEfforts || currentRoute.supportedEfforts.includes(level),
  );
  const effortDisabled = fixedEffort !== undefined || supportedEfforts.length === 0;
  const fixedLevel = reasoningEfforts.find((level) => level === fixedEffort);
  const defaultEffortLabel =
    fixedEffort === undefined
      ? t('fields.effortDefault')
      : t('fields.effortFixed', { effort: fixedLevel ? t(`effort.${fixedLevel}`) : fixedEffort });
  const modelSummary = model ? (currentRoute?.displayName ?? model) : null;
  const advancedSummary = [modelSummary, modeLabel, notifyLabel].filter(Boolean).join(' · ');

  return (
    <div className="schedules-advanced-card">
      <button
        type="button"
        className="schedules-advanced-toggle"
        aria-expanded={open}
        onClick={onToggleOpen}
      >
        <span className="schedules-advanced-title">
          <SlidersHorizontal className="size-3.5" aria-hidden="true" />
          <span>{t('sections.advanced')}</span>
        </span>
        <span className="schedules-advanced-summary">{advancedSummary}</span>
        <ChevronDown
          className={
            open
              ? 'size-4 schedules-advanced-chevron schedules-advanced-chevron-open'
              : 'size-4 schedules-advanced-chevron'
          }
          aria-hidden="true"
        />
      </button>

      {open ? (
        <div className="schedules-advanced-body">
          <label className="schedules-field">
            <span className="schedules-label">{t('fields.slug')}</span>
            <Input
              type="text"
              className="schedules-mono"
              value={slug}
              onChange={(e) => onSlugChange(e.target.value)}
              placeholder={t('fields.slugPlaceholder')}
              maxLength={64}
            />
          </label>
          <div className="schedules-grid-2">
            <div className="schedules-field">
              <span className="schedules-label">{t('fields.model')}</span>
              <Select
                value={model || DEFAULT_OPTION}
                onValueChange={(value) => {
                  const nextModel = value === DEFAULT_OPTION ? '' : value;
                  onModelChange(nextModel);
                  const nextRoute = catalogModels.find(
                    (entry) => entry.id === (nextModel || inheritedModel),
                  );
                  if (
                    nextRoute?.effort !== undefined ||
                    (effort &&
                      nextRoute?.supportedEfforts &&
                      !nextRoute.supportedEfforts.includes(effort))
                  ) {
                    onEffortChange('');
                  }
                }}
              >
                <SelectTrigger className="w-full" aria-label={t('fields.model')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent position="popper" align="start">
                  <SelectItem value={DEFAULT_OPTION}>{defaultModelLabel}</SelectItem>
                  {model && !catalogModels.some((entry) => entry.id === model) ? (
                    <SelectItem value={model}>{model}</SelectItem>
                  ) : null}
                  {catalogModels.map((entry) => (
                    <SelectItem key={entry.id} value={entry.id}>
                      {entry.displayName ?? entry.id}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="schedules-field">
              <span className="schedules-label">{t('fields.effort')}</span>
              <Select
                value={fixedEffort === undefined ? effort || DEFAULT_OPTION : DEFAULT_OPTION}
                disabled={effortDisabled}
                onValueChange={(value) =>
                  onEffortChange(value === DEFAULT_OPTION ? '' : (value as ReasoningEffort))
                }
              >
                <SelectTrigger className="w-full" aria-label={t('fields.effort')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent position="popper" align="start">
                  <SelectItem value={DEFAULT_OPTION}>{defaultEffortLabel}</SelectItem>
                  {effort && !supportedEfforts.includes(effort) ? (
                    <SelectItem value={effort}>{t(`effort.${effort}`)}</SelectItem>
                  ) : null}
                  {supportedEfforts.map((level) => (
                    <SelectItem key={level} value={level}>
                      {t(`effort.${level}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="schedules-grid-2">
            <div className="schedules-field">
              <span className="schedules-label">{t('fields.mode')}</span>
              <Select
                value={
                  permissionMode === 'edit' && executionPreference === 'native-v1'
                    ? 'native'
                    : permissionMode
                }
                onValueChange={(value) => {
                  if (value === 'native') {
                    onPermissionChange('edit', 'native-v1', false);
                  } else if (value === 'edit') {
                    onPermissionChange('edit', 'project-v1', automaticApproval);
                  } else {
                    onPermissionChange('readonly', 'project-v1', false);
                  }
                }}
              >
                <SelectTrigger className="w-full" aria-label={t('fields.mode')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent position="popper" align="start">
                  <SelectItem value="readonly">{t('mode.readonly')}</SelectItem>
                  <SelectItem value="edit">{t('mode.edit')}</SelectItem>
                  {nativeExecution || executionPreference === 'native-v1' ? (
                    <SelectItem value="native">{t('mode.native')}</SelectItem>
                  ) : null}
                </SelectContent>
              </Select>
            </div>

            <div className="schedules-field">
              <span className="schedules-label">{t('fields.approval')}</span>
              <Select
                value={
                  executionPreference === 'native-v1'
                    ? 'nativeAuto'
                    : automaticApproval
                      ? 'automatic'
                      : 'manual'
                }
                disabled={permissionMode !== 'edit' || executionPreference === 'native-v1'}
                onValueChange={(value) => onAutomaticApprovalChange(value === 'automatic')}
              >
                <SelectTrigger className="w-full" aria-label={t('fields.approval')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent position="popper" align="start">
                  {executionPreference === 'native-v1' ? (
                    <SelectItem value="nativeAuto">{t('approval.nativeAuto')}</SelectItem>
                  ) : (
                    <>
                      <SelectItem value="manual">{t('approval.manual')}</SelectItem>
                      <SelectItem value="automatic">{t('approval.automatic')}</SelectItem>
                    </>
                  )}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="schedules-grid-3">
            <div className="schedules-field">
              <span className="schedules-label">{t('fields.misfire')}</span>
              <Select
                value={misfirePolicy}
                onValueChange={(value) => onMisfirePolicyChange(value as ScheduleMisfirePolicy)}
              >
                <SelectTrigger className="w-full" aria-label={t('fields.misfire')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent position="popper" align="start">
                  <SelectItem value="run_once">{t('misfire.runOnce')}</SelectItem>
                  <SelectItem value="skip">{t('misfire.skip')}</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="schedules-field">
              <span className="schedules-label">{t('fields.overlap')}</span>
              <Select
                value={overlapPolicy}
                onValueChange={(value) => onOverlapPolicyChange(value as ScheduleOverlapPolicy)}
              >
                <SelectTrigger className="w-full" aria-label={t('fields.overlap')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent position="popper" align="start">
                  <SelectItem value="skip">{t('overlap.skip')}</SelectItem>
                  <SelectItem value="queue">{t('overlap.queue')}</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="schedules-field">
              <span className="schedules-label">{t('fields.notify')}</span>
              <Select
                value={notifyPolicy}
                onValueChange={(value) => onNotifyPolicyChange(value as ScheduleNotifyPolicy)}
              >
                <SelectTrigger className="w-full" aria-label={t('fields.notify')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent position="popper" align="start">
                  <SelectItem value="on_error">{t('notify.onError')}</SelectItem>
                  <SelectItem value="always">{t('notify.always')}</SelectItem>
                  <SelectItem value="on_attention">{t('notify.onAttention')}</SelectItem>
                  <SelectItem value="never">{t('notify.never')}</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
