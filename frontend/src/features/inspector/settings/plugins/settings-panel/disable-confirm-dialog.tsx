/**
 * @file 禁用包含活跃终端或定时任务插件前的二次确认弹窗。
 * @implementation 展示受影响活跃实例数并提交带 confirm=true 的偏好更新请求。
 * @updated 2026-12-26T06:32:00-08:00
 */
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

export interface PendingConfirmDialog {
  readonly pluginId: string;
  readonly projectId?: string;
  readonly nextEnabled: boolean | null;
  readonly kind: 'terminal' | 'schedules';
  readonly activeCount: number;
}

export interface PluginDisableConfirmDialogProps {
  dialog?: PendingConfirmDialog;
  submitting: boolean;
  onClose(): void;
  onConfirm(): void;
}

export function PluginDisableConfirmDialog({
  dialog,
  submitting,
  onClose,
  onConfirm,
}: PluginDisableConfirmDialogProps) {
  const { t } = useUiTranslation('plugins');
  const { t: wb } = useUiTranslation('workbench');

  return (
    <Dialog
      open={Boolean(dialog)}
      onOpenChange={(open) => {
        if (!open && !submitting) onClose();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {dialog?.kind === 'schedules'
              ? t('confirm.schedulesTitle')
              : t('confirm.terminalTitle')}
          </DialogTitle>
          <DialogDescription>
            {dialog?.kind === 'schedules'
              ? t('confirm.schedulesDescription', { count: dialog.activeCount })
              : t('confirm.terminalDescription', { count: dialog?.activeCount ?? 1 })}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button type="button" variant="outline" disabled={submitting} onClick={onClose}>
            {wb('cancel')}
          </Button>
          <Button
            type="button"
            data-plugin-confirm="true"
            variant={dialog?.kind === 'terminal' ? 'destructive' : 'default'}
            disabled={submitting}
            onClick={onConfirm}
          >
            {dialog?.kind === 'schedules'
              ? t('confirm.schedulesConfirm')
              : t('confirm.terminalConfirm')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
