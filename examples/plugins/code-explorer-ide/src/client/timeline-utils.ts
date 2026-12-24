/**
 * @file Code Explorer IDE 时间线（Timeline）纯函数工具集：相对时间格式化、作用域解析与多文件 Unified Diff 拆分。
 * @implementation 零外部依赖，兼容中英文双语相对时间、虚拟路径回退工作区作用域，以及带增删行统计的按文件 Diff 切片。
 * @updated 2026-12-23T18:12:00-08:00
 */

export type TimelineScope = 'file' | 'workspace';

export interface TimelineCommitEntry {
  readonly oid: string;
  readonly summary: string;
  readonly author: string;
  readonly authoredAt: string;
}

export interface TimelineCommitDiffFile {
  readonly status: string;
  readonly path: string;
}

export interface TimelineCommitDiffResponse {
  readonly oid: string;
  readonly diff: string;
  readonly files: readonly TimelineCommitDiffFile[];
}

export interface TimelineDiffFileSection {
  readonly path: string;
  readonly diff: string;
  readonly additions: number;
  readonly deletions: number;
}

/**
 * Resolve effective timeline scope: falls back to 'workspace' when no real workspace file is active.
 */
export function resolveTimelineScope(
  preferred: TimelineScope,
  activePath: string | null | undefined,
): TimelineScope {
  if (preferred === 'workspace') return 'workspace';
  const trimmed = typeof activePath === 'string' ? activePath.trim() : '';
  if (!trimmed || trimmed.startsWith('@external/')) return 'workspace';
  return 'file';
}

/**
 * Format an ISO commit timestamp into compact VS Code-style relative time (`10 hrs`, `2 days`, `10 小时前`, `2 天前`).
 */
export function formatRelativeTimelineTime(
  isoDate: string,
  nowMs: number = Date.now(),
  locale: string = 'en',
): string {
  const ts = Date.parse(isoDate);
  if (!Number.isFinite(ts)) return '';
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  const isZh = locale.toLowerCase().startsWith('zh');

  if (diffSec < 60) {
    return isZh ? '刚刚' : 'now';
  }
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) {
    return isZh ? `${mins} 分钟前` : `${mins}m`;
  }
  const hours = Math.floor(mins / 60);
  if (hours < 24) {
    if (isZh) return `${hours} 小时前`;
    return hours === 1 ? '1 hr' : `${hours} hrs`;
  }
  const days = Math.floor(hours / 24);
  if (days < 30) {
    if (isZh) return `${days} 天前`;
    return days === 1 ? '1 day' : `${days} days`;
  }
  const months = Math.floor(days / 30);
  if (months < 12) {
    if (isZh) return `${months} 个月前`;
    return months === 1 ? '1 mo' : `${months} mos`;
  }
  const years = Math.floor(days / 365);
  if (isZh) return `${years} 年前`;
  return years === 1 ? '1 yr' : `${years} yrs`;
}

function extractDiffSectionPath(sectionLines: readonly string[]): string {
  const header = sectionLines[0] ?? '';
  const gitMatch = /^diff --git a\/(.+?) b\/(.+)$/u.exec(header);
  if (gitMatch && gitMatch[2]) {
    return gitMatch[2].replace(/^"|"$/gu, '');
  }
  for (const line of sectionLines) {
    if (line.startsWith('+++ b/')) return line.slice(6).trim();
    if (line.startsWith('--- a/')) return line.slice(6).trim();
  }
  return 'unknown';
}

/**
 * Split a multi-file unified git diff into per-file sections with addition/deletion line counts.
 */
export function splitUnifiedDiffByFile(rawDiff: string): TimelineDiffFileSection[] {
  const text = typeof rawDiff === 'string' ? rawDiff.replace(/\r\n/gu, '\n') : '';
  if (!text.trim()) return [];

  const lines = text.split('\n');
  const rawSections: string[][] = [];
  let current: string[] = [];

  for (const line of lines) {
    if (line.startsWith('diff --git ')) {
      if (current.length > 0) {
        rawSections.push(current);
      }
      current = [line];
    } else if (current.length > 0 || line.startsWith('--- ')) {
      current.push(line);
    }
  }
  if (current.length > 0) {
    rawSections.push(current);
  }

  return rawSections.map((sectionLines) => {
    let additions = 0;
    let deletions = 0;
    for (const line of sectionLines) {
      if (line.startsWith('+++') || line.startsWith('---')) continue;
      if (line.startsWith('+')) additions += 1;
      else if (line.startsWith('-')) deletions += 1;
    }
    return {
      path: extractDiffSectionPath(sectionLines),
      diff: sectionLines.join('\n'),
      additions,
      deletions,
    };
  });
}
