/**
 * @file examples/plugins/code-explorer-ide/src/client/file-tree/FileTreeConfirmDialog.tsx
 * @implementation 渲染文件树删除、批量删除与脏文件重命名的受控确认弹层（支持焦点陷阱与 Esc 关闭）。
 * @updated 2026-12-26
 */

import type { MutableRefObject, RefObject } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle } from 'lucide-react';
import { usePluginI18n } from '../i18n';
import { PLUGIN_ID } from '../types';
import type { PendingConfirmState } from './types';

export interface FileTreeConfirmDialogProps {
  readonly pendingConfirm: PendingConfirmState;
  readonly portalRoot: HTMLElement;
  readonly mutating: boolean;
  readonly confirmError: string;
  readonly confirmDialogRef: RefObject<HTMLDivElement | null>;
  readonly confirmCancelRef: RefObject<HTMLButtonElement | null>;
  readonly lastTriggerPathRef: MutableRefObject<string | null>;
  readonly setPendingConfirm: (next: PendingConfirmState | null) => void;
  readonly focusTreeRow: (targetPath: string | null) => void;
  readonly performDelete: (targetPath: string, isDirectory: boolean) => Promise<void>;
  readonly performBatchDelete: (
    targets: readonly { readonly path: string; readonly isDirectory: boolean }[],
  ) => Promise<void>;
  readonly performRename: (
    fromPath: string,
    toPath: string,
    isDirectory: boolean,
    forceDirty?: boolean,
  ) => Promise<void>;
}

export function FileTreeConfirmDialog({
  pendingConfirm,
  portalRoot,
  mutating,
  confirmError,
  confirmDialogRef,
  confirmCancelRef,
  lastTriggerPathRef,
  setPendingConfirm,
  focusTreeRow,
  performDelete,
  performBatchDelete,
  performRename,
}: FileTreeConfirmDialogProps) {
  const { t } = usePluginI18n();
  return createPortal(
    <div
      data-plugin-id={PLUGIN_ID}
      role="presentation"
      className="ce-portal-layer ce-dialog-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !mutating) {
          setPendingConfirm(null);
          if (lastTriggerPathRef.current) focusTreeRow(lastTriggerPathRef.current);
        }
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !mutating) {
          e.stopPropagation();
          setPendingConfirm(null);
          if (lastTriggerPathRef.current) focusTreeRow(lastTriggerPathRef.current);
          return;
        }
        if (e.key === 'Tab') {
          const focusables = Array.from(
            confirmDialogRef.current?.querySelectorAll<HTMLElement>(
              'button:not([disabled]), [href], input:not([disabled]), [tabindex]:not([tabindex="-1"])',
            ) ?? [],
          );
          if (focusables.length === 0) return;
          const first = focusables[0];
          const last = focusables[focusables.length - 1];
          if (e.shiftKey) {
            if (
              document.activeElement === first ||
              !confirmDialogRef.current?.contains(document.activeElement)
            ) {
              e.preventDefault();
              last?.focus();
            }
          } else if (
            document.activeElement === last ||
            !confirmDialogRef.current?.contains(document.activeElement)
          ) {
            e.preventDefault();
            first?.focus();
          }
        }
      }}
    >
      <div
        ref={confirmDialogRef}
        className="ce-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="ce-confirm-title"
        aria-describedby="ce-confirm-desc"
      >
        <div className="ce-dialog-header">
          <AlertTriangle size={16} className="ce-dialog-warn-icon" aria-hidden="true" />
          <h3 id="ce-confirm-title" className="ce-dialog-title">
            {pendingConfirm.kind === 'delete'
              ? pendingConfirm.isDirectory
                ? t('explorer.dialogDeleteFolderTitle')
                : t('explorer.dialogDeleteFileTitle')
              : pendingConfirm.kind === 'delete-batch'
                ? t('explorer.dialogDeleteBatchTitle', {
                    count: pendingConfirm.targets.length,
                  })
                : t('explorer.dialogRenameDirtyTitle')}
          </h3>
        </div>

        <div id="ce-confirm-desc" className="ce-dialog-body">
          {pendingConfirm.kind === 'delete-batch' ? (
            <>
              <p className="ce-dialog-text">
                {t('explorer.dialogDeleteBatchDesc', {
                  count: pendingConfirm.targets.length,
                })}
              </p>
              <div className="ce-dialog-dirty-box">
                <ul className="ce-dialog-dirty-list">
                  {pendingConfirm.targets.slice(0, 6).map((item) => (
                    <li key={item.path}>{item.path}</li>
                  ))}
                  {pendingConfirm.targets.length > 6 && (
                    <li>
                      {t('explorer.dialogMoreItems', {
                        count: pendingConfirm.targets.length - 6,
                      })}
                    </li>
                  )}
                </ul>
              </div>
              {pendingConfirm.dirtyPaths.length > 0 && (
                <div className="ce-dialog-dirty-box">
                  <strong>
                    {t('explorer.dialogDeleteDirtyWarn', {
                      count: pendingConfirm.dirtyPaths.length,
                    })}
                  </strong>
                </div>
              )}
            </>
          ) : pendingConfirm.kind === 'delete' ? (
            <>
              <p className="ce-dialog-text">
                {pendingConfirm.isDirectory
                  ? t('explorer.dialogDeleteFolderDesc', { path: pendingConfirm.targetPath })
                  : t('explorer.dialogDeleteFileDesc', { path: pendingConfirm.targetPath })}
              </p>
              {pendingConfirm.dirtyPaths.length > 0 && (
                <div className="ce-dialog-dirty-box">
                  <strong>
                    {t('explorer.dialogDeleteDirtyWarn', {
                      count: pendingConfirm.dirtyPaths.length,
                    })}
                  </strong>
                  <ul className="ce-dialog-dirty-list">
                    {pendingConfirm.dirtyPaths.slice(0, 5).map((p) => (
                      <li key={p}>{p}</li>
                    ))}
                    {pendingConfirm.dirtyPaths.length > 5 && (
                      <li>
                        {t('explorer.dialogMoreItems', {
                          count: pendingConfirm.dirtyPaths.length - 5,
                        })}
                      </li>
                    )}
                  </ul>
                </div>
              )}
            </>
          ) : (
            <>
              <p className="ce-dialog-text">
                {t('explorer.dialogRenameDirtyDesc', {
                  from: pendingConfirm.fromPath,
                  to: pendingConfirm.toPath,
                  count: pendingConfirm.dirtyPaths.length,
                })}
              </p>
              <div className="ce-dialog-dirty-box">
                <ul className="ce-dialog-dirty-list">
                  {pendingConfirm.dirtyPaths.slice(0, 5).map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                  {pendingConfirm.dirtyPaths.length > 5 && (
                    <li>
                      {t('explorer.dialogMoreItems', {
                        count: pendingConfirm.dirtyPaths.length - 5,
                      })}
                    </li>
                  )}
                </ul>
              </div>
            </>
          )}
        </div>

        {confirmError && (
          <div className="ce-error" role="alert">
            {confirmError}
          </div>
        )}

        <div className="ce-dialog-footer">
          <button
            ref={confirmCancelRef}
            type="button"
            className="ce-btn ce-btn-outline"
            disabled={mutating}
            onClick={() => {
              setPendingConfirm(null);
              if (lastTriggerPathRef.current) focusTreeRow(lastTriggerPathRef.current);
            }}
          >
            {t('explorer.cancel')}
          </button>
          {pendingConfirm.kind === 'delete-batch' ? (
            <button
              type="button"
              className="ce-btn ce-btn-danger"
              disabled={mutating}
              onClick={() => void performBatchDelete(pendingConfirm.targets)}
            >
              {mutating ? t('explorer.dialogDeleting') : t('explorer.dialogDeleteConfirm')}
            </button>
          ) : pendingConfirm.kind === 'delete' ? (
            <button
              type="button"
              className="ce-btn ce-btn-danger"
              disabled={mutating}
              onClick={() =>
                void performDelete(pendingConfirm.targetPath, pendingConfirm.isDirectory)
              }
            >
              {mutating ? t('explorer.dialogDeleting') : t('explorer.dialogDeleteConfirm')}
            </button>
          ) : (
            <button
              type="button"
              className="ce-btn ce-btn-primary"
              disabled={mutating}
              onClick={() =>
                void performRename(
                  pendingConfirm.fromPath,
                  pendingConfirm.toPath,
                  pendingConfirm.isDirectory,
                  true,
                )
              }
            >
              {mutating ? t('explorer.dialogRenaming') : t('explorer.dialogRenameConfirm')}
            </button>
          )}
        </div>
      </div>
    </div>,
    portalRoot,
  );
}
