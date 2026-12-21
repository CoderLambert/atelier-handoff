/**
 * @file 提供前端宿主 LSP 诊断/语义导航与受控文件保存的强类型 HTTP API 客户端。
 * @implementation 复用 api() 统一 CSRF 续期、错误解码与 Zod 边界校验，供 Monaco CodeEditor、sdk.workbench.diagnostics 与工作台插件共享。
 * @updated 2026-12-21T01:40:00-08:00
 */
import { z } from 'zod';
import {
  lspDiagnosticsListResponseSchema,
  lspDocumentSymbolSchema,
  lspHoverResultSchema,
  lspLocationSchema,
  lspStatusSummarySchema,
  saveProjectFileResponseSchema,
  type LspDiagnosticsListResponse,
  type LspDocumentSymbol,
  type LspHoverResult,
  type LspLocation,
  type LspSeverity,
  type LspStatusSummary,
  type SaveProjectFileRequest,
  type SaveProjectFileResponse,
} from '@shared/lsp';
import { api } from './client';

const lspLocationsResponseSchema = z.looseObject({
  locations: z.array(lspLocationSchema),
});

const lspHoverResponseSchema = z.looseObject({
  hover: lspHoverResultSchema.nullable(),
});

const lspDocumentSymbolsResponseSchema = z.looseObject({
  symbols: z.array(lspDocumentSymbolSchema),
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

export function saveProjectFileContent(
  projectId: string,
  request: SaveProjectFileRequest,
  signal?: AbortSignal,
): Promise<SaveProjectFileResponse> {
  return api(`/api/projects/${encodeURIComponent(projectId)}/files/content`, {
    method: 'PUT',
    body: request,
    signal,
    schema: saveProjectFileResponseSchema,
  });
}
