/**
 * @file examples/plugins/git-release-pilot/src/client/surface/CommitComposerTab.tsx
 * @implementation Git Release Pilot 变更文件列表、Diff 预览与 Conventional Commit 编写面板。
 * @updated 2026-12-29T22:45:00-08:00
 */

import type { ComponentType, FormEvent } from 'react';
import { CheckCircle2, FileDiff, Rocket } from 'lucide-react';
import type {
  AtelierHostButtonProps,
  AtelierHostDiffBlockProps,
  AtelierHostCheckboxProps,
  AtelierHostInputProps,
} from '@atelier/plugin-sdk';
import { COMMIT_TYPES, gitStatusBadge } from '../format';
import type { CommitTypeKey, GitFileStatus } from '../types';
import { HostTooltip } from '../host-tooltip';

export interface CommitComposerTabProps {
  readonly Button: ComponentType<AtelierHostButtonProps>;
  readonly Input: ComponentType<AtelierHostInputProps>;
  readonly Checkbox: ComponentType<AtelierHostCheckboxProps>;
  readonly DiffBlock: ComponentType<AtelierHostDiffBlockProps>;
  readonly files: readonly GitFileStatus[];
  readonly selectedPaths: ReadonlySet<string>;
  readonly activeFilePath: string;
  readonly loadingOverview: boolean;
  readonly diffText: string;
  readonly loadingDiff: boolean;
  readonly commitType: CommitTypeKey;
  readonly commitScope: string;
  readonly commitSubject: string;
  readonly committing: boolean;
  readonly formattedCommitMessage: string;
  readonly setActiveFilePath: (path: string) => void;
  readonly toggleFileSelection: (path: string) => void;
  readonly selectAllFiles: () => void;
  readonly selectNoFiles: () => void;
  readonly setCommitType: (next: CommitTypeKey) => void;
  readonly setCommitScope: (next: string) => void;
  readonly setCommitSubject: (next: string) => void;
  readonly handleStageAndCommit: (e: FormEvent<HTMLFormElement>) => Promise<void>;
}

export function CommitComposerTab({
  Button,
  Input,
  Checkbox,
  DiffBlock,
  files,
  selectedPaths,
  activeFilePath,
  loadingOverview,
  diffText,
  loadingDiff,
  commitType,
  commitScope,
  commitSubject,
  committing,
  formattedCommitMessage,
  setActiveFilePath,
  toggleFileSelection,
  selectAllFiles,
  selectNoFiles,
  setCommitType,
  setCommitScope,
  setCommitSubject,
  handleStageAndCommit,
}: CommitComposerTabProps) {
  return (
    <div className="grp-section">
      <div className="grp-split">
        {/* Left Changed Files Pane */}
        <div className="grp-card grp-files-pane">
          <div className="grp-files-header">
            <span className="grp-files-count">
              {selectedPaths.size}/{files.length} selected
            </span>
            <div className="grp-files-actions">
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={selectAllFiles}
                disabled={files.length === 0}
              >
                All
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={selectNoFiles}
                disabled={selectedPaths.size === 0}
              >
                None
              </Button>
            </div>
          </div>

          <div className="grp-files-list">
            <button
              type="button"
              className="grp-row"
              data-active={activeFilePath === ''}
              onClick={() => setActiveFilePath('')}
            >
              <FileDiff size={13} aria-hidden="true" />
              <span className="grp-row-path">All Changes</span>
              <span className="grp-pill grp-pill-neutral">{files.length}</span>
            </button>

            {files.length === 0 ? (
              <div className="grp-empty-tree">
                {!loadingOverview && (
                  <CheckCircle2 size={13} className="grp-empty-icon" aria-hidden="true" />
                )}
                <span>{loadingOverview ? 'Loading Git status...' : 'Working tree clean.'}</span>
              </div>
            ) : (
              files.map((file) => {
                const badge = gitStatusBadge(file);
                const checked = selectedPaths.has(file.path);
                return (
                  <div
                    key={file.path}
                    className="grp-row grp-sidebar-row"
                    data-active={activeFilePath === file.path}
                  >
                    <Checkbox
                      className="grp-checkbox"
                      checked={checked}
                      onCheckedChange={() => toggleFileSelection(file.path)}
                      aria-label={`Select ${file.path} for commit`}
                    />
                    <HostTooltip content={`${file.path} (${badge.label})`}>
                      <button
                        type="button"
                        className="grp-sidebar-file-btn"
                        onClick={() => setActiveFilePath(file.path)}
                      >
                        <span className={`grp-pill ${badge.toneClass}`}>{badge.code}</span>
                        <span className="grp-row-path">{file.path}</span>
                      </button>
                    </HostTooltip>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Right Live DiffBlock Pane */}
        <div className="grp-diff-pane">
          <DiffBlock
            diff={diffText || ''}
            filePath={activeFilePath || 'All Working Tree Changes'}
            defaultMode="unified"
            labels={{
              empty: loadingDiff ? 'Loading diff...' : 'No diff output for this selection.',
            }}
          />
        </div>
      </div>

      {/* Bottom Conventional Commit Composer Bar */}
      <form
        onSubmit={(e) => {
          void handleStageAndCommit(e);
        }}
        className="grp-card-muted grp-composer-form"
      >
        <div className="grp-composer-top">
          <div className="grp-type-group">
            {COMMIT_TYPES.map((t) => (
              <HostTooltip key={t.key} content={t.desc}>
                <button
                  type="button"
                  className="grp-chip-btn"
                  data-active={commitType === t.key}
                  onClick={() => setCommitType(t.key)}
                >
                  {t.label}
                </button>
              </HostTooltip>
            ))}
          </div>
          {formattedCommitMessage && (
            <HostTooltip content={formattedCommitMessage}>
              <span className="grp-preview-msg">{formattedCommitMessage}</span>
            </HostTooltip>
          )}
        </div>

        <div className="grp-composer-inputs">
          <Input
            type="text"
            className="grp-scope-input"
            value={commitScope}
            onChange={(e) => setCommitScope(e.target.value)}
            placeholder="scope (optional)"
            aria-label="Commit scope"
          />
          <Input
            type="text"
            className="grp-subject-input"
            value={commitSubject}
            onChange={(e) => setCommitSubject(e.target.value)}
            placeholder="Commit subject (imperative summary)..."
            aria-label="Commit subject"
          />
          <Button
            type="submit"
            variant="default"
            size="sm"
            disabled={committing || !commitSubject.trim()}
          >
            <Rocket size={13} aria-hidden="true" />
            <span>
              {committing
                ? 'Committing...'
                : selectedPaths.size > 0
                  ? `Stage (${selectedPaths.size}) & Commit`
                  : 'Stage & Commit'}
            </span>
          </Button>
        </div>
      </form>
    </div>
  );
}
