/**
 * @file 渲染只读顾问与本机全权模式冲突的阻断横幅。
 * @implementation 提供一键切换至受控模式或移除顾问两个直接纠偏操作。
 * @updated 2026-12-11T04:44:00-08:00
 */
import { Button } from '@components/ui/button';
import { useUiTranslation } from '@/i18n';

export function AdvisorConflictBanner({
  onSwitchControlled,
  onRemove,
}: {
  onSwitchControlled: () => void;
  onRemove: () => void;
}) {
  const { t } = useUiTranslation('chat');

  return (
    <div
      role="alert"
      className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning-border bg-warning-soft px-3 py-2 text-xs text-warning-foreground"
    >
      <span>{t('advisors.nativeConflict')}</span>
      <div className="flex items-center gap-1.5">
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-7 px-2 text-xs"
          onClick={onSwitchControlled}
        >
          {t('advisors.switchControlled')}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-7 px-2 text-xs"
          onClick={onRemove}
        >
          {t('advisors.remove')}
        </Button>
      </div>
    </div>
  );
}
