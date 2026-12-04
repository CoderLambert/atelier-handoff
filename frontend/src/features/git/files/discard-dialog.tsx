/**
 * @file 提供丢弃 Git 变更文件的二次确认对话框。
 * @implementation 展示待丢弃目标列表、重命名来源与层级说明，并在关闭时将焦点归还触发按钮或工具栏。
 * @updated 2026-12-04T06:36:00Z
 */
import type { RefObject } from 'react';
import { Trash2 } from 'lucide-react';
import { Button } from '@components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@components/ui/dialog';
import { translateError, useUiTranslation } from '@/i18n';
import type { GitFile, GitFileDiscardRequest } from '@shared/git/git-workbench';
import { fileChangeCode } from './view-helpers';

export function GitDiscardConfirmDialog({
  targets,
  files,
  discarding,
  error,
  discardDescription,
  discardTriggerRef,
  toolbarRef,
  onClose,
  onConfirm,
}: {
  targets: GitFileDiscardRequest['targets'];
  files: readonly GitFile[];
  discarding: boolean;
  error?: unknown;
  discardDescription: (layer: GitFileDiscardRequest['targets'][number]['layer']) => string;
  discardTriggerRef: RefObject<HTMLButtonElement | null>;
  toolbarRef: RefObject<HTMLDivElement | null>;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const { t } = useUiTranslation('git');

  return (
    <Dialog open onOpenChange={(open) => !discarding && !open && onClose()}>
      <DialogContent
        className="max-w-md"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          const button = discardTriggerRef.current;
          (button?.isConnected && !button.disabled ? button : toolbarRef.current)?.focus({
            preventScroll: true,
          });
        }}
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Trash2 className="w-4 h-4 text-destructive" aria-hidden="true" />
            <span>{t('files.discardConfirmTitle')}</span>
          </DialogTitle>
          <DialogDescription className="text-xs pt-2 leading-relaxed">
            {t('files.discardConfirmDesc')}
          </DialogDescription>
        </DialogHeader>

        <ul className="flex max-h-40 flex-col gap-2 overflow-y-auto rounded bg-muted/40 p-2 text-xs">
          {targets.map(({ path, layer }) => {
            const rename = files.find(
              (file) => file.path === path && fileChangeCode(file, layer) === 'R',
            )?.previousPath;
            return (
              <li key={layer + ':' + path}>
                <div className="font-mono break-all">{rename ? rename + ' → ' + path : path}</div>
                <div className="text-muted-foreground">{discardDescription(layer)}</div>
              </li>
            );
          })}
        </ul>
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {translateError(error, t('files.discardFailed'))}
          </p>
        ) : null}

        <DialogFooter className="mt-4 gap-2">
          <Button type="button" variant="outline" size="sm" disabled={discarding} onClick={onClose}>
            {t('actions.cancel')}
          </Button>
          <Button
            type="button"
            variant="destructive"
            size="sm"
            disabled={discarding}
            onClick={onConfirm}
          >
            {discarding ? t('files.discarding') : t('files.discard')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
