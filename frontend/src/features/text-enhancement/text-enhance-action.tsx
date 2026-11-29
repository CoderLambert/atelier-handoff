/**
 * @file 显示可放入受控表单的增强、取消和撤销控件。
 * @implementation 复用标准按钮，提供双语可访问名称与错误提示；工具栏支持紧凑图标模式。
 * @updated 2026-11-29T18:30:00+08:00
 */
import { useRef } from 'react';
import { Undo2, WandSparkles, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { translateError, useUiTranslation } from '@/i18n';
import type { useTextEnhancement } from './use-text-enhancement';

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
      <Button
        ref={primary}
        type="button"
        variant="ghost"
        size={compact ? 'icon-xs' : 'sm'}
        className={compact ? 'composer-action-btn' : undefined}
        aria-label={compact ? primaryLabel : undefined}
        title={primaryLabel}
        disabled={!action.pending && !action.canEnhance}
        onClick={action.pending ? action.cancel : () => void action.enhance()}
      >
        {action.pending ? (
          <X data-icon={compact ? undefined : 'inline-start'} aria-hidden="true" />
        ) : (
          <WandSparkles data-icon={compact ? undefined : 'inline-start'} aria-hidden="true" />
        )}
        {compact ? null : primaryLabel}
      </Button>
      {action.canUndo ? (
        <Button
          type="button"
          variant="ghost"
          size={compact ? 'icon-xs' : 'sm'}
          className={compact ? 'composer-action-btn' : undefined}
          aria-label={compact ? undoLabel : undefined}
          title={undoLabel}
          onClick={() => {
            primary.current?.focus();
            action.undo();
          }}
        >
          <Undo2 data-icon={compact ? undefined : 'inline-start'} aria-hidden="true" />
          {compact ? null : undoLabel}
        </Button>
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
