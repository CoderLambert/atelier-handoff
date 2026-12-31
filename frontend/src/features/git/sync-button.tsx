/**
 * @file 提供顶部工具栏的智能远端同步组合按钮与操作菜单。
 * @implementation 按宽度呈现同步操作，共用面板动作和确认流程，脏工作区确认变基拉取后由 Git 自动暂存。
 * @updated 2027-01-01T00:58:00+08:00
 */
import { useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CloudDownload,
  Ellipsis,
  CloudUpload,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import { AppTooltip } from '@components/ui/tooltip';
import { Button } from '@components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@components/ui/dropdown-menu';
import { useUiTranslation } from '@/i18n';
import { usePanelActionHandlers } from '@/app/quick-actions/panel-action-runtime';
import { resolveDesktopGitBridge as desktopGitBridge } from '@/desktop-rpc/git';
import type { GitRepoStatus } from '@shared/desktop/git';

export function isGitSyncActionReady(options: {
  hasBridge: boolean;
  cwd?: string;
  status: GitRepoStatus | null;
  isSyncing: boolean;
}): boolean {
  if (!options.hasBridge) return true;
  return Boolean(options.cwd) && options.status !== null && !options.isSyncing;
}

export interface GitSyncButtonProps {
  projectId?: string;
  cwd?: string;
  status: GitRepoStatus | null;
  onRefreshAll: () => void;
  showToast: (message: string, type?: 'success' | 'error', stderr?: string) => void;
}

export function GitSyncButton({
  projectId,
  cwd,
  status,
  onRefreshAll,
  showToast,
}: GitSyncButtonProps) {
  const { t } = useUiTranslation('git');
  const [isSyncing, setIsSyncing] = useState(false);
  const [showForcePushDialog, setShowForcePushDialog] = useState(false);
  const [autoStashAction, setAutoStashAction] = useState<'pull' | 'sync' | 'pull-rebase' | null>(
    null,
  );

  const bridge = desktopGitBridge();

  const upstream = status?.upstream;
  const ahead = status?.ahead ?? 0;
  const behind = status?.behind ?? 0;
  const isDirty = Boolean(status?.isDirty);

  const disabled = !bridge || !cwd || isSyncing;
  const pullLabel = behind > 0 ? t('sync.pull', { count: behind }) : t('action.pull');
  const pushLabel = !upstream
    ? t('sync.publish')
    : ahead > 0
      ? t('sync.push', { count: ahead })
      : t('action.push');
  const PushIcon = upstream ? ArrowUp : CloudUpload;
  const canSync = Boolean(upstream && behind > 0 && ahead > 0);

  // 执行核心同步操作
  const runOperation = async (
    action: 'publish' | 'fetch' | 'pull' | 'pull-rebase' | 'push' | 'sync' | 'force-push',
    autoStash = false,
  ) => {
    if (!bridge || !cwd || isSyncing) return;
    setIsSyncing(true);

    try {
      if (action === 'publish') {
        const res = await bridge.push(cwd, {
          setUpstream: true,
          remote: 'origin',
          branch: status?.currentBranch || 'HEAD',
        });
        if (res.success) {
          showToast(t('sync.publishDone', { branch: status?.currentBranch ?? 'HEAD' }), 'success');
          onRefreshAll();
        } else {
          showToast(t('sync.publishFailed'), 'error', res.stderr);
        }
      } else if (action === 'fetch') {
        const res = await bridge.fetch(cwd);
        if (res.success) {
          showToast(t('sync.fetchDone'), 'success');
          onRefreshAll();
        } else {
          showToast(t('sync.fetchFailed'), 'error', res.stderr);
        }
      } else if (action === 'pull') {
        const res = await bridge.pull(cwd);
        if (res.success) {
          showToast(t('sync.pullDone'), 'success');
          onRefreshAll();
        } else {
          showToast(t('sync.pullFailed'), 'error', res.stderr);
        }
      } else if (action === 'pull-rebase') {
        const res = await bridge.pull(
          cwd,
          autoStash ? { rebase: true, autoStash: true } : { rebase: true },
        );
        if (res.success) {
          showToast(t('sync.pullRebaseDone'), 'success');
          onRefreshAll();
        } else {
          showToast(t('sync.pullRebaseFailed'), 'error', res.stderr);
        }
      } else if (action === 'push') {
        const res = await bridge.push(cwd);
        if (res.success) {
          showToast(t('sync.pushDone', { count: ahead || 1 }), 'success');
          onRefreshAll();
        } else {
          showToast(t('sync.pushFailed'), 'error', res.stderr);
        }
      } else if (action === 'sync') {
        const pullRes = await bridge.pull(cwd);
        if (!pullRes.success) {
          showToast(t('sync.syncPullFailed'), 'error', pullRes.stderr);
          return;
        }
        const pushRes = await bridge.push(cwd);
        if (pushRes.success) {
          showToast(t('sync.syncDone'), 'success');
          onRefreshAll();
        } else {
          showToast(t('sync.syncPushFailed'), 'error', pushRes.stderr);
        }
      } else if (action === 'force-push') {
        const res = await bridge.push(cwd, { forceWithLease: true });
        if (res.success) {
          showToast(t('sync.forcePushDone'), 'success');
          onRefreshAll();
        } else {
          showToast(t('sync.forcePushFailed'), 'error', res.stderr);
        }
      }
    } catch (err) {
      showToast(
        t('sync.operationError'),
        'error',
        err instanceof Error ? err.message : String(err),
      );
    } finally {
      setIsSyncing(false);
    }
  };

  const ensureBridge = () => {
    if (bridge && cwd) return true;
    showToast(t('action.desktopBridgeUnavailable'), 'error');
    return false;
  };

  const { run: runPanelAction } = usePanelActionHandlers('atelier.git', {
    projectId,
    ready: isGitSyncActionReady({ hasBridge: Boolean(bridge), cwd, status, isSyncing }),
    handlers: {
      pull: () => {
        if (!ensureBridge()) return;
        if (isDirty) setAutoStashAction('pull');
        else void runOperation('pull');
      },
      push: () => {
        if (!ensureBridge()) return;
        void runOperation(upstream ? 'push' : 'publish');
      },
    },
  });

  const handleSync = () => {
    if (isDirty) setAutoStashAction('sync');
    else void runOperation('sync');
  };

  const handleAutoStashConfirm = async () => {
    if (!autoStashAction || !bridge || !cwd) return;
    const action = autoStashAction;
    setAutoStashAction(null);
    if (action === 'pull-rebase') return runOperation(action, true);
    setIsSyncing(true);

    try {
      if (action === 'pull') {
        const res = await bridge.checkoutBranch(cwd, status?.currentBranch || 'HEAD', true);
        if (!res.success) {
          showToast(t('sync.autoStashPullFailed'), 'error', res.stderr);
          return;
        }
        const pullRes = await bridge.pull(cwd, { autoStash: true });
        if (pullRes.success) {
          showToast(t('sync.autoStashPullDone'), 'success');
          onRefreshAll();
        } else {
          showToast(t('sync.pullUpdatesFailed'), 'error', pullRes.stderr);
        }
      } else if (action === 'sync') {
        const pullRes = await bridge.pull(cwd, { autoStash: true });
        if (!pullRes.success) {
          showToast(t('sync.autoStashSyncFailed'), 'error', pullRes.stderr);
          return;
        }
        const pushRes = await bridge.push(cwd);
        if (pushRes.success) {
          showToast(t('sync.autoStashSyncDone'), 'success');
          onRefreshAll();
        } else {
          showToast(t('sync.syncPushError'), 'error', pushRes.stderr);
        }
      }
    } catch (err) {
      showToast(
        t('sync.autoStashError'),
        'error',
        err instanceof Error ? err.message : String(err),
      );
    } finally {
      setIsSyncing(false);
    }
  };

  return (
    <>
      <div className="git-sync-actions">
        <div className="git-sync-fetch">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={disabled}
            onClick={() => void runOperation('fetch')}
          >
            <CloudDownload data-icon="inline-start" aria-hidden="true" />
            {t('sync.fetch')}
          </Button>
        </div>
        <div className="git-sync-direct">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={disabled || !status}
            onClick={() => runPanelAction('pull')}
          >
            <ArrowDown data-icon="inline-start" aria-hidden="true" />
            {pullLabel}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={disabled || !status}
            onClick={() => runPanelAction('push')}
          >
            <PushIcon data-icon="inline-start" aria-hidden="true" />
            {pushLabel}
          </Button>
        </div>
        <DropdownMenu>
          <AppTooltip content={isSyncing ? t('sync.syncing') : t('sync.moreOptions')}>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                disabled={disabled}
                aria-label={isSyncing ? t('sync.syncing') : t('sync.moreOptions')}
              >
                {isSyncing ? (
                  <Loader2 className="animate-spin" aria-hidden="true" />
                ) : (
                  <Ellipsis aria-hidden="true" />
                )}
              </Button>
            </DropdownMenuTrigger>
          </AppTooltip>
          <DropdownMenuContent align="end" className="w-48">
            <DropdownMenuItem onClick={() => void runOperation('fetch')}>
              <RefreshCw className="w-3.5 h-3.5 mr-2" aria-hidden="true" />
              <span>{t('sync.fetchAll')}</span>
            </DropdownMenuItem>
            {canSync && (
              <DropdownMenuItem onSelect={handleSync}>
                <RefreshCw aria-hidden="true" />
                {t('sync.sync', { ahead, behind })}
              </DropdownMenuItem>
            )}
            <DropdownMenuItem disabled={!status} onSelect={() => runPanelAction('pull')}>
              <ArrowDown className="w-3.5 h-3.5 mr-2" aria-hidden="true" />
              <span>{t('sync.pullOnly')}</span>
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={!status}
              onSelect={() => {
                if (isDirty) setAutoStashAction('pull-rebase');
                else void runOperation('pull-rebase');
              }}
            >
              <ArrowDown className="w-3.5 h-3.5 mr-2" aria-hidden="true" />
              <span>{t('sync.pullRebase')}</span>
            </DropdownMenuItem>
            <DropdownMenuItem disabled={!status} onSelect={() => runPanelAction('push')}>
              <ArrowUp className="w-3.5 h-3.5 mr-2" aria-hidden="true" />
              <span>{upstream ? t('sync.pushOnly') : t('sync.publish')}</span>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              className="text-destructive focus:text-destructive focus:bg-destructive/10"
              onClick={() => setShowForcePushDialog(true)}
            >
              <AlertTriangle className="w-3.5 h-3.5 mr-2" aria-hidden="true" />
              <span>{t('sync.forcePush')}</span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {/* 强制推送二次确认对话框 */}
      {showForcePushDialog && (
        <Dialog open onOpenChange={setShowForcePushDialog}>
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-destructive">
                <AlertTriangle className="w-5 h-5" aria-hidden="true" />
                <span>{t('sync.forcePushConfirmTitle')}</span>
              </DialogTitle>
              <DialogDescription className="pt-2 text-xs leading-relaxed">
                {t('sync.forcePushConfirmDesc')}
              </DialogDescription>
            </DialogHeader>
            <DialogFooter className="mt-4 gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setShowForcePushDialog(false)}
              >
                {t('board.close')}
              </Button>
              <Button
                type="button"
                variant="destructive"
                size="sm"
                onClick={() => {
                  setShowForcePushDialog(false);
                  void runOperation('force-push');
                }}
              >
                {t('sync.forcePush')}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {/* 脏工作区自动暂存并拉取确认对话框 */}
      {autoStashAction && (
        <Dialog open onOpenChange={(open) => !open && setAutoStashAction(null)}>
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <AlertTriangle className="w-5 h-5 git-dialog-warning-icon" aria-hidden="true" />
                <span>{t('sync.autoStashTitle')}</span>
              </DialogTitle>
              <DialogDescription className="pt-2 text-xs leading-relaxed">
                {t('sync.autoStashDesc')}
              </DialogDescription>
            </DialogHeader>
            <DialogFooter className="mt-4 gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setAutoStashAction(null)}
              >
                {t('board.close')}
              </Button>
              <Button type="button" size="sm" onClick={() => void handleAutoStashConfirm()}>
                {t(
                  autoStashAction === 'pull-rebase'
                    ? 'sync.autoStashRebaseButton'
                    : 'sync.autoStashButton',
                )}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
