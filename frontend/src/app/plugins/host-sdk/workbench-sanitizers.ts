/**
 * @file 工作台插件桥接层的输入安全消毒工具。
 * @implementation 校验并规范化终端单行命令、工作区相对路径、正整数行列号、Git OID 与 HTTP(S) URL，阻断控制字符、路径穿越与危险协议。
 * @updated 2026-12-26T06:55:00-08:00
 */
import type { GitPanelTab } from '@shared/actions';

const MAX_TERMINAL_COMMAND_LENGTH = 4096;
const MAX_FILE_PATH_LENGTH = 500;
const MAX_BROWSER_URL_LENGTH = 2048;
const MAX_LINE_OR_COLUMN = 1_000_000;

export const VALID_GIT_TABS: ReadonlySet<GitPanelTab> = new Set(['files', 'history', 'worktrees']);

export function sanitizeWorkbenchTerminalCommand(raw: string): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_TERMINAL_COMMAND_LENGTH) return null;
  if (/[\x00-\x1f\x7f]/u.test(trimmed)) return null;
  return trimmed;
}

export function sanitizeWorkbenchFilePath(raw: string): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_FILE_PATH_LENGTH) return null;
  if (/[\x00-\x1f\x7f]/u.test(trimmed)) return null;
  if (trimmed.startsWith('/') || trimmed.startsWith('\\') || /^[a-zA-Z]:/u.test(trimmed)) {
    return null;
  }
  const rawSegments = trimmed.split(/[\\/]+/u);
  const normalized: string[] = [];
  for (const segment of rawSegments) {
    if (!segment || segment === '.') continue;
    if (segment === '..') return null;
    if (/%2e|%2f|%5c/iu.test(segment)) return null;
    if (segment.replace(/[. ]+$/u, '').toLowerCase() === '.git') return null;
    normalized.push(segment);
  }
  if (normalized.length === 0) return null;
  return normalized.join('/');
}

export function sanitizeOptionalPositiveInt(
  value: unknown,
): { ok: true; value?: number } | { ok: false } {
  if (value === undefined) return { ok: true };
  if (
    typeof value !== 'number' ||
    !Number.isInteger(value) ||
    value < 1 ||
    value > MAX_LINE_OR_COLUMN
  ) {
    return { ok: false };
  }
  return { ok: true, value };
}

export function sanitizeWorkbenchGitRef(raw: string): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!/^(?:[a-fA-F0-9]{40}|[a-fA-F0-9]{64})$/u.test(trimmed)) return null;
  return trimmed.toLowerCase();
}

export function sanitizeWorkbenchBrowserUrl(raw: string): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_BROWSER_URL_LENGTH) return null;
  if (/[\x00-\x1f\x7f]/u.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}
