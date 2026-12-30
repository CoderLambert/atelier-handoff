/**
 * @file 管理单条侧聊的上下文提示及会话操作。
 * @implementation 确认模式、工作树、转正或删除操作，并等待当前会话闲置。
 * @updated 2026-12-29T22:40:00-08:00
 */
import { useRef, useState } from 'react';
import { Ellipsis, GitBranch, ShieldCheck } from 'lucide-react';
import type { SideChatInfo } from '@shared/sessions/side-chat';
import type { Snapshot } from '@/api/types';
import { Button } from '@components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@components/ui/dropdown-menu';
import { DevelopmentWorktreeForm } from '@features/git';
import { translateError, useUiTranslation } from '@/i18n';
import { useGitOverview } from '@/use-query/git/use-git-overview';
import { useCreateSideChatWorktree } from '@/use-query/side-chats/use-create-side-chat-worktree';
import { SessionDeletionDialog } from '@features/session-deletion';
import { useSideChatTitle } from './use-side-chat-title';
import { usePromoteSideChat } from '@/use-query/side-chats/use-promote-side-chat';
import { useUpdateSideChat } from '@/use-query/side-chats/use-update-side-chat';
import { AppTooltip } from '@components/ui/tooltip';

const actionTitles = {
  project: 'sideChat.enableProject',
  discussion: 'sideChat.switchDiscussion',
  promote: 'sideChat.promote',
  delete: 'sideChat.delete',
  worktree: 'sideChat.createWorktree',
} as const;
const actionDescriptions = {
  project: 'sideChat.projectHelp',
  discussion: 'sideChat.switchDiscussionHelp',
  promote: 'sideChat.promoteHelp',
  worktree: 'sideChat.worktreeRequired',
} as const;
type Action = keyof typeof actionTitles;

export function SideChatThreadSettings({
  thread,
  snapshot,
  busy,
  parentWorkspaceId,
  onOpenSession,
  onConfiguring,
  getDeletionFallbackFocus,
}: {
  thread: SideChatInfo;
  snapshot: Snapshot;
  busy: boolean;
  parentWorkspaceId?: string;
  onOpenSession: (sessionId: string) => void;
  onConfiguring: (busy: boolean) => void;
  getDeletionFallbackFocus: () => HTMLElement | null;
}) {
  const { t } = useUiTranslation('chat');
  const [action, setAction] = useState<Action>();
  const [error, setError] = useState('');
  const [configuring, setConfiguring] = useState(false);
  const lock = useRef(false);
  const { parentSessionId, sessionId, projectId, mode } = thread;
  const update = useUpdateSideChat(parentSessionId);
  const menuTrigger = useRef<HTMLButtonElement>(null);
  const pendingDelete = useRef(false);
  const titleOf = useSideChatTitle();
  const promote = usePromoteSideChat(parentSessionId);
  const hasWorktree = snapshot.workspace?.mode === 'linked' && snapshot.workspace.state === 'ready';
  const modeAction = mode === 'discussion' ? 'project' : 'discussion';
  const contextLabel =
    thread.contextState === 'none'
      ? 'sideChat.contextNone'
      : thread.contextState === 'limited'
        ? 'sideChat.contextLimited'
        : 'sideChat.contextReady';

  function reportConfiguring(value: boolean) {
    setConfiguring(value);
    onConfiguring(value);
  }

  function select(next: Action) {
    setError('');
    setAction(next);
  }

  async function confirm(next: Exclude<Action, 'worktree' | 'delete'>) {
    if (busy || lock.current) return;
    lock.current = true;
    setError('');
    reportConfiguring(true);
    try {
      if (next === 'promote') {
        const { session } = await promote.mutateAsync(sessionId);
        onOpenSession(session.id);
      } else {
        await update.mutateAsync({ childId: sessionId, mode: next });
      }
      setAction(undefined);
    } catch (failure) {
      setError(translateError(failure, t('sideChat.actionFailed')));
    } finally {
      lock.current = false;
      reportConfiguring(false);
    }
  }

  return (
    <>
      <div className="side-chat-context">
        <div className="min-w-0">
          <p className="text-xs font-medium">{t(contextLabel)}</p>
          <p className="text-xs text-muted-foreground">
            {t(
              busy
                ? 'sideChat.busyHint'
                : mode === 'discussion'
                  ? 'sideChat.discussionHelp'
                  : hasWorktree
                    ? 'sideChat.projectShortHelp'
                    : 'sideChat.worktreeRequired',
            )}
          </p>
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-1">
          <AppTooltip content={t(actionDescriptions[modeAction])}>
            <Button
              type="button"
              variant="outline"
              size="xs"
              disabled={busy || configuring}
              onClick={() => select(modeAction)}
            >
              <ShieldCheck aria-hidden="true" />
              {t(mode === 'discussion' ? 'sideChat.enableProject' : 'sideChat.projectMode')}
            </Button>
          </AppTooltip>
          {mode === 'project' && !hasWorktree && (
            <AppTooltip content={t('sideChat.createWorktree')}>
              <Button
                type="button"
                variant="outline"
                size="icon-xs"
                aria-label={t('sideChat.createWorktree')}
                disabled={busy || configuring}
                onClick={() => select('worktree')}
              >
                <GitBranch aria-hidden="true" />
              </Button>
            </AppTooltip>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <AppTooltip content={t('sideChat.actions')}>
                <Button
                  ref={menuTrigger}
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  aria-label={t('sideChat.actions')}
                >
                  <Ellipsis aria-hidden="true" />
                </Button>
              </AppTooltip>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="end"
              onCloseAutoFocus={() => {
                if (pendingDelete.current) {
                  pendingDelete.current = false;
                  queueMicrotask(() => select('delete'));
                }
              }}
            >
              <DropdownMenuItem disabled={busy || configuring} onSelect={() => select('promote')}>
                {t('sideChat.promote')}
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={configuring}
                className="text-destructive"
                onSelect={() => {
                  pendingDelete.current = true;
                }}
              >
                {t('sideChat.delete')}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
      {action === 'delete' && (
        <SessionDeletionDialog
          key={sessionId}
          id={sessionId}
          parentId={parentSessionId}
          title={titleOf(thread)}
          actionLabel={t('sideChat.delete')}
          cancelLabel={t('sideChat.cancel')}
          trigger={menuTrigger.current}
          onClose={() => setAction(undefined)}
          onPendingChange={reportConfiguring}
          fallbackFocus={getDeletionFallbackFocus}
        />
      )}
      <Dialog
        open={Boolean(action && action !== 'delete')}
        onOpenChange={(open) => {
          if (!open && !configuring) setAction(undefined);
        }}
      >
        <DialogContent>
          {action && action !== 'delete' && (
            <>
              <DialogHeader>
                <DialogTitle>{t(actionTitles[action])}</DialogTitle>
                <DialogDescription>{t(actionDescriptions[action])}</DialogDescription>
              </DialogHeader>
              {action === 'worktree' ? (
                <SideChatWorktree
                  {...{ parentSessionId, sessionId, projectId, parentWorkspaceId }}
                  onClose={() => setAction(undefined)}
                  onBusy={reportConfiguring}
                />
              ) : (
                <>
                  {error && (
                    <p role="alert" className="text-sm text-destructive">
                      {error}
                    </p>
                  )}
                  {busy && (
                    <p role="status" className="text-sm">
                      {t('sideChat.busyHint')}
                    </p>
                  )}
                  <div className="dialog-actions">
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={configuring}
                      onClick={() => setAction(undefined)}
                    >
                      {t('sideChat.cancel')}
                    </Button>
                    <Button
                      type="button"
                      disabled={busy || configuring}
                      onClick={() => void confirm(action)}
                    >
                      {t(actionTitles[action])}
                    </Button>
                  </div>
                </>
              )}
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

function SideChatWorktree({
  parentSessionId,
  sessionId,
  projectId,
  parentWorkspaceId,
  onClose,
  onBusy,
}: {
  parentSessionId: string;
  sessionId: string;
  projectId: string;
  parentWorkspaceId?: string;
  onClose: () => void;
  onBusy: (busy: boolean) => void;
}) {
  const { t } = useUiTranslation('chat');
  const { t: tGit } = useUiTranslation('git');
  const { overview } = useGitOverview(projectId);
  const create = useCreateSideChatWorktree(parentSessionId, sessionId, projectId);
  if (overview.isPending) return <p role="status">{t('sideChat.loading')}</p>;
  if (overview.isError)
    return <p role="alert">{translateError(overview.error, t('sideChat.actionFailed'))}</p>;
  if (overview.data.isRepository === false)
    return <p role="alert">{tGit('errors.notRepository')}</p>;
  return (
    <DevelopmentWorktreeForm
      projectId={projectId}
      sourceWorktreeId={parentWorkspaceId}
      branches={overview.data.branches}
      linkedOnly
      create={create}
      onBack={onClose}
      onCreated={onClose}
      onBusy={onBusy}
    />
  );
}
