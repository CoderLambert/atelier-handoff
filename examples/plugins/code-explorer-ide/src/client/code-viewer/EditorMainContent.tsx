/**
 * @file Code Explorer IDE 主编辑区视图分发组件。
 * @implementation 根据当前激活查看器类型在媒体/Markdown 预览、自定义查看器、错误态与 Monaco CodeEditor/CodeViewer 之间切换。
 * @updated 2027-01-01T03:11:25+08:00
 */
import {
  useCallback,
  useState,
  type ComponentType,
  type Dispatch,
  type MutableRefObject,
  type ReactNode,
  type SetStateAction,
} from 'react';
import type {
  AtelierEditorRevealTarget,
  AtelierHostCodeEditorProps,
  AtelierHostCodeViewerProps,
  AtelierHostFilePreviewProps,
  AtelierHostSDK,
  AtelierHostSplitPaneProps,
  AtelierInlineDiffPreview,
  LspDiagnostic,
} from '@atelier/plugin-sdk';
import type { PluginMessageKey } from '../i18n';
import type { HistoryNavigationDirection } from '../keyboard-navigation';
import { LspProgressBar } from '../LspProgressIndicator';
import {
  buildRawProjectFileUrl,
  BUILTIN_VIEWER_CODE,
  type ClassifiedEditorFile,
  type EditorViewerOption,
} from '../media-preview-utils';
import { basename, PLUGIN_ID, type CodeExplorerActions } from '../types';
import { EditableTextViewer } from './EditableTextViewer';
import { EditorMediaPreview } from './EditorMediaPreview';
import { buildPastedImageTarget } from './markdown-image-paste';
import {
  resolveMarkdownRelativeLink,
  resolveMarkdownWorkspaceImagePath,
} from './markdown-relative-link';
import { MarkdownSplitView } from './MarkdownSplitView';
import type { ConflictState } from './types';

type EditorTabsHandle = ReturnType<CodeExplorerActions['useEditorTabs']>;

export interface EditorMainContentProps {
  readonly projectId: string | null;
  readonly sdk: AtelierHostSDK;
  readonly sdkRef: MutableRefObject<AtelierHostSDK>;
  readonly editorTabs: EditorTabsHandle;
  readonly editorTabsRef: MutableRefObject<EditorTabsHandle>;
  readonly activeGroupId: string;
  readonly activeFilePathRef: MutableRefObject<string>;
  readonly handleSaveAllDirtyTabsRef: MutableRefObject<() => Promise<void>>;
  readonly handleRequestCloseTabRef: MutableRefObject<(path: string) => void>;
  readonly filePath: string;
  readonly fileMeta: ClassifiedEditorFile;
  readonly fileSize: number;
  readonly content: string;
  readonly language: string;
  readonly explicitLanguageOverride?: string;
  readonly error: string;
  readonly isDirty: boolean;
  readonly isLoaded: boolean;
  readonly streaming: boolean;
  readonly statPending: boolean;
  readonly isReadOnlyFile: boolean;
  readonly wrapLines: boolean;
  readonly reloadNonce: number;
  readonly isMediaPreviewActive: boolean;
  readonly isMarkdownPreviewActive: boolean;
  readonly isMarkdownSplitActive: boolean;
  readonly isCustomViewerActive: boolean;
  readonly activeViewer?: EditorViewerOption;
  readonly mediaOversized: boolean;
  readonly mediaError: string;
  readonly mediaLoading: boolean;
  readonly rawMediaUrl: string | null;
  readonly dirtyInlineBytes?: ArrayBuffer;
  readonly activeConflict: ConflictState | null;
  readonly lspProgressActive: boolean;
  readonly fileLspDiagnostics: readonly LspDiagnostic[];
  readonly revealTarget?: AtelierEditorRevealTarget;
  readonly revealLine?: number;
  readonly revealColumn?: number;
  readonly revealSeq?: number;
  readonly editorActionRequest?: {
    readonly action: 'find' | 'replace' | 'format' | 'save' | 'quickFix' | 'autoFixAll';
    readonly seq: number;
  };
  readonly CodeEditor?: ComponentType<AtelierHostCodeEditorProps>;
  readonly CodeViewer: ComponentType<AtelierHostCodeViewerProps>;
  readonly FilePreview?: ComponentType<AtelierHostFilePreviewProps>;
  readonly SplitPane?: ComponentType<AtelierHostSplitPaneProps>;
  readonly setReloadNonce: Dispatch<SetStateAction<number>>;
  readonly setMediaError: Dispatch<SetStateAction<string>>;
  readonly setConflictsByPath: Dispatch<SetStateAction<Readonly<Record<string, ConflictState>>>>;
  readonly setCursor: Dispatch<SetStateAction<{ readonly line: number; readonly column: number }>>;
  readonly setSelection: Dispatch<
    SetStateAction<{
      readonly startLine: number;
      readonly endLine: number;
      readonly text: string;
    } | null>
  >;
  readonly setVimCheatsheetOpen: Dispatch<SetStateAction<boolean>>;
  readonly selectViewerForActiveTab: (viewerId: string) => void;
  readonly handleSave: (nextContent: string, force?: boolean) => Promise<void>;
  readonly handleOpenLocation: NonNullable<AtelierHostCodeEditorProps['onOpenLocation']>;
  readonly handleNavigationJump: NonNullable<AtelierHostCodeEditorProps['onNavigationJump']>;
  readonly handleFindReferences: NonNullable<AtelierHostCodeEditorProps['onFindReferences']>;
  readonly handleEditorMarkersChange: (markers: readonly LspDiagnostic[]) => void;
  readonly executeHistoryNavigation: (direction: HistoryNavigationDirection) => void;
  readonly inlineDiffPreview?: AtelierInlineDiffPreview | null;
  readonly onAcceptInlineDiff?: () => void;
  readonly onRejectInlineDiff?: () => void;
  readonly onRefineInlineDiff?: (instruction: string) => void;
  readonly onRegenerateInlineDiff?: () => void;
  readonly onEscalateInlineDiff?: () => void;
  readonly t: (key: PluginMessageKey, params?: Record<string, string | number>) => string;
}

export function EditorMainContent({
  projectId,
  sdk,
  sdkRef,
  editorTabs,
  editorTabsRef,
  activeGroupId,
  activeFilePathRef,
  handleSaveAllDirtyTabsRef,
  handleRequestCloseTabRef,
  filePath,
  fileMeta,
  fileSize,
  content,
  language,
  explicitLanguageOverride,
  error,
  isDirty,
  isLoaded,
  streaming,
  statPending,
  isReadOnlyFile,
  wrapLines,
  reloadNonce,
  isMediaPreviewActive,
  isMarkdownPreviewActive,
  isMarkdownSplitActive,
  isCustomViewerActive,
  activeViewer,
  mediaOversized,
  mediaError,
  mediaLoading,
  rawMediaUrl,
  dirtyInlineBytes,
  activeConflict,
  lspProgressActive,
  fileLspDiagnostics,
  revealTarget,
  revealLine,
  revealColumn,
  revealSeq,
  editorActionRequest,
  CodeEditor,
  CodeViewer,
  FilePreview,
  SplitPane,
  setReloadNonce,
  setMediaError,
  setConflictsByPath,
  setCursor,
  setSelection,
  setVimCheatsheetOpen,
  selectViewerForActiveTab,
  handleSave,
  handleOpenLocation,
  handleNavigationJump,
  handleFindReferences,
  handleEditorMarkersChange,
  executeHistoryNavigation,
  inlineDiffPreview,
  onAcceptInlineDiff,
  onRejectInlineDiff,
  onRefineInlineDiff,
  onRegenerateInlineDiff,
  onEscalateInlineDiff,
  t,
}: EditorMainContentProps) {
  const [mdScrollTopLine, setMdScrollTopLine] = useState(1);
  const [mdScrollToLineReq, setMdScrollToLineReq] = useState<
    { readonly line: number; readonly seq: number } | undefined
  >(undefined);
  const handlePreviewScrollLine = useCallback((line: number) => {
    setMdScrollToLineReq((prev) => ({ line, seq: (prev?.seq ?? 0) + 1 }));
  }, []);

  const handleMarkdownLinkClick = useCallback(
    (href: string) => {
      if (/^https?:\/\//iu.test(href)) {
        window.open(href, '_blank', 'noopener,noreferrer');
        return;
      }
      const resolved = resolveMarkdownRelativeLink(filePath, href);
      if (!resolved) return;
      editorTabsRef.current.openTab(resolved.path);
    },
    [editorTabsRef, filePath],
  );

  const resolveMarkdownImageSrc = useCallback(
    (src: string): string | undefined => {
      const workspacePath = resolveMarkdownWorkspaceImagePath(filePath, src);
      if (!workspacePath) return undefined;
      const fromSdk = sdk.workbench?.files?.getRawUrl?.({
        path: workspacePath,
        projectId,
        ...(reloadNonce > 0 ? { cacheBust: reloadNonce } : {}),
      });
      if (fromSdk) return fromSdk;
      return buildRawProjectFileUrl(projectId, workspacePath, reloadNonce) ?? undefined;
    },
    [filePath, projectId, reloadNonce, sdk],
  );

  const handlePasteImage = useCallback(
    async (file: {
      readonly name: string;
      readonly mimeType: string;
      readonly dataBase64: string;
    }): Promise<{ readonly markdownPath: string; readonly alt?: string } | null> => {
      if (!projectId || !filePath || isReadOnlyFile) return null;
      const target = buildPastedImageTarget(filePath, file.mimeType, file.name);
      if (!target) return null;
      try {
        await sdkRef.current.worker.call(
          'fs.writeBinaryFile',
          { path: target.workspacePath, contentBase64: file.dataBase64 },
          { projectId },
        );
        sdkRef.current.ui.toast({
          message: target.workspacePath,
          tone: 'success',
          durationMs: 2200,
        });
        return { markdownPath: target.markdownPath, alt: target.alt };
      } catch (err) {
        sdkRef.current.ui.toast({
          message: err instanceof Error ? err.message : String(err),
          tone: 'error',
          durationMs: 3200,
        });
        return null;
      }
    },
    [filePath, isReadOnlyFile, projectId, sdkRef],
  );

  if (isMediaPreviewActive || isMarkdownPreviewActive) {
    return (
      <EditorMediaPreview
        mode={isMediaPreviewActive ? 'media' : 'markdown'}
        projectId={projectId}
        filePath={filePath}
        fileMeta={fileMeta}
        fileSize={fileSize}
        content={content}
        error={error}
        isDirty={isDirty}
        reloadNonce={reloadNonce}
        revealLine={revealLine}
        revealSeq={revealSeq}
        mediaOversized={mediaOversized}
        mediaError={mediaError}
        mediaLoading={mediaLoading}
        rawMediaUrl={rawMediaUrl}
        dirtyInlineBytes={dirtyInlineBytes}
        FilePreview={FilePreview}
        onOpenExternal={() => void sdk.workbench.files.openPreview({ path: filePath })}
        onSwitchToSource={() => selectViewerForActiveTab(BUILTIN_VIEWER_CODE)}
        onRetryMedia={() => {
          setMediaError('');
          setReloadNonce((n) => n + 1);
        }}
        onMediaError={setMediaError}
        onMarkdownLinkClick={handleMarkdownLinkClick}
        resolveMarkdownImageSrc={resolveMarkdownImageSrc}
        t={t}
      />
    );
  }

  if (isCustomViewerActive && activeViewer?.customViewer) {
    const viewer = activeViewer.customViewer;
    const file = {
      filePath,
      fileName: basename(filePath),
      projectId,
      rawUrl: rawMediaUrl,
      mimeType: fileMeta.mimeType,
      sizeBytes: fileSize,
      onReload: () => setReloadNonce((n) => n + 1),
    };
    if (viewer.editableText) {
      if (error)
        return (
          <div className="ce-error-box" role="alert">
            {error}
          </div>
        );
      if (!isLoaded || streaming || statPending)
        return <div role="status">{t('editor.loadingDocument')}</div>;
      const writable =
        projectId && !isReadOnlyFile && !filePath.startsWith('@external/') && !fileMeta.isMedia;
      return (
        <div className="ce-custom-viewer-shell">
          <EditableTextViewer
            key={JSON.stringify([projectId, filePath, viewer.pluginId, viewer.id, reloadNonce])}
            viewer={viewer}
            file={{ ...file, content }}
            write={
              writable
                ? (next) => {
                    const tabs = editorTabsRef.current;
                    if (
                      sdk.context.getActiveProjectId() !== projectId ||
                      tabs.state.activePath !== filePath ||
                      activeFilePathRef.current !== filePath
                    )
                      return false;
                    tabs.updateDraft(filePath, next);
                    return true;
                  }
                : undefined
            }
          />
        </div>
      );
    }
    return (
      <div className="ce-custom-viewer-shell">
        {viewer.render({ ...file, content: fileMeta.isMedia ? undefined : content }) as ReactNode}
      </div>
    );
  }

  if (error) {
    return <div className="ce-error-box">{error}</div>;
  }

  const editorShell = (
    <div className="ce-editor-shell">
      <LspProgressBar active={lspProgressActive} />
      {CodeEditor ? (
        <CodeEditor
          value={content}
          filePath={filePath}
          keepCurrentModel={true}
          viewStateKey={`${activeGroupId}::${filePath}`}
          language={explicitLanguageOverride}
          projectId={projectId}
          readOnly={streaming || statPending || isReadOnlyFile}
          wrapLines={wrapLines}
          minimap={false}
          height="100%"
          revealTarget={revealTarget}
          contentReady={isLoaded}
          revealLine={revealLine}
          revealColumn={revealColumn}
          revealSeq={revealSeq}
          editorActionRequest={editorActionRequest}
          diagnostics={fileLspDiagnostics}
          onChange={(nextValue) => {
            editorTabs.updateDraft(filePath, nextValue);
            if (activeConflict && filePath) {
              setConflictsByPath((prev) => {
                if (!(filePath in prev)) return prev;
                const next = { ...prev };
                delete next[filePath];
                return next;
              });
            }
          }}
          onSave={(nextValue) => handleSave(nextValue, false)}
          onOpenLocation={handleOpenLocation}
          onNavigationJump={handleNavigationJump}
          onCursorChange={setCursor}
          onSelectionChange={setSelection}
          onScrollLineChange={isMarkdownSplitActive ? setMdScrollTopLine : undefined}
          scrollToLineRequest={isMarkdownSplitActive ? mdScrollToLineReq : undefined}
          onFindReferences={(req) => void handleFindReferences(req)}
          onMarkersChange={handleEditorMarkersChange}
          inlineDiffPreview={inlineDiffPreview}
          onAcceptInlineDiff={onAcceptInlineDiff}
          onRejectInlineDiff={onRejectInlineDiff}
          onRefineInlineDiff={onRefineInlineDiff}
          onRegenerateInlineDiff={onRegenerateInlineDiff}
          onEscalateInlineDiff={onEscalateInlineDiff}
          onPasteImage={fileMeta.isMarkdown && !isReadOnlyFile ? handlePasteImage : undefined}
          onVimCommand={(command) => {
            if (command === 'save-all') {
              void handleSaveAllDirtyTabsRef.current();
            } else if (command === 'close-tab') {
              if (activeFilePathRef.current) {
                handleRequestCloseTabRef.current(activeFilePathRef.current);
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
        />
      ) : (
        <CodeViewer
          code={content}
          language={language}
          filePath={filePath}
          showLineNumbers
          wrapLines={wrapLines}
          maxHeightClassName="max-h-full"
        />
      )}
    </div>
  );

  if (isMarkdownSplitActive) {
    return (
      <MarkdownSplitView
        key={`${projectId ?? 'none'}:${filePath}:${reloadNonce}`}
        projectId={projectId}
        filePath={filePath}
        content={content}
        reloadNonce={reloadNonce}
        editorTopLine={mdScrollTopLine}
        onPreviewScrollLine={handlePreviewScrollLine}
        onMarkdownLinkClick={handleMarkdownLinkClick}
        resolveMarkdownImageSrc={resolveMarkdownImageSrc}
        editorNode={editorShell}
        FilePreview={FilePreview}
        SplitPane={SplitPane}
        t={t}
      />
    );
  }

  return editorShell;
}
