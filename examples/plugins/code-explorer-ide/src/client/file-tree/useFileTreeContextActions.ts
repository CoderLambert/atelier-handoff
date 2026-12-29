/**
 * @file 封装 FileTreeSidebar 的右键上下文动作（AI 对话、终端运行测试、文件对比、文件夹搜索、系统文件管理器）。
 * @implementation 聚合跨插件/宿主桥接动作，保持 FileTreeSidebar 主组件聚焦树状态与渲染。
 * @updated 2026-12-26T19:18:00-08:00
 */
import {
  useCallback,
  useEffect,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from 'react';
import type { AtelierHostSDK } from '@atelier/plugin-sdk';
import type { PluginLocale, PluginMessageKey } from '../i18n';
import { normalizeTreePath } from '../file-tree-navigation';
import { buildFolderIncludeGlob, resolvePasteDestinationDir } from '../file-tree-context-actions';
import {
  buildBatchChatPromptInstruction,
  buildRunTestCommand,
  buildUnifiedFileDiff,
  filterMinimalBatchTargets,
} from '../file-tree-enhancements';
import {
  basename,
  type CodeExplorerActions,
  type ReadFileResponse,
  type WorkspaceSearchActions,
} from '../types';
import type { CompareModalState, ContextMenuState } from './types';

export interface UseFileTreeContextActionsOptions {
  readonly projectId: string | null;
  readonly sdk: AtelierHostSDK;
  readonly actions: CodeExplorerActions;
  readonly workspaceSearch: WorkspaceSearchActions;
  readonly compareModal: CompareModalState | null;
  readonly compareReqSeqRef: MutableRefObject<number>;
  readonly compareCloseBtnRef: MutableRefObject<HTMLButtonElement | null>;
  readonly lastTriggerPathRef: MutableRefObject<string | null>;
  readonly focusTreeRow: (targetPath: string | null) => void;
  readonly setContextMenu: Dispatch<SetStateAction<ContextMenuState | null>>;
  readonly setCompareModal: Dispatch<SetStateAction<CompareModalState | null>>;
  readonly locale: PluginLocale;
  readonly t: (key: PluginMessageKey, params?: Readonly<Record<string, string | number>>) => string;
}

export function useFileTreeContextActions(opts: UseFileTreeContextActionsOptions) {
  const {
    projectId,
    sdk,
    actions,
    workspaceSearch,
    compareModal,
    compareReqSeqRef,
    compareCloseBtnRef,
    lastTriggerPathRef,
    focusTreeRow,
    setContextMenu,
    setCompareModal,
    locale,
    t,
  } = opts;

  const handleBatchAddToChat = useCallback(
    async (paths: readonly string[]) => {
      setContextMenu(null);
      const minimal = filterMinimalBatchTargets(paths)
        .map((p) => normalizeTreePath(p))
        .filter((p) => p.length > 0);
      if (minimal.length === 0 || !sdk.workbench?.chat?.insertToComposer) return;
      const result = await sdk.workbench.chat.insertToComposer({
        contextPaths: minimal,
        focus: true,
      });
      if (result.ok) {
        sdk.ui.toast({
          message: t('explorer.toastBatchAddedToChat', { count: minimal.length }),
          tone: 'info',
          durationMs: 1800,
        });
      } else {
        sdk.ui.toast({
          message: result.message || 'Unable to add paths to chat.',
          tone: 'error',
          durationMs: 2400,
        });
      }
    },
    [sdk, setContextMenu, t],
  );

  const handleAskAiPrompt = useCallback(
    async (paths: readonly string[], kind: 'review-changes' | 'explain-folder') => {
      setContextMenu(null);
      const minimal = filterMinimalBatchTargets(paths)
        .map((p) => normalizeTreePath(p))
        .filter((p) => p.length > 0);
      if (minimal.length === 0 || !sdk.workbench?.chat?.insertToComposer) return;
      const promptText = buildBatchChatPromptInstruction(kind, locale);
      const result = await sdk.workbench.chat.insertToComposer({
        contextPaths: minimal,
        text: promptText,
        mode: 'append',
        focus: true,
      });
      if (result.ok) {
        sdk.ui.toast({
          message: t('explorer.toastAiPromptInserted'),
          tone: 'info',
          durationMs: 1800,
        });
      } else {
        sdk.ui.toast({
          message: result.message || 'Unable to insert prompt into chat.',
          tone: 'error',
          durationMs: 2400,
        });
      }
    },
    [locale, sdk, setContextMenu, t],
  );

  const handleRunTestInTerminal = useCallback(
    async (targetPath: string) => {
      setContextMenu(null);
      const command = buildRunTestCommand(targetPath);
      if (!command) return;
      if (!sdk.workbench?.terminal?.isAvailable()) {
        sdk.ui.toast({
          message: t('explorer.toastTerminalUnavailable'),
          tone: 'info',
          durationMs: 2400,
        });
        return;
      }
      const result = await sdk.workbench.terminal.runInTab({
        command,
        title: `Test: ${basename(targetPath)}`,
        reuseByTitle: true,
        focus: true,
      });
      if (result.ok) {
        sdk.ui.toast({
          message: t('explorer.toastTestStarted', { name: basename(targetPath) }),
          tone: 'info',
          durationMs: 1800,
        });
      } else {
        sdk.ui.toast({
          message: result.message || t('explorer.toastTerminalUnavailable'),
          tone: 'error',
          durationMs: 2800,
        });
      }
    },
    [sdk, setContextMenu, t],
  );

  const handleOpenCompare = useCallback(
    async (leftPath: string, rightPath: string) => {
      setContextMenu(null);
      const seq = ++compareReqSeqRef.current;
      setCompareModal({
        leftPath,
        rightPath,
        loading: true,
        diff: '',
        additions: 0,
        deletions: 0,
        identical: false,
        error: '',
      });
      try {
        const [leftRes, rightRes] = await Promise.all([
          sdk.worker.call<ReadFileResponse>('fs.readFile', { path: leftPath }, { projectId }),
          sdk.worker.call<ReadFileResponse>('fs.readFile', { path: rightPath }, { projectId }),
        ]);
        if (compareReqSeqRef.current !== seq) return;
        const leftContent = typeof leftRes?.content === 'string' ? leftRes.content : '';
        const rightContent = typeof rightRes?.content === 'string' ? rightRes.content : '';
        const computed = buildUnifiedFileDiff(leftPath, leftContent, rightPath, rightContent);
        setCompareModal({
          leftPath,
          rightPath,
          loading: false,
          diff: computed.diff,
          additions: computed.additions,
          deletions: computed.deletions,
          identical: computed.identical,
          error: '',
        });
      } catch (err) {
        if (compareReqSeqRef.current !== seq) return;
        const message = err instanceof Error ? err.message : String(err);
        setCompareModal({
          leftPath,
          rightPath,
          loading: false,
          diff: '',
          additions: 0,
          deletions: 0,
          identical: false,
          error: message,
        });
      }
    },
    [compareReqSeqRef, projectId, sdk, setCompareModal, setContextMenu],
  );

  const isCompareModalOpen = Boolean(compareModal);
  useEffect(() => {
    if (!isCompareModalOpen) return;
    const rafId = window.requestAnimationFrame(() => {
      compareCloseBtnRef.current?.focus();
    });
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setCompareModal(null);
        if (lastTriggerPathRef.current) focusTreeRow(lastTriggerPathRef.current);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      window.cancelAnimationFrame(rafId);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [compareCloseBtnRef, focusTreeRow, isCompareModalOpen, lastTriggerPathRef, setCompareModal]);

  const handleFindInFolder = useCallback(
    (dirPath: string) => {
      workspaceSearch.setIncludePattern(buildFolderIncludeGlob(dirPath));
      actions.openSearchSurface();
      setContextMenu(null);
    },
    [actions, setContextMenu, workspaceSearch],
  );

  const handleRevealInFileManager = useCallback(
    async (targetPath: string) => {
      setContextMenu(null);
      try {
        await sdk.worker.call('fs.reveal', { path: targetPath }, { projectId });
      } catch (err) {
        const message = err instanceof Error ? err.message : t('explorer.toastRevealFailed');
        sdk.ui.toast({
          message: message || t('explorer.toastRevealFailed'),
          tone: 'error',
          durationMs: 2800,
        });
      }
    },
    [projectId, sdk, setContextMenu, t],
  );

  const handleOpenInTerminal = useCallback(
    async (targetPath: string, isDirectory: boolean) => {
      setContextMenu(null);
      if (!sdk.workbench?.terminal?.isAvailable()) {
        sdk.ui.toast({
          message: t('explorer.toastTerminalUnavailable'),
          tone: 'info',
          durationMs: 2400,
        });
        return;
      }
      const cwdRelative = resolvePasteDestinationDir(targetPath, isDirectory);
      const result = await sdk.workbench.terminal.runInTab({
        command: 'pwd',
        cwdRelative: cwdRelative || undefined,
        title: cwdRelative ? basename(cwdRelative) : 'Terminal',
        focus: true,
      });
      if (!result.ok) {
        sdk.ui.toast({
          message: result.message || t('explorer.toastTerminalUnavailable'),
          tone: 'error',
          durationMs: 2800,
        });
      }
    },
    [sdk, setContextMenu, t],
  );

  const handleAddToChat = useCallback(
    async (targetPath: string, _isDirectory: boolean) => {
      setContextMenu(null);
      const cleanPath = normalizeTreePath(targetPath);
      if (!cleanPath || !sdk.workbench?.chat?.insertToComposer) return;
      const result = await sdk.workbench.chat.insertToComposer({
        contextPaths: [cleanPath],
        focus: true,
      });
      if (result.ok) {
        sdk.ui.toast({
          message: t('explorer.toastAddedToChat', { name: basename(targetPath) }),
          tone: 'info',
          durationMs: 1600,
        });
      } else {
        sdk.ui.toast({
          message: result.message || 'Unable to add path to chat.',
          tone: 'error',
          durationMs: 2400,
        });
      }
    },
    [sdk, setContextMenu, t],
  );

  return {
    handleBatchAddToChat,
    handleAskAiPrompt,
    handleRunTestInTerminal,
    handleOpenCompare,
    handleFindInFolder,
    handleRevealInFileManager,
    handleOpenInTerminal,
    handleAddToChat,
  };
}
