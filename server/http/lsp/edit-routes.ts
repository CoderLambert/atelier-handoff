/**
 * @file 处理 LSP 文档编辑、重命名、工作区批量修改与格式化路由（含标准 LSP textDocument/formatting 回退）。
 * @implementation 优先执行外部 CLI 格式化器，未命中时回退至标准 LSP formatting，保持 routes.ts 精简在架构行数红线内。
 * @updated 2026-12-22T21:32:00-08:00
 */
import type http from 'node:http';
import {
  lspApplyWorkspaceEditRequestSchema,
  lspFormatRequestSchema,
  lspPositionRequestSchema,
  lspRenameRequestSchema,
} from '#shared/lsp/index.js';
import type { EditorExtensionService } from '#server/modules/editor-extensions/index.js';
import {
  applyWorkspaceEditToDisk,
  formatProjectDocument,
  type LspManager,
} from '#server/modules/lsp/index.js';
import { body } from '../body.js';
import { withClientDisconnect } from '../disconnect.js';
import { json } from '../response.js';

const MAX_CONTENT_BODY_BYTES = 6 * 1024 * 1024;

export interface LspEditRouteContext {
  readonly req: http.IncomingMessage;
  readonly res: http.ServerResponse;
  readonly action: string;
  readonly method: string;
  readonly projectId: string;
  readonly lsp: LspManager;
  readonly editorExtensions?: Pick<EditorExtensionService, 'dataDir' | 'isExtensionEnabled'>;
  readonly requireProjectRoot: (projectId: string) => string;
}

export async function handleLspEditRoutes(ctx: LspEditRouteContext): Promise<boolean> {
  const { req, res, action, method, projectId, lsp, editorExtensions, requireProjectRoot } = ctx;
  if (method !== 'POST') return false;

  if (action === 'prepare-rename') {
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

  if (action === 'rename') {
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

  if (action === 'apply-workspace-edit') {
    const projectRoot = requireProjectRoot(projectId);
    const input = lspApplyWorkspaceEditRequestSchema.parse(await body(req, MAX_CONTENT_BODY_BYTES));
    const result = await applyWorkspaceEditToDisk({
      projectRoot,
      changes: input.changes,
      excludePaths: input.excludePaths,
      notifySaved: (relPath, content) => lsp.notifySaved(projectId, relPath, content),
    });
    return json(res, result);
  }

  if (action === 'format') {
    const projectRoot = requireProjectRoot(projectId);
    const input = lspFormatRequestSchema.parse(await body(req, MAX_CONTENT_BODY_BYTES));
    return withClientDisconnect(res, async (signal) => {
      if (editorExtensions) {
        const cliResult = await formatProjectDocument({
          projectId,
          projectRoot,
          dataDir: editorExtensions.dataDir,
          relativePath: input.path,
          ...(input.content !== undefined ? { content: input.content } : {}),
          ...(input.tabSize !== undefined ? { tabSize: input.tabSize } : {}),
          ...(input.insertSpaces !== undefined ? { insertSpaces: input.insertSpaces } : {}),
          isExtensionEnabled: (pid, extId) => editorExtensions.isExtensionEnabled(pid, extId),
          signal,
        });
        if (cliResult.formatted || cliResult.formatterId || cliResult.error) {
          return json(res, cliResult);
        }
      }
      if (typeof lsp.formatDocument !== 'function') {
        return json(res, { formatted: false, edits: [] });
      }
      if (input.content !== undefined) {
        await lsp.syncDocument(projectId, input.path, input.content);
      }
      const edits = await lsp.formatDocument(
        projectId,
        input.path,
        { tabSize: input.tabSize ?? 2, insertSpaces: input.insertSpaces ?? true },
        signal,
      );
      const safeEdits = edits ?? [];
      return json(res, { formatted: safeEdits.length > 0, edits: [...safeEdits] });
    });
  }

  return false;
}
