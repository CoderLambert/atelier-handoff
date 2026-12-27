/**
 * @file examples/plugins/git-release-pilot/src/client/surface/ReleaseNotesTab.tsx
 * @implementation Git Release Pilot 发布说明生成预览、复制与写入 CHANGELOG.md 面板。
 * @updated 2026-12-26
 */

import type { ComponentType } from 'react';
import { Check, Copy, FileText, RefreshCw, Save } from 'lucide-react';
import type {
  AtelierHostBadgeProps,
  AtelierHostButtonProps,
  AtelierHostInputProps,
} from '@atelier/plugin-sdk';
import { COMMIT_LIMIT_OPTIONS } from '../format';
import type { ChangelogPreviewResult } from '../types';

export interface ReleaseNotesTabProps {
  readonly Badge: ComponentType<AtelierHostBadgeProps>;
  readonly Button: ComponentType<AtelierHostButtonProps>;
  readonly Input: ComponentType<AtelierHostInputProps>;
  readonly releaseVersion: string;
  readonly commitLimit: number;
  readonly changelogMarkdown: string;
  readonly changelogTotal: number;
  readonly groupBadges: ReadonlyArray<readonly [string, number]>;
  readonly loadingChangelog: boolean;
  readonly copiedMarkdown: boolean;
  readonly writingChangelog: boolean;
  readonly setReleaseVersion: (next: string) => void;
  readonly setCommitLimit: (next: number) => void;
  readonly handleCopyChangelog: () => void;
  readonly handleWriteChangelog: () => Promise<void>;
}

export function ReleaseNotesTab({
  Badge,
  Button,
  Input,
  releaseVersion,
  commitLimit,
  changelogMarkdown,
  changelogTotal,
  groupBadges,
  loadingChangelog,
  copiedMarkdown,
  writingChangelog,
  setReleaseVersion,
  setCommitLimit,
  handleCopyChangelog,
  handleWriteChangelog,
}: ReleaseNotesTabProps) {
  return (
    <div className="grp-section">
      <div className="grp-card-muted grp-release-controls">
        <div className="grp-release-left">
          <label className="grp-version-label">
            <span>Version</span>
            <Input
              type="text"
              className="grp-version-input"
              value={releaseVersion}
              onChange={(e) => setReleaseVersion(e.target.value)}
              placeholder="Unreleased or v1.2.0"
              aria-label="Release version"
            />
          </label>

          <div className="grp-limit-group">
            <span className="grp-limit-label">Commits:</span>
            {COMMIT_LIMIT_OPTIONS.map((n) => (
              <button
                key={n}
                type="button"
                className="grp-chip-btn"
                data-active={commitLimit === n}
                onClick={() => setCommitLimit(n)}
              >
                {n}
              </button>
            ))}
          </div>
        </div>

        <div className="grp-release-right">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleCopyChangelog}
            disabled={!changelogMarkdown || loadingChangelog}
          >
            {copiedMarkdown ? (
              <Check size={13} aria-hidden="true" />
            ) : (
              <Copy size={13} aria-hidden="true" />
            )}
            <span>{copiedMarkdown ? 'Copied' : 'Copy Markdown'}</span>
          </Button>
          <Button
            type="button"
            variant="default"
            size="sm"
            onClick={handleWriteChangelog}
            disabled={writingChangelog || loadingChangelog || !changelogMarkdown}
          >
            <Save size={13} aria-hidden="true" />
            <span>{writingChangelog ? 'Writing...' : 'Write CHANGELOG.md'}</span>
          </Button>
        </div>
      </div>

      {/* Commit Group Breakdown Bar */}
      <div className="grp-breakdown">
        <FileText size={13} aria-hidden="true" />
        <span>{changelogTotal} commit(s) analyzed</span>
        {groupBadges.map(([groupKey, count]) => (
          <Badge key={groupKey} variant="secondary">
            {groupKey}: {count}
          </Badge>
        ))}
      </div>

      {/* Grouped Markdown Preview */}
      <pre className="grp-pre">
        {loadingChangelog
          ? 'Generating Conventional Changelog preview...'
          : changelogMarkdown || 'No commits found.'}
      </pre>
    </div>
  );
}
