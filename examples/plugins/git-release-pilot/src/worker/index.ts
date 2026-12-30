/**
 * @file Git Release Pilot — Tier 2 Extension Host Worker 主入口。
 * @implementation 复用 @atelier/plugin-sdk/worker 宿主通信底座，提供 Git 概览、单文件差异、选择性暂存提交、Conventional Commit 分组、CHANGELOG 生成写入与 MCP 发布摘要。
 * @updated 2026-12-26T03:45:00-06:00
 */
import { createWorkerHostBridge, type HostCallResultMessage } from '@atelier/plugin-sdk/worker';

const PLUGIN_ID = 'community.git-release-pilot';

type CommitGroupKey = 'feat' | 'fix' | 'refactor' | 'docs' | 'test' | 'chore' | 'other';

const GROUP_ORDER: readonly CommitGroupKey[] = [
  'feat',
  'fix',
  'refactor',
  'docs',
  'test',
  'chore',
  'other',
];

const GROUP_LABELS: Record<CommitGroupKey, string> = {
  feat: 'Features',
  fix: 'Bug Fixes',
  refactor: 'Refactoring',
  docs: 'Documentation',
  test: 'Tests',
  chore: 'Chores & Maintenance',
  other: 'Other Changes',
};

const KNOWN_TYPES = new Set<string>(['feat', 'fix', 'refactor', 'docs', 'test', 'chore']);
const CONVENTIONAL_RE = /^([a-zA-Z]+)(?:\(([^)]+)\))?(!)?:\s*(.+)$/u;

interface GitFileStatus {
  indexStatus?: string;
  workingTreeStatus?: string;
  path?: string;
  [key: string]: unknown;
}

interface GitStatusResult {
  branch?: string;
  files?: GitFileStatus[];
}

interface RawGitCommit {
  oid?: string;
  summary?: string;
  author?: string;
  authoredAt?: string;
  [key: string]: unknown;
}

interface ClassifiedCommit {
  oid: string;
  shortOid: string;
  type: CommitGroupKey;
  scope: string | null;
  breaking: boolean;
  subject: string;
  summary: string;
  author: string;
  authoredAt: string;
}

const bridge = createWorkerHostBridge({ idPrefix: 'grp-hc', timeoutMs: 30_000 });

process.on('disconnect', () => {
  bridge.dispose('Worker IPC channel disconnected.');
});

function clampLimit(value: unknown, fallback = 20, max = 50): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.max(1, Math.min(max, Math.trunc(n)));
}

function classifyCommit(commit: RawGitCommit | null | undefined): ClassifiedCommit {
  const oid = String(commit?.oid || '');
  const shortOid = oid.slice(0, 7);
  const rawSummary = String(commit?.summary || '').trim();
  const author = String(commit?.author || '');
  const authoredAt = String(commit?.authoredAt || '');

  const match = CONVENTIONAL_RE.exec(rawSummary);
  if (match) {
    const rawType = (match[1] ?? '').toLowerCase();
    const type: CommitGroupKey = KNOWN_TYPES.has(rawType) ? (rawType as CommitGroupKey) : 'other';
    const scope = match[2] ? match[2].trim() : null;
    const breaking = Boolean(match[3]);
    const subject = (match[4] ?? '').trim();
    return {
      oid,
      shortOid,
      type,
      scope,
      breaking,
      subject,
      summary: rawSummary,
      author,
      authoredAt,
    };
  }

  return {
    oid,
    shortOid,
    type: 'other',
    scope: null,
    breaking: false,
    subject: rawSummary || '(no commit message)',
    summary: rawSummary,
    author,
    authoredAt,
  };
}

function groupCommits(commits: unknown): Record<CommitGroupKey, ClassifiedCommit[]> {
  const groups: Record<CommitGroupKey, ClassifiedCommit[]> = {
    feat: [],
    fix: [],
    refactor: [],
    docs: [],
    test: [],
    chore: [],
    other: [],
  };
  const list = Array.isArray(commits) ? (commits as RawGitCommit[]) : [];
  for (const commit of list) {
    const entry = classifyCommit(commit);
    groups[entry.type].push(entry);
  }
  return groups;
}

function buildGroupCounts(
  groups: Record<CommitGroupKey, ClassifiedCommit[]>,
): Record<CommitGroupKey, number> {
  return {
    feat: groups.feat.length,
    fix: groups.fix.length,
    refactor: groups.refactor.length,
    docs: groups.docs.length,
    test: groups.test.length,
    chore: groups.chore.length,
    other: groups.other.length,
  };
}

function buildChangelogSection(versionInput: unknown, commits: unknown) {
  const version =
    typeof versionInput === 'string' && versionInput.trim() ? versionInput.trim() : 'Unreleased';
  const today = new Date().toISOString().slice(0, 10);
  const isUnreleased = version.toLowerCase() === 'unreleased';
  const heading = isUnreleased ? '## [Unreleased]' : `## [${version}] - ${today}`;
  const groups = groupCommits(commits);
  const groupCounts = buildGroupCounts(groups);

  const lines = [heading];
  let totalEntries = 0;

  for (const key of GROUP_ORDER) {
    const items = groups[key];
    if (items.length === 0) continue;
    lines.push('', `### ${GROUP_LABELS[key]}`);
    for (const item of items) {
      totalEntries += 1;
      const scopePrefix = item.scope ? `**${item.scope}**: ` : '';
      const breakingPrefix = item.breaking ? '**BREAKING**: ' : '';
      const oidSuffix = item.shortOid ? ` (\`${item.shortOid}\`)` : '';
      lines.push(`- ${breakingPrefix}${scopePrefix}${item.subject}${oidSuffix}`);
    }
  }

  if (totalEntries === 0) {
    lines.push('', '_No commits found in the selected range._');
  }

  return {
    version,
    date: today,
    totalCommits: Array.isArray(commits) ? commits.length : 0,
    groups,
    groupCounts,
    markdown: lines.join('\n'),
  };
}

function prependChangelogSection(existingContent: string, sectionMarkdown: string): string {
  const section = String(sectionMarkdown || '').trim();
  const normalized = String(existingContent || '').replace(/\r\n/gu, '\n');

  if (!normalized.trim()) {
    return `# Changelog\n\n${section}\n`;
  }

  const firstSectionMatch = /^##\s+/mu.exec(normalized);
  if (firstSectionMatch && typeof firstSectionMatch.index === 'number') {
    const before = normalized.slice(0, firstSectionMatch.index).trimEnd();
    const after = normalized.slice(firstSectionMatch.index).trimStart();
    if (before) {
      return `${before}\n\n${section}\n\n${after.trimEnd()}\n`;
    }
    return `# Changelog\n\n${section}\n\n${after.trimEnd()}\n`;
  }

  if (/^#\s+/u.test(normalized.trimStart())) {
    return `${normalized.trimEnd()}\n\n${section}\n`;
  }

  return `# Changelog\n\n${section}\n\n${normalized.trimStart().trimEnd()}\n`;
}

function summarizeDirtyFiles(files: readonly GitFileStatus[]) {
  const breakdown = {
    staged: 0,
    modified: 0,
    untracked: 0,
    deleted: 0,
    renamed: 0,
  };
  for (const file of files) {
    const idx = String(file?.indexStatus ?? '').trim();
    const wt = String(file?.workingTreeStatus ?? '').trim();
    if (idx === '?' || wt === '?') {
      breakdown.untracked += 1;
      continue;
    }
    if (idx && idx !== '?') {
      breakdown.staged += 1;
    }
    if (idx === 'D' || wt === 'D') {
      breakdown.deleted += 1;
    } else if (idx === 'R' || wt === 'R') {
      breakdown.renamed += 1;
    } else if (idx === 'M' || wt === 'M' || idx === 'A' || wt === 'A') {
      breakdown.modified += 1;
    }
  }
  return breakdown;
}

function parseChangelogCommandArgs(rawArgs: unknown): { version: string; limit: number } {
  const text = typeof rawArgs === 'string' ? rawArgs.trim() : '';
  if (!text) return { version: 'Unreleased', limit: 20 };

  const tokens = text.split(/\s+/u).filter(Boolean);
  if (tokens.length === 1) {
    const first = tokens[0] ?? '';
    if (/^\d+$/u.test(first)) {
      return { version: 'Unreleased', limit: clampLimit(first, 20) };
    }
    return { version: first, limit: 20 };
  }

  const last = tokens[tokens.length - 1] ?? '';
  if (/^\d+$/u.test(last)) {
    return {
      version: tokens.slice(0, -1).join(' '),
      limit: clampLimit(last, 20),
    };
  }
  return { version: text, limit: 20 };
}

async function handleRpc(method: string, params: unknown): Promise<unknown> {
  const input: Record<string, unknown> =
    params && typeof params === 'object' && !Array.isArray(params)
      ? (params as Record<string, unknown>)
      : {};

  switch (method) {
    case 'ping':
      return { ok: true, pluginId: PLUGIN_ID };

    case 'git.overview': {
      const limit = clampLimit(input.limit, 30, 50);
      const [status, commits] = await Promise.all([
        bridge.hostCall<GitStatusResult>('git', 'status', {}),
        bridge.hostCall<RawGitCommit[]>('git', 'log', { limit }),
      ]);
      const branch = status?.branch || 'HEAD';
      const files = Array.isArray(status?.files) ? status.files : [];
      const commitList = Array.isArray(commits) ? commits : [];
      return {
        branch,
        files,
        dirtyCount: files.length,
        commits: commitList,
      };
    }

    case 'git.fileDiff': {
      const targetPath =
        typeof input.path === 'string' && input.path.trim() ? input.path.trim() : undefined;
      const diff = await bridge.hostCall<unknown>(
        'git',
        'diff',
        targetPath ? { path: targetPath } : {},
      );
      return {
        path: targetPath || '',
        diff: typeof diff === 'string' ? diff : String(diff ?? ''),
      };
    }

    case 'git.stageAndCommit': {
      const message = typeof input.message === 'string' ? input.message.trim() : '';
      if (!message) {
        throw new Error('Commit message is required.');
      }
      const paths = Array.isArray(input.paths)
        ? input.paths.filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
        : [];

      if (paths.length > 0) {
        await bridge.hostCall('git', 'stage', { paths });
      }
      const committed = await bridge.hostCall<{ oid?: unknown }>('git', 'commit', { message });
      const oid = typeof committed?.oid === 'string' ? committed.oid : String(committed?.oid ?? '');

      bridge.emitEvent('git.committed', {
        oid,
        message,
        stagedCount: paths.length,
      });

      return { oid };
    }

    case 'release.previewChangelog': {
      const limit = clampLimit(input.limit, 20, 50);
      const commits = await bridge.hostCall<RawGitCommit[]>('git', 'log', { limit });
      const result = buildChangelogSection(input.version, commits);
      return { ...result, limit };
    }

    case 'release.writeChangelog': {
      const limit = clampLimit(input.limit, 20, 50);
      let sectionMarkdown =
        typeof input.markdown === 'string' && input.markdown.trim() ? input.markdown.trim() : '';
      let version =
        typeof input.version === 'string' && input.version.trim()
          ? input.version.trim()
          : 'Unreleased';

      if (!sectionMarkdown) {
        const commits = await bridge.hostCall<RawGitCommit[]>('git', 'log', { limit });
        const generated = buildChangelogSection(version, commits);
        sectionMarkdown = generated.markdown;
        version = generated.version;
      }

      let existing = '';
      let existed = false;
      try {
        const content = await bridge.hostCall<unknown>('fs', 'readFile', { path: 'CHANGELOG.md' });
        existing = typeof content === 'string' ? content : String(content ?? '');
        existed = true;
      } catch {
        existing = '';
        existed = false;
      }

      const nextContent = prependChangelogSection(existing, sectionMarkdown);
      const writeRes = await bridge.hostCall<{ bytesWritten?: number }>('fs', 'writeFile', {
        path: 'CHANGELOG.md',
        content: nextContent,
      });
      const bytesWritten =
        typeof writeRes?.bytesWritten === 'number'
          ? writeRes.bytesWritten
          : Buffer.byteLength(nextContent, 'utf8');

      bridge.emitEvent('changelog.written', {
        path: 'CHANGELOG.md',
        version,
        bytesWritten,
        created: !existed,
      });

      return {
        path: 'CHANGELOG.md',
        version,
        bytesWritten,
        created: !existed,
      };
    }

    case 'commands.changelog': {
      const parsed = parseChangelogCommandArgs(input.args);
      const commits = await bridge.hostCall<RawGitCommit[]>('git', 'log', { limit: parsed.limit });
      const generated = buildChangelogSection(parsed.version, commits);
      return {
        message: `Changelog (${generated.version}) · ${generated.totalCommits} commit(s)`,
        detail: generated.markdown,
      };
    }

    case 'tools.releaseSummary': {
      const limit = clampLimit(input.limit, 20, 50);
      const [status, commits] = await Promise.all([
        bridge.hostCall<GitStatusResult>('git', 'status', {}),
        bridge.hostCall<RawGitCommit[]>('git', 'log', { limit }),
      ]);
      const branch = status?.branch || 'HEAD';
      const files = Array.isArray(status?.files) ? status.files : [];
      const commitList = Array.isArray(commits) ? commits : [];
      const groups = groupCommits(commitList);
      const groupCounts = buildGroupCounts(groups);

      return {
        branch,
        dirtyCount: files.length,
        dirtyBreakdown: summarizeDirtyFiles(files),
        files,
        commitCount: commitList.length,
        groupCounts,
        groups,
      };
    }

    default:
      throw new Error(`Unknown worker method: ${method}`);
  }
}

process.on('message', async (rawMsg: unknown) => {
  if (!rawMsg || typeof rawMsg !== 'object') return;
  const msg = rawMsg as Record<string, unknown>;

  if (msg.kind === 'host-result' && typeof msg.id === 'string') {
    const rawError =
      msg.error && typeof msg.error === 'object' ? (msg.error as Record<string, unknown>) : null;
    const error = rawError
      ? {
          ...(typeof rawError.code === 'string' ? { code: rawError.code } : {}),
          ...(typeof rawError.message === 'string' ? { message: rawError.message } : {}),
        }
      : undefined;
    const hostResult: HostCallResultMessage = {
      id: msg.id,
      ok: Boolean(msg.ok),
      result: msg.result,
      ...(error ? { error } : {}),
    };
    bridge.handleHostResult(hostResult);
    return;
  }

  if (typeof msg.id === 'string' && typeof msg.method === 'string') {
    try {
      const result = await handleRpc(msg.method, msg.params);
      process.send?.({ id: msg.id, ok: true, result });
    } catch (error) {
      process.send?.({
        id: msg.id,
        ok: false,
        error: {
          code: 'WORKER_ERROR',
          message: error instanceof Error ? error.message : String(error),
        },
      });
    }
  }
});
