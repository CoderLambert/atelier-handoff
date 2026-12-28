export type ActiveTab = 'composer' | 'release';

export type CommitTypeKey = 'feat' | 'fix' | 'refactor' | 'docs' | 'chore';

export interface GitFileStatus {
  readonly path: string;
  readonly indexStatus?: string;
  readonly workingTreeStatus?: string;
}

export interface GitCommitSummary {
  readonly oid?: string;
  readonly summary?: string;
  readonly author?: string;
  readonly authoredAt?: string;
}

export interface GitOverviewResult {
  readonly branch?: string;
  readonly files?: GitFileStatus[];
  readonly dirtyCount?: number;
  readonly commits?: GitCommitSummary[];
}

export interface GitFileDiffResult {
  readonly path?: string;
  readonly diff?: string;
}

export interface StageAndCommitResult {
  readonly oid?: string;
}

export interface ChangelogPreviewResult {
  readonly version?: string;
  readonly date?: string;
  readonly totalCommits?: number;
  readonly groupCounts?: Record<string, number>;
  readonly markdown?: string;
  readonly limit?: number;
}

export interface WriteChangelogResult {
  readonly path?: string;
  readonly version?: string;
  readonly bytesWritten?: number;
  readonly created?: boolean;
}

export interface GitStatusBadgeInfo {
  readonly code: 'U' | 'D' | 'A' | 'R' | 'M';
  readonly label: string;
  readonly toneClass:
    | 'grp-pill-success'
    | 'grp-pill-destructive'
    | 'grp-pill-info'
    | 'grp-pill-warning';
}
