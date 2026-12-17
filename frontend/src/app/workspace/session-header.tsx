/**
 * @file 渲染会话顶部的代理版本、工作树状态与分叉来源栏。
 * @implementation 将会话头部元信息与操作按钮从 Workspace 主布局组件拆出。
 * @updated 2026-12-17T21:40:00+08:00
 */
import type { Session } from '@shared/types';
import { GitBranch } from 'lucide-react';
import type { Snapshot } from '@/api/types';
import { Button } from '@components/ui/button';
import { SessionWorktree } from '@features/git';
import { useUiTranslation } from '@/i18n';
import { useProjectGitBranch } from '@/use-query/git/use-git-overview';

export function WorkspaceSessionBranch({
  context: { project, workspace },
  disabled,
  readOnly,
  onOpen,
}: {
  context: Pick<Snapshot, 'project' | 'workspace'>;
  disabled?: boolean;
  readOnly?: boolean;
  onOpen?: () => void;
}) {
  const { t } = useUiTranslation('git');
  const projectBranch = useProjectGitBranch(
    project?.id ?? '',
    Boolean(project && !workspace && project.available),
  );
  const branch = !project
    ? undefined
    : workspace?.state === 'ready'
      ? workspace.branch
      : projectBranch;
  if (!project || branch === undefined) return null;
  const label = branch === null ? t('worktree.detached') : branch;
  const description = t('worktree.currentBranch', { branch: label });
  if (readOnly || !onOpen) {
    return (
      <span
        className="workspace-branch-trigger workspace-branch-readonly"
        title={description}
        aria-label={description}
      >
        <GitBranch aria-hidden="true" />
        <span className="truncate">{label}</span>
      </span>
    );
  }
  return (
    <Button
      size="xs"
      variant="ghost"
      className="workspace-branch-trigger"
      title={description}
      aria-label={description}
      aria-description={workspace?.mode === 'linked' ? t('scope.managed') : undefined}
      disabled={disabled}
      onClick={onOpen}
    >
      <GitBranch data-icon="inline-start" aria-hidden="true" />
      <span className="truncate">{label}</span>
    </Button>
  );
}

export interface WorkspaceSessionHeaderProps {
  snapshot: Snapshot;
  sessions: readonly Session[];
  upgradePending: boolean;
  onUpgradeAgent: (sessionId: string, revisionId: string) => void;
  onOpenAgents: () => void;
  onShowWorktree?: () => void;
  onRefreshWorktree: () => Promise<void>;
  onOpenOriginMessage: (sessionId: string, messageId: string) => void;
}

export function WorkspaceSessionHeader({
  snapshot,
  sessions,
  upgradePending,
  onUpgradeAgent,
  onOpenAgents,
  onShowWorktree,
  onRefreshWorktree,
  onOpenOriginMessage,
}: WorkspaceSessionHeaderProps) {
  const { t } = useUiTranslation('workbench');
  const { session, workspace } = snapshot;
  const worktreeNotice =
    workspace &&
    (workspace.state !== 'ready' || (session.status === 'archived' && workspace.retained))
      ? workspace
      : undefined;
  const upgradableAgent = snapshot.agent?.canUpgrade ? snapshot.agent : undefined;

  if (!snapshot.agent && !worktreeNotice && !session.fork) return null;

  return (
    <header className="session-header">
      <div className="session-title-row">
        {upgradableAgent ? (
          <Button
            size="sm"
            disabled={upgradePending}
            onClick={() => onUpgradeAgent(snapshot.session.id, upgradableAgent.revisionId)}
          >
            {t('session.useNewVersion')}
          </Button>
        ) : null}
        {snapshot.agent ? (
          <Button
            size="sm"
            variant="outline"
            onClick={onOpenAgents}
            title={t('session.manageAgent')}
          >
            {t('session.agentVersion', {
              name: snapshot.agent.name,
              version: snapshot.agent.version,
            })}
          </Button>
        ) : null}
      </div>
      {worktreeNotice ? (
        <SessionWorktree
          session={session}
          projectId={snapshot.project?.id ?? null}
          workspace={worktreeNotice}
          onShowTree={onShowWorktree}
          onRefresh={onRefreshWorktree}
        />
      ) : null}
      {snapshot.session.fork
        ? (() => {
            const origin = snapshot.session.fork;
            const label =
              origin.kind === 'rewind' ? t('session.beforeRewind') : t('session.source');
            const exists = sessions.some((item) => item.id === origin.sourceSessionId);
            return exists ? (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => onOpenOriginMessage(origin.sourceSessionId, origin.sourceMessageId)}
              >
                {label} · {origin.sourceTitle}
              </Button>
            ) : (
              <p className="session-meta">
                {t('session.sourceUnavailable', {
                  label,
                  title: origin.sourceTitle,
                })}
              </p>
            );
          })()
        : null}
    </header>
  );
}
