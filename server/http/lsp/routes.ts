/**
 * @file 提供宿主 LSP 诊断/语义导航/补全/签名提示/相对路径目录列举与受控工作区文件保存的 HTTP REST 路由。
 * @implementation 统一校验项目归属与请求 Schema，支持断连 AbortSignal 取消在途 LSP 请求，并在受控保存成功后自动向 LSP 广播 didSave 通知。
 * @updated 2026-12-21T06:11:00-08:00
 */
import { readdir } from 'node:fs/promises';
import { dirname, posix } from 'node:path';
import { z } from 'zod';
import { AppError } from '#shared/errors.js';
import {
  lspApplyWorkspaceEditRequestSchema,
  lspCloseDocumentRequestSchema,
  lspCodeActionRequestSchema,
  lspCompletionRequestSchema,
  lspCompletionResolveRequestSchema,
  lspDocumentSymbolsRequestSchema,
  lspFormatRequestSchema,
  lspPathEntriesRequestSchema,
  lspPositionRequestSchema,
  lspReferencesRequestSchema,
  lspRenameRequestSchema,
  lspSeveritySchema,
  lspSignatureHelpRequestSchema,
  lspSyncDocumentRequestSchema,
  saveProjectFileRequestSchema,
  type LspPathEntry,
} from '#shared/lsp/index.js';
import { resolveProjectPath } from '#server/infra/attachments/files.js';
import type { EditorExtensionService } from '#server/modules/editor-extensions/index.js';
import {
  applyWorkspaceEditToDisk,
  formatProjectDocument,
  MAX_EDITABLE_FILE_BYTES,
  saveProjectFile,
  type LspManager,
} from '#server/modules/lsp/index.js';
import { body } from '../body.js';
import { withClientDisconnect } from '../disconnect.js';
import { json } from '../response.js';
import type { RouteHandler } from '../types.js';

const MAX_CONTENT_BODY_BYTES = MAX_EDITABLE_FILE_BYTES + 256 * 1024;
const MAX_PATH_ENTRIES = 100;
const IGNORED_PATH_ENTRY_NAMES = new Set(['.git', 'node_modules', '.DS_Store']);

const diagnosticsSeverityQuerySchema = z.union([z.literal('all'), lspSeveritySchema]);

export interface LspRoutesDependencies {
  readonly lsp: LspManager;
  readonly resolveProjectRoot: (projectId: string) => string | null;
  readonly isShuttingDown: () => boolean;
  readonly editorExtensions?: Pick<EditorExtensionService, 'isExtensionEnabled' | 'dataDir'>;
}

async function listRelativePathEntries(
  projectRoot: string,
  fromPath: string,
  dirPrefix: string,
): Promise<readonly LspPathEntry[]> {
  const fromDir = dirname(fromPath.replace(/\\/gu, '/'));
  const normalizedPrefix = dirPrefix.replace(/\\/gu, '/');
  const targetRelative = posix.normalize(
    posix.join(fromDir === '.' ? '' : fromDir, normalizedPrefix || '.'),
  );
  if (targetRelative.startsWith('..')) return [];
  let absDir: string;
  try {
    absDir = await resolveProjectPath(projectRoot, targetRelative === '.' ? '' : targetRelative);
  } catch {
    return [];
  }
  try {
    const dirents = await readdir(absDir, { withFileTypes: true });
    const entries: LspPathEntry[] = [];
    for (const dirent of dirents) {
      if (IGNORED_PATH_ENTRY_NAMES.has(dirent.name)) continue;
      if (dirent.isDirectory()) {
        entries.push({ name: dirent.name, kind: 'directory' });
      } else if (dirent.isFile() || dirent.isSymbolicLink()) {
        entries.push({ name: dirent.name, kind: 'file' });
      }
      if (entries.length >= MAX_PATH_ENTRIES) break;
    }
    return entries.sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === 'directory' ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
  } catch {
    return [];
  }
}

export function createLspRoutes(deps: LspRoutesDependencies): RouteHandler {
  const { lsp, resolveProjectRoot, isShuttingDown, editorExtensions } = deps;

  return async ({ req, res, url, parts, method }) => {
    if (parts[0] !== 'api' || parts[1] !== 'projects') return false;
    const projectId = parts[2];
    if (!projectId) return false;

    if (parts.length === 5 && parts[3] === 'files' && parts[4] === 'content' && method === 'PUT') {
      if (isShuttingDown()) {
        throw new AppError('SHUTTING_DOWN', '服务正在关闭，暂不允许保存文件。', 503);
      }
      const projectRoot = resolveProjectRoot(projectId);
      if (!projectRoot) {
        throw new AppError('NOT_FOUND', `项目「${projectId}」不存在或已移除。`, 404);
      }
      const input = saveProjectFileRequestSchema.parse(await body(req, MAX_CONTENT_BODY_BYTES));
      const saved = await saveProjectFile({
        projectRoot,
        relativePath: input.path,
        content: input.content,
        expectedMtimeMs: input.expectedMtimeMs,
      });
      await lsp.notifySaved(projectId, saved.path, input.content).catch(() => undefined);
      return json(res, saved);
    }

    if (parts[3] !== 'lsp' || parts.length !== 5) return false;
    const action = parts[4];

    if (action === 'status' && method === 'GET') {
      return json(res, lsp.getStatus(projectId));
    }

    if (action === 'diagnostics' && method === 'GET') {
      const pathParam = url.searchParams.get('path') ?? undefined;
      const severityRaw = url.searchParams.get('severity') ?? 'all';
      const severity = diagnosticsSeverityQuerySchema.parse(severityRaw);
      const limitRaw = url.searchParams.get('limit');
      const waitMsRaw = url.searchParams.get('waitMs');
      const limit =
        limitRaw !== null && limitRaw !== ''
          ? z.coerce.number().int().min(1).max(200).parse(limitRaw)
          : undefined;
      const waitMs =
        waitMsRaw !== null && waitMsRaw !== ''
          ? z.coerce.number().int().min(0).max(15_000).parse(waitMsRaw)
          : undefined;
      return withClientDisconnect(res, async (signal) => {
        const result = await lsp.getDiagnostics(projectId, {
          ...(pathParam ? { path: pathParam } : {}),
          severity,
          ...(limit !== undefined ? { limit } : {}),
          ...(waitMs !== undefined ? { waitMs } : {}),
          signal,
        });
        return json(res, result);
      });
    }

    if (action === 'definition' && method === 'POST') {
      const input = lspPositionRequestSchema.parse(await body(req));
      return withClientDisconnect(res, async (signal) => {
        const locations = await lsp.getDefinition(
          projectId,
          input.path,
          input.line,
          input.column,
          signal,
        );
        return json(res, { locations });
      });
    }

    if (action === 'references' && method === 'POST') {
      const input = lspReferencesRequestSchema.parse(await body(req));
      return withClientDisconnect(res, async (signal) => {
        const locations = await lsp.getReferences(
          projectId,
          input.path,
          input.line,
          input.column,
          input.includeDeclaration ?? true,
          signal,
        );
        return json(res, { locations });
      });
    }

    if (action === 'hover' && method === 'POST') {
      const input = lspPositionRequestSchema.parse(await body(req));
      return withClientDisconnect(res, async (signal) => {
        const hover = await lsp.getHover(projectId, input.path, input.line, input.column, signal);
        return json(res, { hover });
      });
    }

    if (action === 'symbols' && method === 'POST') {
      const input = lspDocumentSymbolsRequestSchema.parse(await body(req));
      return withClientDisconnect(res, async (signal) => {
        const symbols = await lsp.getDocumentSymbols(projectId, input.path, signal);
        return json(res, { symbols });
      });
    }

    if (action === 'completion' && method === 'POST') {
      const input = lspCompletionRequestSchema.parse(await body(req));
      return withClientDisconnect(res, async (signal) => {
        const result = await lsp.getCompletion(projectId, input.path, input.line, input.column, {
          triggerKind: input.triggerKind,
          triggerCharacter: input.triggerCharacter,
          serverId: input.serverId,
          signal,
        });
        return json(res, result);
      });
    }

    if (action === 'completion-resolve' && method === 'POST') {
      const input = lspCompletionResolveRequestSchema.parse(await body(req));
      return withClientDisconnect(res, async (signal) => {
        const item = await lsp.resolveCompletionItem(projectId, input.path, input.item, signal);
        return json(res, { item });
      });
    }

    if (action === 'signature-help' && method === 'POST') {
      const input = lspSignatureHelpRequestSchema.parse(await body(req));
      return withClientDisconnect(res, async (signal) => {
        const signatureHelp = await lsp.getSignatureHelp(
          projectId,
          input.path,
          input.line,
          input.column,
          {
            triggerCharacter: input.triggerCharacter,
            isRetrigger: input.isRetrigger,
            signal,
          },
        );
        return json(res, { signatureHelp });
      });
    }

    if (action === 'path-entries' && method === 'POST') {
      const projectRoot = resolveProjectRoot(projectId);
      if (!projectRoot) {
        throw new AppError('NOT_FOUND', `项目「${projectId}」不存在或已移除。`, 404);
      }
      const input = lspPathEntriesRequestSchema.parse(await body(req));
      const entries = await listRelativePathEntries(projectRoot, input.fromPath, input.dirPrefix);
      return json(res, { entries });
    }

    if (action === 'sync' && method === 'POST') {
      if (isShuttingDown()) {
        throw new AppError('SHUTTING_DOWN', '服务正在关闭。', 503);
      }
      const input = lspSyncDocumentRequestSchema.parse(await body(req, MAX_CONTENT_BODY_BYTES));
      await lsp.syncDocument(projectId, input.path, input.content, input.version);
      return json(res, { ok: true });
    }

    if (action === 'code-actions' && method === 'POST') {
      const input = lspCodeActionRequestSchema.parse(await body(req));
      return withClientDisconnect(res, async (signal) => {
        const actions = await lsp.getCodeActions(projectId, input.path, input.range, {
          only: input.only,
          signal,
        });
        return json(res, { actions });
      });
    }

    if (action === 'prepare-rename' && method === 'POST') {
      const input = lspPositionRequestSchema.parse(await body(req));
      return withClientDisconnect(res, async (signal) => {
        const prepared = await lsp.prepareRename(
          projectId,
          input.path,
          input.line,
          input.column,
          signal,
        );
        return json(res, { prepared });
      });
    }

    if (action === 'rename' && method === 'POST') {
      const input = lspRenameRequestSchema.parse(await body(req));
      return withClientDisconnect(res, async (signal) => {
        const edit = await lsp.renameSymbol(
          projectId,
          input.path,
          input.line,
          input.column,
          input.newName,
          signal,
        );
        return json(res, { edit });
      });
    }

    if (action === 'apply-workspace-edit' && method === 'POST') {
      if (isShuttingDown()) {
        throw new AppError('SHUTTING_DOWN', '服务正在关闭。', 503);
      }
      const projectRoot = resolveProjectRoot(projectId);
      if (!projectRoot) {
        throw new AppError('NOT_FOUND', `项目「${projectId}」不存在或已移除。`, 404);
      }
      const input = lspApplyWorkspaceEditRequestSchema.parse(
        await body(req, MAX_CONTENT_BODY_BYTES),
      );
      const result = await applyWorkspaceEditToDisk({
        projectRoot,
        changes: input.changes,
        excludePaths: input.excludePaths,
        notifySaved: (relPath, content) => lsp.notifySaved(projectId, relPath, content),
      });
      return json(res, result);
    }

    if (action === 'format' && method === 'POST') {
      if (isShuttingDown()) {
        throw new AppError('SHUTTING_DOWN', '服务正在关闭。', 503);
      }
      const projectRoot = resolveProjectRoot(projectId);
      if (!projectRoot) {
        throw new AppError('NOT_FOUND', `项目「${projectId}」不存在或已移除。`, 404);
      }
      const input = lspFormatRequestSchema.parse(await body(req, MAX_CONTENT_BODY_BYTES));
      return withClientDisconnect(res, async (signal) => {
        const result = await formatProjectDocument({
          projectId,
          projectRoot,
          dataDir: editorExtensions?.dataDir ?? projectRoot,
          relativePath: input.path,
          ...(input.content !== undefined ? { content: input.content } : {}),
          ...(input.tabSize !== undefined ? { tabSize: input.tabSize } : {}),
          ...(input.insertSpaces !== undefined ? { insertSpaces: input.insertSpaces } : {}),
          ...(editorExtensions
            ? {
                isExtensionEnabled: (pid, extId) =>
                  editorExtensions.isExtensionEnabled(pid, extId),
              }
            : {}),
          signal,
        });
        return json(res, result);
      });
    }

    if (action === 'close' && method === 'POST') {
      const input = lspCloseDocumentRequestSchema.parse(await body(req));
      await lsp.closeDocument(projectId, input.path);
      return json(res, { ok: true });
    }

    return false;
  };
}
