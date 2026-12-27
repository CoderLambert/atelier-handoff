/**
 * @file 渲染 CodeViewerSurface 的多编辑器组分屏布局（EditorGroupGrid + SplitLeafPane + 底部诊断/光标状态栏）。
 * @implementation 从 CodeViewerSurface 拆出分屏视图分支，共享外部保存、诊断与 LSP 导航回调。
 * @updated 2026-12-26T19:22:00-08:00
 */
import type { ComponentType, Dispatch, MutableRefObject, SetStateAction } from 'react';
import type {
  AtelierEditorOpenLocationMeta,
  AtelierHostCodeEditorProps,
  AtelierHostCodeViewerProps,
  AtelierHostFilePreviewProps,
  AtelierHostSDK,
  AtelierHostSplitPaneProps,
  DynamicLspLanguageRule,
  LspDiagnostic,
  LspLocation,
} from '@atelier/plugin-sdk';
import { AlertCircle, AlertTriangle } from 'lucide-react';
import { EditorGroupGrid } from '../EditorGroupGrid';
import type { EditorTabEntry } from '../editor-tabs-store';
import type { PluginMessageKey } from '../i18n';
import { LspProgressBar, LspProgressPill, type useLspProgressState } from '../LspProgressIndicator';
import type { aggregateDiagnosticsByTreePath } from '../diagnostics-tree-counts';
import { copyPathWithToast, type HistoryNavigationDirection } from '../keyboard-navigation';
import { SplitLeafPane } from '../SplitLeafPane';
import {
  basename,
  copyText,
  PLUGIN_ID,
  type BottomDrawerTab,
  type CodeExplorerActions,
  type EditorTabsActions,
} from '../types';

export interface SplitEditorLayoutProps {
  readonly projectId: string | null;
  readonly sdk: AtelierHostSDK;
  readonly actions: CodeExplorerActions;
  readonly editorTabs: EditorTabsActions;
  readonly CodeEditor: ComponentType<AtelierHostCodeEditorProps> | undefined;
  readonly CodeViewer: ComponentType<AtelierHostCodeViewerProps>;
  readonly FilePreview: ComponentType<AtelierHostFilePreviewProps> | undefined;
  readonly SplitPane: ComponentType<AtelierHostSplitPaneProps> | undefined;
  readonly diagnostics: readonly LspDiagnostic[];
  readonly lspDiagnostics: readonly LspDiagnostic[];
  readonly fileDiagnostics: readonly LspDiagnostic[];
  readonly diagSummary: ReturnType<typeof aggregateDiagnosticsByTreePath>;
  readonly activeGroupId: string;
  readonly pinned: readonly string[];
  readonly dynamicRules: readonly DynamicLspLanguageRule[];
  readonly fileAssociations: Readonly<Record<string, string>>;
  readonly languageOverrides: Readonly<Record<string, string>>;
  readonly wrapLines: boolean;
  readonly editorKeymapMode: 'default' | 'vim' | undefined;
  readonly editorActionRequest:
    | {
        readonly action: 'find' | 'replace' | 'format' | 'save' | 'quickFix' | 'autoFixAll';
        readonly seq: number;
      }
    | undefined;
  readonly refreshSeq: number;
  readonly reloadNonce: number;
  readonly isDirty: boolean;
  readonly cursor: { readonly line: number; readonly column: number };
  readonly lspProgress: ReturnType<typeof useLspProgressState>;
  readonly pendingClosePath: string | null;
  readonly pendingCloseTab: EditorTabEntry | undefined;
  readonly saving: boolean;
  readonly closeConfirmRef: MutableRefObject<HTMLDivElement | null>;
  readonly sdkRef: MutableRefObject<AtelierHostSDK>;
  readonly editorTabsRef: MutableRefObject<EditorTabsActions>;
  readonly activeFilePathRef: MutableRefObject<string>;
  readonly handleSaveAllDirtyTabsRef: MutableRefObject<() => Promise<void>>;
  readonly handleSaveAndClose: () => Promise<void>;
  readonly handleDiscardAndClose: () => void;
  readonly setPendingClosePath: (path: string | null) => void;
  readonly setWrapLines: Dispatch<SetStateAction<boolean>>;
  readonly setSelection: Dispatch<
    SetStateAction<{
      readonly startLine: number;
      readonly endLine: number;
      readonly text: string;
    } | null>
  >;
  readonly setVimCheatsheetOpen: Dispatch<SetStateAction<boolean>>;
  readonly togglePin: (filePath: string) => void;
  readonly handleRequestCloseTabInSplit: (groupId: string, targetPath: string) => void;
  readonly saveTabContent: (
    targetPath: string,
    textToSave: string,
    forceOverwrite?: boolean,
    silent?: boolean,
  ) => Promise<boolean>;
  readonly executeHistoryNavigation: (direction: HistoryNavigationDirection) => void;
  readonly handleOpenLocation: (
    location: LspLocation,
    meta?: AtelierEditorOpenLocationMeta,
  ) => void;
  readonly handleFindReferences: (request: {
    readonly path: string;
    readonly line: number;
    readonly column: number;
  }) => Promise<void>;
  readonly handleQuoteToChat: () => Promise<void>;
  readonly focusBottomPanel: (tab: BottomDrawerTab) => void;
  readonly setCursor: (next: { readonly line: number; readonly column: number }) => void;
  readonly t: (key: PluginMessageKey, params?: Readonly<Record<string, string | number>>) => string;
}

export function SplitEditorLayout(props: SplitEditorLayoutProps) {
  const {
    projectId,
    sdk,
    actions,
    editorTabs,
    CodeEditor,
    CodeViewer,
    FilePreview,
    SplitPane,
    diagnostics,
    lspDiagnostics,
    fileDiagnostics,
    diagSummary,
    activeGroupId,
    pinned,
    dynamicRules,
    fileAssociations,
    languageOverrides,
    wrapLines,
    editorKeymapMode,
    editorActionRequest,
    refreshSeq,
    reloadNonce,
    isDirty,
    cursor,
    lspProgress,
    pendingClosePath,
    pendingCloseTab,
    saving,
    closeConfirmRef,
    sdkRef,
    editorTabsRef,
    activeFilePathRef,
    handleSaveAllDirtyTabsRef,
    handleSaveAndClose,
    handleDiscardAndClose,
    setPendingClosePath,
    setWrapLines,
    setSelection,
    setVimCheatsheetOpen,
    togglePin,
    handleRequestCloseTabInSplit,
    saveTabContent,
    executeHistoryNavigation,
    handleOpenLocation,
    handleFindReferences,
    handleQuoteToChat,
    focusBottomPanel,
    setCursor,
    t,
  } = props;

  return (
    <div className="ce-surface ce-surface--editor ce-surface--split" data-plugin-id={PLUGIN_ID}>
      {pendingClosePath ? (
        <div
          ref={closeConfirmRef}
          tabIndex={-1}
          className="ce-banner ce-banner--warning"
          role="alertdialog"
          aria-label={t('editor.unsavedPrompt', { name: basename(pendingClosePath) })}
        >
          <span>{t('editor.unsavedPrompt', { name: basename(pendingClosePath) })}</span>
          <div className="ce-banner-actions">
            <button
              type="button"
              className="ce-btn ce-btn-primary"
              onClick={async () => {
                const target = pendingClosePath;
                setPendingClosePath(null);
                const buf = editorTabs.groupsState.buffers[target];
                if (buf) {
                  const ok = await saveTabContent(target, buf.draftContent, false);
                  if (ok) editorTabs.closeTabInGroup(activeGroupId, target);
                }
              }}
            >
              {t('editor.saveAndClose')}
            </button>
            <button
              type="button"
              className="ce-btn ce-btn-danger"
              onClick={() => {
                const target = pendingClosePath;
                setPendingClosePath(null);
                editorTabs.closeTabInGroup(activeGroupId, target);
              }}
            >
              {t('editor.discardAndClose')}
            </button>
            <button type="button" className="ce-btn" onClick={() => setPendingClosePath(null)}>
              {t('explorer.cancel')}
            </button>
          </div>
        </div>
      ) : null}

      <EditorGroupGrid
        root={editorTabs.groupsState.root}
        activeGroupId={activeGroupId}
        SplitPane={SplitPane}
        onResizeBranch={(branchId, sizes) => editorTabs.resizeBranch(branchId, sizes)}
        renderLeaf={(leaf, { isActiveGroup, isSplit: leafIsSplit }) => (
          <SplitLeafPane
            key={leaf.id}
            group={leaf}
            groupsState={editorTabs.groupsState}
            isActiveGroup={isActiveGroup}
            isSplit={leafIsSplit}
            projectId={projectId}
            sdk={sdk}
            editorTabs={editorTabs}
            CodeEditor={CodeEditor}
            CodeViewer={CodeViewer}
            diagnosticsByFile={diagSummary.byFile}
            lspDiagnostics={lspDiagnostics}
            pinnedPaths={pinned}
            wrapLines={wrapLines}
            onToggleWrap={() => setWrapLines((v) => !v)}
            onTogglePin={togglePin}
            onRevealInExplorer={(p) => actions.revealPathInExplorer(p)}
            onRevealInFileManager={(p) => {
              void sdk.worker
                .call('fs.reveal', { path: p }, { projectId })
                .catch((err: unknown) => {
                  const message =
                    err instanceof Error ? err.message : t('explorer.toastRevealFailed');
                  console.warn('[code-explorer-ide] fs.reveal failed', err);
                  sdk.ui.toast({ message, tone: 'error', durationMs: 2400 });
                });
            }}
            onCopyRelativePath={(p) =>
              void copyPathWithToast(
                () =>
                  copyText(p).then(
                    () => true,
                    () => false,
                  ),
                () =>
                  sdk.ui.toast({
                    message: t('explorer.menuCopiedRelativePath'),
                    tone: 'info',
                    durationMs: 1600,
                  }),
              )
            }
            onCopyName={(p) =>
              void copyPathWithToast(
                () =>
                  copyText(basename(p)).then(
                    () => true,
                    () => false,
                  ),
                () =>
                  sdk.ui.toast({
                    message: t('explorer.toastCopied', { name: basename(p) }),
                    tone: 'info',
                    durationMs: 1600,
                  }),
              )
            }
            onRequestCloseTab={handleRequestCloseTabInSplit}
            onSplitGroup={(groupId, orientation, targetPath) =>
              editorTabs.splitGroup(groupId, orientation, targetPath)
            }
            onCloseGroup={(groupId) => editorTabs.closeGroup(groupId)}
            onSaveTab={(targetPath, nextContent) => saveTabContent(targetPath, nextContent, false)}
            onMoveTab={(fromGroupId, toGroupId, targetPath, targetIndex) =>
              editorTabs.moveTabBetweenGroups(fromGroupId, toGroupId, targetPath, targetIndex)
            }
            onOpenLocation={handleOpenLocation}
            onCursorChange={setCursor}
            onSelectionChange={setSelection}
            onFindReferences={(req) => void handleFindReferences(req)}
            onMarkersChange={(targetPath, markers) => {
              actions.reportEditorDiagnostics(projectId, targetPath, markers);
            }}
            onVimCommand={(command) => {
              if (command === 'save-all') {
                void handleSaveAllDirtyTabsRef.current();
              } else if (command === 'close-tab') {
                if (activeFilePathRef.current) {
                  handleRequestCloseTabInSplit(activeGroupId, activeFilePathRef.current);
                }
              } else if (command === 'nav-back') {
                executeHistoryNavigation('back');
              } else if (command === 'nav-forward') {
                executeHistoryNavigation('forward');
              } else if (command === 'quick-open') {
                void sdkRef.current.commands.execute(`${PLUGIN_ID}:quick-open`);
              } else if (command === 'workspace-search') {
                void sdkRef.current.commands.execute(`${PLUGIN_ID}:open-search`);
              } else if (command === 'focus-explorer') {
                sdkRef.current.ui.focusSlot?.('ide-sidebar', 'file-tree');
              } else if (command === 'next-tab') {
                editorTabsRef.current.cycleTab('next');
              } else if (command === 'prev-tab') {
                editorTabsRef.current.cycleTab('prev');
              } else if (command === 'open-vim-cheatsheet') {
                setVimCheatsheetOpen(true);
              }
            }}
            editorActionRequest={isActiveGroup ? editorActionRequest : undefined}
          />
        )}
      />

      <div className="ce-meta-row">
        <div className="ce-meta-group">
          <button
            type="button"
            className="ce-meta-trigger"
            onClick={() => focusBottomPanel('problems')}
            title={t('editor.openProblemsPanel', { count: fileDiagnostics.length })}
          >
            <AlertCircle
              size={11}
              className={diagSummary.totalErrors > 0 ? 'ce-problems-icon--error' : undefined}
              aria-hidden="true"
            />
            <span className={diagSummary.totalErrors > 0 ? 'ce-diag-count--error' : undefined}>
              {diagSummary.totalErrors}
            </span>
            <AlertTriangle
              size={11}
              className={diagSummary.totalWarnings > 0 ? 'ce-problems-icon--warning' : undefined}
              aria-hidden="true"
            />
            <span className={diagSummary.totalWarnings > 0 ? 'ce-diag-count--warning' : undefined}>
              {diagSummary.totalWarnings}
            </span>
          </button>
          <span>{t('editor.cursorPosition', { line: cursor.line, column: cursor.column })}</span>
        </div>
        <div className="ce-meta-group">
          <LspProgressPill items={lspProgress.items} showReady={lspProgress.showReady} t={t} />
          <span className={isDirty ? 'ce-meta-sync--dirty' : 'ce-meta-sync'}>
            {isDirty ? t('editor.unsavedStatus') : t('editor.syncedStatus')}
          </span>
        </div>
      </div>
    </div>
  );
}
