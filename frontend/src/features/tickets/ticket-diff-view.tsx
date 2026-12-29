/**
 * @file 渲染项目工单工作区的实时文件变更列表与统一差异视图。
 * @implementation 复用现有 useGitFiles 与 useGitFileDiff 查询工单对应 Worktree（或主目录）的真实改动。
 * @updated 2026-12-29T00:00:00-08:00
 */
import { useEffect, useMemo, useState } from 'react';
import type { GitDiffLayer, GitFile } from '@shared/git/git-workbench';
import { cn } from '@components/ui/utils';
import { useUiTranslation } from '@/i18n';
import { useGitFileDiff } from '@/use-query/git/use-git-file-diff';
import { useGitFiles } from '@/use-query/git/use-git-files';

export interface TicketDiffViewProps {
  projectId: string;
  treeId: string;
}

function defaultLayer(file: GitFile): GitDiffLayer {
  if (file.kind === 'untracked') return 'untracked';
  if (file.kind === 'conflict') return 'conflict';
  return file.index !== '.' ? 'staged' : 'unstaged';
}

export function TicketDiffView({ projectId, treeId }: TicketDiffViewProps) {
  const { t } = useUiTranslation('tickets');
  const filesQuery = useGitFiles(projectId, treeId);
  const files = useMemo(() => filesQuery.data?.files ?? [], [filesQuery.data?.files]);
  const [selectedPath, setSelectedPath] = useState<string | null>(null);

  useEffect(() => {
    const firstFile = files[0];
    if (!firstFile) {
      setSelectedPath(null);
      return;
    }
    if (!selectedPath || !files.some((file) => file.path === selectedPath)) {
      setSelectedPath(firstFile.path);
    }
  }, [files, selectedPath]);

  const activeFile = files.find((file) => file.path === selectedPath);
  const activeLayer = activeFile ? defaultLayer(activeFile) : undefined;
  const diffQuery = useGitFileDiff(
    projectId,
    treeId,
    activeFile && activeLayer
      ? {
          path: activeFile.path,
          layer: activeLayer,
          previousPath: activeLayer === 'staged' ? activeFile.previousPath : undefined,
        }
      : undefined,
  );

  if (filesQuery.isPending) {
    return <div className="tickets-column-empty">{t('drawer.diffLoading')}</div>;
  }
  if (filesQuery.isError) {
    return <div className="tickets-column-empty">{t('drawer.diffFailed')}</div>;
  }
  if (!files.length) {
    return <div className="tickets-column-empty">{t('drawer.diffEmpty')}</div>;
  }

  return (
    <div className="ticket-diff-layout">
      <div className="ticket-diff-files">
        {files.map((file) => (
          <button
            key={file.path}
            type="button"
            className={cn('ticket-diff-file-btn', file.path === selectedPath && 'is-active')}
            onClick={() => setSelectedPath(file.path)}
          >
            <span className="truncate">{file.path}</span>
          </button>
        ))}
      </div>
      <div className="ticket-diff-pane">
        {diffQuery.isPending ? (
          <div className="tickets-column-empty">{t('drawer.diffLoading')}</div>
        ) : diffQuery.isError ? (
          <div className="tickets-column-empty">{t('drawer.diffFailed')}</div>
        ) : diffQuery.data?.binary ? (
          <div className="tickets-column-empty">{t('drawer.diffBinary')}</div>
        ) : (
          <pre className="ticket-diff-code">{diffQuery.data?.text || t('drawer.diffEmpty')}</pre>
        )}
      </div>
    </div>
  );
}
