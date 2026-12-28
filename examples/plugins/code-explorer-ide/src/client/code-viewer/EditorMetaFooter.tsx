/**
 * @file Code Explorer IDE 编辑器底部状态栏子组件（诊断计数、引用跳转、光标位置、Vim 切换、LSP 进度与语言选择）。
 * @implementation 从 CodeViewerSurface 抽离的底部元信息栏，通过回调与宿主底部面板及编辑器扩展设置交互。
 * @updated 2026-12-26T01:42:00-08:00
 */
import type {
  AtelierHostSDK,
  DynamicLspLanguageRule,
  EditorExtensionsSnapshot,
} from '@atelier/plugin-sdk';
import { AlertCircle, AlertTriangle, Crosshair } from 'lucide-react';
import { LanguagePickerPopover } from '../LanguagePickerPopover';
import { LspProgressPill, type useLspProgressState } from '../LspProgressIndicator';
import type { ClassifiedEditorFile } from '../media-preview-utils';
import { formatBytes } from '../types';
import type { PluginTranslator } from './EditorToolbar';

export interface EditorMetaFooterProps {
  readonly filePath: string;
  readonly fileMeta: ClassifiedEditorFile;
  readonly fileSize: number;
  readonly language: string;
  readonly isLanguageOverridden: boolean;
  readonly isMediaPreviewActive: boolean;
  readonly isDirty: boolean;
  readonly mtimeMs: number | undefined;
  readonly cursor: { readonly line: number; readonly column: number };
  readonly lineCount: number;
  readonly fileDiagnosticsCount: number;
  readonly totalErrors: number;
  readonly totalWarnings: number;
  readonly referencesCount: number | null;
  readonly shortcutPrefs:
    | ReturnType<NonNullable<AtelierHostSDK['workbench']['getShortcutPreferences']>>
    | undefined;
  readonly editorExtSnapshot: EditorExtensionsSnapshot | null;
  readonly lspProgress: ReturnType<typeof useLspProgressState>;
  readonly fileAssociations: Readonly<Record<string, string>>;
  readonly dynamicRules: readonly DynamicLspLanguageRule[];
  readonly onFocusProblems: () => void;
  readonly onFocusReferences: () => void;
  readonly onToggleVimMode: () => void;
  readonly onOpenVimCheatsheet: () => void;
  readonly onSelectLanguage: (nextLang: string | null) => void;
  readonly onSetFileAssociation: (pattern: string, nextLang: string | null) => Promise<void>;
  readonly t: PluginTranslator;
}

export function EditorMetaFooter({
  filePath,
  fileMeta,
  fileSize,
  language,
  isLanguageOverridden,
  isMediaPreviewActive,
  isDirty,
  mtimeMs,
  cursor,
  lineCount,
  fileDiagnosticsCount,
  totalErrors,
  totalWarnings,
  referencesCount,
  shortcutPrefs,
  editorExtSnapshot,
  lspProgress,
  fileAssociations,
  dynamicRules,
  onFocusProblems,
  onFocusReferences,
  onToggleVimMode,
  onOpenVimCheatsheet,
  onSelectLanguage,
  onSetFileAssociation,
  t,
}: EditorMetaFooterProps) {
  const isVimMode = (shortcutPrefs?.editorKeymapMode ?? 'default') === 'vim';
  const showVimHelp =
    isVimMode &&
    (editorExtSnapshot?.items.find((it) => it.manifest.id === 'builtin.vim-cheatsheet')
      ?.effectiveEnabled ??
      true);

  return (
    <div className="ce-meta-row">
      <div className="ce-meta-group">
        <button
          type="button"
          className="ce-meta-trigger"
          onClick={onFocusProblems}
          title={t('editor.openProblemsPanel', { count: fileDiagnosticsCount })}
        >
          <AlertCircle
            size={11}
            className={totalErrors > 0 ? 'ce-problems-icon--error' : undefined}
            aria-hidden="true"
          />
          <span className={totalErrors > 0 ? 'ce-diag-count--error' : undefined}>
            {totalErrors}
          </span>
          <AlertTriangle
            size={11}
            className={totalWarnings > 0 ? 'ce-problems-icon--warning' : undefined}
            aria-hidden="true"
          />
          <span className={totalWarnings > 0 ? 'ce-diag-count--warning' : undefined}>
            {totalWarnings}
          </span>
        </button>
        {referencesCount !== null && (
          <button
            type="button"
            className="ce-meta-trigger"
            onClick={onFocusReferences}
            title={t('editor.openReferencesPanel')}
          >
            <Crosshair size={11} aria-hidden="true" />
            <span>{t('editor.refsCount', { count: referencesCount })}</span>
          </button>
        )}
        {isMediaPreviewActive ? (
          <>
            <span>
              {t('editor.mediaTypeMeta', { type: fileMeta.label, mime: fileMeta.mimeType })}
            </span>
            <span>{formatBytes(fileSize)}</span>
          </>
        ) : (
          <>
            <span>{t('editor.cursorPosition', { line: cursor.line, column: cursor.column })}</span>
            <span>{t('editor.lineCount', { count: lineCount })}</span>
          </>
        )}
      </div>
      <div className="ce-meta-group">
        <button
          type="button"
          className="ce-meta-trigger ce-vim-toggle"
          data-active={isVimMode}
          aria-pressed={isVimMode}
          title={t('editor.vimModeToggleTitle')}
          onClick={onToggleVimMode}
        >
          {t(isVimMode ? 'editor.vimModeOn' : 'editor.vimModeOff')}
        </button>
        {showVimHelp && (
          <button
            type="button"
            className="ce-meta-trigger ce-vim-help-btn"
            title={t('editor.vimCheatsheetTriggerTitle')}
            aria-label={t('editor.vimCheatsheetTriggerTitle')}
            onClick={onOpenVimCheatsheet}
          >
            ?
          </button>
        )}
        <LspProgressPill items={lspProgress.items} showReady={lspProgress.showReady} t={t} />
        {filePath && (
          <LanguagePickerPopover
            currentLanguage={language}
            isOverridden={isLanguageOverridden}
            filePath={filePath}
            fileAssociations={fileAssociations}
            dynamicRules={dynamicRules}
            onSelect={onSelectLanguage}
            onSetFileAssociation={onSetFileAssociation}
          />
        )}
        {mtimeMs ? (
          <span>{t('editor.updatedAt', { time: new Date(mtimeMs).toLocaleTimeString() })}</span>
        ) : null}
        <span className={isDirty ? 'ce-meta-sync--dirty' : 'ce-meta-sync'}>
          {isDirty ? t('editor.unsavedStatus') : t('editor.syncedStatus')}
        </span>
      </div>
    </div>
  );
}
