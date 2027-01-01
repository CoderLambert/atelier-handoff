/**
 * @file 展示 Git 差异详情面板、工作台工具栏（Blame / 文件历史 / Monaco Diff）及通用查询反馈组件。
 * @implementation 按文件类型和差异层挂载阅读视图，限定只读审查使用当前可见层的文本补丁。
 * @updated 2027-01-02T00:58:00+08:00
 */
import { useState } from 'react';
import { Badge } from '@components/ui/badge';
import { Button } from '@components/ui/button';
import { translateError, useUiTranslation } from '@/i18n';
import { useGitFileBlame } from '@/use-query/git/use-git-file-blame';
import { useGitFileDiff } from '@/use-query/git/use-git-file-diff';
import type { GitDiff, GitDiffLayer, GitFile } from '@shared/git/git-workbench';
import { GitDiffLayoutButton, GitPatch } from '../diff';
import type { GitOpenFile } from '../open-file';
import { GitFileActions } from './actions';
import { FileWorkbenchBar, MonacoFileDiff } from './file-workbench-bar';
import { gitImageType } from '@shared/git/git-image';
import { GitImageDiff } from './image-diff';
import { GitFileLabel } from './label';
import { DiffReview } from './diff-review';

export function GitQueryFeedback({ error, retry }: { error?: unknown; retry: () => void }) {
  const { t } = useUiTranslation('git');
  return error ? (
    <div role="alert" className="git-feedback">
      <p>{translateError(error, t('board.failed'))}</p>
      <Button size="sm" variant="outline" onClick={retry}>
        {t('board.retry')}
      </Button>
    </div>
  ) : (
    <p className="git-feedback" role="status">
      {t('board.loading')}
    </p>
  );
}

function DiffContent({
  data,
  path,
  error,
  retry,
  split,
}: {
  data?: GitDiff;
  path?: string;
  error?: unknown;
  retry: () => void;
  split?: boolean;
}) {
  const { t } = useUiTranslation('git');
  if (!data || error) return <GitQueryFeedback error={error} retry={retry} />;
  if (data.text) return <GitPatch text={data.text} path={path} split={split} />;
  return <p className="git-feedback">{t(data.binary ? 'diff.binary' : 'diff.empty')}</p>;
}

function FileDiff({
  projectId,
  treeId,
  path,
  layer,
  previousPath,
  split,
  reviewEnabled,
}: {
  projectId: string;
  treeId: string;
  path: string;
  layer: GitDiffLayer;
  previousPath?: string;
  split: boolean;
  reviewEnabled: boolean;
}) {
  const patch = useGitFileDiff(projectId, treeId, { path, layer, previousPath });
  return (
    <>
      {reviewEnabled &&
        patch.isSuccess &&
        !patch.isPlaceholderData &&
        !patch.data.binary &&
        patch.data.text.trim() && (
          <DiffReview
            key={JSON.stringify([projectId, treeId, path, layer, previousPath])}
            projectId={projectId}
            diff={patch.data.text}
            refreshing={patch.isFetching}
          />
        )}
      <DiffContent
        path={path}
        data={patch.data}
        error={patch.error}
        split={split}
        retry={() => void patch.refetch()}
      />
    </>
  );
}

export function GitFileDetailPane({
  reviewEnabled = true,
  projectId,
  treeId,
  current,
  activeFile,
  hasBothLayers,
  comparing,
  split,
  fullSource,
  onSelectLayer,
  onToggleComparing,
  onToggleSplit,
  onOpenFile,
  showToast,
}: {
  projectId: string;
  treeId: string;
  reviewEnabled?: boolean;
  current?: { path: string; layer: GitDiffLayer };
  activeFile?: GitFile;
  hasBothLayers: boolean;
  comparing: boolean;
  split: boolean;
  fullSource: 'head' | 'index' | 'worktree';
  onSelectLayer: (path: string, layer: 'staged' | 'unstaged') => void;
  onToggleComparing: (path: string) => void;
  onToggleSplit: () => void;
  onOpenFile: (file: GitOpenFile) => void;
  showToast?: (msg: string, type?: 'success' | 'error', stderr?: string) => void;
}) {
  const { t } = useUiTranslation('git');
  const [showBlame, setShowBlame] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [monacoOverride, setMonacoOverride] = useState<{ key: string; enabled: boolean } | null>(
    null,
  );

  const isFileSelected = Boolean(current && activeFile && !current.path.endsWith('/'));
  const image = Boolean(isFileSelected && current && gitImageType(current.path));
  const isConflicted = current?.layer === 'conflict' || activeFile?.kind === 'conflict';
  const fileKey = current ? `${current.layer}:${current.path}` : '';
  const showMonacoDiff =
    isFileSelected &&
    !image &&
    (monacoOverride?.key === fileKey ? monacoOverride.enabled : Boolean(isConflicted));

  const blameQuery = useGitFileBlame(
    projectId,
    treeId,
    current?.path ?? '',
    undefined,
    Boolean(isFileSelected && !image && showBlame),
  );

  const handleToggleBlame = () => {
    const next = !showBlame;
    setShowBlame(next);
    if (next && !showMonacoDiff && fileKey) {
      setMonacoOverride({ key: fileKey, enabled: true });
    }
  };

  return (
    <section
      className="git-detail flex-1 min-w-0"
      aria-label={current ? t('diff.file', current) : t('diff.choose')}
    >
      {current ? (
        <>
          <div className="git-file-detail-header">
            <h3>
              <GitFileLabel path={current.path} />
            </h3>
            {hasBothLayers ? (
              <div className="git-diff-layer-controls">
                {(['staged', 'unstaged'] as const).map((layer) => (
                  <Button
                    key={layer}
                    type="button"
                    size="xs"
                    variant={!comparing && current.layer === layer ? 'secondary' : 'ghost'}
                    aria-pressed={!comparing && current.layer === layer}
                    onClick={() => onSelectLayer(current.path, layer)}
                  >
                    {t(`layer.${layer}`)}
                  </Button>
                ))}
                <Button
                  type="button"
                  size="xs"
                  variant={comparing ? 'secondary' : 'ghost'}
                  aria-pressed={comparing}
                  onClick={() => onToggleComparing(current.path)}
                >
                  {t('diff.compareLayers')}
                </Button>
              </div>
            ) : (
              <Badge variant={current.layer === 'staged' ? 'success' : 'secondary'}>
                {t(`layer.${current.layer}`)}
              </Badge>
            )}
            <div className="git-file-actions ms-auto">
              {!image && <GitDiffLayoutButton split={split} onToggle={onToggleSplit} />}
              {activeFile && !current.path.endsWith('/') && (
                <GitFileActions
                  image={image}
                  key={current.path + ':' + fullSource}
                  projectId={projectId}
                  worktreeId={treeId}
                  target={{
                    kind: 'worktree',
                    worktreeId: treeId,
                    source: fullSource,
                    path: current.path,
                  }}
                  revealPath={
                    activeFile.worktree === 'D' || (activeFile.index === 'D' && !image)
                      ? undefined
                      : current.path
                  }
                  onRevealFailed={showToast}
                  onOpenFile={onOpenFile}
                />
              )}
            </div>
          </div>

          {isFileSelected && (
            <FileWorkbenchBar
              image={image}
              projectId={projectId}
              worktreeId={treeId}
              filePath={current.path}
              showBlame={showBlame}
              onToggleBlame={handleToggleBlame}
              blameLoading={blameQuery.isFetching}
              showHistory={showHistory}
              onToggleHistory={() => setShowHistory((prev) => !prev)}
              showMonacoDiff={showMonacoDiff}
              onToggleMonacoDiff={() =>
                setMonacoOverride({ key: fileKey, enabled: !showMonacoDiff })
              }
              isConflicted={isConflicted}
            />
          )}

          {image && activeFile ? (
            <GitImageDiff
              key={projectId + ':' + treeId + ':' + current.path}
              projectId={projectId}
              treeId={treeId}
              file={activeFile}
              layer={current.layer}
              comparing={comparing}
            />
          ) : showMonacoDiff ? (
            <MonacoFileDiff
              key={`monaco:${fileKey}`}
              projectId={projectId}
              treeId={treeId}
              path={current.path}
              layer={current.layer}
              activeFile={activeFile}
              split={split}
              blameLines={showBlame ? blameQuery.data?.blocks : undefined}
              isConflicted={Boolean(isConflicted)}
              showToast={showToast}
              renderFeedback={(error, retry) => <GitQueryFeedback error={error} retry={retry} />}
            />
          ) : comparing ? (
            <div className="git-diff-comparison">
              {(['staged', 'unstaged'] as const).map((layer) => (
                <section
                  key={layer + ':' + current.path}
                  className="git-detail"
                  aria-label={t(`layer.${layer}`)}
                >
                  <h4 className="git-diff-comparison-heading">{t(`layer.${layer}`)}</h4>
                  <FileDiff
                    reviewEnabled={reviewEnabled && isFileSelected}
                    projectId={projectId}
                    treeId={treeId}
                    path={current.path}
                    layer={layer}
                    previousPath={layer === 'staged' ? activeFile?.previousPath : undefined}
                    split={split}
                  />
                </section>
              ))}
            </div>
          ) : (
            <FileDiff
              reviewEnabled={reviewEnabled && isFileSelected}
              key={current.layer + ':' + current.path}
              projectId={projectId}
              treeId={treeId}
              previousPath={current.layer === 'staged' ? activeFile?.previousPath : undefined}
              split={split}
              {...current}
            />
          )}
        </>
      ) : (
        <p className="git-feedback">{t('diff.choose')}</p>
      )}
    </section>
  );
}
