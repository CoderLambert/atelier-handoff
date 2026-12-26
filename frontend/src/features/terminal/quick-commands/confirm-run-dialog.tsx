/**
 * @file 快捷命令执行前二次确认弹窗（项目作用域或标记破坏性的命令）。
 * @implementation 复用 Dialog、Badge 与 Button 原语展示命令预览与作用域标签，确认后再派发执行。
 * @updated 2026-12-26T06:42:00-08:00
 */
import { Play, ShieldAlert } from 'lucide-react';
import type {
  QuickCommandMode,
  QuickCommandPrepareRunResponse,
} from '@shared/terminal/quick-commands';
import { Badge } from '@components/ui/badge';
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
import type { ScopeFilter } from './command-list-view';

export interface PendingConfirm {
  readonly prepared: QuickCommandPrepareRunResponse;
  readonly mode: QuickCommandMode;
}

export interface QuickCommandConfirmDialogProps {
  readonly pendingConfirm: PendingConfirm | null;
  readonly scopeLabel: (scope: ScopeFilter) => string;
  readonly onCancel: () => void;
  readonly onConfirm: (confirm: PendingConfirm) => void;
}

export function QuickCommandConfirmDialog({
  pendingConfirm,
  scopeLabel,
  onCancel,
  onConfirm,
}: QuickCommandConfirmDialogProps) {
  const { t } = useUiTranslation('terminal');

  return (
    <Dialog
      open={Boolean(pendingConfirm)}
      onOpenChange={(next) => {
        if (!next) onCancel();
      }}
    >
      <DialogContent className="w-full max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ShieldAlert className="size-4 text-warning" aria-hidden="true" />
            <span>{t('quickCommands.confirmDialogTitle')}</span>
          </DialogTitle>
          <DialogDescription>{t('quickCommands.confirmDialogDescription')}</DialogDescription>
        </DialogHeader>

        {pendingConfirm && (
          <div className="flex flex-col gap-2 py-2">
            <div className="flex items-center gap-2">
              <span className="text-sm font-medium text-foreground">
                {pendingConfirm.prepared.label}
              </span>
              <Badge variant="outline">{scopeLabel(pendingConfirm.prepared.scope)}</Badge>
              {pendingConfirm.prepared.kind === 'script' && (
                <Badge variant="info">{t('quickCommands.scriptBadge')}</Badge>
              )}
            </div>
            <pre className="max-h-56 overflow-auto rounded-md border border-border bg-muted/40 p-2.5 font-mono text-xs whitespace-pre-wrap text-foreground">
              {pendingConfirm.prepared.preview}
            </pre>
          </div>
        )}

        <DialogFooter>
          <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
            {t('cancel')}
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={() => {
              if (!pendingConfirm) return;
              onConfirm(pendingConfirm);
            }}
          >
            <Play className="size-3.5" aria-hidden="true" />
            <span>{t('quickCommands.confirmRun')}</span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
