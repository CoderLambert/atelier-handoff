/**
 * @file 全部替换二次确认横幅（alertdialog），展示覆盖范围、截断提示与自动跳过的脏标签列表。
 * @implementation 从 WorkspaceSearchSurface 拆离确认框呈现职责，保持主搜索面板简洁并复用统一主题令牌。
 * @updated 2026-12-27T20:33:00-08:00
 */
import type { RefObject } from 'react';
import { AlertTriangle } from 'lucide-react';
import { usePluginI18n } from '../i18n';

export interface PendingReplaceAll {
  readonly eligiblePaths: readonly string[];
  readonly dirtyPaths: readonly string[];
  readonly eligibleMatchCount: number;
  readonly truncated: boolean;
  readonly truncatedReason: 'maxFiles' | 'maxMatches' | 'timeout' | null;
}

export interface ReplaceAllConfirmBannerProps {
  readonly pending: PendingReplaceAll;
  readonly replacing: boolean;
  readonly cancelRef: RefObject<HTMLButtonElement | null>;
  readonly onCancel: () => void;
  readonly onConfirm: () => void;
}

export function ReplaceAllConfirmBanner({
  pending,
  replacing,
  cancelRef,
  onCancel,
  onConfirm,
}: ReplaceAllConfirmBannerProps) {
  const { t } = usePluginI18n();
  return (
    <div
      className="ce-replace-confirm"
      role="alertdialog"
      aria-label={t('search.confirmReplaceAria')}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !replacing) {
          e.stopPropagation();
          onCancel();
        }
      }}
    >
      <div className="ce-replace-confirm-hdr">
        <AlertTriangle size={13} className="ce-dialog-warn-icon" aria-hidden="true" />
        <span>
          {pending.eligiblePaths.length > 0
            ? t('search.confirmReplaceTitle', {
                matches: pending.eligibleMatchCount,
                files: pending.eligiblePaths.length,
              })
            : t('search.confirmReplaceAllDirty')}
        </span>
      </div>
      {pending.truncated && (
        <p className="ce-replace-confirm-note">
          {t('search.confirmReplaceCapped', {
            reason:
              pending.truncatedReason === 'maxFiles'
                ? t('search.cappedReasonFiles')
                : pending.truncatedReason === 'timeout'
                  ? t('search.cappedReasonTimeout')
                  : t('search.cappedReasonMatches'),
            files: pending.eligiblePaths.length,
          })}
        </p>
      )}
      {pending.dirtyPaths.length > 0 && (
        <div className="ce-replace-confirm-dirty">
          <strong>
            {t('search.confirmReplaceSkipping', { count: pending.dirtyPaths.length })}
          </strong>
          <ul className="ce-dialog-dirty-list">
            {pending.dirtyPaths.slice(0, 5).map((p) => (
              <li key={p}>{p}</li>
            ))}
            {pending.dirtyPaths.length > 5 && (
              <li>
                {t('search.confirmReplaceMore', {
                  count: pending.dirtyPaths.length - 5,
                })}
              </li>
            )}
          </ul>
        </div>
      )}
      <div className="ce-replace-confirm-actions">
        <button
          ref={cancelRef}
          type="button"
          className="ce-btn ce-btn-outline"
          disabled={replacing}
          onClick={onCancel}
        >
          {t('explorer.cancel')}
        </button>
        <button
          type="button"
          className="ce-btn ce-btn-primary"
          disabled={replacing || pending.eligiblePaths.length === 0}
          onClick={onConfirm}
        >
          {replacing ? t('search.replacing') : t('search.confirmReplaceBtn')}
        </button>
      </div>
    </div>
  );
}
