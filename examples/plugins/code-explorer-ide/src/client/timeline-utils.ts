/**
 * @file Code Explorer IDE 时间线（Timeline）工具集：相对时间格式化、作用域解析、多文件 Unified Diff 拆分与 SSR 安全 localStorage 持久化。
 * @implementation 零外部依赖，兼容中英文双语相对时间、虚拟路径回退工作区作用域、Git 引号与 UTF-8 八进制路径解码、二进制标记识别、仅统计 @@ hunk 内部增删行的按文件 Diff 切片，以及带 typeof window 与 try/catch 保护的面板高度与作用域持久化。
 * @updated 2026-12-28T12:57:00-08:00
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
  readonly binary?: boolean;
}

export interface TimelineDiffFileSection {
  readonly path: string;
  readonly diff: string;
  readonly additions: number;
  readonly deletions: number;
  readonly binary: boolean;
}

const utf8Decoder = new TextDecoder('utf-8');

/**
 * Decode a Git C-quoted path (e.g. `"docs/\344\270\255\346\226\207 file.md"`) into UTF-8 text.
 */
export function unescapeGitQuotedPath(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length < 2 || !trimmed.startsWith('"') || !trimmed.endsWith('"')) {
    return trimmed;
  }
  const inner = trimmed.slice(1, -1);
  let out = '';
  const pendingBytes: number[] = [];

  const flushBytes = () => {
    if (pendingBytes.length === 0) return;
    out += utf8Decoder.decode(new Uint8Array(pendingBytes));
    pendingBytes.length = 0;
  };

  for (let i = 0; i < inner.length; i += 1) {
    const ch = inner[i];
    if (ch !== '\\' || i + 1 >= inner.length) {
      flushBytes();
      out += ch;
      continue;
    }
    const next = inner[i + 1];
    if (next && next >= '0' && next <= '7') {
      const oct = inner.slice(i + 1, i + 4);
      if (/^[0-7]{3}$/u.test(oct)) {
        pendingBytes.push(Number.parseInt(oct, 8));
        i += 3;
        continue;
      }
    }
    flushBytes();
    switch (next) {
      case '\\':
        out += '\\';
        break;
      case '"':
        out += '"';
        break;
      case 't':
        out += '\t';
        break;
      case 'n':
        out += '\n';
        break;
      case 'r':
        out += '\r';
        break;
      case 'b':
        out += '\b';
        break;
      case 'f':
        out += '\f';
        break;
      case 'v':
        out += '\v';
        break;
      case 'a':
        out += '\x07';
        break;
      default:
        out += next ?? '';
        break;
    }
    i += 1;
  }
  flushBytes();
  return out;
}

function stripDiffPrefix(rawPath: string, prefix: 'a/' | 'b/'): string {
  const decoded = unescapeGitQuotedPath(rawPath);
  return decoded.startsWith(prefix) ? decoded.slice(prefix.length) : decoded;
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
  let deletedFallback: string | null = null;

  for (const line of sectionLines) {
    if (line.startsWith('rename to ')) {
      return unescapeGitQuotedPath(line.slice('rename to '.length));
    }
    if (line.startsWith('+++ ')) {
      const target = line.slice(4).split('\t')[0]?.trim() ?? '';
      if (target && target !== '/dev/null') {
        return stripDiffPrefix(target, 'b/');
      }
    }
    if (line.startsWith('--- ')) {
      const source = line.slice(4).split('\t')[0]?.trim() ?? '';
      if (source && source !== '/dev/null') {
        deletedFallback = stripDiffPrefix(source, 'a/');
      }
    }
    if (line.startsWith('Binary files ')) {
      const binMatch = /^Binary files .+ and ("(?:\\.|[^"\\])*"|\S.+) differ$/u.exec(line);
      if (binMatch?.[1] && binMatch[1] !== '/dev/null') {
        return stripDiffPrefix(binMatch[1], 'b/');
      }
    }
  }

  if (deletedFallback) return deletedFallback;

  const header = sectionLines[0] ?? '';
  const quotedHeaderMatch = /^diff --git (?:"(?:\\.|[^"\\])*"|\S+) ("(?:\\.|[^"\\])*")$/u.exec(
    header,
  );
  if (quotedHeaderMatch?.[1]) {
    return stripDiffPrefix(quotedHeaderMatch[1], 'b/');
  }
  const gitMatch = /^diff --git a\/(.+?) b\/(.+)$/u.exec(header);
  if (gitMatch?.[2]) {
    return stripDiffPrefix(gitMatch[2], 'b/');
  }
  return 'unknown';
}

/**
 * Split a multi-file unified git diff into per-file sections with hunk-only addition/deletion counts and binary detection.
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
    let inHunk = false;
    let binary = false;

    for (const line of sectionLines) {
      if (/^(?:Binary files |GIT binary patch)/u.test(line)) {
        binary = true;
      }
      if (line.startsWith('@@')) {
        inHunk = true;
        continue;
      }
      if (!inHunk) continue;
      if (line.startsWith('+')) {
        additions += 1;
      } else if (line.startsWith('-')) {
        deletions += 1;
      } else if (!line.startsWith(' ') && !line.startsWith('\\') && line !== '') {
        inHunk = false;
      }
    }

    return {
      path: extractDiffSectionPath(sectionLines),
      diff: sectionLines.join('\n'),
      additions,
      deletions,
      binary,
    };
  });
}

const TIMELINE_HEIGHT_STORAGE_KEY = 'ce.timeline.height';
export const TIMELINE_SCOPE_STORAGE_KEY = 'ce.timeline.scope';
export const DEFAULT_TIMELINE_HEIGHT = 220;
export const MIN_TIMELINE_HEIGHT = 80;
export const FALLBACK_MAX_TIMELINE_HEIGHT = 480;

export function clampTimelineHeight(value: number, maxHeight: number): number {
  const safeMax = Math.max(MIN_TIMELINE_HEIGHT, Math.round(maxHeight));
  return Math.max(MIN_TIMELINE_HEIGHT, Math.min(safeMax, Math.round(value)));
}

export function readStoredTimelineHeight(): number {
  if (typeof window === 'undefined') return DEFAULT_TIMELINE_HEIGHT;
  try {
    const raw = window.localStorage.getItem(TIMELINE_HEIGHT_STORAGE_KEY);
    if (!raw) return DEFAULT_TIMELINE_HEIGHT;
    const parsed = Number.parseInt(raw, 10);
    if (!Number.isFinite(parsed)) return DEFAULT_TIMELINE_HEIGHT;
    return clampTimelineHeight(parsed, FALLBACK_MAX_TIMELINE_HEIGHT);
  } catch {
    return DEFAULT_TIMELINE_HEIGHT;
  }
}

export function writeStoredTimelineHeight(height: number): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(TIMELINE_HEIGHT_STORAGE_KEY, String(Math.round(height)));
  } catch {
    // Ignore storage quota or sandbox restrictions.
  }
}

export function readStoredTimelineScope(): TimelineScope {
  if (typeof window === 'undefined') return 'file';
  try {
    return window.localStorage.getItem(TIMELINE_SCOPE_STORAGE_KEY) === 'workspace'
      ? 'workspace'
      : 'file';
  } catch {
    return 'file';
  }
}
