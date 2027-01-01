/**
 * @file 提供共享对话框及其可访问关闭操作。
 * @implementation 组合 Radix 控件，标记原生网页避让的遮罩并读取关闭文案。
 * @updated 2027-01-02T00:00:00+08:00
 */
import { useUiTranslation } from '@/i18n';
import * as Primitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import type { ComponentProps } from 'react';
import { Button } from './button';
import { cn } from './utils';

export const Dialog = Primitive.Root;
export const DialogTrigger = Primitive.Trigger;
export const DialogClose = Primitive.Close;
export const DialogPortal = Primitive.Portal;

export function DialogContent({
  className,
  children,
  showCloseButton = true,
  ...props
}: ComponentProps<typeof Primitive.Content> & { showCloseButton?: boolean }) {
  const { t } = useUiTranslation('inspector');
  return (
    <DialogPortal>
      <Primitive.Overlay
        data-slot="dialog-overlay"
        className="react-dialog-overlay fixed inset-0 z-(--z-dialog)"
      />
      <Primitive.Content className={cn('react-dialog fixed z-(--z-dialog)', className)} {...props}>
        {children}
        {showCloseButton ? (
          <DialogClose asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              className="react-dialog-dismiss"
              aria-label={t('dialog.close')}
            >
              <X aria-hidden="true" />
            </Button>
          </DialogClose>
        ) : null}
      </Primitive.Content>
    </DialogPortal>
  );
}
export function DialogHeader({ className, ...props }: ComponentProps<'header'>) {
  return <header className={cn('react-dialog-header', className)} {...props} />;
}
export function DialogFooter({ className, ...props }: ComponentProps<'footer'>) {
  return <footer className={cn('dialog-actions', className)} {...props} />;
}
export function DialogTitle({ className, ...props }: ComponentProps<typeof Primitive.Title>) {
  return <Primitive.Title className={cn('text-lg font-semibold', className)} {...props} />;
}
export function DialogDescription({
  className,
  ...props
}: ComponentProps<typeof Primitive.Description>) {
  return (
    <Primitive.Description className={cn('text-sm  text-muted-foreground', className)} {...props} />
  );
}
