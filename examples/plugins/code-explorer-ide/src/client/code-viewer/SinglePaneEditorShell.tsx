/**
 * @file 单窗格编辑器外壳组件：组装 TabBar、工具栏、状态横幅、主内容区与底部元信息栏。
 * @implementation 从 CodeViewerSurface 拆分单窗格 JSX 编排，保持主 Surface 组件职责清晰且低于行数上限。
 * @updated 2027-01-01T16:56:40+08:00
 */
import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import { EditorTabBar } from '../EditorTabBar';
import { type PluginMessageKey } from '../i18n';
import { type HistoryNavigationDirection } from '../keyboard-navigation';
import { VimCheatsheetModal } from '../VimCheatsheetModal';
import { PLUGIN_ID, type BottomDrawerTab, type CodeExplorerActions } from '../types';
import type { EditorMainContentProps } from './EditorMainContent';
import { BinaryViewerTabs } from './BinaryViewerTabs';
import { EditorMainContent } from './EditorMainContent';
import { EditorMetaFooter, type EditorMetaFooterProps } from './EditorMetaFooter';
import { EditorStatusBanners } from './EditorStatusBanners';
import { EditorToolbar, type EditorToolbarProps } from './EditorToolbar';
import type { ConflictState, PendingHistoryNav } from './types';

type NavHistoryHandle = ReturnType<CodeExplorerActions['useNavigationHistory']>;

export interface SinglePaneEditorShellProps {
  readonly activeGroupId: string;
  readonly actions: CodeExplorerActions;
  readonly filePath: string;
  readonly content: string;
  readonly navHistory: NavHistoryHandle;
  readonly cursorRef: MutableRefObject<{ readonly line: number; readonly column: number }>;
  readonly pendingHistoryNavRef: MutableRefObject<PendingHistoryNav | null>;
  readonly closeConfirmRef: MutableRefObject<HTMLDivElement | null>;
  readonly pendingCloseTabPath: string | null;
  readonly externalChange: EditorMainContentProps['activeConflict'] extends never
    ? never
    : Parameters<typeof EditorStatusBanners>[0]['externalChange'];
  readonly diagnosticsByFile: Parameters<typeof EditorTabBar>[0]['diagnosticsByFile'];
  readonly vimCheatsheetOpen: boolean;
  readonly saveTab: (path: string, content: string) => Promise<boolean>;
  readonly mainContent: EditorMainContentProps;
  readonly toolbar: Omit<
    EditorToolbarProps,
    | 'onSave'
    | 'onFormat'
    | 'onAutoFixAll'
    | 'onFindReferences'
    | 'onFind'
    | 'onReplace'
    | 'onToggleWrap'
    | 'onOpenDiff'
    | 'onQuoteToChat'
    | 'onTogglePin'
    | 'onCopyPath'
    | 'onOpenPreview'
    | 'onReload'
    | 'onSetPreferredViewer'
    | 'onSelectViewer'
    | 'onToggleOpenWith'
    | 't'
  >;
  readonly metaFooter: Omit<
    EditorMetaFooterProps,
    | 'onFocusProblems'
    | 'onFocusReferences'
    | 'onToggleVimMode'
    | 'onOpenVimCheatsheet'
    | 'onSelectLanguage'
    | 'onSetFileAssociation'
    | 't'
  >;
  readonly langOverrideKey: string;
  readonly canSave: boolean;
  readonly saving: boolean;
  readonly handleFormatDocument: () => void;
  readonly handleQuoteToChat: () => Promise<void>;
  readonly handleCopyPath: () => Promise<boolean>;
  readonly handleSaveAndClose: () => Promise<void>;
  readonly handleDiscardAndClose: () => void;
  readonly handleSaveAllDirtyTabs: () => Promise<void>;
  readonly handleRequestCloseTab: (path: string) => void;
  readonly handleSelectLanguage: (overrideKey: string, nextLang: string | null) => void;
  readonly handleSetFileAssociation: (
    overrideKey: string,
    pattern: string,
    nextLang: string | null,
  ) => Promise<void>;
  readonly triggerEditorAction: (
    action: 'find' | 'replace' | 'format' | 'save' | 'quickFix' | 'autoFixAll',
  ) => void;
  readonly togglePin: (path: string) => void;
  readonly focusBottomPanel: (tab: BottomDrawerTab) => void;
  readonly executeHistoryNavigation: (direction: HistoryNavigationDirection) => void;
  readonly setPendingClosePath: Dispatch<SetStateAction<string | null>>;
  readonly setOpenWithOpen: Dispatch<SetStateAction<boolean>>;
  readonly setWrapLines: Dispatch<SetStateAction<boolean>>;
  readonly setConflictsByPath: Dispatch<SetStateAction<Readonly<Record<string, ConflictState>>>>;
  readonly t: (key: PluginMessageKey, params?: Record<string, string | number>) => string;
}

export function SinglePaneEditorShell({
  activeGroupId,
  actions,
  filePath,
  content,
  navHistory,
  cursorRef,
  pendingHistoryNavRef,
  closeConfirmRef,
  pendingCloseTabPath,
  externalChange,
  diagnosticsByFile,
  vimCheatsheetOpen,
  mainContent,
  saveTab,
  toolbar,
  metaFooter,
  langOverrideKey,
  canSave,
  saving,
  handleFormatDocument,
  handleQuoteToChat,
  handleCopyPath,
  handleSaveAndClose,
  handleDiscardAndClose,
  handleSaveAllDirtyTabs,
  handleRequestCloseTab,
  handleSelectLanguage,
  handleSetFileAssociation,
  triggerEditorAction,
  togglePin,
  focusBottomPanel,
  executeHistoryNavigation,
  setPendingClosePath,
  setOpenWithOpen,
  setWrapLines,
  setConflictsByPath,
  t,
}: SinglePaneEditorShellProps) {
  const { editorTabs, sdk, sdkRef, setReloadNonce, setVimCheatsheetOpen, handleSave } = mainContent;

  const clearActiveConflict = () => {
    setConflictsByPath((prev) => {
      if (!filePath || !(filePath in prev)) return prev;
      const next = { ...prev };
      delete next[filePath];
      return next;
    });
  };

  return (
    <div className="ce-surface ce-surface--editor" data-plugin-id={PLUGIN_ID}>
      <EditorTabBar
        groupId={activeGroupId}
        isSplit={false}
        isActiveGroup={true}
        tabs={editorTabs.state.tabs}
        activePath={editorTabs.state.activePath}
        onSplitRight={(targetPath) =>
          editorTabs.splitGroup(activeGroupId, 'horizontal', targetPath)
        }
        onSplitDown={(targetPath) => editorTabs.splitGroup(activeGroupId, 'vertical', targetPath)}
        onMoveTab={(fromGroupId, targetPath, targetIndex) =>
          editorTabs.moveTabBetweenGroups(fromGroupId, activeGroupId, targetPath, targetIndex)
        }
        diagnosticsByFile={diagnosticsByFile}
        backTarget={navHistory.backTarget}
        forwardTarget={navHistory.forwardTarget}
        onNavigateBack={() => executeHistoryNavigation('back')}
        onNavigateForward={() => executeHistoryNavigation('forward')}
        onSelectTab={(targetPath) => {
          setPendingClosePath(null);
          if (filePath && targetPath !== filePath) {
            navHistory.recordOrigin(
              { path: filePath, line: cursorRef.current.line, column: cursorRef.current.column },
              { path: targetPath, line: 1, column: 1 },
            );
          }
          pendingHistoryNavRef.current = null;
          editorTabs.setActiveTab(targetPath);
        }}
        onRequestCloseTab={handleRequestCloseTab}
        onCloseOtherTabs={(keepPath) => {
          setPendingClosePath(null);
          editorTabs.closeOtherTabs(keepPath);
        }}
        onCloseCleanTabs={() => {
          setPendingClosePath(null);
          editorTabs.closeCleanTabs();
        }}
        recentlyClosedCount={editorTabs.state.recentlyClosed?.length ?? 0}
        onReopenLastClosedTab={() => editorTabs.reopenLastClosedTab()}
        dirtyCount={editorTabs.state.tabs.filter((tab) => tab.isDirty).length}
        onSaveAllDirtyTabs={() => void handleSaveAllDirtyTabs()}
      />
      {!filePath ? (
        <div className="ce-empty-editor">{t('editor.empty')}</div>
      ) : (
        <>
          <EditorToolbar
            {...toolbar}
            onSelectViewer={mainContent.selectViewerForActiveTab}
            onToggleOpenWith={() => setOpenWithOpen((prev) => !prev)}
            onSetPreferredViewer={(ext, viewerId) => {
              sdk.ui.setPreferredFileViewer?.(ext, viewerId);
              setOpenWithOpen(false);
            }}
            onSave={() =>
              toolbar.isCodeEditorActive && mainContent.CodeEditor
                ? triggerEditorAction('save')
                : void handleSave(content, false)
            }
            onFormat={handleFormatDocument}
            onAutoFixAll={() => triggerEditorAction('autoFixAll')}
            onFindReferences={() =>
              void mainContent.handleFindReferences({
                path: filePath,
                line: metaFooter.cursor.line,
                column: metaFooter.cursor.column,
              })
            }
            onFind={() => triggerEditorAction('find')}
            onReplace={() => triggerEditorAction('replace')}
            onToggleWrap={() => setWrapLines((v) => !v)}
            onOpenDiff={() => actions.openDiffSurface(filePath)}
            onQuoteToChat={() => void handleQuoteToChat()}
            onTogglePin={() => togglePin(filePath)}
            onCopyPath={() => {
              void handleCopyPath();
            }}
            onOpenPreview={() =>
              void sdk.workbench.files.openPreview({
                path: filePath,
                line: metaFooter.cursor.line,
              })
            }
            onReload={() => setReloadNonce((n) => n + 1)}
            t={t}
          />
          <EditorStatusBanners
            pendingCloseTabPath={pendingCloseTabPath}
            closeConfirmRef={closeConfirmRef}
            externalChange={externalChange}
            activeConflict={mainContent.activeConflict}
            canSave={canSave}
            saving={saving}
            onCancelClose={() => setPendingClosePath(null)}
            onSaveAndClose={() => void handleSaveAndClose()}
            onDiscardAndClose={handleDiscardAndClose}
            onReloadExternalChange={() => {
              editorTabs.clearExternalChange(filePath);
              setReloadNonce((n) => n + 1);
            }}
            onKeepExternalDraft={() => editorTabs.clearExternalChange(filePath)}
            onSaveToRestoreDeleted={() => void handleSave(content, true)}
            onCloseDeletedTab={() => handleRequestCloseTab(filePath)}
            onReloadConflict={() => {
              clearActiveConflict();
              setReloadNonce((n) => n + 1);
            }}
            binaryDocument={Boolean(editorTabs.getBuffer(filePath)?.binary)}
            onOverwriteConflict={() => void handleSave(content, true)}
            onDismissConflict={clearActiveConflict}
            t={t}
          />
          {editorTabs.getBuffer(filePath)?.binary &&
            mainContent.isDirty &&
            !mainContent.activeViewer?.customViewer?.binary && (
              <div className="ce-conflict-banner" role="status">
                {t('editor.binaryInactiveDraft')}
              </div>
            )}
          <BinaryViewerTabs
            projectId={mainContent.projectId}
            sdk={sdk}
            tabs={editorTabs}
            activePath={filePath}
            activeViewer={mainContent.activeViewer?.customViewer}
            saveTab={saveTab}
            reloadNonce={mainContent.reloadNonce}
          />
          {!mainContent.activeViewer?.customViewer?.binary && (
            <EditorMainContent {...mainContent} />
          )}
          <EditorMetaFooter
            {...metaFooter}
            onFocusProblems={() => focusBottomPanel('problems')}
            onFocusReferences={() => focusBottomPanel('references')}
            onToggleVimMode={() => {
              const next =
                (metaFooter.shortcutPrefs?.editorKeymapMode ?? 'default') === 'vim'
                  ? 'default'
                  : 'vim';
              void sdk.workbench.setEditorKeymapMode?.(next);
            }}
            onOpenVimCheatsheet={() => setVimCheatsheetOpen(true)}
            onSelectLanguage={(nextLang) => handleSelectLanguage(langOverrideKey, nextLang)}
            onSetFileAssociation={(pattern, nextLang) =>
              handleSetFileAssociation(langOverrideKey, pattern, nextLang)
            }
            t={t}
          />
        </>
      )}
      {vimCheatsheetOpen && (
        <VimCheatsheetModal
          snapshot={metaFooter.editorExtSnapshot}
          onClose={() => setVimCheatsheetOpen(false)}
          onOpenVimExtensions={() => {
            sdkRef.current.ui.focusSlot?.('ide-sidebar', 'extensions');
          }}
        />
      )}
    </div>
  );
}
