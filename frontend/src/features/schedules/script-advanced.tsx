/**
 * @file 本地脚本定时任务表单的可折叠高级设置区块。
 * @implementation 包含 slug、工作目录、超时、环境变量策略、调度容错/通知、AI 链式回调及 Telegram 推送配置。
 * @updated 2026-12-04T08:00:00Z
 */
import { ChevronDown, SlidersHorizontal } from 'lucide-react';
import type {
  ScheduleCallbackCondition,
  ScheduledTask,
  ScheduleMisfirePolicy,
  ScheduleNotifyPolicy,
  ScheduleOverlapPolicy,
} from '@shared/types';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useUiTranslation } from '@/i18n';

const NONE_OPTION = '__none__';

export interface TelegramBindingOption {
  chatId: string;
  label: string;
  username?: string | null;
}

export interface ScriptFormAdvancedProps {
  open: boolean;
  onToggleOpen: () => void;
  slug: string;
  onSlugChange: (value: string) => void;
  scriptCwd: string;
  onScriptCwdChange: (value: string) => void;
  timeoutSeconds: number;
  onTimeoutSecondsChange: (value: number) => void;
  misfirePolicy: ScheduleMisfirePolicy;
  onMisfirePolicyChange: (value: ScheduleMisfirePolicy) => void;
  overlapPolicy: ScheduleOverlapPolicy;
  onOverlapPolicyChange: (value: ScheduleOverlapPolicy) => void;
  notifyPolicy: ScheduleNotifyPolicy;
  onNotifyPolicyChange: (value: ScheduleNotifyPolicy) => void;
  callbackCondition: ScheduleCallbackCondition | '';
  onCallbackConditionChange: (value: ScheduleCallbackCondition | '') => void;
  callbackTaskId: string;
  onCallbackTaskIdChange: (value: string) => void;
  projectAiTasks: readonly ScheduledTask[];
  notifyTelegram: boolean;
  onNotifyTelegramChange: (value: boolean) => void;
  notifyTelegramChatId: string;
  onNotifyTelegramChatIdChange: (value: string) => void;
  telegramBindings: readonly TelegramBindingOption[];
}

export function ScriptFormAdvanced({
  open,
  onToggleOpen,
  slug,
  onSlugChange,
  scriptCwd,
  onScriptCwdChange,
  timeoutSeconds,
  onTimeoutSecondsChange,
  misfirePolicy,
  onMisfirePolicyChange,
  overlapPolicy,
  onOverlapPolicyChange,
  notifyPolicy,
  onNotifyPolicyChange,
  callbackCondition,
  onCallbackConditionChange,
  callbackTaskId,
  onCallbackTaskIdChange,
  projectAiTasks,
  notifyTelegram,
  onNotifyTelegramChange,
  notifyTelegramChatId,
  onNotifyTelegramChatIdChange,
  telegramBindings,
}: ScriptFormAdvancedProps) {
  const { t } = useUiTranslation('schedules');

  const notifyLabel =
    notifyPolicy === 'always'
      ? t('notify.always')
      : notifyPolicy === 'on_change'
        ? t('notify.onChange')
        : notifyPolicy === 'on_attention'
          ? t('notify.onAttention')
          : notifyPolicy === 'never'
            ? t('notify.never')
            : t('notify.onError');

  const advancedSummary = [
    `${Math.max(5, Math.min(1800, Math.round(timeoutSeconds || 60)))}s`,
    notifyLabel,
    notifyTelegram ? 'Telegram' : null,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <div className="schedules-advanced">
      <button
        type="button"
        className="schedules-advanced-toggle"
        aria-expanded={open}
        onClick={onToggleOpen}
      >
        <span className="schedules-advanced-title">
          <SlidersHorizontal className="size-3.5" aria-hidden="true" />
          <span>{t('sections.scriptAdvanced')}</span>
        </span>
        <span className="schedules-advanced-summary">
          <span>{advancedSummary}</span>
          <ChevronDown
            className={
              open
                ? 'size-4 schedules-advanced-chevron schedules-advanced-chevron-open'
                : 'size-4 schedules-advanced-chevron'
            }
            aria-hidden="true"
          />
        </span>
      </button>

      {open ? (
        <div className="schedules-advanced-body">
          <div className="schedules-grid-2">
            <label className="schedules-field">
              <span className="schedules-label">{t('fields.slug')}</span>
              <Input
                type="text"
                value={slug}
                onChange={(e) => onSlugChange(e.target.value)}
                placeholder={t('fields.slugPlaceholder')}
                maxLength={64}
              />
            </label>

            <label className="schedules-field">
              <span className="schedules-label">{t('fields.scriptCwd')}</span>
              <Input
                type="text"
                value={scriptCwd}
                onChange={(e) => onScriptCwdChange(e.target.value)}
                placeholder={t('fields.scriptCwdPlaceholder')}
                maxLength={500}
              />
            </label>
          </div>

          <div className="schedules-grid-2">
            <label className="schedules-field">
              <span className="schedules-label">{t('fields.scriptTimeout')}</span>
              <Input
                type="number"
                min={5}
                max={1800}
                value={timeoutSeconds}
                onChange={(e) => onTimeoutSecondsChange(Number(e.target.value))}
              />
            </label>

            <div className="schedules-field">
              <span className="schedules-label">{t('fields.scriptEnvPolicy')}</span>
              <Select value="host_inherit" disabled>
                <SelectTrigger className="w-full" aria-label={t('fields.scriptEnvPolicy')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent position="popper" align="start">
                  <SelectItem value="host_inherit">{t('envPolicy.hostInherit')}</SelectItem>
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
                  <SelectItem value="on_change">{t('notify.onChange')}</SelectItem>
                  <SelectItem value="on_error">{t('notify.onError')}</SelectItem>
                  <SelectItem value="on_attention">{t('notify.onAttention')}</SelectItem>
                  <SelectItem value="always">{t('notify.always')}</SelectItem>
                  <SelectItem value="never">{t('notify.never')}</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="schedules-grid-2">
            <div className="schedules-field">
              <span className="schedules-label">{t('fields.callbackCondition')}</span>
              <Select
                value={callbackCondition || NONE_OPTION}
                onValueChange={(value) =>
                  onCallbackConditionChange(
                    value === NONE_OPTION ? '' : (value as ScheduleCallbackCondition),
                  )
                }
              >
                <SelectTrigger className="w-full" aria-label={t('fields.callbackCondition')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent position="popper" align="start">
                  <SelectItem value={NONE_OPTION}>{t('callback.none')}</SelectItem>
                  <SelectItem value="on_error">{t('callback.onError')}</SelectItem>
                  <SelectItem value="on_change">{t('callback.onChange')}</SelectItem>
                  <SelectItem value="on_attention">{t('callback.onAttention')}</SelectItem>
                  <SelectItem value="always">{t('callback.always')}</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="schedules-field">
              <span className="schedules-label">{t('fields.callbackTask')}</span>
              <Select
                value={callbackTaskId || NONE_OPTION}
                onValueChange={(value) =>
                  onCallbackTaskIdChange(value === NONE_OPTION ? '' : value)
                }
              >
                <SelectTrigger className="w-full" aria-label={t('fields.callbackTask')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent position="popper" align="start">
                  <SelectItem value={NONE_OPTION}>{t('fields.callbackTaskNone')}</SelectItem>
                  {projectAiTasks.map((item) => (
                    <SelectItem key={item.id} value={item.id}>
                      {item.title}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <label className="schedules-checkbox-row">
            <input
              type="checkbox"
              checked={notifyTelegram}
              onChange={(e) => onNotifyTelegramChange(e.target.checked)}
            />
            <span>
              <strong>{t('fields.notifyTelegram')}</strong>
              <span className="schedules-checkbox-hint">{t('fields.notifyTelegramHint')}</span>
            </span>
          </label>
          {notifyTelegram ? (
            <div className="schedules-field">
              <span className="schedules-label">{t('fields.notifyTelegramChat')}</span>
              <Select
                value={notifyTelegramChatId || NONE_OPTION}
                onValueChange={(value) =>
                  onNotifyTelegramChatIdChange(value === NONE_OPTION ? '' : value)
                }
              >
                <SelectTrigger className="w-full" aria-label={t('fields.notifyTelegramChat')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent position="popper" align="start">
                  <SelectItem value={NONE_OPTION}>
                    {telegramBindings.length > 0
                      ? t('fields.notifyTelegramChatAuto')
                      : t('fields.notifyTelegramChatEmpty')}
                  </SelectItem>
                  {telegramBindings.map((binding) => (
                    <SelectItem key={binding.chatId} value={binding.chatId}>
                      {binding.label}
                      {binding.username ? ` (@${binding.username})` : ''} · {binding.chatId}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
