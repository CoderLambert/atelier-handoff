/**
 * @file 渲染提交行内的分支与标签胶囊徽章（参考 VS Code GitLens Commit Graph 风格）。
 * @implementation 按 HEAD > Tag > 本地分支 > 远端分支排序，自动折叠同提交上与本地同名的 origin/ 远端引用，在单一提示中给出全部名称。
 * @updated 2027-01-01T00:53:00+08:00
 */
import { memo } from 'react';
import { GitBranch, Tag } from 'lucide-react';
import { useUiTranslation } from '@/i18n';
import { AppTooltip } from '@components/ui/tooltip';
import type { GitCommitRef } from '@shared/git/git-workbench';

const REF_PRIORITY: Record<GitCommitRef['kind'], number> = {
  head: 0,
  tag: 1,
  local: 2,
  remote: 3,
};

export interface VisibleCommitRefs {
  readonly visible: GitCommitRef[];
  readonly overflowCount: number;
}

export function selectVisibleCommitRefs(
  refs: readonly GitCommitRef[] | undefined,
  maxVisible = 2,
): VisibleCommitRefs {
  if (!refs || refs.length === 0) {
    return { visible: [], overflowCount: 0 };
  }

  const localNames = new Set<string>();
  for (const ref of refs) {
    if (ref.kind === 'head' || ref.kind === 'local') {
      localNames.add(ref.name);
    }
  }

  const seen = new Set<string>();
  const filtered: GitCommitRef[] = [];
  for (const ref of refs) {
    if (ref.kind === 'remote') {
      const slashIdx = ref.name.indexOf('/');
      const shortRemote = slashIdx !== -1 ? ref.name.slice(slashIdx + 1) : ref.name;
      if (shortRemote === 'HEAD' || localNames.has(shortRemote)) continue;
    }
    const key = `${ref.kind}:${ref.name}`;
    if (seen.has(key)) continue;
    seen.add(key);
    filtered.push(ref);
  }

  filtered.sort((a, b) => REF_PRIORITY[a.kind] - REF_PRIORITY[b.kind]);
  const visible = filtered.slice(0, maxVisible);
  return {
    visible,
    overflowCount: Math.max(0, filtered.length - visible.length),
  };
}

export const CommitRefBadges = memo(function CommitRefBadges({
  refs,
}: {
  refs?: readonly GitCommitRef[];
}) {
  const { t } = useUiTranslation('git');
  const { visible, overflowCount } = selectVisibleCommitRefs(refs, 1);
  const [ref] = visible;
  if (!ref) return null;
  const Icon = ref.kind === 'tag' ? Tag : GitBranch;
  const names = refs?.map((item) => item.name).join(' · ');

  return (
    <AppTooltip content={names}>
      <span className="git-commit-ref-badges">
        <span className={`git-commit-ref-badge git-commit-ref-badge--${ref.kind}`}>
          {ref.kind !== 'head' && <Icon className="git-commit-ref-icon" aria-hidden="true" />}
          <span className="git-commit-ref-text">
            {ref.kind === 'head' ? t('branch.headTag') : ref.name}
          </span>
        </span>
        {overflowCount > 0 && (
          <span className="git-commit-ref-badge git-commit-ref-badge--overflow">
            +{overflowCount}
          </span>
        )}
      </span>
    </AppTooltip>
  );
});
