/**
 * @file 提供播报设置底部的粘性保存栏。
 * @implementation 汇总未保存修改数、保存错误与成功提示，并提供恢复已保存与保存更改动作。
 * @updated 2026-12-16T12:00:00+08:00
 */
import { Check, Loader2, RotateCcw } from 'lucide-react';
import { Button } from '@components/ui/button';
import { useUiTranslation } from '@/i18n';

export interface TtsSaveBarProps {
  dirtyCount: number;
  saving: boolean;
  errorText: string | null;
  savedNotice: boolean;
  onRestore: () => void;
}

export function TtsSaveBar({
  dirtyCount,
  saving,
  errorText,
  savedNotice,
  onRestore,
}: TtsSaveBarProps) {
  const { t } = useUiTranslation('inspector');
  return (
    <div className="settings-save-bar">
      <div className="settings-save-feedback" aria-live="polite">
        {errorText ? (
          <p className="settings-error" role="alert">
            {errorText}
          </p>
        ) : savedNotice ? (
          <p className="settings-saved" role="status">
            <Check aria-hidden="true" />
            {t('settings.voiceTtsSaved')}
          </p>
        ) : dirtyCount > 0 ? (
          <p role="status">{t('settings.voiceUnsavedCount', { count: dirtyCount })}</p>
        ) : null}
      </div>
      <div className="voice-summary-actions">
        {dirtyCount > 0 ? (
          <Button type="button" variant="outline" size="sm" onClick={onRestore} disabled={saving}>
            <RotateCcw data-icon="inline-start" aria-hidden="true" />
            {t('settings.voiceTtsDiscardChanges')}
          </Button>
        ) : null}
        <Button type="submit" size="sm" disabled={saving}>
          {saving ? (
            <Loader2 className="animate-spin" data-icon="inline-start" aria-hidden="true" />
          ) : null}
          {t('settings.voiceTtsSave')}
        </Button>
      </div>
    </div>
  );
}
