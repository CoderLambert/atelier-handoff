/**
 * @file 将所选提交的可核对摘要送到同项目的会话草稿引用区。
 * @implementation 仅使用已选提交的完整 OID、仓库名、主题与增删总数，不解析当前 HEAD 或读取 Diff。
 * @updated 2027-01-01T00:52:00+08:00
 */
import { gitOid, type GitCommit, type GitWorktree } from '@shared/git/git-workbench';
import { getTranslator } from '@/i18n';
import type { QuoteGitCode } from '../code-selection';
import type { GitCommitDetailPaneProps } from './commit-detail-pane';

const feedback = {
  added: { key: 'diff.quoteAdded', type: 'success' },
  duplicate: { key: 'commit.quoteDuplicate', type: 'success' },
  limit: { key: 'diff.quoteError.limit', type: 'error' },
  tooLong: { key: 'commit.quoteTooLong', type: 'error' },
  unavailable: { key: 'commit.quoteUnavailable', type: 'error' },
} as const;

export function quoteSelectedCommit(
  projectId: string,
  tree: GitWorktree,
  oid: string,
  commit: GitCommit,
  stats: Parameters<NonNullable<GitCommitDetailPaneProps['onAskCommit']>>[0],
  quote: QuoteGitCode | undefined,
) {
  if (!quote || !gitOid.safeParse(oid).success || commit.oid !== oid) return feedback.unavailable;
  const t = getTranslator('git');
  const text = t('commit.quote', {
    oid,
    project: tree.path.split(/[\\/]/u).filter(Boolean).at(-1) ?? projectId,
    subject: commit.subject || t('history.untitled'),
    files: stats.fileCount,
    added: stats.additions,
    removed: stats.deletions,
  });
  return feedback[quote({ projectId, commitOid: oid }, text)];
}
