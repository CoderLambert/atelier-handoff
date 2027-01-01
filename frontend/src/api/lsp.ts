/**
 * @file 提供前端宿主 LSP 诊断/语义导航/补全/签名提示/路径列举与受控文件保存的强类型 HTTP API 客户端。
 * @implementation 复用 api() 统一 CSRF 续期、错误解码与 Zod 边界校验，供 Monaco CodeEditor、sdk.workbench.diagnostics 与工作台插件共享。
 * @updated 2027-01-01T16:56:40+08:00
 */
import { z } from 'zod';
import {
  lspApplyWorkspaceEditResponseSchema,
  lspCodeActionSchema,
  lspColorInformationSchema,
  lspCompletionItemSchema,
  lspCompletionListSchema,
  lspDiagnosticsListResponseSchema,
  lspDocumentHighlightSchema,
  lspDocumentSymbolSchema,
  lspExecuteCommandResponseSchema,
  lspFormatResponseSchema,
  lspHoverResultSchema,
  lspLocationSchema,
  lspLogsResponseSchema,
  lspOxlintClearResponseSchema,
  lspOxlintScanResponseSchema,
  lspPathEntriesResponseSchema,
  lspPrepareRenameResponseSchema,
  lspSignatureHelpSchema,
  lspStatusSummarySchema,
  lspWorkspaceEditSchema,
  readProjectFileResponseSchema,
  saveProjectFileResponseSchema,
  type LspApplyWorkspaceEditRequest,
  type LspApplyWorkspaceEditResponse,
  type LspCodeAction,
  type LspCodeActionRequest,
  type LspColorInformation,
  type LspCompletionItem,
  type LspCompletionList,
  type LspCompletionTriggerKind,
  type LspDiagnosticsListResponse,
  type LspDocumentHighlight,
  type LspDocumentSymbol,
  type LspExecuteCommandRequest,
  type LspExecuteCommandResponse,
  type LspFormatRequest,
  type LspFormatResponse,
  type LspHoverResult,
  type LspLocation,
  type LspLogEntry,
  type LspOxlintClearResponse,
  type LspOxlintScanResponse,
  type LspPathEntry,
  type LspPrepareRenameResponse,
  type LspRenameRequest,
  type LspSeverity,
  type LspSignatureHelp,
  type LspStatusSummary,
  type LspWorkspaceEdit,
  type SaveProjectFileRequest,
  type ReadProjectFileResponse,
  type SaveProjectFileResponse,
} from '@shared/lsp';
import { api, apiRawResponse } from './client';
import { createFileReadPrefetchCache } from './file-read-prefetch';

const lspLocationsResponseSchema = z.looseObject({
  locations: z.array(lspLocationSchema),
});

const lspHoverResponseSchema = z.looseObject({
  hover: lspHoverResultSchema.nullable(),
});

const lspDocumentSymbolsResponseSchema = z.looseObject({
  symbols: z.array(lspDocumentSymbolSchema),
});

export const lspDocumentHighlightsResponseSchema = z.looseObject({
  highlights: z.array(lspDocumentHighlightSchema),
});

const lspDocumentColorsResponseSchema = z.looseObject({
  colors: z.array(lspColorInformationSchema),
});

const lspCompletionResolveResponseSchema = z.looseObject({
  item: lspCompletionItemSchema,
});

const lspSignatureHelpResponseSchema = z.looseObject({
  signatureHelp: lspSignatureHelpSchema.nullable(),
});

const lspCodeActionsResponseSchema = z.looseObject({
  actions: z.array(lspCodeActionSchema),
});

const lspPrepareRenameWrapSchema = z.looseObject({
  prepared: lspPrepareRenameResponseSchema.nullable(),
});

const lspRenameWrapSchema = z.looseObject({
  edit: lspWorkspaceEditSchema.nullable(),
});

const lspOkResponseSchema = z.looseObject({
  ok: z.boolean(),
});

function projectLspBase(projectId: string): string {
  return `/api/projects/${encodeURIComponent(projectId)}/lsp`;
}

export function getLspStatus(projectId: string, signal?: AbortSignal): Promise<LspStatusSummary> {
  return api(`${projectLspBase(projectId)}/status`, {
    signal,
    schema: lspStatusSummarySchema,
  });
}

export function getLspDiagnostics(
  projectId: string,
  query: {
    readonly path?: string;
    readonly severity?: LspSeverity | 'all';
    readonly limit?: number;
    readonly waitMs?: number;
  } = {},
  signal?: AbortSignal,
): Promise<LspDiagnosticsListResponse> {
  const params = new URLSearchParams();
  if (query.path) params.set('path', query.path);
  if (query.severity) params.set('severity', query.severity);
  if (query.limit !== undefined) params.set('limit', String(query.limit));
  if (query.waitMs !== undefined) params.set('waitMs', String(query.waitMs));
  const suffix = params.toString();
  return api(`${projectLspBase(projectId)}/diagnostics${suffix ? `?${suffix}` : ''}`, {
    signal,
    schema: lspDiagnosticsListResponseSchema,
  });
}

export function scanOxlintWorkspace(
  projectId: string,
  signal?: AbortSignal,
): Promise<LspOxlintScanResponse> {
  return api(`${projectLspBase(projectId)}/oxlint-scan`, {
    method: 'POST',
    signal,
    schema: lspOxlintScanResponseSchema,
  });
}

export function clearOxlintWorkspace(
  projectId: string,
  signal?: AbortSignal,
): Promise<LspOxlintClearResponse> {
  return api(`${projectLspBase(projectId)}/oxlint-scan`, {
    method: 'DELETE',
    signal,
    schema: lspOxlintClearResponseSchema,
  });
}

export async function getLspDefinition(
  projectId: string,
  request: { readonly path: string; readonly line: number; readonly column: number },
  signal?: AbortSignal,
): Promise<readonly LspLocation[]> {
  const res = await api(`${projectLspBase(projectId)}/definition`, {
    method: 'POST',
    body: request,
    signal,
    schema: lspLocationsResponseSchema,
  });
  return res.locations;
}

export async function getLspTypeDefinition(
  projectId: string,
  request: { readonly path: string; readonly line: number; readonly column: number },
  signal?: AbortSignal,
): Promise<readonly LspLocation[]> {
  const res = await api(`${projectLspBase(projectId)}/type-definition`, {
    method: 'POST',
    body: request,
    signal,
    schema: lspLocationsResponseSchema,
  });
  return res.locations;
}

export async function getLspImplementation(
  projectId: string,
  request: { readonly path: string; readonly line: number; readonly column: number },
  signal?: AbortSignal,
): Promise<readonly LspLocation[]> {
  const res = await api(`${projectLspBase(projectId)}/implementation`, {
    method: 'POST',
    body: request,
    signal,
    schema: lspLocationsResponseSchema,
  });
  return res.locations;
}

export async function getLspDocumentHighlights(
  projectId: string,
  request: { readonly path: string; readonly line: number; readonly column: number },
  signal?: AbortSignal,
): Promise<readonly LspDocumentHighlight[]> {
  const res = await api(`${projectLspBase(projectId)}/document-highlight`, {
    method: 'POST',
    body: request,
    signal,
    schema: lspDocumentHighlightsResponseSchema,
  });
  return res.highlights;
}

export async function getLspReferences(
  projectId: string,
  request: {
    readonly path: string;
    readonly line: number;
    readonly column: number;
    readonly includeDeclaration?: boolean;
  },
  signal?: AbortSignal,
): Promise<readonly LspLocation[]> {
  const res = await api(`${projectLspBase(projectId)}/references`, {
    method: 'POST',
    body: request,
    signal,
    schema: lspLocationsResponseSchema,
  });
  return res.locations;
}

export async function getLspHover(
  projectId: string,
  request: { readonly path: string; readonly line: number; readonly column: number },
  signal?: AbortSignal,
): Promise<LspHoverResult | null> {
  const res = await api(`${projectLspBase(projectId)}/hover`, {
    method: 'POST',
    body: request,
    signal,
    schema: lspHoverResponseSchema,
  });
  return res.hover;
}

export async function getLspDocumentSymbols(
  projectId: string,
  request: { readonly path: string },
  signal?: AbortSignal,
): Promise<readonly LspDocumentSymbol[]> {
  const res = await api(`${projectLspBase(projectId)}/symbols`, {
    method: 'POST',
    body: request,
    signal,
    schema: lspDocumentSymbolsResponseSchema,
  });
  return res.symbols;
}

export async function getLspDocumentColors(
  projectId: string,
  request: { readonly path: string },
  signal?: AbortSignal,
): Promise<readonly LspColorInformation[]> {
  const res = await api(`${projectLspBase(projectId)}/colors`, {
    method: 'POST',
    body: request,
    signal,
    schema: lspDocumentColorsResponseSchema,
  });
  return res.colors;
}

export function getLspCompletion(
  projectId: string,
  request: {
    readonly path: string;
    readonly line: number;
    readonly column: number;
    readonly triggerKind?: LspCompletionTriggerKind;
    readonly triggerCharacter?: string;
    readonly serverId?: string;
    readonly excludeServerIds?: readonly string[];
  },
  signal?: AbortSignal,
): Promise<LspCompletionList> {
  return api(`${projectLspBase(projectId)}/completion`, {
    method: 'POST',
    body: request,
    signal,
    schema: lspCompletionListSchema,
  });
}

export async function resolveLspCompletionItem(
  projectId: string,
  request: { readonly path: string; readonly item: LspCompletionItem },
  signal?: AbortSignal,
): Promise<LspCompletionItem> {
  const res = await api(`${projectLspBase(projectId)}/completion-resolve`, {
    method: 'POST',
    body: request,
    signal,
    schema: lspCompletionResolveResponseSchema,
  });
  return res.item;
}

export async function getLspSignatureHelp(
  projectId: string,
  request: {
    readonly path: string;
    readonly line: number;
    readonly column: number;
    readonly triggerCharacter?: string;
    readonly isRetrigger?: boolean;
  },
  signal?: AbortSignal,
): Promise<LspSignatureHelp | null> {
  const res = await api(`${projectLspBase(projectId)}/signature-help`, {
    method: 'POST',
    body: request,
    signal,
    schema: lspSignatureHelpResponseSchema,
  });
  return res.signatureHelp;
}

export async function listLspPathEntries(
  projectId: string,
  request: { readonly fromPath: string; readonly dirPrefix: string },
  signal?: AbortSignal,
): Promise<readonly LspPathEntry[]> {
  const res = await api(`${projectLspBase(projectId)}/path-entries`, {
    method: 'POST',
    body: request,
    signal,
    schema: lspPathEntriesResponseSchema,
  });
  return res.entries;
}

export async function syncLspDocument(
  projectId: string,
  request: { readonly path: string; readonly content: string; readonly version?: number },
  signal?: AbortSignal,
): Promise<void> {
  await api(`${projectLspBase(projectId)}/sync`, {
    method: 'POST',
    body: request,
    signal,
    schema: lspOkResponseSchema,
  });
}

export function executeLspCommand(
  projectId: string,
  request: LspExecuteCommandRequest,
  signal?: AbortSignal,
): Promise<LspExecuteCommandResponse> {
  return api(`${projectLspBase(projectId)}/execute-command`, {
    method: 'POST',
    body: request,
    signal,
    schema: lspExecuteCommandResponseSchema,
  });
}

export async function getLspCodeActions(
  projectId: string,
  request: LspCodeActionRequest,
  signal?: AbortSignal,
): Promise<readonly LspCodeAction[]> {
  const res = await api(`${projectLspBase(projectId)}/code-actions`, {
    method: 'POST',
    body: request,
    signal,
    schema: lspCodeActionsResponseSchema,
  });
  return res.actions;
}

export async function prepareLspRename(
  projectId: string,
  request: { readonly path: string; readonly line: number; readonly column: number },
  signal?: AbortSignal,
): Promise<LspPrepareRenameResponse | null> {
  const res = await api(`${projectLspBase(projectId)}/prepare-rename`, {
    method: 'POST',
    body: request,
    signal,
    schema: lspPrepareRenameWrapSchema,
  });
  return res.prepared;
}

export async function renameLspSymbol(
  projectId: string,
  request: LspRenameRequest,
  signal?: AbortSignal,
): Promise<LspWorkspaceEdit | null> {
  const res = await api(`${projectLspBase(projectId)}/rename`, {
    method: 'POST',
    body: request,
    signal,
    schema: lspRenameWrapSchema,
  });
  return res.edit;
}

export function applyLspWorkspaceEdit(
  projectId: string,
  request: LspApplyWorkspaceEditRequest,
  signal?: AbortSignal,
): Promise<LspApplyWorkspaceEditResponse> {
  return api(`${projectLspBase(projectId)}/apply-workspace-edit`, {
    method: 'POST',
    body: request,
    signal,
    schema: lspApplyWorkspaceEditResponseSchema,
  });
}

export function formatLspDocument(
  projectId: string,
  request: LspFormatRequest,
  signal?: AbortSignal,
): Promise<LspFormatResponse> {
  return api(`${projectLspBase(projectId)}/format`, {
    method: 'POST',
    body: request,
    signal,
    schema: lspFormatResponseSchema,
  });
}

export async function closeLspDocument(
  projectId: string,
  request: { readonly path: string },
  signal?: AbortSignal,
): Promise<void> {
  await api(`${projectLspBase(projectId)}/close`, {
    method: 'POST',
    body: request,
    signal,
    schema: lspOkResponseSchema,
  });
}

function decodeHeaderPath(rawHeader: string | null, fallback: string): string {
  if (!rawHeader) return fallback;
  try {
    return decodeURIComponent(rawHeader);
  } catch {
    return rawHeader;
  }
}

async function fetchProjectFileContentRaw(
  projectId: string,
  path: string,
  signal?: AbortSignal,
): Promise<ReadProjectFileResponse> {
  const qs = new URLSearchParams({ path });
  const res = await apiRawResponse(
    `/api/projects/${encodeURIComponent(projectId)}/file?${qs.toString()}`,
    {
      signal,
      headers: { Accept: 'text/plain' },
    },
  );
  const contentType = (res.headers.get('content-type') ?? '').toLowerCase();
  if (contentType.startsWith('text/plain')) {
    const text = await res.text();
    const rawMtime = res.headers.get('x-atelier-mtime-ms')?.trim() ?? '';
    const mtimeHeader = rawMtime.length > 0 ? Number(rawMtime) : Number.NaN;
    const rawByteSize = res.headers.get('x-atelier-byte-size')?.trim() ?? '';
    const byteSizeHeader = rawByteSize.length > 0 ? Number(rawByteSize) : Number.NaN;
    const readOnly = res.headers.get('x-atelier-read-only') === '1';
    return readProjectFileResponseSchema.parse({
      path: decodeHeaderPath(res.headers.get('x-atelier-path'), path),
      text,
      mtimeMs: Number.isFinite(mtimeHeader) && mtimeHeader >= 0 ? mtimeHeader : 0,
      ...(Number.isInteger(byteSizeHeader) && byteSizeHeader >= 0
        ? { byteSize: byteSizeHeader }
        : {}),
      ...(readOnly ? { readOnly: true } : {}),
    });
  }
  const payload: unknown = await res.json();
  return readProjectFileResponseSchema.parse(payload);
}

const projectFilePrefetchCache = createFileReadPrefetchCache(fetchProjectFileContentRaw);

export function prefetchProjectFileContent(
  projectId: string,
  request: { readonly path: string },
): Promise<void> {
  return projectFilePrefetchCache.prefetch(projectId, request.path);
}

export function readProjectFileContent(
  projectId: string,
  request: { readonly path: string },
  signal?: AbortSignal,
): Promise<ReadProjectFileResponse> {
  return projectFilePrefetchCache.readThrough(projectId, request.path, signal);
}

export function saveProjectFileContent(
  projectId: string,
  request: SaveProjectFileRequest,
  signal?: AbortSignal,
): Promise<SaveProjectFileResponse> {
  projectFilePrefetchCache.invalidate(projectId, request.path);
  return api(
    `/api/projects/${encodeURIComponent(projectId)}/files/${request.encoding === 'base64' ? 'binary-content' : 'content'}`,
    {
      method: 'PUT',
      body: request,
      signal,
      schema: saveProjectFileResponseSchema,
    },
  ).finally(() => {
    projectFilePrefetchCache.invalidate(projectId, request.path);
  });
}

export async function getLspLogs(
  projectId: string,
  serverId?: string,
  signal?: AbortSignal,
): Promise<readonly LspLogEntry[]> {
  const qs = serverId ? `?serverId=${encodeURIComponent(serverId)}` : '';
  const res = await api(`${projectLspBase(projectId)}/logs${qs}`, {
    signal,
    schema: lspLogsResponseSchema,
  });
  return res.logs;
}
