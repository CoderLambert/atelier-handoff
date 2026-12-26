/**
 * @file 受控跨文件 WorkspaceEdit 文本应用与原子写盘执行模块。
 * @implementation 按逆序安全应用多区间 LspTextEdit，预先校验所有目标路径边界后再经 saveProjectFile 原子落盘，跳过已打开 Tab。
 * @updated 2026-12-26T08:08:00-06:00
 */
import { lstat, readFile } from 'node:fs/promises';
import { isAbsolute, posix } from 'node:path';
import { AppError, isErrnoException } from '#shared/errors.js';
import type {
  LspApplyWorkspaceEditResponse,
  LspTextEdit,
  LspWorkspaceFileEdit,
} from '#shared/lsp/index.js';
import { resolveProjectPath } from '#server/infra/attachments/files.js';
import { saveProjectFile } from './file-save.js';

function lineOffsetsOf(content: string): number[] {
  const offsets: number[] = [0];
  for (let i = 0; i < content.length; i += 1) {
    if (content[i] === '\n') {
      offsets.push(i + 1);
    }
  }
  return offsets;
}

function positionToOffset(
  content: string,
  offsets: readonly number[],
  line: number,
  column: number,
): number {
  const lineIdx = Math.max(0, Math.min(offsets.length - 1, line - 1));
  const lineStart = offsets[lineIdx] ?? 0;
  const nextLineStart = offsets[lineIdx + 1];
  const lineEnd =
    nextLineStart !== undefined
      ? content[nextLineStart - 2] === '\r'
        ? nextLineStart - 2
        : nextLineStart - 1
      : content.length;
  return Math.max(lineStart, Math.min(lineEnd, lineStart + Math.max(0, column - 1)));
}

/**
 * Applies a set of non-overlapping 1-based LspTextEdits to a string cleanly in reverse order.
 */
export function applyTextEditsToContent(content: string, edits: readonly LspTextEdit[]): string {
  if (edits.length === 0) return content;
  const offsets = lineOffsetsOf(content);
  const resolved = edits
    .map((edit) => ({
      start: positionToOffset(content, offsets, edit.range.line, edit.range.column),
      end: positionToOffset(content, offsets, edit.range.endLine, edit.range.endColumn),
      newText: edit.newText,
    }))
    .sort((a, b) => b.start - a.start || b.end - a.end);

  let next = content;
  let lastStart = Number.POSITIVE_INFINITY;
  const seenZeroLen = new Set<string>();
  for (const edit of resolved) {
    if (edit.end > lastStart) {
      // Skip overlapping edit rather than corrupting file content.
      continue;
    }
    if (edit.start === edit.end) {
      const key = `${edit.start}:${edit.newText}`;
      if (seenZeroLen.has(key)) continue;
      seenZeroLen.add(key);
    }
    next = next.slice(0, edit.start) + edit.newText + next.slice(edit.end);
    lastStart = edit.start;
  }
  return next;
}

function assertSafeRelativeWorkspacePath(rawPath: string): string {
  const slashed = rawPath.trim().replace(/\\/gu, '/');
  if (
    !slashed ||
    slashed.startsWith('/') ||
    slashed.endsWith('/') ||
    /^[A-Za-z]:/u.test(slashed) ||
    isAbsolute(slashed)
  ) {
    throw new AppError('INVALID_INPUT', `不允许对非法或绝对路径执行工作区编辑：${rawPath}`, 400);
  }
  const normalized = posix.normalize(slashed);
  if (!normalized || normalized === '.' || normalized === '..' || normalized.startsWith('../')) {
    throw new AppError('INVALID_INPUT', `不允许对越界路径执行工作区编辑：${rawPath}`, 400);
  }
  return normalized;
}

export async function applyWorkspaceEditToDisk(options: {
  readonly projectRoot: string;
  readonly changes: readonly LspWorkspaceFileEdit[];
  readonly excludePaths?: readonly string[];
  readonly notifySaved?: (relativePath: string, content: string) => Promise<void>;
}): Promise<LspApplyWorkspaceEditResponse> {
  const excluded = new Set(
    (options.excludePaths ?? []).map((p) =>
      posix.normalize(p.trim().replace(/\\/gu, '/').replace(/^\/+/u, '')),
    ),
  );
  const appliedPaths: string[] = [];
  const skippedPaths: string[] = [];

  // Deduplicate and merge edits per normalized path so Phase 2 writes each file at most once.
  const mergedChanges = new Map<string, LspTextEdit[]>();
  const createIfMissingPaths = new Set<string>();
  for (const change of options.changes) {
    const normalizedPath = assertSafeRelativeWorkspacePath(change.path);
    const allowCreate = change.createIfMissing === true;
    if (excluded.has(normalizedPath) || (!allowCreate && change.edits.length === 0)) {
      skippedPaths.push(normalizedPath);
      continue;
    }
    if (allowCreate) {
      createIfMissingPaths.add(normalizedPath);
    }
    const existing = mergedChanges.get(normalizedPath);
    if (existing) {
      existing.push(...change.edits);
    } else {
      mergedChanges.set(normalizedPath, [...change.edits]);
    }
  }

  // Phase 1: Pre-flight validate and read all target files before writing anything to disk.
  const prepared: Array<{
    readonly normalizedPath: string;
    readonly updated: string;
    readonly expectedMtimeMs?: number;
  }> = [];

  for (const [normalizedPath, edits] of mergedChanges) {
    const allowCreate = createIfMissingPaths.has(normalizedPath);
    const absPath = await resolveProjectPath(
      options.projectRoot,
      normalizedPath,
      allowCreate ? { create: true } : undefined,
    );
    let existingInfo: Awaited<ReturnType<typeof lstat>> | null = null;
    try {
      existingInfo = await lstat(absPath);
    } catch (error) {
      if (!allowCreate || !isErrnoException(error) || error.code !== 'ENOENT') {
        throw error;
      }
    }

    if (existingInfo === null) {
      const updated = applyTextEditsToContent('', edits);
      prepared.push({
        normalizedPath,
        updated,
      });
      continue;
    }

    const original = await readFile(absPath, 'utf8');
    const updated = applyTextEditsToContent(original, edits);
    if (updated === original) {
      skippedPaths.push(normalizedPath);
      continue;
    }
    prepared.push({
      normalizedPath,
      updated,
      expectedMtimeMs: existingInfo.mtimeMs,
    });
  }

  // Phase 2: Atomic write with expectedMtimeMs optimistic lock to prevent TOCTOU clobbering.
  for (const item of prepared) {
    const saved = await saveProjectFile({
      projectRoot: options.projectRoot,
      relativePath: item.normalizedPath,
      content: item.updated,
      ...(item.expectedMtimeMs !== undefined ? { expectedMtimeMs: item.expectedMtimeMs } : {}),
    });
    appliedPaths.push(saved.path);
    await options.notifySaved?.(saved.path, item.updated).catch(() => undefined);
  }

  return { appliedPaths, skippedPaths };
}
