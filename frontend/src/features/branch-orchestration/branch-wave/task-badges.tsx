/**
 * @file 渲染分支任务卡片与监控网格共用的远端 Git 状态徽章及云会话跳转徽章。
 * @implementation 从 branch-wave-dialog.tsx 抽离纯展示子组件，统一卡片视图与实时监控网格中的徽章语义。
 * @updated 2026-12-29T22:40:00-08:00
 */
import { ExternalLink, GitBranch } from 'lucide-react';
import { Badge } from '@components/ui/badge';
import { Button } from '@components/ui/button';
import type { BranchTaskCard } from '@shared/branch-orchestration';
import { extractCloudSessionShortId } from '@shared/desktop/browser';
import { useUiTranslation } from '@/i18n';
import { AppTooltip } from '@components/ui/tooltip';

export function RemoteGitBadge({ task }: { task: BranchTaskCard }) {
  const { t } = useUiTranslation('browser');
  const gitState = task.gitState;
  if (gitState?.remoteBranchExists || gitState?.latestCommit) {
    const sha = gitState.latestCommit ? gitState.latestCommit.slice(0, 7) : '—';
    const count = gitState.aheadOfParent;
    return (
      <Badge
        variant={count > 0 ? 'secondary' : 'outline'}
        className="font-mono tabular-nums text-2xs whitespace-nowrap shrink-0"
        title={
          gitState.lastFetchedAt
            ? `${task.branchName} @ ${gitState.lastFetchedAt}`
            : task.branchName
        }
      >
        <GitBranch className="h-3 w-3 mr-1" aria-hidden="true" />
        {count > 0
          ? t('branchWaves.gitRemoteCreatedCommits', { count, sha })
          : t('branchWaves.gitRemoteCreatedZero', { sha })}
      </Badge>
    );
  }
  if (gitState?.remoteBranchExists === false) {
    return (
      <Badge
        variant="outline"
        className="text-2xs text-muted-foreground whitespace-nowrap shrink-0"
      >
        <GitBranch className="h-3 w-3 mr-1" aria-hidden="true" />
        {t('branchWaves.gitRemoteMissing')}
      </Badge>
    );
  }
  if (task.status !== 'draft') {
    return (
      <Badge
        variant="outline"
        className="text-2xs text-muted-foreground whitespace-nowrap shrink-0"
      >
        {t('branchWaves.gitRemoteUnchecked')}
      </Badge>
    );
  }
  return null;
}

export function SessionJumpBadge({
  sessionUrl,
  onOpen,
}: {
  sessionUrl: string | undefined;
  onOpen: () => void;
}) {
  const { t } = useUiTranslation('browser');
  const shortId = extractCloudSessionShortId(sessionUrl);
  if (!sessionUrl || !shortId) return null;
  return (
    <AppTooltip content={sessionUrl}>
      <Button
        type="button"
        size="xs"
        variant="outline"
        className="h-5 px-1.5 font-mono text-2xs whitespace-nowrap shrink-0"
        onClick={onOpen}
      >
        <ExternalLink className="h-2.5 w-2.5 mr-1" aria-hidden="true" />
        {t('branchWaves.sessionBadge', { id: shortId })}
      </Button>
    </AppTooltip>
  );
}
