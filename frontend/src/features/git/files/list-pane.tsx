/**
 * @file 渲染 Git 变更文件列表左侧栏（冲突置顶、分层列表、暂存与丢弃操作、提交区与储藏区）。
 * @implementation 按冲突、已暂存、未暂存与未跟踪分层渲染文件行，并承接底部提交与储藏面板。
 * @updated 2026-12-04T06:36:00Z
 */
import type { RefObject } from 'react';
import { GitPullRequest, Minus, Plus, X } from 'lucide-react';
import { Badge } from '@components/ui/badge';
import { Button } from '@components/ui/button';
import { translateError, useUiTranslation } from '@/i18n';
import type { GitDiffLayer, GitFile, GitFileDiscardRequest } from '@shared/git/git-workbench';
import { GitCommitArea } from '../commit-area';
import { GitStashPanel } from '../stash-panel';
import { GitFileLabel } from './label';
import { FILE_BADGES, fileChangeCode, knownStatus } from './view-helpers';
import { AppTooltip } from '@components/ui/tooltip';

export function GitFileListPane({
  cwd,
  fileListRef,
  conflictFiles,
  fileCount,
  stagedCount,
  groups,
  current,
  fileIndexError,
  fileActionsDisabled,
  discardDescription,
  onSelect,
  onToggleIndex,
  onOpenDiscard,
  onBusy,
  onRefreshAll,
  showToast,
}: {
  cwd: string;
  fileListRef: RefObject<HTMLDivElement | null>;
  conflictFiles: readonly string[];
  fileCount: number;
  stagedCount: number;
  groups: readonly { layer: GitDiffLayer; files: readonly GitFile[] }[];
  current?: { path: string; layer: GitDiffLayer };
  fileIndexError?: unknown;
  fileActionsDisabled: boolean;
  discardDescription: (layer: GitFileDiscardRequest['targets'][number]['layer']) => string;
  onSelect: (next: { path: string; layer: GitDiffLayer }) => void;
  onToggleIndex: (path: string, layer: 'staged' | 'unstaged' | 'untracked') => void;
  onOpenDiscard: (button: HTMLButtonElement, targets: GitFileDiscardRequest['targets']) => void;
  onBusy: (value: boolean) => void;
  onRefreshAll: () => Promise<void>;
  showToast?: (msg: string, type?: 'success' | 'error', stderr?: string) => void;
}) {
  const { t, locale } = useUiTranslation('git');
  const number = new Intl.NumberFormat(locale);

  return (
    <div className="git-list git-file-list flex flex-col min-h-0">
      <div
        ref={fileListRef}
        className="git-file-scroll"
        tabIndex={0}
        role="region"
        aria-label={t('files.list')}
      >
        {fileIndexError ? (
          <p className="git-feedback" role="alert">
            {translateError(fileIndexError, t('files.indexFailed'))}
          </p>
        ) : null}
        {conflictFiles.length > 0 && (
          <section
            className="git-list-group border-b border-destructive/20 pb-2 mb-2"
            key="conflicts-pinned"
          >
            <h3 className="text-destructive font-semibold flex items-center justify-between">
              <span>{t('files.conflicted')}</span>
              <Badge variant="destructive">{number.format(conflictFiles.length)}</Badge>
            </h3>
            <ul>
              {conflictFiles.map((cPath) => (
                <li key={`conflict-${cPath}`}>
                  <Button
                    className="git-list-button git-file-row justify-start"
                    variant="ghost"
                    size="sm"
                    aria-pressed={current?.path === cPath}
                    onClick={() => onSelect({ path: cPath, layer: 'conflict' })}
                  >
                    <div className="flex items-center gap-1 justify-between w-full min-w-0">
                      <GitFileLabel path={cPath} />
                      <Badge variant="destructive" title={t('file.conflict')}>
                        <span aria-hidden="true">!</span>
                      </Badge>
                    </div>
                  </Button>
                </li>
              ))}
            </ul>
          </section>
        )}

        {fileCount === 0 && conflictFiles.length === 0 ? (
          <div className="git-files-empty p-6">
            <GitPullRequest aria-hidden="true" />
            <p>{t('files.clean')}</p>
          </div>
        ) : (
          groups.map(({ layer, files }) =>
            files.length ? (
              <section className="git-list-group" key={layer}>
                <h3>
                  {t(`layer.${layer}`)}
                  <Badge variant={layer === 'staged' ? 'success' : 'secondary'}>
                    {number.format(files.length)}
                  </Badge>
                </h3>
                <ul>
                  {files.map((file) => {
                    const code = fileChangeCode(file, layer);
                    const badge = knownStatus(code) ? FILE_BADGES[code] : FILE_BADGES.M;
                    const indexLabel = t(
                      layer === 'staged' ? 'files.unstageFile' : 'files.stageFile',
                      { path: file.path },
                    );
                    const IndexIcon = layer === 'staged' ? Minus : Plus;
                    return (
                      <li key={file.path}>
                        <div className="flex items-center w-full group">
                          <AppTooltip
                            content={
                              file.previousPath ? file.previousPath + ' → ' + file.path : file.path
                            }
                            side="top"
                          >
                            <Button
                              className="git-list-button git-file-row justify-start flex-1 min-w-0"
                              variant="ghost"
                              size="sm"
                              aria-pressed={current?.path === file.path && current.layer === layer}

                              onClick={() => onSelect({ path: file.path, layer })}
                            >
                              <div className="flex items-center gap-1 justify-between w-full min-w-0">
                                <GitFileLabel path={file.path} />
                                <Badge variant={badge.variant} title={t(badge.message)}>
                                  <span aria-hidden="true">{code}</span>
                                  <span className="sr-only">{t(badge.message)}</span>
                                </Badge>
                              </div>
                            </Button>
                          </AppTooltip>
                          {layer !== 'conflict' && !file.path.endsWith('/') ? (
                            <AppTooltip content={indexLabel} side="top">
                              <Button
                                type="button"
                                size="icon-xs"
                                variant="ghost"
                                className="size-7 shrink-0"
                                disabled={fileActionsDisabled}

                                aria-label={indexLabel}
                                onClick={() => onToggleIndex(file.path, layer)}
                              >
                                <IndexIcon aria-hidden="true" />
                              </Button>
                            </AppTooltip>
                          ) : null}
                          {layer !== 'conflict' && !file.path.endsWith('/') ? (
                            <AppTooltip content={discardDescription(layer)} side="top">
                              <Button
                                type="button"
                                size="icon-xs"
                                variant="ghost"
                                disabled={fileActionsDisabled}
                                className="git-file-discard size-7 shrink-0 text-muted-foreground hover:text-destructive"

                                aria-label={t('files.discardPath', {
                                  path: file.path,
                                  action: discardDescription(layer),
                                })}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onOpenDiscard(e.currentTarget, [{ path: file.path, layer }]);
                                }}
                              >
                                <X className="w-3.5 h-3.5" aria-hidden="true" />
                              </Button>
                            </AppTooltip>
                          ) : null}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ) : null,
          )
        )}
      </div>

      <GitCommitArea
        cwd={cwd}
        disabled={fileActionsDisabled}
        stagedCount={stagedCount}
        onBusy={onBusy}
        onRefreshAll={onRefreshAll}
        showToast={showToast}
      />

      <GitStashPanel
        cwd={cwd}
        onRefreshAll={() => {
          void onRefreshAll();
        }}
        showToast={showToast}
      />
    </div>
  );
}
