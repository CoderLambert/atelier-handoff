/**
 * @file examples/plugins/code-explorer-ide/src/client/file-tree/FileTreeCompareModal.tsx
 * @implementation 渲染文件树双文件统一 Diff 对比弹层（集成宿主 DiffBlock 组件与方向交换）。
 * @updated 2026-12-29T22:45:00-08:00
 */

import type { ComponentType, MutableRefObject, RefObject } from 'react';
import { createPortal } from 'react-dom';
import type { AtelierHostDiffBlockProps, AtelierHostSDK } from '@atelier/plugin-sdk';
import { ArrowLeftRight, X } from 'lucide-react';
import { usePluginI18n } from '../i18n';
import { PLUGIN_ID } from '../types';
import type { CompareModalState } from './types';
import { HostTooltip } from '../host-ui-registry';

export interface FileTreeCompareModalProps {
  readonly compareModal: CompareModalState;
  readonly portalRoot: HTMLElement;
  readonly sdk: AtelierHostSDK;
  readonly compareCloseBtnRef: RefObject<HTMLButtonElement | null>;
  readonly lastTriggerPathRef: MutableRefObject<string | null>;
  readonly focusTreeRow: (targetPath: string | null) => void;
  readonly setCompareModal: (next: CompareModalState | null) => void;
  readonly handleOpenCompare: (leftPath: string, rightPath: string) => void;
}

export function FileTreeCompareModal({
  compareModal,
  portalRoot,
  sdk,
  compareCloseBtnRef,
  lastTriggerPathRef,
  focusTreeRow,
  setCompareModal,
  handleOpenCompare,
}: FileTreeCompareModalProps) {
  const { t } = usePluginI18n();
  return (() => {
    const DiffBlock = sdk.ui.components.DiffBlock as
      | ComponentType<AtelierHostDiffBlockProps>
      | undefined;
    return createPortal(
      <div
        data-plugin-id={PLUGIN_ID}
        role="presentation"
        className="ce-portal-layer ce-dialog-backdrop"
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) setCompareModal(null);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.stopPropagation();
            setCompareModal(null);
          }
        }}
      >
        <div
          className="ce-compare-dialog"
          role="dialog"
          aria-modal="true"
          aria-label={t('explorer.compareTitle')}
        >
          <div className="ce-compare-header">
            <div className="ce-compare-title-group">
              <ArrowLeftRight size={14} aria-hidden="true" />
              <HostTooltip content={compareModal.leftPath}>
                <span className="ce-compare-path">{compareModal.leftPath}</span>
              </HostTooltip>
              <span className="ce-compare-arrow" aria-hidden="true">
                ↔
              </span>
              <HostTooltip content={compareModal.rightPath}>
                <span className="ce-compare-path">{compareModal.rightPath}</span>
              </HostTooltip>
              {!compareModal.loading && !compareModal.error && !compareModal.identical && (
                <span className="ce-compare-stats">
                  <span className="ce-compare-stat-add">{`+${compareModal.additions}`}</span>
                  <span className="ce-compare-stat-del">{`-${compareModal.deletions}`}</span>
                </span>
              )}
            </div>
            <div className="ce-compare-actions">
              <button
                type="button"
                className="ce-btn ce-btn-outline"
                disabled={compareModal.loading}
                onClick={() =>
                  void handleOpenCompare(compareModal.rightPath, compareModal.leftPath)
                }
              >
                <ArrowLeftRight size={12} aria-hidden="true" />
                <span>{t('explorer.compareSwap')}</span>
              </button>
              <HostTooltip content={t('explorer.compareClose')}>
                <button
                  ref={compareCloseBtnRef}
                  type="button"
                  className="ce-icon-btn"
                  aria-label={t('explorer.compareClose')}
                  onClick={() => {
                    setCompareModal(null);
                    if (lastTriggerPathRef.current) focusTreeRow(lastTriggerPathRef.current);
                  }}
                >
                  <X size={14} aria-hidden="true" />
                </button>
              </HostTooltip>
            </div>
          </div>
          <div className="ce-compare-body">
            {compareModal.loading ? (
              <div className="ce-empty">{t('explorer.compareLoading')}</div>
            ) : compareModal.error ? (
              <div className="ce-error" role="alert">
                {compareModal.error}
              </div>
            ) : compareModal.identical ? (
              <div className="ce-empty">{t('explorer.compareIdentical')}</div>
            ) : DiffBlock ? (
              <DiffBlock
                diff={compareModal.diff}
                defaultMode="split"
                labels={{
                  unified: t('explorer.compareUnified'),
                  split: t('explorer.compareSplit'),
                  empty: t('explorer.compareIdentical'),
                }}
              />
            ) : (
              <pre className="ce-compare-fallback">{compareModal.diff}</pre>
            )}
          </div>
        </div>
      </div>,
      portalRoot,
    );
  })();
}
