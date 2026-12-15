/**
 * @file 提供音色工作台的删除确认对话框与未保存草稿切换确认对话框。
 * @implementation 使用共享 Dialog 原语与双语词条，初始焦点落在取消按钮，提交中禁用关闭并防止重复确认。
 * @updated 2026-12-16T12:00:00+08:00
 */
import { Loader2, Trash2 } from 'lucide-react';
import { Button } from '@components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@components/ui/dialog';
import { useUiTranslation } from '@/i18n';

export interface StudioDeleteDialogProps {
  presetName: string | null;
  pending: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export function StudioDeleteDialog({
  presetName,
  pending,
  onCancel,
  onConfirm,
}: StudioDeleteDialogProps) {
  const { t } = useUiTranslation('inspector');
  const name = presetName ?? '';
  return (
    <Dialog
      open={presetName !== null}
      onOpenChange={(open) => {
        if (!open && !pending) onCancel();
      }}
    >
      <DialogContent className="w-[min(460px,calc(100%-32px))] max-w-none">
        <DialogHeader>
          <DialogTitle>{t('settings.voiceStudioDeleteDialogTitle', { name })}</DialogTitle>
          <DialogDescription>{t('settings.voiceStudioDeleteDialogDescription')}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button type="button" variant="outline" autoFocus disabled={pending} onClick={onCancel}>
            {t('settings.voiceStudioCancel')}
          </Button>
          <Button type="button" variant="destructive" disabled={pending} onClick={onConfirm}>
            {pending ? (
              <Loader2 className="animate-spin" data-icon="inline-start" aria-hidden="true" />
            ) : (
              <Trash2 data-icon="inline-start" aria-hidden="true" />
            )}
            {pending ? t('settings.voiceStudioDeleting') : t('settings.voiceStudioConfirmDelete')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export interface StudioActivateConflictDialogProps {
  open: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export function StudioActivateConflictDialog({
  open,
  onCancel,
  onConfirm,
}: StudioActivateConflictDialogProps) {
  const { t } = useUiTranslation('inspector');
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onCancel();
      }}
    >
      <DialogContent className="w-[min(480px,calc(100%-32px))] max-w-none">
        <DialogHeader>
          <DialogTitle>{t('settings.voiceStudioActivateTitle')}</DialogTitle>
          <DialogDescription>{t('settings.voiceStudioActivateDescription')}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button type="button" variant="outline" autoFocus onClick={onCancel}>
            {t('settings.voiceStudioCancel')}
          </Button>
          <Button type="button" onClick={onConfirm}>
            {t('settings.voiceStudioActivateConfirm')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
