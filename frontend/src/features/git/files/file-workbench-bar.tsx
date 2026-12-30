/**
 * @file 提供工作树文件详情面板的工作台工具栏（Blame / 文件历史 / Monaco Diff）与 Monaco Diff 扩展容器。
 * @implementation 复用 Button、Badge、FileHistoryList 与 CodeDiffEditor，按需展开单文件 --follow 提交历史抽屉，并挂载 Hunk 操作、冲突 CodeLens、Blame 边栏与 Ask AI 扩展。
 * @updated 2026-12-29T21:50:00-06:00
 */
import { useCallback, useEffect, useMemo, useRef } from 'react';
import { Code2, GitCommitHorizontal, History } from 'lucide-react';
import {
  CodeDiffEditor,
  type MonacoDiffGitExtensionsConfig,
} from '@components/code/code-diff-editor';
import type { GitAskAiSelectionPayload } from '@components/code/extensions/git-ask-ai';
import { Badge } from '@components/ui/badge';
import { Button } from '@components/ui/button';
import { translateError, useUiTranslation } from '@/i18n';
import { useGitConflictResolve } from '@/use-query/git/use-git-conflict-resolve';
import { useGitFileContent } from '@/use-query/git/use-git-file-content';
import { useGitHunkOps } from '@/use-query/git/use-git-hunk-ops';
import type {
  GitCommit,
  GitDiffLayer,
  GitFile,
  GitFileBlameBlock,
  GitWorkingFileSource,
} from '@shared/git/git-workbench';
import { FileHistoryList } from '../widgets/file-history-list';

import { parseConflictDocument } from '@shared/git/conflict-parser';

async function sha256Hex(text: string): Promise<string | null> {
  if (typeof crypto === 'undefined' || !crypto.subtle) return null;
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export interface FileWorkbenchBarProps {
  readonly projectId: string;
  readonly worktreeId: string;
  readonly filePath: string;
  readonly showBlame: boolean;
  readonly onToggleBlame: () => void;
  readonly blameLoading?: boolean;
  readonly showHistory: boolean;
  readonly onToggleHistory: () => void;
  readonly showMonacoDiff: boolean;
  readonly onToggleMonacoDiff: () => void;
  readonly isConflicted?: boolean;
  readonly onSelectCommit?: (commit: GitCommit) => void;
}

export function FileWorkbenchBar({
  projectId,
  worktreeId,
  filePath,
  showBlame,
  onToggleBlame,
  blameLoading = false,
  showHistory,
  onToggleHistory,
  showMonacoDiff,
  onToggleMonacoDiff,
  isConflicted = false,
  onSelectCommit,
}: FileWorkbenchBarProps) {
  const { t } = useUiTranslation('git');

  return (
    <div className="flex flex-col border-b border-border bg-card">
      <div className="flex flex-wrap items-center gap-1.5 px-3 py-1.5">
        <Button
          type="button"
          size="xs"
          variant={showBlame ? 'secondary' : 'ghost'}
          aria-pressed={showBlame}
          data-hint-weight="110"
          onClick={onToggleBlame}
        >
          <GitCommitHorizontal aria-hidden="true" />
          <span>{blameLoading ? t('board.loading') : t('workbench.blame')}</span>
        </Button>

        <Button
          type="button"
          size="xs"
          variant={showHistory ? 'secondary' : 'ghost'}
          aria-pressed={showHistory}
          data-hint-weight="110"
          onClick={onToggleHistory}
        >
          <History aria-hidden="true" />
          <span>{t('fileHistory.title')}</span>
        </Button>

        <Button
          type="button"
          size="xs"
          variant={showMonacoDiff ? 'secondary' : 'ghost'}
          aria-pressed={showMonacoDiff}
          onClick={onToggleMonacoDiff}
        >
          <Code2 aria-hidden="true" />
          <span>{t('workbench.monacoDiff')}</span>
        </Button>

        {isConflicted ? <Badge variant="warning">{t('file.conflict')}</Badge> : null}
      </div>

      {showHistory ? (
        <div className="max-h-72 overflow-y-auto border-t border-border bg-muted/30 px-3 py-2">
          <FileHistoryList
            projectId={projectId}
            worktreeId={worktreeId}
            path={filePath}
            onSelectCommit={onSelectCommit}
          />
        </div>
      ) : null}
    </div>
  );
}

function WorktreeSourceLoader({
  projectId,
  treeId,
  source,
  path,
  children,
}: {
  projectId: string;
  treeId: string;
  source: GitWorkingFileSource;
  path: string;
  children: (state: { text?: string; error?: unknown; retry: () => void }) => React.ReactNode;
}) {
  const query = useGitFileContent(projectId, {
    kind: 'worktree',
    worktreeId: treeId,
    source,
    path,
  });
  return (
    <>
      {children({ text: query.data?.text, error: query.error, retry: () => void query.refetch() })}
    </>
  );
}

function resolveMonacoPairSources(
  layer: GitDiffLayer,
  activeFile?: GitFile,
): { original: GitWorkingFileSource | null; modified: GitWorkingFileSource | null } {
  if (layer === 'untracked') return { original: null, modified: 'worktree' };
  if (layer === 'conflict') return { original: 'head', modified: 'worktree' };
  if (layer === 'staged') {
    return {
      original: activeFile?.index === 'A' ? null : 'head',
      modified: activeFile?.index === 'D' ? null : 'index',
    };
  }
  return { original: 'index', modified: activeFile?.worktree === 'D' ? null : 'worktree' };
}

function MonacoDiffBody({
  projectId,
  treeId,
  path,
  layer,
  originalText,
  modifiedText,
  split,
  blameLines,
  isConflicted,
  showToast,
}: {
  projectId: string;
  treeId: string;
  path: string;
  layer: GitDiffLayer;
  originalText: string;
  modifiedText: string;
  split: boolean;
  blameLines?: readonly GitFileBlameBlock[];
  isConflicted: boolean;
  showToast?: (msg: string, type?: 'success' | 'error', stderr?: string) => void;
}) {
  const { t } = useUiTranslation('git');
  const { mutateAsync: applyHunkAsync } = useGitHunkOps(projectId, treeId);
  const { mutateAsync: resolveConflictAsync } = useGitConflictResolve(projectId, treeId);
  const expectedShaRef = useRef<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    expectedShaRef.current = null;
    void sha256Hex(modifiedText).then((hash) => {
      if (!cancelled) expectedShaRef.current = hash;
    });
    return () => {
      cancelled = true;
    };
  }, [modifiedText]);

  const handleAskAi = useCallback(
    async (payload: GitAskAiSelectionPayload) => {
      try {
        await navigator.clipboard.writeText(payload.promptMarkdown);
        showToast?.(t('workbench.askAiCopied'), 'success');
      } catch (err) {
        showToast?.(translateError(err, t('workbench.askAiCopyFailed')), 'error');
      }
    },
    [showToast, t],
  );

  const hasConflictMarkers = useMemo(
    () => isConflicted || parseConflictDocument(modifiedText).hasConflicts,
    [isConflicted, modifiedText],
  );

  const gitExtensions = useMemo<MonacoDiffGitExtensionsConfig>(() => {
    const mode = layer === 'staged' ? 'staged' : 'unstaged';
    const allowHunks = layer === 'staged' || layer === 'unstaged';
    const runHunk = async (
      action: 'stage' | 'unstage' | 'discard',
      patch: string,
      successMessage: string,
    ) => {
      try {
        await applyHunkAsync({ path, action, patch });
        showToast?.(successMessage, 'success');
      } catch (err) {
        showToast?.(translateError(err, t('workbench.hunkFailed')), 'error');
      }
    };
    return {
      filePath: path,
      hunkOps: allowHunks
        ? {
            mode,
            labels: {
              stage: t('workbench.stageHunk'),
              unstage: t('workbench.unstageHunk'),
              discard: t('workbench.discardHunk'),
            },
            onStageHunk: (hunk) => runHunk('stage', hunk.patch, t('workbench.hunkStaged')),
            onUnstageHunk: (hunk) => runHunk('unstage', hunk.patch, t('workbench.hunkUnstaged')),
            onDiscardHunk: (hunk) => runHunk('discard', hunk.patch, t('workbench.hunkDiscarded')),
          }
        : undefined,
      conflictResolve: hasConflictMarkers
        ? {
            labels: {
              acceptCurrent: t('workbench.acceptCurrent'),
              acceptIncoming: t('workbench.acceptIncoming'),
              acceptBoth: t('workbench.acceptBoth'),
              compare: t('workbench.compareConflict'),
            },
            onResolved: (_block, _choice, nextContent) => {
              void (async () => {
                const expectedSha256 = expectedShaRef.current ?? (await sha256Hex(modifiedText));
                if (!expectedSha256) {
                  showToast?.(t('workbench.conflictResolveFailed'), 'error');
                  return;
                }
                try {
                  const receipt = await resolveConflictAsync({
                    path,
                    content: nextContent,
                    expectedSha256,
                    stageAfterWrite: false,
                  });
                  expectedShaRef.current = receipt.sha256;
                  showToast?.(t('workbench.conflictResolved'), 'success');
                } catch (err) {
                  showToast?.(translateError(err, t('workbench.conflictResolveFailed')), 'error');
                }
              })();
            },
          }
        : undefined,
      blameLines,
      askAiLabel: t('workbench.askAi'),
      onAskAi: handleAskAi,
    };
  }, [
    applyHunkAsync,
    blameLines,
    handleAskAi,
    hasConflictMarkers,
    resolveConflictAsync,
    layer,
    modifiedText,
    path,
    showToast,
    t,
  ]);

  return (
    <div className="min-h-60 flex-1">
      <CodeDiffEditor
        projectId={projectId}
        filePath={path}
        originalValue={originalText}
        modifiedValue={modifiedText}
        renderSideBySide={split}
        readOnly={!hasConflictMarkers}
        height="100%"
        gitExtensions={gitExtensions}
      />
    </div>
  );
}

export interface MonacoFileDiffProps {
  readonly projectId: string;
  readonly treeId: string;
  readonly path: string;
  readonly layer: GitDiffLayer;
  readonly activeFile?: GitFile;
  readonly split: boolean;
  readonly blameLines?: readonly GitFileBlameBlock[];
  readonly isConflicted: boolean;
  readonly showToast?: (msg: string, type?: 'success' | 'error', stderr?: string) => void;
  readonly renderFeedback: (error: unknown, retry: () => void) => React.ReactNode;
}

export function MonacoFileDiff({
  projectId,
  treeId,
  path,
  layer,
  activeFile,
  split,
  blameLines,
  isConflicted,
  showToast,
  renderFeedback,
}: MonacoFileDiffProps) {
  const sources = resolveMonacoPairSources(layer, activeFile);

  const renderModified = (originalText: string) => {
    if (!sources.modified) {
      return (
        <MonacoDiffBody
          projectId={projectId}
          treeId={treeId}
          path={path}
          layer={layer}
          originalText={originalText}
          modifiedText=""
          split={split}
          blameLines={blameLines}
          isConflicted={isConflicted}
          showToast={showToast}
        />
      );
    }
    return (
      <WorktreeSourceLoader
        projectId={projectId}
        treeId={treeId}
        source={sources.modified}
        path={path}
      >
        {(mod) =>
          mod.error || mod.text === undefined ? (
            renderFeedback(mod.error, mod.retry)
          ) : (
            <MonacoDiffBody
              projectId={projectId}
              treeId={treeId}
              path={path}
              layer={layer}
              originalText={originalText}
              modifiedText={mod.text}
              split={split}
              blameLines={blameLines}
              isConflicted={isConflicted}
              showToast={showToast}
            />
          )
        }
      </WorktreeSourceLoader>
    );
  };

  if (!sources.original) return renderModified('');

  return (
    <WorktreeSourceLoader
      projectId={projectId}
      treeId={treeId}
      source={sources.original}
      path={path}
    >
      {(orig) =>
        orig.error || orig.text === undefined
          ? renderFeedback(orig.error, orig.retry)
          : renderModified(orig.text)
      }
    </WorktreeSourceLoader>
  );
}
