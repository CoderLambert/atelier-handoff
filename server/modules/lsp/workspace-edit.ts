/**
 * @file 规范化 LSP WorkspaceEdit / CodeAction / PrepareRename 并转发跨文件磁盘原子应用接口。
 * @implementation 严格将 file:// URI 校验并转为工作区相对路径，拒绝越界路径；落盘逻辑委托给 workspace-edit-apply.ts。
 * @updated 2026-12-26T08:08:00-06:00
 */
import { relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type {
  LspCodeAction,
  LspPrepareRenameResponse,
  LspRange,
  LspTextEdit,
  LspWorkspaceEdit,
  LspWorkspaceFileEdit,
} from '#shared/lsp/index.js';
import { isPathInside, pathsEqual } from '#server/infra/platform/path.js';
import { applyTextEditsToContent, applyWorkspaceEditToDisk } from './workspace-edit-apply.js';

export { applyTextEditsToContent, applyWorkspaceEditToDisk };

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
