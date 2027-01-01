/**
 * @file Code Explorer IDE 编辑器工具栏子组件（面包屑、视图切换、Open With、保存/格式化/查找/引用与快捷操作）。
 * @implementation 从 CodeViewerSurface 抽离的受控工具栏组件，保留宿主快捷键提示与无障碍 aria 状态。
 * @updated 2027-01-01T16:56:40+08:00
 */
import type { RefObject } from 'react';
import { Fragment } from 'react';
import type { AtelierHostSDK } from '@atelier/plugin-sdk';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Code2,
  Columns2,
  Copy,
  Crosshair,
  ExternalLink,
  Eye,
  FileDiff,
  Layers,
  MessageSquarePlus,
  Pin,
  RefreshCw,
  Replace,
  Save,
  Search,
  Sparkles,
  Wand2,
  WrapText,
} from 'lucide-react';
import type { PluginMessageKey } from '../i18n';
import { detectMacPlatform, formatEditorShortcutHint } from '../keyboard-navigation';
import {
  BUILTIN_VIEWER_CODE,
  BUILTIN_VIEWER_MARKDOWN,
  BUILTIN_VIEWER_MARKDOWN_SPLIT,
  BUILTIN_VIEWER_MEDIA,
  type ClassifiedEditorFile,
  type EditorViewerOption,
} from '../media-preview-utils';
import { formatBytes } from '../types';
import { HostTooltip } from '../host-ui-registry';

export type PluginTranslator = (
  key: PluginMessageKey,
  params?: Readonly<Record<string, string | number>>,
) => string;

export interface EditorToolbarProps {
  readonly filePath: string;
  readonly pathSegments: readonly string[];
  readonly fileMeta: ClassifiedEditorFile;
  readonly fileExt: string | null;
  readonly fileSize: number;
  readonly language: string;
  readonly streaming: boolean;
  readonly statPending: boolean;
  readonly isDirty: boolean;
  readonly saving: boolean;
  readonly isPinned: boolean;
  readonly copiedPath: boolean;
  readonly wrapLines: boolean;
  readonly canSave: boolean;
  readonly canFindRefs: boolean;
  readonly hasCodeEditor: boolean;
  readonly isCodeEditorActive: boolean;
  readonly isMediaPreviewActive: boolean;
  readonly isMarkdownPreviewActive: boolean;
  readonly isMarkdownSplitActive: boolean;
  readonly availableViewers: readonly EditorViewerOption[];
  readonly activeViewerId: string;
  readonly preferredViewerId: string | null;
  readonly openWithOpen: boolean;
  readonly openWithRef: RefObject<HTMLDivElement | null>;
  readonly openWithTriggerRef: RefObject<HTMLButtonElement | null>;
  readonly selection: {
    readonly startLine: number;
    readonly endLine: number;
  } | null;
  readonly shortcutPrefs:
    | ReturnType<NonNullable<AtelierHostSDK['workbench']['getShortcutPreferences']>>
    | undefined;
  readonly canSetPreferredFileViewer: boolean;
  readonly getViewerDisplayLabel: (viewer: EditorViewerOption) => string;
  readonly onSelectViewer: (viewerId: string) => void;
  readonly onToggleOpenWith: () => void;
  readonly onSetPreferredViewer: (ext: string, viewerId: string | null) => void;
  readonly onSave: () => void;
  readonly onFormat: () => void;
  readonly onAutoFixAll: () => void;
  readonly onFindReferences: () => void;
  readonly onFind: () => void;
  readonly onReplace: () => void;
  readonly onToggleWrap: () => void;
  readonly onOpenDiff: () => void;
  readonly onQuoteToChat: () => void;
  readonly onTogglePin: () => void;
  readonly onCopyPath: () => void;
  readonly onOpenPreview: () => void;
  readonly onReload: () => void;
  readonly t: PluginTranslator;
}

export function EditorToolbar({
  filePath,
  pathSegments,
  fileMeta,
  fileExt,
  fileSize,
  language,
  streaming,
  statPending,
  isDirty,
  saving,
  isPinned,
  copiedPath,
  wrapLines,
  canSave,
  canFindRefs,
  hasCodeEditor,
  isCodeEditorActive,
  isMediaPreviewActive,
  isMarkdownPreviewActive,
  isMarkdownSplitActive,
  availableViewers,
  activeViewerId,
  preferredViewerId,
  openWithOpen,
  openWithRef,
  openWithTriggerRef,
  selection,
  shortcutPrefs,
  canSetPreferredFileViewer,
  getViewerDisplayLabel,
  onSelectViewer,
  onToggleOpenWith,
  onSetPreferredViewer,
  onSave,
  onFormat,
  onAutoFixAll,
  onFindReferences,
  onFind,
  onReplace,
  onToggleWrap,
  onOpenDiff,
  onQuoteToChat,
  onTogglePin,
  onCopyPath,
  onOpenPreview,
  onReload,
  t,
}: EditorToolbarProps) {
  return (
    <div className="ce-toolbar ce-toolbar--editor">
      <div className="ce-toolbar-path-group">
        <HostTooltip content={filePath}>
          <nav className="ce-breadcrumbs" aria-label="File path">
            {pathSegments.map((seg, idx) => {
              const isLast = idx === pathSegments.length - 1;
              return (
                <Fragment key={`${idx}:${seg}`}>
                  {idx > 0 && (
                    <ChevronRight size={11} className="ce-breadcrumb-sep" aria-hidden="true" />
                  )}
                  <span className={isLast ? 'ce-breadcrumb-current' : 'ce-breadcrumb-seg'}>
                    {seg}
                  </span>
                </Fragment>
              );
            })}
          </nav>
        </HostTooltip>
        <span className="ce-toolbar-meta">{`${isMediaPreviewActive ? fileMeta.label : language} · ${formatBytes(fileSize)}`}</span>
        {streaming && <span className="ce-pill ce-pill--info">{t('editor.streaming')}</span>}
      </div>

      <div className="ce-toolbar-actions">
        {fileMeta.isMarkdown && (
          <>
            <div
              className="ce-segmented-toggle"
              role="group"
              aria-label={t('editor.markdownViewModeAria')}
            >
              <button
                type="button"
                className="ce-segmented-btn"
                data-active={isCodeEditorActive && !isMarkdownSplitActive}
                aria-pressed={isCodeEditorActive && !isMarkdownSplitActive}
                onClick={() => onSelectViewer(BUILTIN_VIEWER_CODE)}
              >
                <Code2 size={11} aria-hidden="true" />
                <span>{t('editor.svgSourceMode')}</span>
              </button>
              <button
                type="button"
                className="ce-segmented-btn"
                data-active={isMarkdownSplitActive}
                aria-pressed={isMarkdownSplitActive}
                onClick={() => onSelectViewer(BUILTIN_VIEWER_MARKDOWN_SPLIT)}
              >
                <Columns2 size={11} aria-hidden="true" />
                <span>{t('editor.markdownSplitMode')}</span>
              </button>
              <button
                type="button"
                className="ce-segmented-btn"
                data-active={isMarkdownPreviewActive}
                aria-pressed={isMarkdownPreviewActive}
                onClick={() => onSelectViewer(BUILTIN_VIEWER_MARKDOWN)}
              >
                <Eye size={11} aria-hidden="true" />
                <span>{t('editor.svgPreviewMode')}</span>
              </button>
            </div>
            <span className="ce-toolbar-divider" aria-hidden="true" />
          </>
        )}
        {fileMeta.supportsSourceToggle && !fileMeta.isMarkdown && (
          <>
            <div
              className="ce-segmented-toggle"
              role="group"
              aria-label={t('editor.svgViewModeAria')}
            >
              <button
                type="button"
                className="ce-segmented-btn"
                data-active={isMediaPreviewActive}
                aria-pressed={isMediaPreviewActive}
                onClick={() => onSelectViewer(BUILTIN_VIEWER_MEDIA)}
              >
                <Eye size={11} aria-hidden="true" />
                <span>{t('editor.svgPreviewMode')}</span>
              </button>
              <button
                type="button"
                className="ce-segmented-btn"
                data-active={isCodeEditorActive}
                aria-pressed={isCodeEditorActive}
                onClick={() => onSelectViewer(BUILTIN_VIEWER_CODE)}
              >
                <Code2 size={11} aria-hidden="true" />
                <span>{t('editor.svgSourceMode')}</span>
              </button>
            </div>
            <span className="ce-toolbar-divider" aria-hidden="true" />
          </>
        )}

        {availableViewers.length >= 2 && (
          <>
            <div ref={openWithRef} className="ce-open-with-wrap">
              <HostTooltip content={t('editor.openWithAria')}>
                <button
                  ref={openWithTriggerRef}
                  type="button"
                  className="ce-btn"
                  aria-haspopup="menu"
                  aria-expanded={openWithOpen}
                  aria-label={t('editor.openWithAria')}
                  onClick={onToggleOpenWith}
                >
                  <Layers size={12} aria-hidden="true" />
                  <span>{t('editor.openWith')}</span>
                  <ChevronDown size={11} aria-hidden="true" />
                </button>
              </HostTooltip>
              {openWithOpen && (
                <div className="ce-open-with-menu" role="menu">
                  {availableViewers.map((viewer) => {
                    const isCurrent = viewer.id === activeViewerId;
                    const isDefault = preferredViewerId === viewer.id;
                    return (
                      <button
                        key={viewer.id}
                        type="button"
                        role="menuitemradio"
                        aria-checked={isCurrent}
                        className="ce-open-with-item"
                        data-active={isCurrent ? 'true' : 'false'}
                        onClick={() => onSelectViewer(viewer.id)}
                      >
                        <span className="ce-open-with-item-left">
                          <span className="ce-open-with-check" aria-hidden="true">
                            {isCurrent ? <Check size={11} /> : null}
                          </span>
                          <span>{getViewerDisplayLabel(viewer)}</span>
                        </span>
                        {isDefault && (
                          <span className="ce-open-with-badge">
                            {t('editor.viewerDefaultBadge')}
                          </span>
                        )}
                      </button>
                    );
                  })}
                  {fileExt && canSetPreferredFileViewer && (
                    <>
                      <div className="ce-open-with-sep" role="separator" />
                      <button
                        type="button"
                        role="menuitem"
                        className="ce-open-with-item"
                        onClick={() =>
                          onSetPreferredViewer(
                            fileExt,
                            preferredViewerId === activeViewerId ? null : activeViewerId,
                          )
                        }
                      >
                        <span className="ce-open-with-item-left">
                          <span>
                            {preferredViewerId === activeViewerId
                              ? t('editor.resetDefaultForExt', { ext: fileExt })
                              : t('editor.setDefaultForExt', { ext: fileExt })}
                          </span>
                        </span>
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
            <span className="ce-toolbar-divider" aria-hidden="true" />
          </>
        )}

        {(isCodeEditorActive ||
          availableViewers.some(
            (v) =>
              v.id === activeViewerId &&
              (v.customViewer?.editableText || v.customViewer?.binary === 'editable'),
          )) &&
          canSave && (
            <HostTooltip
              content={isDirty ? t('editor.saveDirtyTitle') : t('editor.saveCleanTitle')}
            >
              <button
                type="button"
                className={isDirty ? 'ce-btn ce-btn-save-dirty' : 'ce-btn ce-btn-save-clean'}
                disabled={!isDirty || saving || streaming || statPending}
                onClick={onSave}
              >
                <Save size={12} aria-hidden="true" />
                <span>{saving ? t('editor.saving') : t('editor.save')}</span>
              </button>
            </HostTooltip>
          )}
        {isCodeEditorActive && (
          <>
            {hasCodeEditor && Boolean(filePath) && (
              <>
                <HostTooltip content={t('editor.formatTitle')}>
                  <button
                    type="button"
                    className="ce-btn"
                    disabled={streaming || statPending}
                    onClick={onFormat}
                  >
                    <Sparkles size={12} aria-hidden="true" />
                    <span>{t('editor.format')}</span>
                  </button>
                </HostTooltip>
                <HostTooltip content={t('editor.autoFixAllTitle')}>
                  <button
                    type="button"
                    className="ce-btn"
                    disabled={streaming || statPending}
                    onClick={onAutoFixAll}
                  >
                    <Wand2 size={12} aria-hidden="true" />
                    <span>{t('editor.autoFixAll')}</span>
                  </button>
                </HostTooltip>
              </>
            )}
            {canFindRefs && (
              <HostTooltip content={t('editor.refsTitle')}>
                <button type="button" className="ce-btn" onClick={onFindReferences}>
                  <Crosshair size={12} aria-hidden="true" />
                  <span>{t('editor.refs')}</span>
                </button>
              </HostTooltip>
            )}

            <span className="ce-toolbar-divider" aria-hidden="true" />

            {hasCodeEditor && (
              <>
                <HostTooltip content={t('editor.findTitle')}>
                  <button
                    type="button"
                    className="ce-icon-btn"
                    onClick={onFind}
                    aria-label={t('editor.findTitle')}
                  >
                    <Search size={12} aria-hidden="true" />
                  </button>
                </HostTooltip>
                <HostTooltip content={t('editor.replaceTitle')}>
                  <button
                    type="button"
                    className="ce-icon-btn"
                    disabled={streaming || statPending}
                    onClick={onReplace}
                    aria-label={t('editor.replaceTitle')}
                  >
                    <Replace size={12} aria-hidden="true" />
                  </button>
                </HostTooltip>
                <span className="ce-toolbar-divider" aria-hidden="true" />
              </>
            )}

            <HostTooltip
              content={(() => {
                const isMac = detectMacPlatform();
                const hint = formatEditorShortcutHint(
                  'editor.toggleWordWrap',
                  isMac,
                  isMac ? '⌥Z' : 'Alt+Z',
                  shortcutPrefs,
                );
                return hint ? t('editor.wrapShortcut', { shortcut: hint }) : t('editor.wrapTitle');
              })()}
            >
              <button
                type="button"
                className="ce-btn"
                data-active={wrapLines}
                onClick={onToggleWrap}
                aria-pressed={wrapLines}
              >
                <WrapText size={12} aria-hidden="true" />
                <span>{t('editor.wrap')}</span>
              </button>
            </HostTooltip>
            <HostTooltip content={t('editor.diffTitle')}>
              <button type="button" className="ce-btn" onClick={onOpenDiff}>
                <FileDiff size={12} aria-hidden="true" />
                <span>{t('editor.diff')}</span>
              </button>
            </HostTooltip>
            <HostTooltip
              content={t('editor.quoteToChatShortcut', {
                shortcut: detectMacPlatform() ? '⌘L' : 'Ctrl+L',
              })}
            >
              <button type="button" className="ce-btn ce-btn-quote" onClick={onQuoteToChat}>
                <MessageSquarePlus size={12} aria-hidden="true" />
                <span>
                  {selection
                    ? selection.endLine > selection.startLine
                      ? t('editor.quoteRangeToChat', {
                          start: selection.startLine,
                          end: selection.endLine,
                        })
                      : `${t('editor.quoteToChat')} (L${selection.startLine})`
                    : t('editor.quoteToChat')}
                </span>
              </button>
            </HostTooltip>

            <span className="ce-toolbar-divider" aria-hidden="true" />
          </>
        )}

        <HostTooltip content={isPinned ? t('editor.unpin') : t('editor.pin')}>
          <button
            type="button"
            className="ce-icon-btn"
            data-pinned={isPinned || undefined}
            onClick={onTogglePin}
            aria-label={isPinned ? t('editor.unpin') : t('editor.pin')}
            aria-pressed={isPinned}
          >
            <Pin size={12} aria-hidden="true" />
          </button>
        </HostTooltip>
        <HostTooltip content={copiedPath ? t('editor.copiedPath') : t('editor.copyPath')}>
          <button
            type="button"
            className="ce-icon-btn"
            data-copied={copiedPath || undefined}
            onClick={onCopyPath}
            aria-label={copiedPath ? t('editor.copiedPath') : t('editor.copyPath')}
          >
            {copiedPath ? (
              <Check size={12} aria-hidden="true" />
            ) : (
              <Copy size={12} aria-hidden="true" />
            )}
          </button>
        </HostTooltip>
        <HostTooltip content={t('editor.openPreview')}>
          <button
            type="button"
            className="ce-icon-btn"
            onClick={onOpenPreview}
            aria-label={t('editor.openPreview')}
          >
            <ExternalLink size={12} aria-hidden="true" />
          </button>
        </HostTooltip>
        <HostTooltip content={t('editor.reload')}>
          <button
            type="button"
            className="ce-icon-btn"
            onClick={onReload}
            aria-label={t('editor.reload')}
          >
            <RefreshCw size={12} aria-hidden="true" />
          </button>
        </HostTooltip>
      </div>
    </div>
  );
}
