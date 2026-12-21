/**
 * @file 定义宿主 LSP 诊断、语义导航、状态查询与受控文件保存的跨端共享契约与 Zod Schema。
 * @implementation 统一使用工作区相对路径与 1-based 行列号，供服务端、前端 sdk.workbench.diagnostics、Monaco 适配层与 Agent MCP 工具复用，保持零 Node/React 依赖。
 * @updated 2026-12-21T01:40:00-08:00
 */
import { z } from 'zod';

export const lspSeverityValues = ['error', 'warning', 'info', 'hint'] as const;
export type LspSeverity = (typeof lspSeverityValues)[number];
export const lspSeveritySchema = z.enum(lspSeverityValues);

export const lspDiagnosticSchema = z.looseObject({
  path: z.string(),
  line: z.number().int().min(1),
  column: z.number().int().min(1),
  endLine: z.number().int().min(1),
  endColumn: z.number().int().min(1),
  severity: lspSeveritySchema,
  code: z.union([z.string(), z.number()]).optional(),
  source: z.string().optional(),
  message: z.string(),
});
export type LspDiagnostic = z.infer<typeof lspDiagnosticSchema>;

export const lspLocationSchema = z.looseObject({
  path: z.string(),
  line: z.number().int().min(1),
  column: z.number().int().min(1),
  endLine: z.number().int().min(1),
  endColumn: z.number().int().min(1),
  preview: z.string().optional(),
});
export type LspLocation = z.infer<typeof lspLocationSchema>;

export const lspRangeSchema = z.looseObject({
  line: z.number().int().min(1),
  column: z.number().int().min(1),
  endLine: z.number().int().min(1),
  endColumn: z.number().int().min(1),
});
export type LspRange = z.infer<typeof lspRangeSchema>;

export const lspHoverResultSchema = z.looseObject({
  contents: z.string(),
  range: lspRangeSchema.optional(),
});
export type LspHoverResult = z.infer<typeof lspHoverResultSchema>;

export const lspDocumentSymbolSchema = z.looseObject({
  name: z.string(),
  detail: z.string().optional(),
  kind: z.number().int().min(1).max(26),
  line: z.number().int().min(1),
  column: z.number().int().min(1),
  endLine: z.number().int().min(1),
  endColumn: z.number().int().min(1),
  depth: z.number().int().min(0),
});
export type LspDocumentSymbol = z.infer<typeof lspDocumentSymbolSchema>;

export const lspDocumentSymbolsRequestSchema = z.object({
  path: z.string().trim().min(1).max(1000),
});
export type LspDocumentSymbolsRequest = z.infer<typeof lspDocumentSymbolsRequestSchema>;

export const lspServerStateValues = ['idle', 'starting', 'ready', 'unavailable', 'broken'] as const;
export type LspServerState = (typeof lspServerStateValues)[number];
export const lspServerStateSchema = z.enum(lspServerStateValues);

export const lspServerStatusSchema = z.looseObject({
  serverId: z.string(),
  backend: z.enum(['stdio', 'ts-native']),
  languageIds: z.array(z.string()),
  root: z.string(),
  state: lspServerStateSchema,
  errorCount: z.number().int().min(0),
  warningCount: z.number().int().min(0),
  lastError: z.string().optional(),
});
export type LspServerStatus = z.infer<typeof lspServerStatusSchema>;

export const lspStatusSummarySchema = z.looseObject({
  projectId: z.string(),
  servers: z.array(lspServerStatusSchema),
  totalErrors: z.number().int().min(0),
  totalWarnings: z.number().int().min(0),
});
export type LspStatusSummary = z.infer<typeof lspStatusSummarySchema>;

export const lspDiagnosticsListResponseSchema = z.looseObject({
  projectId: z.string(),
  path: z.string().optional(),
  total: z.number().int().min(0),
  truncated: z.boolean(),
  diagnostics: z.array(lspDiagnosticSchema),
});
export type LspDiagnosticsListResponse = z.infer<typeof lspDiagnosticsListResponseSchema>;

export const lspDiagnosticsEventSchema = z.looseObject({
  projectId: z.string(),
  path: z.string(),
  errorCount: z.number().int().min(0),
  warningCount: z.number().int().min(0),
  diagnostics: z.array(lspDiagnosticSchema),
});
export type LspDiagnosticsEvent = z.infer<typeof lspDiagnosticsEventSchema>;

export const lspPositionRequestSchema = z.object({
  path: z.string().trim().min(1).max(1000),
  line: z.number().int().min(1),
  column: z.number().int().min(1),
});
export type LspPositionRequest = z.infer<typeof lspPositionRequestSchema>;

export const lspReferencesRequestSchema = lspPositionRequestSchema.extend({
  includeDeclaration: z.boolean().optional(),
});
export type LspReferencesRequest = z.infer<typeof lspReferencesRequestSchema>;

export const lspSyncDocumentRequestSchema = z.object({
  path: z.string().trim().min(1).max(1000),
  content: z.string().max(2 * 1024 * 1024),
  version: z.number().int().min(1).optional(),
});
export type LspSyncDocumentRequest = z.infer<typeof lspSyncDocumentRequestSchema>;

export const lspCloseDocumentRequestSchema = z.object({
  path: z.string().trim().min(1).max(1000),
});
export type LspCloseDocumentRequest = z.infer<typeof lspCloseDocumentRequestSchema>;

export const saveProjectFileRequestSchema = z.object({
  path: z.string().trim().min(1).max(1000),
  content: z.string().max(2 * 1024 * 1024),
  expectedMtimeMs: z.number().finite().nonnegative().optional(),
});
export type SaveProjectFileRequest = z.infer<typeof saveProjectFileRequestSchema>;

export const saveProjectFileResponseSchema = z.looseObject({
  path: z.string(),
  mtimeMs: z.number().finite().nonnegative(),
  bytesWritten: z.number().int().min(0),
});
export type SaveProjectFileResponse = z.infer<typeof saveProjectFileResponseSchema>;
