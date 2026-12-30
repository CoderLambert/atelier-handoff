/**
 * @file 提供前端代码片段工作台与编辑器运行时的强类型 HTTP API 客户端。
 * @implementation 复用 api() 统一 CSRF 续期、错误解码与 Zod 边界校验，覆盖四源列表、详情、按语言解析、保存、删除、校验与 VS Code 双向导入导出。
 * @updated 2026-12-30T16:12:00+08:00
 */
import {
  SNIPPET_DIAGNOSTIC_CODES,
  pluginSnippetPackContributionSchema,
  snippetPackFileSchema,
  snippetSourceLayerSchema,
  writableSnippetLayerSchema,
  type ResolvedLanguageSnippets,
  type SnippetDeleteRequest,
  type SnippetDeleteResponse,
  type SnippetExportVscodeResponse,
  type SnippetImportVscodeRequest,
  type SnippetImportVscodeResponse,
  type SnippetPackDetail,
  type SnippetPackListResponse,
  type SnippetPackSourceLayer,
  type SnippetUpsertRequest,
  type SnippetValidateRequest,
  type SnippetValidateResponse,
} from '@shared/editor-extensions';
import { z } from 'zod';
import { api } from './client';

const snippetDiagnosticResponseSchema = z.object({
  severity: z.enum(['error', 'warning']),
  code: z.enum(SNIPPET_DIAGNOSTIC_CODES),
  message: z.string(),
  suggestion: z.string(),
  field: z.string().optional(),
  snippetId: z.string().optional(),
  line: z.number().optional(),
  column: z.number().optional(),
  autoFixBody: z.string().optional(),
});

const snippetPackSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().optional(),
  layer: snippetSourceLayerSchema,
  languages: z.array(z.string()),
  snippetCount: z.number(),
  enabled: z.boolean(),
  readonly: z.boolean(),
  sha256: z.string(),
  pluginId: z.string().optional(),
  tags: z.array(z.string()).optional(),
  updatedAt: z.string().optional(),
});

const snippetPackDetailResponseSchema = z.object({
  pack: snippetPackFileSchema,
  layer: snippetSourceLayerSchema,
  readonly: z.boolean(),
  sha256: z.string(),
  diagnostics: z.array(snippetDiagnosticResponseSchema),
  pluginId: z.string().optional(),
});

const snippetPackListResponseSchema = z.object({
  revision: z.string(),
  packs: z.array(snippetPackSummarySchema),
  initialDetail: snippetPackDetailResponseSchema.optional(),
});

const resolvedLanguageSnippetsResponseSchema = z.object({
  language: z.string(),
  revision: z.string(),
  packs: z.array(pluginSnippetPackContributionSchema),
  totalSnippets: z.number(),
});

const snippetDeleteResponseSchema = z.object({
  deleted: z.boolean(),
  packId: z.string(),
  scope: writableSnippetLayerSchema,
});

const snippetValidateResponseSchema = z.object({
  valid: z.boolean(),
  schemaErrors: z.array(z.string()),
  diagnostics: z.array(snippetDiagnosticResponseSchema),
  pack: snippetPackFileSchema.optional(),
});

const snippetImportVscodeResponseSchema = snippetPackDetailResponseSchema.extend({
  warnings: z.array(z.string()),
});

const snippetExportVscodeResponseSchema = z.object({
  filename: z.string(),
  content: z.string(),
});

export interface ListSnippetPacksOptions {
  readonly includeFirstDetail?: boolean;
  readonly initialLayer?: SnippetPackSourceLayer;
  readonly initialPackId?: string;
}

export function listSnippetPacks(
  projectId?: string | null,
  signal?: AbortSignal,
  options?: ListSnippetPacksOptions,
): Promise<SnippetPackListResponse> {
  const params = new URLSearchParams();
  if (projectId) params.set('projectId', projectId);
  if (options?.includeFirstDetail) params.set('includeFirstDetail', '1');
  if (options?.initialLayer) params.set('initialLayer', options.initialLayer);
  if (options?.initialPackId) params.set('initialPackId', options.initialPackId);
  const qs = params.toString();
  return api(`/api/editor-extensions/snippets/packs${qs ? `?${qs}` : ''}`, {
    signal,
    schema: snippetPackListResponseSchema,
  });
}

export function getSnippetPack(
  layer: SnippetPackSourceLayer,
  packId: string,
  projectId?: string | null,
  signal?: AbortSignal,
): Promise<SnippetPackDetail> {
  const qs = projectId ? `?projectId=${encodeURIComponent(projectId)}` : '';
  return api(
    `/api/editor-extensions/snippets/packs/${encodeURIComponent(layer)}/${encodeURIComponent(packId)}${qs}`,
    {
      signal,
      schema: snippetPackDetailResponseSchema,
    },
  );
}

export function resolveSnippetsForLanguage(
  language: string,
  projectId?: string | null,
  signal?: AbortSignal,
): Promise<ResolvedLanguageSnippets> {
  const params = new URLSearchParams({ language });
  if (projectId) params.set('projectId', projectId);
  return api(`/api/editor-extensions/snippets/resolved?${params.toString()}`, {
    signal,
    schema: resolvedLanguageSnippetsResponseSchema,
  });
}

export function upsertSnippetPack(
  request: SnippetUpsertRequest,
  signal?: AbortSignal,
): Promise<SnippetPackDetail> {
  return api('/api/editor-extensions/snippets/packs', {
    method: 'PUT',
    body: request,
    signal,
    schema: snippetPackDetailResponseSchema,
  });
}

export function deleteSnippetPack(
  request: SnippetDeleteRequest,
  signal?: AbortSignal,
): Promise<SnippetDeleteResponse> {
  const params = new URLSearchParams();
  if (request.projectId) params.set('projectId', request.projectId);
  if (request.expectedSha256) params.set('expectedSha256', request.expectedSha256);
  const qs = params.toString();
  return api(
    `/api/editor-extensions/snippets/packs/${encodeURIComponent(request.scope)}/${encodeURIComponent(request.packId)}${qs ? `?${qs}` : ''}`,
    {
      method: 'DELETE',
      signal,
      schema: snippetDeleteResponseSchema,
    },
  );
}

export function validateSnippetPack(
  request: SnippetValidateRequest,
  signal?: AbortSignal,
): Promise<SnippetValidateResponse> {
  return api('/api/editor-extensions/snippets/validate', {
    method: 'POST',
    body: request,
    signal,
    schema: snippetValidateResponseSchema,
  });
}

export function importVscodeSnippetPack(
  request: SnippetImportVscodeRequest,
  signal?: AbortSignal,
): Promise<SnippetImportVscodeResponse> {
  return api('/api/editor-extensions/snippets/import-vscode', {
    method: 'POST',
    body: request,
    signal,
    schema: snippetImportVscodeResponseSchema,
  });
}

export function exportVscodeSnippetPack(
  layer: SnippetPackSourceLayer,
  packId: string,
  projectId?: string | null,
  signal?: AbortSignal,
): Promise<SnippetExportVscodeResponse> {
  const qs = projectId ? `?projectId=${encodeURIComponent(projectId)}` : '';
  return api(
    `/api/editor-extensions/snippets/export-vscode/${encodeURIComponent(layer)}/${encodeURIComponent(packId)}${qs}`,
    {
      signal,
      schema: snippetExportVscodeResponseSchema,
    },
  );
}
