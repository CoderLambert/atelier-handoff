/**
 * @file Code Explorer IDE 编辑器状态横幅子组件（未保存关闭确认、外部修改/删除提示、409 冲突恢复）。
 * @implementation 从 CodeViewerSurface 抽离的受控横幅集合，保持原有 role="alertdialog" / role="alert" 无障碍语义。
 * @updated 2027-01-01T16:56:40+08:00
 */
import type { RefObject } from 'react';
import { AlertTriangle } from 'lucide-react';
import { basename } from '../types';
import type { PluginTranslator } from './EditorToolbar';

export interface EditorConflictBannerState {
  readonly path: string;
  readonly message: string;
  readonly currentMtimeMs?: number;
}

export interface EditorStatusBannersProps {
  readonly pendingCloseTabPath: string | null;
  readonly closeConfirmRef: RefObject<HTMLDivElement | null>;
  readonly externalChange: 'modified' | 'deleted' | undefined;
  readonly activeConflict: EditorConflictBannerState | null;
  readonly canSave: boolean;
  readonly saving: boolean;
  readonly onCancelClose: () => void;
  readonly onSaveAndClose: () => void;
  readonly onDiscardAndClose: () => void;
  readonly onReloadExternalChange: () => void;
  readonly onKeepExternalDraft: () => void;
  readonly onSaveToRestoreDeleted: () => void;
  readonly onCloseDeletedTab: () => void;
  readonly onReloadConflict: () => void;
  readonly binaryDocument?: boolean;
  readonly onOverwriteConflict: () => void;
  readonly onDismissConflict: () => void;
  readonly t: PluginTranslator;
}

export function EditorStatusBanners({
  pendingCloseTabPath,
  closeConfirmRef,
  externalChange,
  activeConflict,
  canSave,
  saving,
  onCancelClose,
  onSaveAndClose,
  onDiscardAndClose,
  onReloadExternalChange,
  onKeepExternalDraft,
  onSaveToRestoreDeleted,
  onCloseDeletedTab,
  onReloadConflict,
  binaryDocument,
  onOverwriteConflict,
  onDismissConflict,
  t,
}: EditorStatusBannersProps) {
  return (
    <>
      {pendingCloseTabPath && (
        <div
          ref={closeConfirmRef}
          tabIndex={-1}
          className="ce-close-confirm-bar"
          role="alertdialog"
          aria-label="Unsaved changes confirmation"
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.stopPropagation();
              onCancelClose();
            }
          }}
        >
          <div className="ce-conflict-copy">
            <AlertTriangle size={14} aria-hidden="true" />
            <span>{t('editor.unsavedPrompt', { name: basename(pendingCloseTabPath) })}</span>
          </div>
          <div className="ce-toolbar-group">
            {canSave && (
              <button
                type="button"
                className="ce-btn ce-btn-primary"
                disabled={saving}
                onClick={onSaveAndClose}
              >
                {t('editor.saveAndClose')}
              </button>
            )}
            <button
              type="button"
              className="ce-btn ce-btn-danger"
              disabled={saving}
              onClick={onDiscardAndClose}
            >
              {t('editor.discardAndClose')}
            </button>
            <button type="button" className="ce-btn" disabled={saving} onClick={onCancelClose}>
              {t('explorer.cancel')}
            </button>
          </div>
        </div>
      )}

      {externalChange === 'modified' && (
        <div className="ce-conflict-banner" role="alert">
          <div className="ce-conflict-copy">
            <AlertTriangle size={14} aria-hidden="true" />
            <span>{t('editor.externalModifiedBanner')}</span>
          </div>
          <div className="ce-toolbar-group">
            <button
              type="button"
              className="ce-btn ce-btn-primary"
              onClick={onReloadExternalChange}
            >
              {t('editor.reloadFromDisk')}
            </button>
            <button type="button" className="ce-btn" onClick={onKeepExternalDraft}>
              {t('editor.keepDraft')}
            </button>
          </div>
        </div>
      )}

      {externalChange === 'deleted' && (
        <div className="ce-conflict-banner" role="alert">
          <div className="ce-conflict-copy">
            <AlertTriangle size={14} aria-hidden="true" />
            <span>{t('editor.externalDeletedBanner')}</span>
          </div>
          <div className="ce-toolbar-group">
            {canSave && !binaryDocument && (
              <button
                type="button"
                className="ce-btn ce-btn-primary"
                disabled={saving}
                onClick={onSaveToRestoreDeleted}
              >
                {t('editor.saveToRestore')}
              </button>
            )}
            <button type="button" className="ce-btn" onClick={onCloseDeletedTab}>
              {t('editor.closeTab')}
            </button>
          </div>
        </div>
      )}

      {activeConflict && (
        <div className="ce-conflict-banner" role="alert">
          <div className="ce-conflict-copy">
            <AlertTriangle size={14} aria-hidden="true" />
            <span>{activeConflict.message}</span>
          </div>
          <div className="ce-toolbar-group">
            <button type="button" className="ce-btn" onClick={onReloadConflict}>
              {t('editor.reloadFromDisk')}
            </button>
            {!binaryDocument && (
              <button
                type="button"
                className="ce-btn ce-btn-danger"
                disabled={saving}
                onClick={onOverwriteConflict}
              >
                {t('editor.overwriteAnyway')}
              </button>
            )}
            <button type="button" className="ce-btn" onClick={onDismissConflict}>
              {t('editor.dismiss')}
            </button>
          </div>
        </div>
      )}
    </>
  );
}
