/**
 * @file 展示 Git 工作树图片的单版本预览或多版本对比。
 * @implementation 按变动层选择版本，复用图片查看器的缩放和平移，分版本展示错误和限制。
 * @updated 2026-12-31T22:31:00+08:00
 */
import { lazy, Suspense } from 'react';
import { Badge } from '@components/ui/badge';
import { Button } from '@components/ui/button';
import { ApiError } from '@/api/client';
import { translateError, useUiTranslation } from '@/i18n';
import { useGitFileImage } from '@/use-query/git/use-git-file-image';
import { gitImageLimit } from '@shared/git/git-image';
import type { GitDiffLayer, GitFile, GitWorkingFileSource } from '@shared/git/git-workbench';
import { resolveFilePair } from './view-helpers';
import '@components/preview/styles/image.css';

const ImagePreview = lazy(() => import('@components/preview/pro-image-preview'));

function ImageVersion({
  projectId,
  treeId,
  path,
  source,
  deleted,
}: {
  projectId: string;
  treeId: string;
  path: string;
  source: GitWorkingFileSource;
  deleted: boolean;
}) {
  const { t, locale } = useUiTranslation('git');
  const image = useGitFileImage(projectId, treeId, path, source);
  const label = t(`diff.source.${source}`);
  const loading = (
    <p className="git-feedback" role="status">
      {t('board.loading')}
    </p>
  );
  const error = image.error;
  const limit = gitImageLimit.safeParse(
    error instanceof ApiError && error.code === 'GIT_IMAGE_TOO_LARGE' ? error.details : undefined,
  );
  const invalid = error instanceof ApiError && error.code === 'GIT_IMAGE_INVALID';
  let message = error ? translateError(error, t('board.failed')) : '';
  if (limit.success) {
    const { unit, actual, limit: max } = limit.data;
    message =
      unit === 'bytes'
        ? t('diff.imageBytes', { actual: actual.toLocaleString(locale), limit: max / 1024 / 1024 })
        : t('diff.imagePixels', {
            actual: actual.toLocaleString(locale),
            limit: max.toLocaleString(locale),
          });
  } else if (invalid) message = t('diff.imageInvalid');

  return (
    <section className="git-detail" aria-label={label}>
      <div className="git-diff-comparison-heading flex items-center gap-2">
        <span>{label}</span>
        {deleted && <Badge variant="destructive">{t('file.deleted')}</Badge>}
        {image.data && (
          <span className="ms-auto tabular-nums">
            {t('diff.imageSize', { size: image.data.size.toLocaleString(locale) })}
          </span>
        )}
      </div>
      {error ? (
        <div className="git-feedback" role="alert">
          <p>{message}</p>
          {!limit.success && !invalid && (
            <Button variant="outline" size="sm" onClick={() => void image.refetch()}>
              {t('board.retry')}
            </Button>
          )}
        </div>
      ) : image.data ? (
        <Suspense fallback={loading}>
          <ImagePreview
            compact
            file={{
              id: source + ':' + path,
              name: path,
              size: image.data.size,
              type: image.data.type,
              fileType: 'image',
              source: { kind: 'blob', blob: image.data, name: path },
            }}
          />
        </Suspense>
      ) : (
        loading
      )}
    </section>
  );
}

export function GitImageDiff({
  projectId,
  treeId,
  file,
  layer,
  comparing,
}: {
  projectId: string;
  treeId: string;
  file: GitFile;
  layer: GitDiffLayer;
  comparing: boolean;
}) {
  const { original, modified } = resolveFilePair(layer, file);
  const sources = comparing
    ? [
        resolveFilePair('staged', file).original,
        'index' as const,
        resolveFilePair('unstaged', file).modified,
      ]
    : [original, modified];
  return (
    <div className="git-image-diff">
      {sources.map(
        (source) =>
          source && (
            <ImageVersion
              key={source}
              projectId={projectId}
              treeId={treeId}
              path={source === 'head' ? (file.previousPath ?? file.path) : file.path}
              source={source}
              deleted={comparing ? source === 'index' && file.worktree === 'D' : !modified}
            />
          ),
      )}
    </div>
  );
}
