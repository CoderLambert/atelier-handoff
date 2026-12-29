/**
 * @file 提供手动输入上游模型 ID 的模态对话框。
 * @implementation 负责手动模型 ID 的格式与 Magpie 启用状态校验，支持回车快捷确认并在关闭后恢复触发按钮焦点。
 * @updated 2026-12-29T01:26:00-08:00
 */
import type { RefObject } from 'react';
import { useUiTranslation } from '@/i18n';
import { Button } from '@components/ui/button';
import { Input } from '@components/ui/input';
import { cn } from '@components/ui/utils';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@components/ui/dialog';

export function ManualModelDialog({
  id,
  open,
  disabled,
  value,
  error,
  valid,
  triggerRef,
  onOpenChange,
  onValueChange,
  onConfirm,
}: {
  id: string;
  open: boolean;
  disabled: boolean;
  value: string;
  error: string;
  valid: boolean;
  triggerRef: RefObject<HTMLButtonElement | null>;
  onOpenChange: (open: boolean) => void;
  onValueChange: (value: string) => void;
  onConfirm: () => void;
}) {
  const { t } = useUiTranslation('chat');

  return (
    <Dialog open={open && !disabled} onOpenChange={onOpenChange}>
      <DialogContent
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          triggerRef.current?.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>{t('model.manualTitle')}</DialogTitle>
          <DialogDescription>{t('model.manualDescription')}</DialogDescription>
        </DialogHeader>
        <label className="flex flex-col gap-1" data-invalid={Boolean(error)}>
          <span className="text-sm">{t('model.id')}</span>
          <Input
            id={`${id}-manual`}
            value={value}
            disabled={disabled}
            autoComplete="off"
            spellCheck={false}
            className="chat-field"
            aria-invalid={Boolean(error)}
            aria-describedby={`${id}-manual-help`}
            onChange={(event) => onValueChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
              event.preventDefault();
              event.stopPropagation();
              if (valid) onConfirm();
            }}
          />
        </label>
        <p
          id={`${id}-manual-help`}
          className={cn('text-sm', error ? 'text-destructive' : 'text-muted-foreground')}
          role={error ? 'alert' : undefined}
        >
          {error || t('model.idHelp')}
        </p>
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline">{t('model.cancel')}</Button>
          </DialogClose>
          <Button disabled={disabled || !valid} onClick={onConfirm}>
            {t('model.use')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
