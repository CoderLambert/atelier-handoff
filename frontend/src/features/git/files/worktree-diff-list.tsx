/**
 * @file 展示指定 Git 工作树的只读文件差异列表。
 * @implementation 复用工作树状态和单文件查询，根据暂存层展示可展开的实际补丁。
 * @updated 2027-01-01T02:14:35+08:00
 */
import { useState } from 'react';
import { ChevronRight, FileDiff } from 'lucide-react';
import type { GitDiffLayer, GitFile } from '@shared/git/git-workbench';
import { Button } from '@components/ui/button';
import { AppTooltip } from '@components/ui/tooltip';
import { ErrorNotice } from '@features/inspector';
import { translateError, useUiTranslation } from '@/i18n';
import { useGitFiles } from '@/use-query/git/use-git-files';
import { useGitFileDiff } from '@/use-query/git/use-git-file-diff';
import { GitPatch } from '../diff';
import { layerFiles } from './view-helpers';
import '../styles/diff.css';

const layers = [
  'staged',
  'unstaged',
  'untracked',
  'conflict',
] as const satisfies readonly GitDiffLayer[];

interface SelectedDiff {
  path: string;
  previousPath?: string;
  layer: GitDiffLayer;
}

function ExecutionFileDiff({
  projectId,
  treeId,
  file,
}: {
  projectId: string;
  treeId: string;
  file: SelectedDiff;
}) {
  const { t } = useUiTranslation('git');
  const patch = useGitFileDiff(projectId, treeId, file);
  if (patch.error)
    return (
      <ErrorNotice
        message={translateError(patch.error, t('board.failed'))}
        onRetry={() => void patch.refetch()}
      />
    );
  if (!patch.data) return <p role="status">{t('board.loading')}</p>;
  if (!patch.data.text)
    return <p role="status">{t(patch.data.binary ? 'diff.binary' : 'diff.empty')}</p>;
  return <GitPatch text={patch.data.text} path={file.path} />;
}

export default function WorktreeDiffList({
  projectId,
  treeId,
}: {
  projectId: string;
  treeId: string;
}) {
  const { t } = useUiTranslation('chat');
  const { t: git } = useUiTranslation('git');
  const files = useGitFiles(projectId, treeId);
  const [selected, setSelected] = useState<SelectedDiff>();
  function select(file: GitFile, layer: GitDiffLayer) {
    setSelected(
      selected?.path === file.path && selected.layer === layer
        ? undefined
        : { path: file.path, previousPath: file.previousPath, layer },
    );
  }
  if (files.error)
    return (
      <ErrorNotice
        message={translateError(files.error, git('board.failed'))}
        onRetry={() => void files.refetch()}
      />
    );
  if (!files.data)
    return (
      <p className="my-1 text-xs text-muted-foreground" role="status">
        {git('board.loading')}
      </p>
    );
  if (!files.data.files.length)
    return <p className="my-1 text-xs text-muted-foreground">{t('execution.cleanWorktree')}</p>;

  return (
    <ul className="grid list-none gap-0.5">
      {files.data.files.map((file) => (
        <li key={file.path}>
          {layers
            .filter((layer) => layerFiles(file, layer))
            .map((layer) => {
              const expanded = selected?.path === file.path && selected.layer === layer;
              return (
                <div key={layer}>
                  <AppTooltip content={file.path}>
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      className="flex w-full justify-start text-start"
                      aria-expanded={expanded}
                      aria-label={t('execution.openDiff', {
                        path: file.path,
                        layer: git(`layer.${layer}`),
                      })}
                      disabled={file.path.endsWith('/')}
                      onClick={() => select(file, layer)}
                    >
                      <FileDiff aria-hidden="true" />
                      <span className="min-w-0 flex-1 truncate font-mono">{file.path}</span>
                      <span>{git(`layer.${layer}`)}</span>
                      <ChevronRight
                        className={expanded ? 'rotate-90' : undefined}
                        aria-hidden="true"
                      />
                    </Button>
                  </AppTooltip>
                  {expanded && selected ? (
                    <div className="mb-2 min-w-0 overflow-auto rounded-md border border-border p-1">
                      <ExecutionFileDiff projectId={projectId} treeId={treeId} file={selected} />
                    </div>
                  ) : null}
                </div>
              );
            })}
        </li>
      ))}
    </ul>
  );
}
