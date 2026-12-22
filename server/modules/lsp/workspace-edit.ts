/**
 * @file 规范化 LSP WorkspaceEdit / CodeAction / PrepareRename 并提供受控跨文件磁盘原子应用。
 * @implementation 严格将 file:// URI 校验并转为工作区相对路径，拒绝越界路径；按逆序安全应用多区间 TextEdit，并通过 saveProjectFile 原子写盘以避免破坏已打开 Tab。
 * @updated 2026-12-21T06:45:00-08:00
 */
import { lstat, readFile } from 'node:fs/promises';
import { isAbsolute, posix, relative, resolve } from 'node:path';
import { AppError, isErrnoException } from '#shared/errors.js';
import { fileURLToPath } from 'node:url';
import type {
  LspApplyWorkspaceEditResponse,
  LspCodeAction,
  LspPrepareRenameResponse,
  LspRange,
  LspTextEdit,
  LspWorkspaceEdit,
  LspWorkspaceFileEdit,
} from '#shared/lsp/index.js';
import { isPathInside, pathsEqual } from '#server/infra/platform/path.js';
import { resolveProjectPath } from '#server/infra/attachments/files.js';
import { saveProjectFile } from './file-save.js';

interface ProtocolPosLike {
  readonly line?: number;
  readonly character?: number;
}

interface ProtocolRangeLike {
  readonly start?: ProtocolPosLike;
  readonly end?: ProtocolPosLike;
}

interface ProtocolTextEditLike {
  readonly range?: ProtocolRangeLike;
  readonly newText?: string;
}

interface ProtocolTextDocumentEditLike {
  readonly textDocument?: { readonly uri?: string };
  readonly edits?: readonly ProtocolTextEditLike[];
}

interface ProtocolWorkspaceEditLike {
  readonly changes?: Readonly<Record<string, readonly ProtocolTextEditLike[]>>;
  readonly documentChanges?: readonly unknown[];
}

interface ProtocolCommandLike {
  readonly title?: string;
  readonly command?: string;
  readonly arguments?: readonly unknown[];
}

interface ProtocolCodeActionLike {
  readonly title?: string;
  readonly kind?: string;
  readonly isPreferred?: boolean;
  readonly edit?: ProtocolWorkspaceEditLike;
  readonly command?: ProtocolCommandLike | string;
  readonly arguments?: readonly unknown[];
}

function normalizeProtocolRange(range?: ProtocolRangeLike): LspRange | null {
  if (!range?.start || !range?.end) return null;
  if (
    typeof range.start.line !== 'number' ||
    typeof range.start.character !== 'number' ||
    typeof range.end.line !== 'number' ||
    typeof range.end.character !== 'number'
  ) {
    return null;
  }
  const line = Math.max(1, range.start.line + 1);
  const column = Math.max(1, range.start.character + 1);
  const endLine = Math.max(line, range.end.line + 1);
  const endColumn =
    endLine === line
      ? Math.max(column, range.end.character + 1)
      : Math.max(1, range.end.character + 1);
  return { line, column, endLine, endColumn };
}

function normalizeProtocolTextEdits(rawEdits: readonly ProtocolTextEditLike[]): LspTextEdit[] {
  const out: LspTextEdit[] = [];
  for (const raw of rawEdits) {
    if (typeof raw?.newText !== 'string') continue;
    const range = normalizeProtocolRange(raw.range);
    if (!range) continue;
    out.push({ range, newText: raw.newText });
  }
  return out;
}

function uriToProjectRelativePath(uri: string, projectRoot: string): string | null {
  if (!uri.startsWith('file://')) return null;
  let absPath: string;
  try {
    absPath = resolve(fileURLToPath(uri));
  } catch {
    return null;
  }
  const resolvedRoot = resolve(projectRoot);
  if (!isPathInside(resolvedRoot, absPath) && !pathsEqual(resolvedRoot, absPath)) {
    return null;
  }
  const rel = relative(resolvedRoot, absPath).replace(/\\/gu, '/');
  if (!rel || rel.startsWith('..')) return null;
  return rel;
}

export function normalizeProtocolWorkspaceEditStrict(
  raw: unknown,
  projectRoot: string,
): { readonly edit: LspWorkspaceEdit | null; readonly rejectedOutsideRoot: boolean } {
  if (!raw || typeof raw !== 'object') return { edit: null, rejectedOutsideRoot: false };
  const record = raw as ProtocolWorkspaceEditLike;
  const byPath = new Map<string, LspTextEdit[]>();
  const createdPaths = new Set<string>();
  let rejectedOutsideRoot = false;

  const pushEdits = (uri: string, rawEdits: readonly ProtocolTextEditLike[]) => {
    const rel = uriToProjectRelativePath(uri, projectRoot);
    if (!rel) {
      rejectedOutsideRoot = true;
      return;
    }
    const normalized = normalizeProtocolTextEdits(rawEdits);
    if (normalized.length === 0) return;
    const existing = byPath.get(rel);
    if (existing) {
      existing.push(...normalized);
    } else {
      byPath.set(rel, normalized);
    }
  };

  if (record.changes && typeof record.changes === 'object') {
    for (const [uri, rawEdits] of Object.entries(record.changes)) {
      if (Array.isArray(rawEdits)) {
        pushEdits(uri, rawEdits);
      }
    }
  }

  if (Array.isArray(record.documentChanges)) {
    for (const entry of record.documentChanges) {
      if (!entry || typeof entry !== 'object') continue;
      const maybeCreate = entry as { readonly kind?: unknown; readonly uri?: unknown };
      if (maybeCreate.kind === 'create' && typeof maybeCreate.uri === 'string') {
        const rel = uriToProjectRelativePath(maybeCreate.uri, projectRoot);
        if (!rel) {
          rejectedOutsideRoot = true;
          continue;
        }
        createdPaths.add(rel);
        if (!byPath.has(rel)) {
          byPath.set(rel, []);
        }
        continue;
      }
      const docEdit = entry as ProtocolTextDocumentEditLike;
      if (typeof docEdit.textDocument?.uri === 'string' && Array.isArray(docEdit.edits)) {
        pushEdits(docEdit.textDocument.uri, docEdit.edits);
      }
    }
  }

  if (byPath.size === 0) return { edit: null, rejectedOutsideRoot };
  const changes: LspWorkspaceFileEdit[] = [];
  for (const [path, edits] of byPath.entries()) {
    changes.push({
      path,
      edits,
      ...(createdPaths.has(path) ? { createIfMissing: true } : {}),
    });
  }
  return { edit: { changes }, rejectedOutsideRoot };
}

export function normalizeProtocolWorkspaceEdit(
  raw: unknown,
  projectRoot: string,
): LspWorkspaceEdit | null {
  return normalizeProtocolWorkspaceEditStrict(raw, projectRoot).edit;
}

export function normalizeProtocolCodeActions(
  raw: unknown,
  projectRoot: string,
  serverId: string,
): LspCodeAction[] {
  if (!Array.isArray(raw)) return [];
  const actions: LspCodeAction[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const ca = item as ProtocolCodeActionLike;
    if (typeof ca.title !== 'string' || !ca.title.trim()) continue;
    const edit = ca.edit ? normalizeProtocolWorkspaceEdit(ca.edit, projectRoot) : null;
    let command: { title: string; command: string; arguments?: unknown[] } | null = null;
    if (typeof ca.command === 'string' && ca.command.trim()) {
      // Raw LSP Command item (not wrapped in CodeAction)
      command = {
        title: ca.title.trim(),
        command: ca.command.trim(),
        ...(Array.isArray(ca.arguments) ? { arguments: [...ca.arguments] } : {}),
      };
    } else if (
      ca.command &&
      typeof ca.command === 'object' &&
      typeof ca.command.command === 'string' &&
      ca.command.command.trim()
    ) {
      command = {
        title:
          typeof ca.command.title === 'string' && ca.command.title.trim()
            ? ca.command.title.trim()
            : ca.title.trim(),
        command: ca.command.command.trim(),
        ...(Array.isArray(ca.command.arguments) ? { arguments: [...ca.command.arguments] } : {}),
      };
    }
    if (!edit && !command) continue;
    actions.push({
      title: ca.title.trim(),
      ...(typeof ca.kind === 'string' && ca.kind ? { kind: ca.kind } : {}),
      ...(typeof ca.isPreferred === 'boolean' ? { isPreferred: ca.isPreferred } : {}),
      ...(edit ? { edit } : {}),
      ...(command ? { command } : {}),
      serverId,
    });
  }
  return actions;
}

export function normalizeProtocolPrepareRename(raw: unknown): LspPrepareRenameResponse | null {
  if (!raw || typeof raw !== 'object') return null;
  const record = raw as {
    readonly range?: ProtocolRangeLike;
    readonly placeholder?: string;
    readonly start?: ProtocolPosLike;
    readonly end?: ProtocolPosLike;
  };
  if (record.range) {
    const range = normalizeProtocolRange(record.range);
    if (!range) return null;
    return {
      range,
      ...(typeof record.placeholder === 'string' ? { placeholder: record.placeholder } : {}),
    };
  }
  const directRange = normalizeProtocolRange(record);
  if (!directRange) return null;
  return { range: directRange };
}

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
