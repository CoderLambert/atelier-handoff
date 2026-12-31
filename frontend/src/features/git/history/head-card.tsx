/**
 * @file 提供返回当前工作树提交历史的单行入口。
 * @implementation 用单行入口返回当前工作树历史，悬浮可查看完整分支名和提交号。
 * @updated 2027-01-01T00:52:00+08:00
 */
import { memo } from 'react';
import { Button } from '@components/ui/button';
import { GitCommitHorizontal } from 'lucide-react';
import { useUiTranslation } from '@/i18n';
import { AppTooltip } from '@components/ui/tooltip';

export interface GitHeadCardProps {
  branchName: string | null;
  headOid?: string | null;
  isActive: boolean;
  onSelect: () => void;
}

export const GitHeadCard = memo(function GitHeadCard({
  branchName,
  headOid,
  isActive,
  onSelect,
}: GitHeadCardProps) {
  const { t } = useUiTranslation('git');
  const headOidShort = headOid ? headOid.slice(0, 8) : '';

  const name = branchName ?? t('worktree.detached');
  const label = headOid ? name + ' · ' + headOid : name;
  return (
    <div className="git-head-card-container">
      <AppTooltip content={label}>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="git-head-card w-full justify-start px-2"
          aria-pressed={isActive}
          aria-label={t('branch.head') + ' · ' + name}
          onClick={onSelect}
        >
          <GitCommitHorizontal data-icon="inline-start" aria-hidden="true" />
          <span className="truncate">{branchName ? t('board.currentBranch') : name}</span>
          {headOidShort && <span className="git-head-commit-oid">{headOidShort}</span>}
        </Button>
      </AppTooltip>
    </div>
  );
});
