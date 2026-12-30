/**
 * @file 呈现单个文件的 --follow Git 提交历史列表组件。
 * @implementation 复用 useGitFileHistory Hook、Button 组件与 git 命名空间文案，支持分页追加、加载/空/错误重试状态与提交选择回调。
 * @updated 2026-12-29T21:15:00-06:00
 */
import { useEffect, useMemo, useState } from 'react';
import { Button } from '@components/ui/button';
import { useUiTranslation } from '@/i18n';
import type { GitCommit } from '@shared/git/git-workbench';
import { useGitFileHistory } from '@/use-query/git/use-git-file-history';

const PAGE_SIZE = 25;

export interface FileHistoryListProps {
  projectId: string;
  worktreeId: string;
  path: string;
  onSelectCommit?: (commit: GitCommit) => void;
}

export function FileHistoryList({
  projectId,
  worktreeId,
  path,
  onSelectCommit,
}: FileHistoryListProps) {
  const { t, locale } = useUiTranslation('git');
  const scopeKey = `${projectId}\0${worktreeId}\0${path}`;
  const [pageState, setPageState] = useState<{
    scopeKey: string;
    offset: number;
    items: GitCommit[];
    nextOffset: number | null;
  }>({ scopeKey, offset: 0, items: [], nextOffset: null });

  const effectiveOffset = pageState.scopeKey === scopeKey ? pageState.offset : 0;
  const loadedItems = pageState.scopeKey === scopeKey ? pageState.items : [];
  const nextOffset = pageState.scopeKey === scopeKey ? pageState.nextOffset : null;

  const query = useGitFileHistory(projectId, worktreeId, path, {
    limit: PAGE_SIZE,
    offset: effectiveOffset,
  });

  useEffect(() => {
    if (!query.data || query.data.path !== path) return;
    setPageState((prev) => {
      const base = prev.scopeKey === scopeKey && effectiveOffset > 0 ? prev.items : [];
      const seen = new Set(base.map((item) => item.oid));
      const additions = query.data.items.filter((item) => !seen.has(item.oid));
      return {
        scopeKey,
        offset: effectiveOffset,
        items: [...base, ...additions],
        nextOffset: query.data.nextOffset,
      };
    });
  }, [query.data, path, scopeKey, effectiveOffset]);

  const dateFormat = useMemo(
    () =>
      new Intl.DateTimeFormat(locale, {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      }),
    [locale],
  );

  const isInitialLoading = query.isLoading && loadedItems.length === 0;
  const isError = query.isError && loadedItems.length === 0;

  return (
    <section className="flex flex-col gap-2 text-sm">
      <h3 className="text-xs font-medium text-muted-foreground">{t('fileHistory.title')}</h3>

      {isInitialLoading ? (
        <p className="py-3 text-xs text-muted-foreground">{t('board.loading')}</p>
      ) : isError ? (
        <div className="flex items-center justify-between gap-2 rounded-md border border-border px-3 py-2">
          <span className="text-xs text-destructive">{t('fileHistory.error')}</span>
          <Button variant="outline" size="sm" onClick={() => void query.refetch()}>
            {t('board.retry')}
          </Button>
        </div>
      ) : loadedItems.length === 0 ? (
        <p className="py-3 text-xs text-muted-foreground">{t('fileHistory.empty')}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-border rounded-md border border-border bg-card">
          {loadedItems.map((commit) => (
            <li key={commit.oid}>
              <button
                type="button"
                className="flex w-full items-start justify-between gap-3 px-3 py-2 text-left transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                onClick={() => onSelectCommit?.(commit)}
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium text-foreground">
                    {commit.subject || t('history.untitled')}
                  </div>
                  <div className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                    <span className="truncate">{commit.author}</span>
                    <span aria-hidden="true">·</span>
                    <span className="shrink-0">{dateFormat.format(new Date(commit.date))}</span>
                  </div>
                </div>
                <span className="shrink-0 font-mono text-xs text-muted-foreground">
                  {commit.oid.slice(0, 7)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {nextOffset !== null ? (
        <div className="flex justify-center pt-1">
          <Button
            variant="outline"
            size="sm"
            disabled={query.isFetching}
            onClick={() => setPageState((prev) => ({ ...prev, scopeKey, offset: nextOffset }))}
          >
            {query.isFetching ? t('board.loading') : t('fileHistory.loadMore')}
          </Button>
        </div>
      ) : null}
    </section>
  );
}
