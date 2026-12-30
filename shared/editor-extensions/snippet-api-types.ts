/**
 * @file 定义代码片段工作台与服务端/MCP 共享的 REST API 与服务层契约类型。
 * @implementation 纯类型与 Zod 请求校验定义，严禁导入 node:*，供 server/http、server/modules、MCP 工具与 frontend/src/api 共同复用。
 * @updated 2026-12-30T15:46:00+08:00
 */
import { z } from 'zod';
import type { PluginSnippetPackContribution } from './contributions.js';
import type { SnippetDiagnostic } from './snippet-diagnostics.js';
import {
  SAFE_PACK_ID_REGEX,
  safePreviewLanguageSchema,
  snippetLayerSchema,
  snippetPackFileSchema,
  writableSnippetLayerSchema,
  type SnippetLayer,
  type SnippetPackFile,
  type WritableSnippetLayer,
} from './snippet-schema.js';

export type SnippetPackSourceLayer = SnippetLayer;
export const snippetSourceLayerSchema = snippetLayerSchema;
export const snippetLanguageIdSchema = safePreviewLanguageSchema;

export const snippetPackIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(SAFE_PACK_ID_REGEX, 'Snippet pack id must match ^[a-z0-9][a-z0-9._-]{0,63}$');

export const snippetUpsertRequestSchema = z.strictObject({
  scope: writableSnippetLayerSchema,
  projectId: z.string().trim().min(1).max(128).optional(),
  pack: snippetPackFileSchema,
  expectedSha256: z.string().trim().min(1).max(128).nullable().optional(),
});

export const snippetDeleteRequestSchema = z.strictObject({
  scope: writableSnippetLayerSchema,
  projectId: z.string().trim().min(1).max(128).optional(),
  packId: snippetPackIdSchema,
  expectedSha256: z.string().trim().min(1).max(128).nullable().optional(),
});

export const snippetImportVscodeRequestSchema = z.strictObject({
  scope: writableSnippetLayerSchema,
  projectId: z.string().trim().min(1).max(128).optional(),
  packId: snippetPackIdSchema,
  packName: z.string().trim().min(1).max(120),
  languages: z.array(snippetLanguageIdSchema).min(1).max(32),
  jsonc: z
    .string()
    .min(1)
    .max(256 * 1024),
  expectedSha256: z.string().trim().min(1).max(128).nullable().optional(),
});

export const snippetValidateRequestSchema = z.strictObject({
  pack: z.unknown(),
  projectId: z.string().trim().min(1).max(128).optional(),
});

export type SnippetUpsertRequest = z.infer<typeof snippetUpsertRequestSchema>;
export type SnippetDeleteRequest = z.infer<typeof snippetDeleteRequestSchema>;
export type SnippetImportVscodeRequest = z.infer<typeof snippetImportVscodeRequestSchema>;
export type SnippetValidateRequest = z.infer<typeof snippetValidateRequestSchema>;

export interface SnippetPackSummary {
  readonly id: string;
  readonly name: string;
  readonly description?: string;
  readonly layer: SnippetPackSourceLayer;
  readonly languages: readonly string[];
  readonly snippetCount: number;
  readonly enabled: boolean;
  readonly readonly: boolean;
  readonly sha256: string;
  readonly pluginId?: string;
  readonly tags?: readonly string[];
  readonly updatedAt?: string;
}

export interface SnippetPackListResponse {
  readonly revision: string;
  readonly packs: readonly SnippetPackSummary[];
  readonly initialDetail?: SnippetPackDetail;
}

export interface SnippetPackDetail {
  readonly pack: SnippetPackFile;
  readonly layer: SnippetPackSourceLayer;
  readonly readonly: boolean;
  readonly sha256: string;
  readonly diagnostics: readonly SnippetDiagnostic[];
  readonly pluginId?: string;
}

export interface ResolvedLanguageSnippets {
  readonly language: string;
  readonly revision: string;
  readonly packs: readonly PluginSnippetPackContribution[];
  readonly totalSnippets: number;
}

export interface SnippetValidateResponse {
  readonly valid: boolean;
  readonly schemaErrors: readonly string[];
  readonly diagnostics: readonly SnippetDiagnostic[];
  readonly pack?: SnippetPackFile;
}

export interface SnippetImportVscodeResponse extends SnippetPackDetail {
  readonly warnings: readonly string[];
}

export interface SnippetExportVscodeResponse {
  readonly filename: string;
  readonly content: string;
}

export interface SnippetDeleteResponse {
  readonly deleted: boolean;
  readonly packId: string;
  readonly scope: WritableSnippetLayer;
}
