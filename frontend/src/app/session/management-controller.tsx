/**
 * @file 管理会话重命名、归档、恢复与删除弹窗及提交流程。
 * @implementation 删除使用独立的服务端预览确认流程；其他动作保留自己的表单状态和焦点恢复。
 * @updated 2026-11-30T15:20:00+08:00
 */
import { useRef, useState } from 'react';
import type { Session } from '@shared/types';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { SessionDeletionDialog } from '@/features/session-deletion/session-deletion-dialog';
import { translateError, useUiTranslation } from '@/i18n';
import { useUpdateSession } from '@/use-query/sessions/use-update-session';
import { useWorkspaceCache } from '@/use-query/workspace/use-workspace-cache';
import type { SessionAction } from '../types';

const sessionActions = {
  rename: 'session.rename',
  archive: 'session.archive',
  restore: 'session.restore',
} as const;

export interface SessionActionRequest {
  type: SessionAction;
  session: Session;
  trigger: HTMLElement | null;
}

export function SessionManagementController({
  request,
  onOpenSession,
  onClose,
  getDeletionFallbackFocus,
}: {
  request?: SessionActionRequest;
  getDeletionFallbackFocus: () => HTMLElement | null;
  onOpenSession: (id?: string) => void;
  onClose: () => void;
}) {
  const { t } = useUiTranslation('workbench');
  if (!request) return null;
  if (request.type === 'delete') {
    return (
      <SessionDeletionDialog
        key={request.session.id}
        id={request.session.id}
        title={request.session.title}
        actionLabel={t('session.delete')}
        cancelLabel={t('cancel')}
        trigger={request.trigger}
        onClose={onClose}
        fallbackFocus={getDeletionFallbackFocus}
      />
    );
  }
  return (
    <SessionEditDialog
      key={`${request.type}:${request.session.id}`}
      request={request}
      onOpenSession={onOpenSession}
      onClose={onClose}
    />
  );
}

function SessionEditDialog({
  request: { type, session: target, trigger },
  onOpenSession,
  onClose,
}: {
  request: SessionActionRequest;
  onOpenSession: (id?: string) => void;
  onClose: () => void;
}) {
  const { t } = useUiTranslation('workbench');
  const cache = useWorkspaceCache();
  const updateSession = useUpdateSession();
  const [title, setTitle] = useState(target.title);
  const [managingSession, setManagingSession] = useState(false);
  const [managementError, setManagementError] = useState('');
  const managingLock = useRef(false);
  if (type === 'delete') return null;
  const actionLabel = t(sessionActions[type]);

  async function manageSession() {
    if (managingLock.current) return;
    managingLock.current = true;
    setManagingSession(true);
    setManagementError('');
    try {
      if (type === 'restore') {
        const { workspace } = await cache.fetchSessionSnapshot(target.id);
        if (workspace && workspace.state !== 'ready') {
          onOpenSession(target.id);
          onClose();
          return;
        }
      }
      await updateSession.mutateAsync({
        id: target.id,
        ...(type === 'rename'
          ? { title: title.trim() }
          : { status: type === 'archive' ? 'archived' : 'active' }),
      });
      void cache.revalidateSession(target.id);
      if (target.projectId) cache.invalidateProjectGit(target.projectId);
      onClose();
      await cache.invalidateBootstrap();
    } catch (error) {
      setManagementError(translateError(error, t('session.actionFailed')));
    } finally {
      managingLock.current = false;
      setManagingSession(false);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !managingSession) onClose();
      }}
    >
      <DialogContent
        onCloseAutoFocus={(event) => {
          if (trigger?.isConnected) {
            event.preventDefault();
            trigger.focus({ preventScroll: true });
          }
        }}
      >
        <DialogHeader>
          <DialogTitle>{actionLabel}</DialogTitle>
          <DialogDescription>{target.title}</DialogDescription>
        </DialogHeader>
        {type === 'rename' ? (
          <label className="grid gap-2">
            {t('session.name')}
            <Input
              className="field"
              value={title}
              maxLength={160}
              onChange={(event) => setTitle(event.target.value)}
            />
          </label>
        ) : null}
        {managementError ? (
          <p role="alert" className="text-sm text-destructive">
            {managementError}
          </p>
        ) : null}
        <div className="dialog-actions">
          <Button variant="secondary" disabled={managingSession} onClick={onClose}>
            {t('cancel')}
          </Button>
          <Button
            disabled={managingSession || (type === 'rename' && !title.trim())}
            onClick={() => void manageSession()}
          >
            {actionLabel}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
