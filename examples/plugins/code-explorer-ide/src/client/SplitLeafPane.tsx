/**
 * @file 渲染分屏模式下的单个编辑器组叶节点面板（独立标签栏 + 紧凑面包屑操作条 + 共享 ITextModel 的 Monaco 编辑器）。
 * @implementation 所有分屏叶节点统一复用同一组件结构并按 group.id 稳定挂载，切换焦点时零 Monaco 卸载重绘；通过 loadTabFileFast 直读文件并以 keepCurrentModel 与 viewStateKey 实现同文件实时同步编辑。
 * @updated 2027-01-01T16:56:40+08:00
 */
import { BinaryViewerTabs } from './code-viewer/BinaryViewerTabs';
import type { ComponentType } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AtelierEditorOpenLocationMeta,
  AtelierEditorVimCommand,
  AtelierHostCodeEditorProps,
  AtelierHostCodeViewerProps,
  AtelierHostSDK,
  LspDiagnostic,
  LspLocation,
} from '@atelier/plugin-sdk';
import { Check, Save, WrapText } from 'lucide-react';
import type { DiagnosticCount } from './diagnostics-tree-counts';
import {
  getGroupTabEntries,
  type EditorGroupLeaf,
  type EditorGroupsState,
  type SplitOrientation,
} from './editor-groups-store';
import { EditorTabBar } from './EditorTabBar';
import { usePluginI18n } from './i18n';
import { loadTabFileFast } from './code-viewer/load-tab-file';
import { buildPastedImageTarget } from './code-viewer/markdown-image-paste';
import { inferLanguage, type EditorTabsActions } from './types';
import { HostTooltip } from './host-ui-registry';

export interface SplitLeafPaneProps {
  readonly group: EditorGroupLeaf;
  readonly groupsState: EditorGroupsState;
  readonly isActiveGroup: boolean;
  readonly isSplit: boolean;
  readonly projectId: string | null;
  readonly sdk: AtelierHostSDK;
  readonly editorTabs: EditorTabsActions;
  readonly CodeEditor?: ComponentType<AtelierHostCodeEditorProps>;
  readonly CodeViewer: ComponentType<AtelierHostCodeViewerProps>;
  readonly diagnosticsByFile: ReadonlyMap<string, DiagnosticCount>;
  readonly lspDiagnostics: readonly LspDiagnostic[];
  readonly pinnedPaths: readonly string[];
  readonly wrapLines: boolean;
  readonly onToggleWrap: () => void;
  readonly onTogglePin: (filePath: string) => void;
  readonly onRevealInExplorer: (filePath: string) => void;
  readonly onRevealInFileManager: (filePath: string) => void;
  readonly onCopyRelativePath: (filePath: string) => void;
  readonly onCopyName: (filePath: string) => void;
  readonly onRequestCloseTab: (groupId: string, filePath: string) => void;
  readonly onSplitGroup: (
    groupId: string,
    orientation: SplitOrientation,
    filePath?: string,
  ) => void;
  readonly onCloseGroup: (groupId: string) => void;
  readonly onSaveTab?: (filePath: string, nextContent: string) => Promise<boolean>;
  readonly onMoveTab: (
    fromGroupId: string,
    toGroupId: string,
    filePath: string,
    targetIndex?: number,
  ) => void;
  readonly onOpenLocation: (location: LspLocation, meta?: AtelierEditorOpenLocationMeta) => void;
  readonly onCursorChange?: (pos: { readonly line: number; readonly column: number }) => void;
  readonly onSelectionChange?: AtelierHostCodeEditorProps['onSelectionChange'];
  readonly onFindReferences?: AtelierHostCodeEditorProps['onFindReferences'];
  readonly onMarkersChange?: (filePath: string, markers: readonly LspDiagnostic[]) => void;
  readonly onVimCommand?: (command: AtelierEditorVimCommand) => void;
  readonly editorActionRequest?: AtelierHostCodeEditorProps['editorActionRequest'];
}

function isDependencyReadOnlyPath(filePath: string): boolean {
  if (filePath.startsWith('@external/')) return true;
  return /(?:^|\/)(?:node_modules|dist|\.cache)(?:\/|$)/u.test(filePath.replace(/\\/gu, '/'));
}

export function SplitLeafPane({
  group,
  groupsState,
  isActiveGroup,
  isSplit,
  projectId,
  sdk,
  editorTabs,
  CodeEditor,
  CodeViewer,
  diagnosticsByFile,
  lspDiagnostics,
  pinnedPaths,
  wrapLines,
  onToggleWrap,
  onTogglePin,
  onRevealInExplorer,
  onRevealInFileManager,
  onCopyRelativePath,
  onCopyName,
  onRequestCloseTab,
  onSplitGroup,
  onCloseGroup,
  onSaveTab,
  onMoveTab,
  onOpenLocation,
  onCursorChange,
  onSelectionChange,
  onFindReferences,
  onMarkersChange,
  onVimCommand,
  editorActionRequest,
}: SplitLeafPaneProps) {
  const { t } = usePluginI18n();
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState('');
  const loadGenRef = useRef(0);

  const tabEntries = useMemo(() => getGroupTabEntries(groupsState, group), [groupsState, group]);
  const activePath = group.activePath ?? '';
  const activeBuffer = activePath ? groupsState.buffers[activePath] : undefined;
  const content = activeBuffer?.draftContent ?? '';
  const isDirty = activeBuffer?.isDirty ?? false;
  const isLoaded = activeBuffer?.loaded ?? false;
  const binaryViewer = sdk.ui.getFileViewers?.(activePath).find((v) => v.binary);
  const skipTextLoad = Boolean(binaryViewer || activeBuffer?.binary);
  const isReadOnly = Boolean(
    activePath && (isDependencyReadOnlyPath(activePath) || activeBuffer?.binary?.readOnly),
  );
  const revealTarget = activePath ? group.revealByPath?.[activePath] : undefined;

  const fileLspDiagnostics = useMemo(
    () => (activePath ? lspDiagnostics.filter((d) => d.path === activePath) : []),
    [activePath, lspDiagnostics],
  );

  // Lazily hydrate any tab opened in this pane whose shared buffer has not been loaded from disk yet.
  useEffect(() => {
    if (!activePath || isLoaded || skipTextLoad) {
      setLoadError('');
      setLoading(false);
      return;
    }
    const gen = loadGenRef.current + 1;
    loadGenRef.current = gen;
    setLoading(true);
    setLoadError('');

    void (async () => {
      try {
        const res = await loadTabFileFast(sdk, { filePath: activePath, projectId });
        if (loadGenRef.current !== gen) return;
        if (res.ok) {
          editorTabs.markLoaded(activePath, res.text, {
            mtimeMs: res.mtimeMs,
            fileSize: res.fileSize,
            forceReload: false,
          });
        } else if (res.reason !== 'aborted') {
          setLoadError(res.message);
        }
      } catch (err) {
        if (loadGenRef.current !== gen) return;
        setLoadError(err instanceof Error ? err.message : String(err));
      } finally {
        if (loadGenRef.current === gen) {
          setLoading(false);
        }
      }
    })();
    return () => {
      loadGenRef.current += 1;
    };
  }, [activePath, editorTabs, isLoaded, projectId, sdk, skipTextLoad]);

  const activeBufferMtimeMs = activeBuffer?.mtimeMs;
  const handleSave = useCallback(
    async (nextContent: string) => {
      if (!activePath || isReadOnly || saving) return;
      setSaving(true);
      try {
        if (onSaveTab) {
          const ok = await onSaveTab(activePath, nextContent);
          if (!ok) {
            throw new Error(`Failed to save ${activePath}`);
          }
          return;
        }
        const res = await sdk.worker.call<{ readonly mtimeMs?: number; readonly size?: number }>(
          'fs.writeFile',
          {
            path: activePath,
            content: nextContent,
            ...(activeBufferMtimeMs !== undefined ? { expectedMtimeMs: activeBufferMtimeMs } : {}),
          },
          { projectId },
        );
        editorTabs.markSaved(activePath, nextContent, {
          mtimeMs: typeof res?.mtimeMs === 'number' ? res.mtimeMs : undefined,
          fileSize: typeof res?.size === 'number' ? res.size : nextContent.length,
        });
      } catch (err) {
        if (!onSaveTab) {
          sdk.ui.toast({
            message: err instanceof Error ? err.message : String(err),
            tone: 'warning',
            durationMs: 3200,
          });
        }
        throw err;
      } finally {
        setSaving(false);
      }
    },
    [activeBufferMtimeMs, activePath, editorTabs, isReadOnly, onSaveTab, projectId, saving, sdk],
  );

  const handleFocusPane = useCallback(() => {
    editorTabs.focusGroup(group.id);
  }, [editorTabs, group.id]);

  const handlePasteImage = useCallback(
    async (file: {
      readonly name: string;
      readonly mimeType: string;
      readonly dataBase64: string;
    }): Promise<{ readonly markdownPath: string; readonly alt?: string } | null> => {
      if (!projectId || !activePath || isReadOnly) return null;
      const target = buildPastedImageTarget(activePath, file.mimeType, file.name);
      if (!target) return null;
      try {
        await sdk.worker.call(
          'fs.writeBinaryFile',
          { path: target.workspacePath, contentBase64: file.dataBase64 },
          { projectId },
        );
        sdk.ui.toast({
          message: target.workspacePath,
          tone: 'success',
          durationMs: 2200,
        });
        return { markdownPath: target.markdownPath, alt: target.alt };
      } catch (err) {
        sdk.ui.toast({
          message: err instanceof Error ? err.message : String(err),
          tone: 'error',
          durationMs: 3200,
        });
        return null;
      }
    },
    [activePath, isReadOnly, projectId, sdk],
  );

  return (
    <div
      role="group"
      className="ce-split-pane"
      data-group-id={group.id}
      data-active-group={isActiveGroup ? 'true' : 'false'}
      onMouseDown={handleFocusPane}
    >
      <EditorTabBar
        groupId={group.id}
        isSplit={isSplit}
        isActiveGroup={isActiveGroup}
        tabs={tabEntries}
        activePath={group.activePath}
        diagnosticsByFile={diagnosticsByFile}
        pinnedPaths={pinnedPaths}
        onSelectTab={(filePath) => editorTabs.openTabInGroup(group.id, filePath)}
        onRequestCloseTab={(filePath) => onRequestCloseTab(group.id, filePath)}
        onCloseOtherTabs={(keepPath) => editorTabs.closeOtherTabsInGroup(group.id, keepPath)}
        onCloseTabsToRight={(anchorPath) =>
          editorTabs.closeTabsToRightInGroup(group.id, anchorPath)
        }
        onCloseCleanTabs={() => editorTabs.closeCleanTabsInGroup(group.id)}
        onTogglePin={onTogglePin}
        onRevealInExplorer={onRevealInExplorer}
        onRevealInFileManager={onRevealInFileManager}
        onCopyRelativePath={onCopyRelativePath}
        onCopyName={onCopyName}
        onSplitRight={(filePath) => onSplitGroup(group.id, 'horizontal', filePath)}
        onSplitDown={(filePath) => onSplitGroup(group.id, 'vertical', filePath)}
        onCloseGroup={isSplit ? () => onCloseGroup(group.id) : undefined}
        onMoveTab={(fromGroupId, filePath, targetIndex) =>
          onMoveTab(fromGroupId, group.id, filePath, targetIndex)
        }
      />

      {activePath ? (
        <>
          <div className="ce-split-pane-header">
            <HostTooltip content={activePath}>
              <span className="ce-split-pane-path">{activePath}</span>
            </HostTooltip>
            <div className="ce-split-pane-actions">
              {!isReadOnly ? (
                <HostTooltip
                  content={isDirty ? t('editor.saveDirtyTitle') : t('editor.saveCleanTitle')}
                >
                  <button
                    type="button"
                    className={isDirty ? 'ce-btn ce-btn-primary ce-split-save-btn' : 'ce-icon-btn'}
                    disabled={!isDirty || saving}
                    onClick={() => void handleSave(content).catch(() => undefined)}
                  >
                    {isDirty ? (
                      <>
                        <Save size={12} aria-hidden="true" />
                        <span>{saving ? t('editor.saving') : t('editor.save')}</span>
                      </>
                    ) : (
                      <Check size={12} aria-hidden="true" />
                    )}
                  </button>
                </HostTooltip>
              ) : null}
              <HostTooltip content={t('editor.wrapTitle')}>
                <button
                  type="button"
                  className="ce-icon-btn"
                  aria-pressed={wrapLines}
                  onClick={onToggleWrap}
                >
                  <WrapText size={12} aria-hidden="true" />
                </button>
              </HostTooltip>
            </div>
          </div>

          <div className="ce-editor-shell">
            {onSaveTab && (
              <BinaryViewerTabs
                projectId={projectId}
                sdk={sdk}
                tabs={editorTabs}
                activePath={activePath}
                activeViewer={binaryViewer}
                saveTab={onSaveTab}
                reloadNonce={0}
              />
            )}
            {binaryViewer ? null : activeBuffer?.binary ? (
              <div role="status">
                {t(
                  activeBuffer.isDirty
                    ? 'editor.binaryDisabledDraft'
                    : 'editor.binaryUnsupportedTitle',
                )}
              </div>
            ) : loadError ? (
              <div className="ce-error-box">{loadError}</div>
            ) : CodeEditor ? (
              <CodeEditor
                value={content}
                filePath={activePath}
                projectId={projectId}
                readOnly={loading || isReadOnly}
                wrapLines={wrapLines}
                minimap={false}
                height="100%"
                keepCurrentModel={true}
                viewStateKey={`${group.id}::${activePath}`}
                contentReady={isLoaded}
                revealTarget={revealTarget}
                revealLine={revealTarget?.line}
                revealColumn={revealTarget?.column}
                revealSeq={revealTarget?.requestId}
                editorActionRequest={isActiveGroup ? editorActionRequest : undefined}
                diagnostics={fileLspDiagnostics}
                onFocus={handleFocusPane}
                onChange={(nextValue) => editorTabs.updateDraft(activePath, nextValue)}
                onSave={(nextValue) => handleSave(nextValue)}
                onOpenLocation={onOpenLocation}
                onCursorChange={isActiveGroup ? onCursorChange : undefined}
                onSelectionChange={isActiveGroup ? onSelectionChange : undefined}
                onFindReferences={onFindReferences}
                onMarkersChange={
                  onMarkersChange ? (markers) => onMarkersChange(activePath, markers) : undefined
                }
                onPasteImage={
                  inferLanguage(activePath) === 'markdown' && !isReadOnly
                    ? handlePasteImage
                    : undefined
                }
                onVimCommand={isActiveGroup ? onVimCommand : undefined}
              />
            ) : (
              <CodeViewer
                code={content}
                language={inferLanguage(activePath)}
                filePath={activePath}
                showLineNumbers
                wrapLines={wrapLines}
                maxHeightClassName="max-h-full"
              />
            )}
          </div>
        </>
      ) : (
        <div className="ce-empty-state">
          <span>{t('editor.splitEmptyPane')}</span>
        </div>
      )}
    </div>
  );
}
