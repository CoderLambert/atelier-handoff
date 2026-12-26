/**
 * @file examples/plugins/code-explorer-ide/src/client/file-tree/FileTreeContextMenu.tsx
 * @implementation 渲染文件树右键菜单 Portal（单选/多选 CRUD、剪贴板、终端/访达、文件对比与 AI 对话快捷指令）。
 * @updated 2026-12-26
 */

import type { MutableRefObject, RefObject } from 'react';
import { createPortal } from 'react-dom';
import type { AtelierHostSDK } from '@atelier/plugin-sdk';
import {
  ArrowLeftRight,
  ChevronsDownUp,
  ClipboardPaste,
  Copy,
  CopyPlus,
  FileCode2,
  FileDiff,
  FilePlus2,
  FileType,
  FolderOpen,
  FolderPlus,
  FolderSearch,
  MessageSquarePlus,
  Pencil,
  Pin,
  Play,
  RefreshCw,
  Scissors,
  Sparkles,
  Terminal,
  Trash2,
} from 'lucide-react';
import { usePluginI18n } from '../i18n';
import { getParentDir } from '../file-tree-navigation';
import {
  canPasteIntoTarget,
  resolvePasteDestinationDir,
  type FileTreeClipboardEntry,
} from '../file-tree-context-actions';
import { filterMinimalBatchTargets, isTestFilePath } from '../file-tree-enhancements';
import {
  basename,
  copyText,
  PLUGIN_ID,
  type CodeExplorerActions,
  type CopyPathResponse,
  type DirEntry,
  type GitStatusFile,
} from '../types';
import type { ContextMenuState } from './types';

export interface FileTreeContextMenuProps {
  readonly contextMenu: ContextMenuState;
  readonly portalRoot: HTMLElement;
  readonly contextMenuRef: RefObject<HTMLDivElement | null>;
  readonly sdk: AtelierHostSDK;
  readonly actions: CodeExplorerActions;
  readonly projectId: string | null;
  readonly clipboard: FileTreeClipboardEntry | null;
  readonly gitMap: ReadonlyMap<string, GitStatusFile>;
  readonly selectedPaths: ReadonlySet<string>;
  readonly dirCacheRef: RefObject<Record<string, readonly DirEntry[]>>;
  readonly pinned: readonly string[];
  readonly mutating: boolean;
  readonly compareAnchorPath: string | null;
  readonly setContextMenu: (next: ContextMenuState | null) => void;
  readonly setCompareAnchorPath: (next: string | null) => void;
  readonly togglePin: (filePath: string) => void;
  readonly startInlineCreate: (mode: 'create-file' | 'create-dir', parentDir?: string) => void;
  readonly startInlineRename: (targetPath: string, isDirectory: boolean) => void;
  readonly requestDelete: (targetPath: string, isDirectory: boolean) => void;
  readonly requestBatchDelete: (paths: readonly string[]) => void;
  readonly handleCut: (targetPath: string, isDirectory: boolean) => void;
  readonly handleCopy: (targetPath: string, isDirectory: boolean) => void;
  readonly handlePaste: (targetPath: string, isDirectory: boolean) => Promise<void>;
  readonly handleDuplicate: (targetPath: string, isDirectory: boolean) => void;
  readonly handleFindInFolder: (dirPath: string) => void;
  readonly handleRevealInFileManager: (targetPath: string, isDirectory?: boolean) => void;
  readonly handleOpenInTerminal: (targetPath: string, isDirectory: boolean) => void;
  readonly handleAddToChat: (targetPath: string, isDirectory: boolean) => void;
  readonly handleBatchAddToChat: (paths: readonly string[]) => void;
  readonly handleAskAiPrompt: (
    paths: readonly string[],
    kind: 'review-changes' | 'explain-folder',
  ) => Promise<void>;
  readonly handleRunTestInTerminal: (filePath: string) => void;
  readonly handleOpenCompare: (leftPath: string, rightPath: string) => void;
  readonly handleCollapseSubfolders: (dirPath: string) => void;
  readonly handleRefreshFolder: (dirPath: string) => void;
}

export function FileTreeContextMenu({
  contextMenu,
  portalRoot,
  contextMenuRef,
  sdk,
  actions,
  projectId,
  clipboard,
  gitMap,
  selectedPaths,
  dirCacheRef,
  pinned,
  mutating,
  compareAnchorPath,
  setContextMenu,
  setCompareAnchorPath,
  togglePin,
  startInlineCreate,
  startInlineRename,
  requestDelete,
  requestBatchDelete,
  handleCut,
  handleCopy,
  handlePaste,
  handleDuplicate,
  handleFindInFolder,
  handleRevealInFileManager,
  handleOpenInTerminal,
  handleAddToChat,
  handleBatchAddToChat,
  handleAskAiPrompt,
  handleRunTestInTerminal,
  handleOpenCompare,
  handleCollapseSubfolders,
  handleRefreshFolder,
}: FileTreeContextMenuProps) {
  const { t } = usePluginI18n();
  return (() => {
    const pasteDestDir = resolvePasteDestinationDir(
      contextMenu.targetPath,
      contextMenu.isDirectory,
    );
    const pasteAllowed = canPasteIntoTarget(clipboard, pasteDestDir);
    const terminalAvailable = Boolean(sdk.workbench?.terminal?.isAvailable());
    const hasGitChange =
      !contextMenu.isRoot && !contextMenu.isDirectory && gitMap.has(contextMenu.targetPath);
    const isTestFile =
      !contextMenu.isRoot && !contextMenu.isDirectory && isTestFilePath(contextMenu.targetPath);
    const isBatchSelection =
      !contextMenu.isRoot && selectedPaths.size > 1 && selectedPaths.has(contextMenu.targetPath);
    const batchList = isBatchSelection ? filterMinimalBatchTargets([...selectedPaths]) : [];
    const batchSelectedFiles =
      batchList.length === 2
        ? batchList.filter((itemPath) => {
            const parent = getParentDir(itemPath);
            const entry = (dirCacheRef.current[parent] ?? []).find(
              (e) => e.name === basename(itemPath),
            );
            return !(entry && (entry.isDirectory || entry.kind === 'directory'));
          })
        : [];
    const modKey =
      typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform) ? '⌘' : 'Ctrl+';

    return createPortal(
      <div data-plugin-id={PLUGIN_ID} className="ce-portal-layer">
        <div
          ref={contextMenuRef}
          className="ce-context-menu"
          role="menu"
          aria-label={t('explorer.menuAria')}
          style={{ left: `${contextMenu.x}px`, top: `${contextMenu.y}px` }}
        >
          {isBatchSelection ? (
            <>
              <button
                type="button"
                role="menuitem"
                className="ce-context-item"
                onClick={() => void handleBatchAddToChat(batchList)}
              >
                <MessageSquarePlus size={13} aria-hidden="true" />
                <span>{t('explorer.menuAddSelectedToChat', { count: batchList.length })}</span>
              </button>
              {batchSelectedFiles.length === 2 && (
                <button
                  type="button"
                  role="menuitem"
                  className="ce-context-item"
                  onClick={() =>
                    void handleOpenCompare(batchSelectedFiles[0] ?? '', batchSelectedFiles[1] ?? '')
                  }
                >
                  <ArrowLeftRight size={13} aria-hidden="true" />
                  <span>{t('explorer.menuCompareSelected')}</span>
                </button>
              )}
              <div className="ce-context-sep" role="separator" />
              <button
                type="button"
                role="menuitem"
                className="ce-context-item ce-context-item--danger"
                onClick={() => requestBatchDelete(batchList)}
              >
                <Trash2 size={13} aria-hidden="true" />
                <span>{t('explorer.menuDeleteSelected', { count: batchList.length })}</span>
              </button>
            </>
          ) : contextMenu.isDirectory ? (
            <>
              <button
                type="button"
                role="menuitem"
                className="ce-context-item"
                onClick={() => void startInlineCreate('create-file', contextMenu.targetPath)}
              >
                <FilePlus2 size={13} aria-hidden="true" />
                <span>{t('explorer.menuNewFile')}</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="ce-context-item"
                onClick={() => void startInlineCreate('create-dir', contextMenu.targetPath)}
              >
                <FolderPlus size={13} aria-hidden="true" />
                <span>{t('explorer.menuNewFolder')}</span>
              </button>
              <div className="ce-context-sep" role="separator" />
              <button
                type="button"
                role="menuitem"
                className="ce-context-item"
                onClick={() => handleFindInFolder(contextMenu.targetPath)}
              >
                <FolderSearch size={13} aria-hidden="true" />
                <span>
                  {contextMenu.isRoot
                    ? t('explorer.menuFindInWorkspace')
                    : t('explorer.menuFindInFolder')}
                </span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="ce-context-item"
                onClick={() => void handleRevealInFileManager(contextMenu.targetPath)}
              >
                <FolderOpen size={13} aria-hidden="true" />
                <span>{t('explorer.menuRevealInFileManager')}</span>
              </button>
              {terminalAvailable && (
                <button
                  type="button"
                  role="menuitem"
                  className="ce-context-item"
                  onClick={() => void handleOpenInTerminal(contextMenu.targetPath, true)}
                >
                  <Terminal size={13} aria-hidden="true" />
                  <span>{t('explorer.menuOpenInTerminal')}</span>
                </button>
              )}
              {!contextMenu.isRoot && (
                <>
                  <button
                    type="button"
                    role="menuitem"
                    className="ce-context-item"
                    onClick={() => void handleAddToChat(contextMenu.targetPath, true)}
                  >
                    <MessageSquarePlus size={13} aria-hidden="true" />
                    <span>{t('explorer.menuAddToChat')}</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="ce-context-item"
                    onClick={() =>
                      void handleAskAiPrompt([contextMenu.targetPath], 'explain-folder')
                    }
                  >
                    <Sparkles size={13} aria-hidden="true" />
                    <span>{t('explorer.menuAskAiExplainFolder')}</span>
                  </button>
                </>
              )}
            </>
          ) : (
            <>
              <button
                type="button"
                role="menuitem"
                className="ce-context-item"
                onClick={() => {
                  actions.openFileSurface(contextMenu.targetPath, undefined, undefined, projectId);
                  setContextMenu(null);
                }}
              >
                <FileCode2 size={13} aria-hidden="true" />
                <span>{t('explorer.menuOpen')}</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="ce-context-item"
                onClick={() => {
                  togglePin(contextMenu.targetPath);
                  setContextMenu(null);
                }}
              >
                <Pin size={13} aria-hidden="true" />
                <span>
                  {pinned.includes(contextMenu.targetPath)
                    ? t('explorer.menuUnpinFile')
                    : t('explorer.menuPinFile')}
                </span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="ce-context-item"
                onClick={() => void handleRevealInFileManager(contextMenu.targetPath)}
              >
                <FolderOpen size={13} aria-hidden="true" />
                <span>{t('explorer.menuRevealInFileManager')}</span>
              </button>
              {terminalAvailable && (
                <button
                  type="button"
                  role="menuitem"
                  className="ce-context-item"
                  onClick={() => void handleOpenInTerminal(contextMenu.targetPath, false)}
                >
                  <Terminal size={13} aria-hidden="true" />
                  <span>{t('explorer.menuOpenInTerminal')}</span>
                </button>
              )}
              <div className="ce-context-sep" role="separator" />
              {isTestFile && terminalAvailable && (
                <button
                  type="button"
                  role="menuitem"
                  className="ce-context-item"
                  onClick={() => void handleRunTestInTerminal(contextMenu.targetPath)}
                >
                  <Play size={13} aria-hidden="true" />
                  <span>{t('explorer.menuRunTestInTerminal')}</span>
                </button>
              )}
              {hasGitChange && (
                <>
                  <button
                    type="button"
                    role="menuitem"
                    className="ce-context-item"
                    onClick={() => {
                      actions.openDiffSurface(contextMenu.targetPath);
                      setContextMenu(null);
                    }}
                  >
                    <FileDiff size={13} aria-hidden="true" />
                    <span>{t('explorer.menuOpenChanges')}</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="ce-context-item"
                    onClick={() =>
                      void handleAskAiPrompt([contextMenu.targetPath], 'review-changes')
                    }
                  >
                    <Sparkles size={13} aria-hidden="true" />
                    <span>{t('explorer.menuAskAiReviewChanges')}</span>
                  </button>
                </>
              )}
              <button
                type="button"
                role="menuitem"
                className="ce-context-item"
                onClick={() => void handleAddToChat(contextMenu.targetPath, false)}
              >
                <MessageSquarePlus size={13} aria-hidden="true" />
                <span>{t('explorer.menuAddToChat')}</span>
              </button>
              <div className="ce-context-sep" role="separator" />
              <button
                type="button"
                role="menuitem"
                className="ce-context-item"
                onClick={() => {
                  setCompareAnchorPath(contextMenu.targetPath);
                  setContextMenu(null);
                  sdk.ui.toast({
                    message: t('explorer.toastSelectedForCompare', {
                      name: basename(contextMenu.targetPath),
                    }),
                    tone: 'info',
                    durationMs: 2000,
                  });
                }}
              >
                <ArrowLeftRight size={13} aria-hidden="true" />
                <span>{t('explorer.menuSelectForCompare')}</span>
              </button>
              {compareAnchorPath && compareAnchorPath !== contextMenu.targetPath && (
                <button
                  type="button"
                  role="menuitem"
                  className="ce-context-item"
                  onClick={() => void handleOpenCompare(compareAnchorPath, contextMenu.targetPath)}
                >
                  <FileDiff size={13} aria-hidden="true" />
                  <span>
                    {t('explorer.menuCompareWithSelected', {
                      name: basename(compareAnchorPath),
                    })}
                  </span>
                </button>
              )}
            </>
          )}

          {isBatchSelection ? null : contextMenu.isRoot ? (
            <>
              <div className="ce-context-sep" role="separator" />
              <button
                type="button"
                role="menuitem"
                className="ce-context-item"
                disabled={!pasteAllowed || mutating}
                onClick={() => void handlePaste('', true)}
              >
                <ClipboardPaste size={13} aria-hidden="true" />
                <span>{t('explorer.menuPaste')}</span>
                <span className="ce-context-kbd">{`${modKey}V`}</span>
              </button>
              <div className="ce-context-sep" role="separator" />
              <button
                type="button"
                role="menuitem"
                className="ce-context-item"
                onClick={() => handleCollapseSubfolders('')}
              >
                <ChevronsDownUp size={13} aria-hidden="true" />
                <span>{t('explorer.menuCollapseSubfolders')}</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="ce-context-item"
                onClick={() => handleRefreshFolder('')}
              >
                <RefreshCw size={13} aria-hidden="true" />
                <span>{t('explorer.menuRefreshFolder')}</span>
              </button>
            </>
          ) : (
            <>
              <div className="ce-context-sep" role="separator" />
              <button
                type="button"
                role="menuitem"
                className="ce-context-item"
                onClick={() => handleCut(contextMenu.targetPath, contextMenu.isDirectory)}
              >
                <Scissors size={13} aria-hidden="true" />
                <span>{t('explorer.menuCut')}</span>
                <span className="ce-context-kbd">{`${modKey}X`}</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="ce-context-item"
                onClick={() => handleCopy(contextMenu.targetPath, contextMenu.isDirectory)}
              >
                <Copy size={13} aria-hidden="true" />
                <span>{t('explorer.menuCopy')}</span>
                <span className="ce-context-kbd">{`${modKey}C`}</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="ce-context-item"
                disabled={!pasteAllowed || mutating}
                onClick={() => void handlePaste(contextMenu.targetPath, contextMenu.isDirectory)}
              >
                <ClipboardPaste size={13} aria-hidden="true" />
                <span>{t('explorer.menuPaste')}</span>
                <span className="ce-context-kbd">{`${modKey}V`}</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="ce-context-item"
                disabled={mutating}
                onClick={() =>
                  void handleDuplicate(contextMenu.targetPath, contextMenu.isDirectory)
                }
              >
                <CopyPlus size={13} aria-hidden="true" />
                <span>{t('explorer.menuDuplicate')}</span>
              </button>
              <div className="ce-context-sep" role="separator" />
              <button
                type="button"
                role="menuitem"
                className="ce-context-item"
                onClick={() => {
                  void copyText(contextMenu.targetPath)
                    .then(() =>
                      sdk.ui.toast({
                        message: t('explorer.menuCopiedRelativePath'),
                        tone: 'info',
                        durationMs: 1400,
                      }),
                    )
                    .catch(() => undefined);
                  setContextMenu(null);
                }}
              >
                <Copy size={13} aria-hidden="true" />
                <span>{t('explorer.menuCopyRelativePath')}</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="ce-context-item"
                onClick={() => {
                  void copyText(basename(contextMenu.targetPath))
                    .then(() =>
                      sdk.ui.toast({
                        message: t('explorer.menuCopiedName'),
                        tone: 'info',
                        durationMs: 1400,
                      }),
                    )
                    .catch(() => undefined);
                  setContextMenu(null);
                }}
              >
                <FileType size={13} aria-hidden="true" />
                <span>{t('explorer.menuCopyName')}</span>
              </button>
              {contextMenu.isDirectory && (
                <>
                  <div className="ce-context-sep" role="separator" />
                  <button
                    type="button"
                    role="menuitem"
                    className="ce-context-item"
                    onClick={() => handleCollapseSubfolders(contextMenu.targetPath)}
                  >
                    <ChevronsDownUp size={13} aria-hidden="true" />
                    <span>{t('explorer.menuCollapseSubfolders')}</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="ce-context-item"
                    onClick={() => handleRefreshFolder(contextMenu.targetPath)}
                  >
                    <RefreshCw size={13} aria-hidden="true" />
                    <span>{t('explorer.menuRefreshFolder')}</span>
                  </button>
                </>
              )}
              <div className="ce-context-sep" role="separator" />
              <button
                type="button"
                role="menuitem"
                className="ce-context-item"
                onClick={() => startInlineRename(contextMenu.targetPath, contextMenu.isDirectory)}
              >
                <Pencil size={13} aria-hidden="true" />
                <span>{t('explorer.menuRename')}</span>
                <span className="ce-context-kbd">F2</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="ce-context-item ce-context-item--danger"
                onClick={() => requestDelete(contextMenu.targetPath, contextMenu.isDirectory)}
              >
                <Trash2 size={13} aria-hidden="true" />
                <span>{t('explorer.menuDelete')}</span>
                <span className="ce-context-kbd">Del</span>
              </button>
            </>
          )}
        </div>
      </div>,
      portalRoot,
    );
  })();
}
