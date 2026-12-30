/**
 * @file 提供包含父提交链与分支/标签装饰的 Git 提交图日志格式与纯解析函数。
 * @implementation 被 git-reader 与 git-tags 共享，避免循环依赖并统一 /history 与 /graph-history 的提交拓扑解析。
 * @updated 2026-12-30T04:40:00-08:00
 */
import { gitOid, type GitCommit, type GitCommitRef } from '#shared/git/git-workbench.js';

export const gitGraphLogRecordFormat = '--format=%H%x1f%an%x1f%aI%x1f%s%x1f%P%x1f%D';

export function parseCommitDecorations(raw: string): GitCommitRef[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];
  const refs: GitCommitRef[] = [];
  for (const part of trimmed.split(',')) {
    const entry = part.trim();
    if (!entry) continue;
    if (entry === 'HEAD') {
      refs.push({ kind: 'head', name: 'HEAD' });
    } else if (entry.startsWith('HEAD -> refs/heads/')) {
      refs.push({ kind: 'head', name: entry.slice('HEAD -> refs/heads/'.length) });
    } else if (entry.startsWith('HEAD -> ')) {
      refs.push({ kind: 'head', name: entry.slice('HEAD -> '.length) });
    } else if (entry.startsWith('tag: refs/tags/')) {
      refs.push({ kind: 'tag', name: entry.slice('tag: refs/tags/'.length) });
    } else if (entry.startsWith('tag: ')) {
      refs.push({ kind: 'tag', name: entry.slice('tag: '.length) });
    } else if (entry.startsWith('refs/remotes/')) {
      refs.push({ kind: 'remote', name: entry.slice('refs/remotes/'.length) });
    } else if (entry.startsWith('refs/heads/')) {
      refs.push({ kind: 'local', name: entry.slice('refs/heads/'.length) });
    } else if (entry.startsWith('refs/tags/')) {
      refs.push({ kind: 'tag', name: entry.slice('refs/tags/'.length) });
    }
  }
  return refs;
}

export function parseGitGraphLogRecords(raw: string): GitCommit[] {
  const records = raw.split('\0').filter((record) => record.length > 0);
  const items: GitCommit[] = [];
  for (const record of records) {
    const [oid, author, date, subject, parentsRaw, decorationsRaw] = record.split('\x1f');
    if (!oid || author === undefined || date === undefined || subject === undefined) continue;
    const parents = parentsRaw?.trim() ? parentsRaw.trim().split(/\s+/u) : [];
    const refs = parseCommitDecorations(decorationsRaw ?? '');
    items.push({
      oid: gitOid.parse(oid),
      author,
      date,
      subject,
      parents,
      ...(refs.length > 0 ? { refs } : {}),
    });
  }
  return items;
}
