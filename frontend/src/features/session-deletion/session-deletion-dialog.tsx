/**
 * @file 提供会话删除预览与二次确认弹窗组件。
 * @implementation 展示受影响的子会话、工作树及附件清理清单，并触发带令牌校验的删除操作。
 * @updated 2026-12-04T09:28:00Z
 */
import { useRef } from 'react';
import type { SessionDeletionImpact } from '@shared/sessions/session-deletion';
import { Button } from '@components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@components/ui/dialog';
import { useConfirmSessionDeletion } from './hooks/use-confirm-session-deletion';
import { useSessionDeletionText } from './text';

const groups = ['blocker', 'detach', 'retain', 'delete'] as const;

export function SessionDeletionDialog({
  id,
  parentId,
  title,
  actionLabel,
  cancelLabel,
  trigger,
  onClose,
  onPendingChange,
  fallbackFocus,
}: {
  id: string;
  parentId?: string;
  title: string;
  actionLabel: string;
  cancelLabel: string;
  trigger: HTMLElement | null;
  onClose: () => void;
  onPendingChange?: (pending: boolean) => void;
  fallbackFocus?: () => HTMLElement | null;
}) {
  const { text, impactText, number } = useSessionDeletionText();
  const cancel = useRef<HTMLButtonElement>(null);
  const { preview, pending, failure, canConfirm, confirm, isConfirming } =
    useConfirmSessionDeletion(id, parentId);
  const classified: Record<SessionDeletionImpact['kind'], SessionDeletionImpact[]> = {
    blocker: [],
    detach: [],
    retain: [],
    delete: [],
  };
  const childNames = new Map<string, string>();
  for (const impact of preview.data?.impacts ?? []) {
    classified[impact.kind].push(impact);
    if (impact.code === 'side_chat' && impact.label)
      childNames.set(impact.sessionId, labelOf(impact) ?? impact.sessionId);
  }

  function labelOf(impact: SessionDeletionImpact) {
    return impact.code === 'side_chat' && impact.label === '侧聊'
      ? impact.sessionId
      : impact.label || impact.referenceId;
  }
  const failureCode = failure && 'code' in failure ? failure.code : undefined;

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !isConfirming()) onClose();
      }}
    >
      <DialogContent
        className="flex flex-col overflow-hidden"
        showCloseButton={!pending}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          cancel.current?.focus();
        }}
        onCloseAutoFocus={(event) => {
          const target = trigger?.isConnected ? trigger : fallbackFocus?.();
          if (target?.isConnected) {
            event.preventDefault();
            target.focus({ preventScroll: true });
          }
        }}
      >
        <DialogHeader className="shrink-0">
          <DialogTitle>{actionLabel}</DialogTitle>
          <DialogDescription className="break-words">
            <bdi>{title}</bdi>
            <span className="block">{text('irreversible')}</span>
          </DialogDescription>
        </DialogHeader>
        <div className="flex min-h-0 flex-col gap-4 overflow-auto text-sm">
          {failure && (
            <p role="alert" className="text-destructive">
              {text(
                failureCode === 'SESSION_DELETION_CHANGED'
                  ? 'changed'
                  : failureCode === 'SESSION_DELETION_BLOCKED'
                    ? 'blocked'
                    : 'failure',
              )}
            </p>
          )}
          {pending && <p role="status">{text('submitting')}</p>}
          {(preview.isPending || preview.isFetching || preview.isPaused) && (
            <p role="status">{text('previewLoading')}</p>
          )}
          {preview.isError && (
            <p role="alert" className="text-destructive">
              {text('previewFailed')}
            </p>
          )}
          {preview.isSuccess && !preview.data.impacts.length && <p>{text('empty')}</p>}
          {groups.map(
            (kind) =>
              classified[kind].length > 0 && (
                <section key={kind} className="flex flex-col gap-1">
                  <h3 className="font-semibold">{text(kind)}</h3>
                  {kind === 'blocker' && <p>{text('blockerHelp')}</p>}
                  <ul className="list-disc pl-5">
                    {classified[kind].map((impact, index) => {
                      const label =
                        labelOf(impact) ??
                        (impact.code === 'side_chat' ? impact.sessionId : undefined);
                      const subject =
                        impact.sessionId !== id && impact.code !== 'side_chat'
                          ? (childNames.get(impact.sessionId) ?? impact.sessionId)
                          : undefined;
                      return (
                        <li key={index} className="break-words">
                          {impactText(impact.code)}
                          {impact.count !== undefined && <> ({number.format(impact.count)})</>}
                          {label && (
                            <>
                              {' '}
                              · <bdi>{label}</bdi>
                            </>
                          )}
                          {subject && (
                            <>
                              {' '}
                              · <bdi>{subject}</bdi>
                            </>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ),
          )}
          {(preview.isError || preview.isSuccess) && (
            <Button
              className="self-start"
              type="button"
              variant="outline"
              size="sm"
              disabled={pending || preview.isFetching || preview.isPaused}
              onClick={() => void preview.refetch()}
            >
              {text('refresh')}
            </Button>
          )}
        </div>
        <DialogFooter className="shrink-0">
          <Button
            ref={cancel}
            type="button"
            variant="secondary"
            disabled={pending}
            onClick={onClose}
          >
            {cancelLabel}
          </Button>
          <Button
            type="button"
            variant="destructive"
            disabled={!canConfirm}
            onClick={() => void confirm(onPendingChange)}
          >
            {actionLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
