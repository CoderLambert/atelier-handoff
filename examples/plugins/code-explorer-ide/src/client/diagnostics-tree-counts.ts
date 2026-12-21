/**
 * @file 提供 Code Explorer IDE 诊断按单文件增量合并与文件树祖先目录聚合纯函数。
 * @implementation 支持单文件替换语义的 SSE 诊断增量合并，以及按文件与所有祖先目录汇总错误与警告计数，供文件树角标与状态栏共享。
 * @updated 2026-12-20T16:38:00-08:00
 */
import type { LspDiagnostic } from '@atelier/plugin-sdk';

export interface DiagnosticCount {
  readonly errors: number;
  readonly warnings: number;
}

export interface TreeDiagnosticsSummary {
  readonly byFile: ReadonlyMap<string, DiagnosticCount>;
  readonly byDir: ReadonlyMap<string, DiagnosticCount>;
  readonly totalErrors: number;
  readonly totalWarnings: number;
}

export function mergeFileDiagnostics(
  prev: readonly LspDiagnostic[],
  eventPath: string,
  nextForPath: readonly LspDiagnostic[],
): readonly LspDiagnostic[] {
  const others = prev.filter((item) => item.path !== eventPath);
  if (nextForPath.length === 0) return others;
  return [...others, ...nextForPath];
}

export function aggregateDiagnosticsByTreePath(
  diagnostics: readonly LspDiagnostic[],
): TreeDiagnosticsSummary {
  const fileTotals = new Map<string, { errors: number; warnings: number }>();
  const dirTotals = new Map<string, { errors: number; warnings: number }>();
  let totalErrors = 0;
  let totalWarnings = 0;

  for (const item of diagnostics) {
    const isError = item.severity === 'error';
    const isWarning = item.severity === 'warning';
    if (!isError && !isWarning) continue;

    if (isError) totalErrors += 1;
    if (isWarning) totalWarnings += 1;

    const filePath = item.path.replace(/^\/+/u, '');
    if (!filePath) continue;

    const existingFile = fileTotals.get(filePath) ?? { errors: 0, warnings: 0 };
    if (isError) existingFile.errors += 1;
    if (isWarning) existingFile.warnings += 1;
    fileTotals.set(filePath, existingFile);

    const parts = filePath.split('/');
    for (let i = 1; i < parts.length; i += 1) {
      const dirPath = parts.slice(0, i).join('/');
      const existingDir = dirTotals.get(dirPath) ?? { errors: 0, warnings: 0 };
      if (isError) existingDir.errors += 1;
      if (isWarning) existingDir.warnings += 1;
      dirTotals.set(dirPath, existingDir);
    }
  }

  return {
    byFile: fileTotals,
    byDir: dirTotals,
    totalErrors,
    totalWarnings,
  };
}
