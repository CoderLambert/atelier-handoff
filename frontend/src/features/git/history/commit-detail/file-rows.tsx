/**
 * @file 提交摘要与审查侧栏共用的变动文件清单和增删统计。
 * @implementation 保留重命名前后路径与审阅状态，文件名和目录分行展示，用唯一文件键定位 Diff。
 * @updated 2027-01-01T00:48:00+08:00
 */
import { Check } from 'lucide-react';
import { AppTooltip } from '@components/ui/tooltip';
import { useUiTranslation } from '@/i18n';
import type { CommitFileTreeEntry } from '../commit-file-tree-model';

export function CommitFileTotals({
  count,
  added,
  removed,
}: {
  count: number;
  added: number;
  removed: number;
}) {
  const { t, locale } = useUiTranslation('git');
  return (
    <div className="git-commit-file-totals">
      <strong>{t('board.files')}</strong>
      <span>{count.toLocaleString(locale)}</span>
      <span className="git-diff-added ms-auto font-mono">+{added.toLocaleString(locale)}</span>
      <span className="git-diff-removed font-mono">−{removed.toLocaleString(locale)}</span>
    </div>
  );
}

interface CommitFileRowsProps {
  entries: readonly CommitFileTreeEntry[];
  activeFileKey: string | null;
  viewedKeys: ReadonlySet<string>;
  onSelectFile: (entry: CommitFileTreeEntry) => void;
}

export function CommitFileRows({
  entries,
  activeFileKey,
  viewedKeys,
  onSelectFile,
}: CommitFileRowsProps) {
  const { t, locale } = useUiTranslation('git');
  const format = new Intl.NumberFormat(locale);
  return entries.map((entry) => {
    const { file, key } = entry;
    const slash = file.path.lastIndexOf('/');
    const name = file.path.slice(slash + 1);
    const directory = slash < 0 ? '' : file.path.slice(0, slash);
    const fullPath = file.previousPath ? `${file.previousPath} → ${file.path}` : file.path;
    const secondary = file.previousPath ? fullPath : directory;
    const status = file.status;
    const statusText =
      status === 'U' || status === 'X' || status === 'B' ? status : t(`diff.fileStatus.${status}`);
    const viewed = viewedKeys.has(key);
    return (
      <AppTooltip key={key} content={fullPath}>
        <button
          type="button"
          className="git-commit-file-row"
          data-review-entry={entry.originalIndex}
          aria-current={key === activeFileKey ? 'true' : undefined}
          onClick={() => onSelectFile(entry)}
        >
          <span
            className="git-commit-file-status"
            data-status={status}
            aria-label={statusText}
            role="img"
          >
            {status}
          </span>
          <span className="git-commit-row-name">
            {name}
            {viewed && (
              <Check className="ml-1 inline text-success" size={14} aria-label={t('diff.viewed')} />
            )}
          </span>
          <span className="git-commit-file-stats">
            {file.submodule || file.binary ? (
              <span className="git-commit-file-badge">
                {t(file.submodule ? 'diff.submoduleBadge' : 'diff.binaryBadge')}
              </span>
            ) : (
              <>
                <span className="git-diff-added">+{format.format(file.added ?? 0)}</span>
                <span className="git-diff-removed">−{format.format(file.removed ?? 0)}</span>
              </>
            )}
          </span>
          {secondary && <span className="git-commit-row-directory">{secondary}</span>}
        </button>
      </AppTooltip>
    );
  });
}
