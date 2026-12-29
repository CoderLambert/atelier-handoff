/**
 * @file 展示 Git 差异详情面板及通用查询加载与错误反馈组件。
 * @implementation 渲染当前选中文件的单层/双层差异对比、分栏切换与打开/定位操作，并导出共用的 GitQueryFeedback。
 * @updated 2026-12-29T00:00:00-08:00
 */
import { Badge } from '@components/ui/badge';
import { Button } from '@components/ui/button';
import { translateError, useUiTranslation } from '@/i18n';
import { useGitFileDiff } from '@/use-query/git/use-git-file-diff';
import type { GitDiff, GitDiffLayer, GitFile } from '@shared/git/git-workbench';
import { GitDiffLayoutButton, GitPatch } from '../diff';
import type { GitOpenFile } from '../open-file';
import { GitFileActions } from './actions';
import { GitFileLabel } from './label';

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
}: {
  projectId: string;
  treeId: string;
  path: string;
  layer: GitDiffLayer;
  previousPath?: string;
  split: boolean;
}) {
  const patch = useGitFileDiff(projectId, treeId, { path, layer, previousPath });
  return (
    <DiffContent
      path={path}
      data={patch.data}
      error={patch.error}
      split={split}
      retry={() => void patch.refetch()}
    />
  );
}

export function GitFileDetailPane({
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
              <GitDiffLayoutButton split={split} onToggle={onToggleSplit} />
              {activeFile && !current.path.endsWith('/') && (
                <GitFileActions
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
                    activeFile.worktree === 'D' || activeFile.index === 'D'
                      ? undefined
                      : current.path
                  }
                  onRevealFailed={showToast}
                  onOpenFile={onOpenFile}
                />
              )}
            </div>
          </div>
          {comparing ? (
            <div className="git-diff-comparison">
              {(['staged', 'unstaged'] as const).map((layer) => (
                <section
                  key={layer + ':' + current.path}
                  className="git-detail"
                  aria-label={t(`layer.${layer}`)}
                >
                  <h4 className="git-diff-comparison-heading">{t(`layer.${layer}`)}</h4>
                  <FileDiff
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
