/**
 * @file 显示可放入受控表单的增强、取消和撤销控件。
 * @implementation 使用语义化的 Sparkles 图标，在增强中展示旋转加载与状态胶囊，完成后提供清晰的一键撤销入口。
 * @updated 2026-12-29T22:40:00-08:00
 */
import { useRef } from 'react';
import { Loader2, Sparkles, Undo2, X } from 'lucide-react';
import { Button } from '@components/ui/button';
import { translateError, useUiTranslation } from '@/i18n';
import type { useTextEnhancement } from './use-text-enhancement';
import { AppTooltip } from '@components/ui/tooltip';

export function TextEnhanceAction({
  action,
  compact = false,
}: {
  action: ReturnType<typeof useTextEnhancement>;
  compact?: boolean;
}) {
  const { t } = useUiTranslation('common');
  const primary = useRef<HTMLButtonElement>(null);
  const primaryLabel = t(action.pending ? 'enhancement.cancel' : 'enhancement.start');
  const undoLabel = t('enhancement.undo');

  return (
    <div className="flex flex-wrap items-center gap-1">
      {compact && action.pending ? (
        <div className="composer-enhance-pending">
          <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
          <span>{t('enhancement.pendingShort')}</span>
          <AppTooltip content={primaryLabel}>
            <Button
              ref={primary}
              type="button"
              variant="ghost"
              size="icon-xs"
              className="composer-enhance-cancel"
              aria-label={primaryLabel}
              onClick={action.cancel}
            >
              <X className="size-3" aria-hidden="true" />
            </Button>
          </AppTooltip>
        </div>
      ) : (
        <AppTooltip content={primaryLabel}>
          <Button
            ref={primary}
            type="button"
            variant="ghost"
            size={compact ? 'icon-xs' : 'sm'}
            className={compact ? 'composer-action-btn' : undefined}
            aria-label={compact ? primaryLabel : undefined}
            disabled={!action.pending && !action.canEnhance}
            onClick={action.pending ? action.cancel : () => void action.enhance()}
          >
            {action.pending ? (
              <Loader2
                className="animate-spin"
                data-icon={compact ? undefined : 'inline-start'}
                aria-hidden="true"
              />
            ) : (
              <Sparkles data-icon={compact ? undefined : 'inline-start'} aria-hidden="true" />
            )}
            {compact ? null : primaryLabel}
          </Button>
        </AppTooltip>
      )}
      {action.canUndo ? (
        <AppTooltip content={undoLabel}>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className={compact ? 'composer-enhance-undo-pill' : undefined}
            aria-label={undoLabel}
            onClick={() => {
              primary.current?.focus();
              action.undo();
            }}
          >
            <Undo2
              className={compact ? 'size-3' : undefined}
              data-icon={compact ? undefined : 'inline-start'}
              aria-hidden="true"
            />
            {compact ? t('enhancement.undoShort') : undoLabel}
          </Button>
        </AppTooltip>
      ) : null}
      <span role="status" className="sr-only">
        {action.pending ? t('enhancement.pending') : action.canUndo ? t('enhancement.applied') : ''}
      </span>
      {action.error ? (
        <span role="alert" className="text-xs text-destructive">
          {translateError(action.error.cause, t('enhancement.failed'))}
        </span>
      ) : null}
    </div>
  );
}
