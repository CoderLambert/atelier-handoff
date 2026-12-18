/**
 * Git Release Pilot — Tier 2 Extension Host Worker
 *
 * Provides Git overview, per-file unified diff inspection, selective stage & commit,
 * Conventional Commit grouping, CHANGELOG.md generation/prepending, slash commands,
 * and structured MCP release summaries via Atelier's host-call IPC bridge.
 */

const PLUGIN_ID = 'community.git-release-pilot';
const pendingHostCalls = new Map();
let hostCallSeq = 0;

const GROUP_ORDER = ['feat', 'fix', 'refactor', 'docs', 'test', 'chore', 'other'];

const GROUP_LABELS = {
  feat: 'Features',
  fix: 'Bug Fixes',
  refactor: 'Refactoring',
  docs: 'Documentation',
  test: 'Tests',
  chore: 'Chores & Maintenance',
  other: 'Other Changes',
};

const KNOWN_TYPES = new Set(['feat', 'fix', 'refactor', 'docs', 'test', 'chore']);
const CONVENTIONAL_RE = /^([a-zA-Z]+)(?:\(([^)]+)\))?(!)?:\s*(.+)$/u;

function hostCall(service, method, params) {
  const id = `grp-hc-${++hostCallSeq}`;
  return new Promise((resolve, reject) => {
    pendingHostCalls.set(id, { resolve, reject });
    process.send?.({ kind: 'host-call', id, service, method, params });
  });
}

function emitWorkerEvent(event, payload) {
  process.send?.({ kind: 'worker.event', event, payload });
}

function clampLimit(value, fallback = 20, max = 50) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.max(1, Math.min(max, Math.trunc(n)));
}

function classifyCommit(commit) {
  const oid = String(commit?.oid || '');
  const shortOid = oid.slice(0, 7);
  const rawSummary = String(commit?.summary || '').trim();
  const author = String(commit?.author || '');
  const authoredAt = String(commit?.authoredAt || '');

  const match = CONVENTIONAL_RE.exec(rawSummary);
  if (match) {
    const rawType = match[1].toLowerCase();
    const type = KNOWN_TYPES.has(rawType) ? rawType : 'other';
    const scope = match[2] ? match[2].trim() : null;
    const breaking = Boolean(match[3]);
    const subject = match[4].trim();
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

function groupCommits(commits) {
  const groups = {};
  for (const key of GROUP_ORDER) {
    groups[key] = [];
  }
  const list = Array.isArray(commits) ? commits : [];
  for (const commit of list) {
    const entry = classifyCommit(commit);
    groups[entry.type].push(entry);
  }
  return groups;
}

function buildGroupCounts(groups) {
  const counts = {};
  for (const key of GROUP_ORDER) {
    counts[key] = Array.isArray(groups[key]) ? groups[key].length : 0;
  }
  return counts;
}

function buildChangelogSection(versionInput, commits) {
  const version = typeof versionInput === 'string' && versionInput.trim() ? versionInput.trim() : 'Unreleased';
  const today = new Date().toISOString().slice(0, 10);
  const isUnreleased = version.toLowerCase() === 'unreleased';
  const heading = isUnreleased ? '## [Unreleased]' : `## [${version}] - ${today}`;
  const groups = groupCommits(commits);
  const groupCounts = buildGroupCounts(groups);

  const lines = [heading];
  let totalEntries = 0;

  for (const key of GROUP_ORDER) {
    const items = groups[key];
    if (!items || items.length === 0) continue;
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

function prependChangelogSection(existingContent, sectionMarkdown) {
  const section = String(sectionMarkdown || '').trim();
  const normalized = String(existingContent || '').replace(/\r\n/gu, '\n');

  if (!normalized.trim()) {
    return `# Changelog\n\n${section}\n`;
  }

  // If the existing file has a top-level "# ..." header, insert the new section
  // directly before the first "## " release section (or after the intro block).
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

function summarizeDirtyFiles(files) {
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

function parseChangelogCommandArgs(rawArgs) {
  const text = typeof rawArgs === 'string' ? rawArgs.trim() : '';
  if (!text) return { version: 'Unreleased', limit: 20 };

  const tokens = text.split(/\s+/u).filter(Boolean);
  if (tokens.length === 1) {
    if (/^\d+$/u.test(tokens[0])) {
      return { version: 'Unreleased', limit: clampLimit(tokens[0], 20) };
    }
    return { version: tokens[0], limit: 20 };
  }

  const last = tokens[tokens.length - 1];
  if (/^\d+$/u.test(last)) {
    return {
      version: tokens.slice(0, -1).join(' '),
      limit: clampLimit(last, 20),
    };
  }
  return { version: text, limit: 20 };
}

async function handleRpc(method, params) {
  const input = params && typeof params === 'object' ? params : {};

  switch (method) {
    case 'ping':
      return { ok: true, pluginId: PLUGIN_ID };

    case 'git.overview': {
      const limit = clampLimit(input.limit, 30, 50);
      const [status, commits] = await Promise.all([
        hostCall('git', 'status', {}),
        hostCall('git', 'log', { limit }),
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
      const targetPath = typeof input.path === 'string' && input.path.trim() ? input.path.trim() : undefined;
      const diff = await hostCall('git', 'diff', targetPath ? { path: targetPath } : {});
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
        ? input.paths.filter((p) => typeof p === 'string' && p.trim().length > 0)
        : [];

      if (paths.length > 0) {
        await hostCall('git', 'stage', { paths });
      }
      const committed = await hostCall('git', 'commit', { message });
      const oid = typeof committed?.oid === 'string' ? committed.oid : String(committed?.oid ?? '');

      emitWorkerEvent('git.committed', {
        oid,
        message,
        stagedCount: paths.length,
      });

      return { oid };
    }

    case 'release.previewChangelog': {
      const limit = clampLimit(input.limit, 20, 50);
      const commits = await hostCall('git', 'log', { limit });
      const result = buildChangelogSection(input.version, commits);
      return { ...result, limit };
    }

    case 'release.writeChangelog': {
      const limit = clampLimit(input.limit, 20, 50);
      let sectionMarkdown = typeof input.markdown === 'string' && input.markdown.trim() ? input.markdown.trim() : '';
      let version = typeof input.version === 'string' && input.version.trim() ? input.version.trim() : 'Unreleased';

      if (!sectionMarkdown) {
        const commits = await hostCall('git', 'log', { limit });
        const generated = buildChangelogSection(version, commits);
        sectionMarkdown = generated.markdown;
        version = generated.version;
      }

      let existing = '';
      let existed = false;
      try {
        const content = await hostCall('fs', 'readFile', { path: 'CHANGELOG.md' });
        existing = typeof content === 'string' ? content : String(content ?? '');
        existed = true;
      } catch {
        existing = '';
        existed = false;
      }

      const nextContent = prependChangelogSection(existing, sectionMarkdown);
      const writeRes = await hostCall('fs', 'writeFile', {
        path: 'CHANGELOG.md',
        content: nextContent,
      });
      const bytesWritten =
        typeof writeRes?.bytesWritten === 'number'
          ? writeRes.bytesWritten
          : Buffer.byteLength(nextContent, 'utf8');

      emitWorkerEvent('changelog.written', {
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
      const commits = await hostCall('git', 'log', { limit: parsed.limit });
      const generated = buildChangelogSection(parsed.version, commits);
      return {
        message: `Changelog (${generated.version}) · ${generated.totalCommits} commit(s)`,
        detail: generated.markdown,
      };
    }

    case 'tools.releaseSummary': {
      const limit = clampLimit(input.limit, 20, 50);
      const [status, commits] = await Promise.all([
        hostCall('git', 'status', {}),
        hostCall('git', 'log', { limit }),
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

process.on('message', async (msg) => {
  if (!msg || typeof msg !== 'object') return;

  if (msg.kind === 'host-result') {
    const entry = pendingHostCalls.get(msg.id);
    if (!entry) return;
    pendingHostCalls.delete(msg.id);
    if (msg.ok) entry.resolve(msg.result);
    else entry.reject(new Error(msg.error?.message || 'Host service error'));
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
        error: { code: 'WORKER_ERROR', message: String(error?.message || error) },
      });
    }
  }
});
