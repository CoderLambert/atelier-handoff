import type { HistoryNavigationDirection } from '../keyboard-navigation';

export interface PendingHistoryNav {
  readonly direction: HistoryNavigationDirection;
  readonly path: string;
  readonly previousPath: string;
  readonly remainingSteps: number;
}

/**
 * @file CodeViewerSurface 内部共享类型与只读/404 路径判定纯函数。
 * @implementation 供 useActiveTabLoader、useTabSaveLifecycle、useEditorNavigation 与 SplitEditorLayout 共享。
 * @updated 2026-12-26T19:22:00-08:00
 */
export interface ConflictState {
  readonly path: string;
  readonly message: string;
  readonly currentMtimeMs?: number;
}

export function isDependencyReadOnlyPath(filePath: string): boolean {
  if (filePath.startsWith('@external/')) return true;
  return /(?:^|\/)(?:node_modules|dist|\.cache)(?:\/|$)/u.test(filePath.replace(/\\/gu, '/'));
}

export function isNotFoundFileError(message: string, reason?: string): boolean {
  if (reason === 'not_found') return true;
  return /\b(?:enoent|404)\b|not\s+found|no\s+such\s+file/iu.test(message);
}
