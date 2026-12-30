/**
 * @file TimelinePanel 的提交 Diff Portal 弹窗组件。
 * @implementation 从 TimelinePanel 拆离 Diff 弹窗呈现职责，支持单文件/多文件折叠卡片、分栏/统一 Diff 切换、复制提交哈希、与工作区对比切换及打开文件。
 * @updated 2026-12-29T23:45:00-08:00
 */
import type { ComponentType } from 'react';
import { createPortal } from 'react-dom';
import type { AtelierHostDiffBlockProps, AtelierHostSDK } from '@atelier/plugin-sdk';
import {
  ChevronDown,
  ChevronRight,
  Copy,
  ExternalLink,
  GitCommitHorizontal,
  X,
} from 'lucide-react';
import { HostTooltip } from '../host-ui-registry';
import { usePluginI18n } from '../i18n';
import type {
  TimelineCommitDiffFile,
  TimelineCommitEntry,
  TimelineDiffFileSection,
} from '../timeline-utils';
import { basename, copyText, PLUGIN_ID } from '../types';

export interface CommitDiffModalState {
  readonly commit: TimelineCommitEntry;
  readonly scopePath: string | null;
  readonly compareWithWorkingTree: boolean;
  readonly loading: boolean;
  readonly error: string | null;
  readonly diff: string;
  readonly files: readonly TimelineCommitDiffFile[];
  readonly binary: boolean;
}

export interface CommitDiffModalProps {
  readonly diffModal: CommitDiffModalState;
  readonly diffSections: readonly TimelineDiffFileSection[];
  readonly statusByPath: ReadonlyMap<string, string>;
  readonly expandedDiffFiles: ReadonlySet<string>;
  readonly sdk: AtelierHostSDK;
  readonly onClose: () => void;
  readonly onToggleCompareWorkingTree: () => void;
  readonly onToggleDiffFile: (sectionKey: string) => void;
  readonly onOpenFile?: (path: string) => void;
}

export function CommitDiffModal({
  diffModal,
  diffSections,
  statusByPath,
  expandedDiffFiles,
  sdk,
  onClose,
  onToggleCompareWorkingTree,
  onToggleDiffFile,
  onOpenFile,
}: CommitDiffModalProps) {
  const { t } = usePluginI18n();
  const portalRoot = typeof document !== 'undefined' ? document.body : null;
  if (!portalRoot) return null;

  const DiffBlock = sdk.ui.components.DiffBlock as
    | ComponentType<AtelierHostDiffBlockProps>
    | undefined;

  return createPortal(
    <div
      data-plugin-id={PLUGIN_ID}
      role="presentation"
      className="ce-portal-layer ce-dialog-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          onClose();
        }
      }}
    >
      <div
        className="ce-compare-dialog ce-timeline-diff-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={t('timeline.diffTitle')}
      >
        <div className="ce-compare-header">
          <div className="ce-compare-title-group">
            <GitCommitHorizontal size={14} aria-hidden="true" />
            <span className="ce-timeline-diff-oid">{diffModal.commit.oid.slice(0, 8)}</span>
            <HostTooltip content={diffModal.commit.summary}>
              <span className="ce-compare-path">{diffModal.commit.summary}</span>
            </HostTooltip>
            {diffModal.scopePath ? (
              <HostTooltip content={diffModal.scopePath}>
                <span className="ce-timeline-diff-scope">{basename(diffModal.scopePath)}</span>
              </HostTooltip>
            ) : diffModal.files.length > 0 ? (
              <span className="ce-timeline-diff-scope">
                {t('timeline.filesCount', { count: diffModal.files.length })}
              </span>
            ) : null}
          </div>
          <div className="ce-compare-actions">
            {diffModal.scopePath && (
              <button
                type="button"
                className="ce-btn ce-btn-outline"
                disabled={diffModal.loading}
                onClick={onToggleCompareWorkingTree}
              >
                <span>
                  {diffModal.compareWithWorkingTree
                    ? t('timeline.showCommitDiff')
                    : t('timeline.compareWithWorkingTree')}
                </span>
              </button>
            )}
            <button
              type="button"
              className="ce-btn ce-btn-outline"
              onClick={() => {
                void copyText(diffModal.commit.oid);
                sdk.ui.toast({
                  message: t('timeline.copiedOid', { oid: diffModal.commit.oid.slice(0, 8) }),
                  tone: 'info',
                  durationMs: 2000,
                });
              }}
            >
              <Copy size={12} aria-hidden="true" />
              <span>{t('timeline.copyHash')}</span>
            </button>
            <HostTooltip content={t('explorer.compareClose')}>
              <button
                type="button"
                className="ce-icon-btn"
                aria-label={t('explorer.compareClose')}
                onClick={onClose}
              >
                <X size={14} aria-hidden="true" />
              </button>
            </HostTooltip>
          </div>
        </div>

        <div className="ce-timeline-diff-meta-bar">
          <span>{diffModal.commit.author}</span>
          <span aria-hidden="true">·</span>
          <span>{diffModal.commit.authoredAt}</span>
          {diffModal.scopePath && diffModal.compareWithWorkingTree && (
            <>
              <span aria-hidden="true">·</span>
              <span className="ce-timeline-diff-mode-pill">
                {t('timeline.workingTreeModeBadge')}
              </span>
            </>
          )}
        </div>

        <div className="ce-compare-body ce-timeline-diff-body">
          {diffModal.loading ? (
            <div className="ce-empty">{t('timeline.diffLoading')}</div>
          ) : diffModal.error ? (
            <div className="ce-error" role="alert">
              {diffModal.error}
            </div>
          ) : diffSections.length === 0 ? (
            <div className="ce-empty">
              {diffModal.binary ? t('timeline.diffBinary') : t('timeline.diffEmpty')}
            </div>
          ) : diffSections.length === 1 && diffSections[0] ? (
            diffSections[0].binary ? (
              <div className="ce-empty">{t('timeline.diffBinary')}</div>
            ) : DiffBlock ? (
              <DiffBlock
                diff={diffSections[0].diff}
                filePath={diffSections[0].path}
                defaultMode="split"
                labels={{
                  unified: t('explorer.compareUnified'),
                  split: t('explorer.compareSplit'),
                  empty: t('timeline.diffEmpty'),
                }}
              />
            ) : (
              <pre className="ce-compare-fallback">{diffSections[0].diff}</pre>
            )
          ) : (
            <div className="ce-timeline-diff-files">
              {diffSections.map((section, idx) => {
                const sectionKey = `${section.path}#${idx}`;
                const isOpen = expandedDiffFiles.has(sectionKey);
                const statusCode = statusByPath.get(section.path) ?? 'M';
                return (
                  <div key={sectionKey} className="ce-timeline-diff-file-card">
                    <div className="ce-timeline-diff-file-header">
                      <button
                        type="button"
                        className="ce-timeline-diff-file-toggle"
                        aria-expanded={isOpen}
                        onClick={() => onToggleDiffFile(sectionKey)}
                      >
                        {isOpen ? (
                          <ChevronDown size={13} aria-hidden="true" />
                        ) : (
                          <ChevronRight size={13} aria-hidden="true" />
                        )}
                        <span className="ce-timeline-diff-file-name">{basename(section.path)}</span>
                        <span className="ce-timeline-diff-file-path">{section.path}</span>
                        <span className="ce-timeline-diff-file-status">{statusCode}</span>
                        <span className="ce-compare-stats">
                          <span className="ce-compare-stat-add">{`+${section.additions}`}</span>
                          <span className="ce-compare-stat-del">{`-${section.deletions}`}</span>
                        </span>
                      </button>
                      {onOpenFile && statusCode !== 'D' && (
                        <HostTooltip content={t('timeline.openFile')}>
                          <button
                            type="button"
                            className="ce-icon-btn ce-icon-btn--sm"
                            aria-label={t('timeline.openFile')}
                            onClick={() => {
                              onOpenFile(section.path);
                              onClose();
                            }}
                          >
                            <ExternalLink size={12} aria-hidden="true" />
                          </button>
                        </HostTooltip>
                      )}
                    </div>
                    {isOpen && (
                      <div className="ce-timeline-diff-file-body">
                        {section.binary ? (
                          <div className="ce-empty">{t('timeline.diffBinary')}</div>
                        ) : DiffBlock ? (
                          <DiffBlock
                            diff={section.diff}
                            filePath={section.path}
                            defaultMode="split"
                            labels={{
                              unified: t('explorer.compareUnified'),
                              split: t('explorer.compareSplit'),
                              empty: t('timeline.diffEmpty'),
                            }}
                          />
                        ) : (
                          <pre className="ce-compare-fallback">{section.diff}</pre>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>,
    portalRoot,
  );
}
