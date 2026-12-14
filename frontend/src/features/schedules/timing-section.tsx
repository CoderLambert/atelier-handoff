/**
 * @file 定时任务表单的调度时间配置区块组件。
 * @implementation 按 AI 表单与脚本表单各自的样式契约渲染 6 种调度类型、星期选择与时区输入。
 * @updated 2026-12-04T08:00:00Z
 */
import type { ScheduleTiming } from '@shared/types';
import { Input } from '@components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@components/ui/select';
import { translateDynamic, useUiTranslation } from '@/i18n';
import { WEEKDAYS, toggleWeekdayValue, type TimingFieldsState } from './timing-helpers';

export interface TimingSectionProps {
  variant: 'agent' | 'script';
  value: TimingFieldsState;
  minIntervalMinutes?: number;
  onChange: (updater: (prev: TimingFieldsState) => TimingFieldsState) => void;
}

export function ScheduleTimingSection({
  variant,
  value,
  minIntervalMinutes = 1,
  onChange,
}: TimingSectionProps) {
  const { t } = useUiTranslation('schedules');
  const {
    timingKind,
    time,
    everyDays,
    weekdays,
    everyMinutes,
    runAtLocal,
    cronExpression,
    timeZone,
  } = value;

  const setField = <K extends keyof TimingFieldsState>(key: K, next: TimingFieldsState[K]) => {
    onChange((prev) => ({ ...prev, [key]: next }));
  };

  if (variant === 'script') {
    return (
      <div className="schedules-section">
        <div className="schedules-section-heading">{t('sections.schedule')}</div>
        <div className="schedules-grid-2">
          <div className="schedules-field">
            <span className="schedules-label">{t('fields.timingKind')}</span>
            <Select
              value={timingKind}
              onValueChange={(next) => setField('timingKind', next as ScheduleTiming['kind'])}
            >
              <SelectTrigger className="w-full" aria-label={t('fields.timingKind')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper" align="start">
                <SelectItem value="manual">{t('timing.manual')}</SelectItem>
                <SelectItem value="interval">{t('timing.interval')}</SelectItem>
                <SelectItem value="daily">{t('timing.daily')}</SelectItem>
                <SelectItem value="weekly">{t('timing.weekly')}</SelectItem>
                <SelectItem value="once">{t('timing.once')}</SelectItem>
                <SelectItem value="cron">{t('timing.cron')}</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {timingKind === 'interval' ? (
            <label className="schedules-field">
              <span className="schedules-label">{t('fields.everyMinutes')}</span>
              <Input
                type="number"
                min={minIntervalMinutes}
                max={525600}
                value={everyMinutes}
                onChange={(e) => setField('everyMinutes', Number(e.target.value))}
              />
            </label>
          ) : null}

          {timingKind === 'daily' || timingKind === 'weekly' ? (
            <label className="schedules-field">
              <span className="schedules-label">{t('fields.time')}</span>
              <Input
                type="time"
                value={time}
                onChange={(e) => setField('time', e.target.value)}
                required
              />
            </label>
          ) : null}

          {timingKind === 'daily' ? (
            <label className="schedules-field">
              <span className="schedules-label">{t('fields.everyDays')}</span>
              <Input
                type="number"
                min={1}
                max={365}
                value={everyDays}
                onChange={(e) => setField('everyDays', Number(e.target.value))}
              />
            </label>
          ) : null}

          {timingKind === 'once' ? (
            <label className="schedules-field">
              <span className="schedules-label">{t('fields.runAt')}</span>
              <Input
                type="datetime-local"
                value={runAtLocal}
                onChange={(e) => setField('runAtLocal', e.target.value)}
                required
              />
            </label>
          ) : null}

          {timingKind === 'cron' ? (
            <label className="schedules-field">
              <span className="schedules-label">{t('fields.cron')}</span>
              <Input
                type="text"
                value={cronExpression}
                onChange={(e) => setField('cronExpression', e.target.value)}
                placeholder="*/15 * * * *"
                required
              />
            </label>
          ) : null}
        </div>

        {timingKind === 'weekly' ? (
          <div className="schedules-field">
            <span className="schedules-label">{t('fields.weekdays')}</span>
            <div className="schedules-weekdays">
              {WEEKDAYS.map((day) => {
                const active = weekdays.includes(day);
                return (
                  <button
                    key={day}
                    type="button"
                    aria-pressed={active}
                    className={
                      active
                        ? 'schedules-weekday-chip schedules-weekday-chip-active'
                        : 'schedules-weekday-chip'
                    }
                    onClick={() =>
                      onChange((prev) => ({
                        ...prev,
                        weekdays: toggleWeekdayValue(prev.weekdays, day),
                      }))
                    }
                  >
                    {translateDynamic('schedules', `weekday.${day}`)}
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}

        {timingKind !== 'manual' ? (
          <label className="schedules-field">
            <span className="schedules-label">{t('fields.timeZone')}</span>
            <Input
              type="text"
              value={timeZone}
              onChange={(e) => setField('timeZone', e.target.value)}
              required
            />
          </label>
        ) : null}
      </div>
    );
  }

  return (
    <fieldset className="schedules-section-card">
      <legend className="schedules-section-heading">{t('sections.schedule')}</legend>

      <div className={timingKind === 'manual' ? undefined : 'schedules-grid-2'}>
        <div className="schedules-field">
          <span className="schedules-label">{t('fields.timingKind')}</span>
          <Select
            value={timingKind}
            onValueChange={(next) => setField('timingKind', next as ScheduleTiming['kind'])}
          >
            <SelectTrigger className="w-full" aria-label={t('fields.timingKind')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent position="popper" align="start">
              <SelectItem value="manual">{t('timing.manual')}</SelectItem>
              <SelectItem value="daily">{t('timing.daily')}</SelectItem>
              <SelectItem value="weekly">{t('timing.weekly')}</SelectItem>
              <SelectItem value="interval">{t('timing.interval')}</SelectItem>
              <SelectItem value="once">{t('timing.once')}</SelectItem>
              <SelectItem value="cron">{t('timing.cron')}</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {timingKind !== 'manual' ? (
          <label className="schedules-field">
            <span className="schedules-label">{t('fields.timeZone')}</span>
            <Input
              type="text"
              className="schedules-mono"
              value={timeZone}
              onChange={(e) => setField('timeZone', e.target.value)}
              required
            />
          </label>
        ) : null}
      </div>

      {timingKind === 'daily' ? (
        <div className="schedules-grid-2">
          <label className="schedules-field">
            <span className="schedules-label">{t('fields.time')}</span>
            <Input
              type="time"
              className="schedules-mono"
              value={time}
              onChange={(e) => setField('time', e.target.value)}
              required
            />
          </label>
          <label className="schedules-field">
            <span className="schedules-label">{t('fields.everyDays')}</span>
            <Input
              type="number"
              className="schedules-mono"
              min={1}
              max={365}
              value={everyDays}
              onChange={(e) => setField('everyDays', Number(e.target.value) || 1)}
            />
          </label>
        </div>
      ) : null}

      {timingKind === 'weekly' ? (
        <div className="schedules-weekly-group">
          <label className="schedules-field">
            <span className="schedules-label">{t('fields.time')}</span>
            <Input
              type="time"
              className="schedules-mono"
              value={time}
              onChange={(e) => setField('time', e.target.value)}
              required
            />
          </label>
          <div className="schedules-field">
            <span className="schedules-label">{t('fields.weekdays')}</span>
            <div className="schedules-weekdays">
              {WEEKDAYS.map((day) => {
                const active = weekdays.includes(day);
                return (
                  <button
                    key={day}
                    type="button"
                    className={active ? 'schedules-day schedules-day-active' : 'schedules-day'}
                    onClick={() =>
                      onChange((prev) => ({
                        ...prev,
                        weekdays: toggleWeekdayValue(prev.weekdays, day),
                      }))
                    }
                    aria-pressed={active}
                  >
                    {t(`weekday.${day}`)}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      ) : null}

      {timingKind === 'interval' ? (
        <label className="schedules-field">
          <span className="schedules-label">{t('fields.everyMinutes')}</span>
          <Input
            type="number"
            className="schedules-mono"
            min={minIntervalMinutes}
            max={525_600}
            value={everyMinutes}
            onChange={(e) => setField('everyMinutes', Number(e.target.value) || 1)}
            required
          />
        </label>
      ) : null}

      {timingKind === 'once' ? (
        <label className="schedules-field">
          <span className="schedules-label">{t('fields.runAt')}</span>
          <Input
            type="datetime-local"
            className="schedules-mono"
            value={runAtLocal}
            onChange={(e) => setField('runAtLocal', e.target.value)}
            required
          />
        </label>
      ) : null}

      {timingKind === 'cron' ? (
        <label className="schedules-field">
          <span className="schedules-label">{t('fields.cron')}</span>
          <Input
            type="text"
            className="schedules-mono"
            value={cronExpression}
            onChange={(e) => setField('cronExpression', e.target.value)}
            placeholder="0 9 * * 1-5"
            required
          />
        </label>
      ) : null}
    </fieldset>
  );
}
