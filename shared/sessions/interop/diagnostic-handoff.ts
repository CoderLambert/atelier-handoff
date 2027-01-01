/**
 * @file 定义编辑器单条诊断的确认请求及路径复查回执。
 * @implementation 从现有诊断与会话目标派生严格输入，仅允许明确批准的单行片段。响应不包含文件正文。
 * @updated 2027-01-01T03:19:00+08:00
 */
import { z } from 'zod';
import { lspDiagnosticSchema } from '#shared/lsp/types.js';
import { uiLocaleSchema } from '#shared/i18n/locale.js';
import { identifier } from './binding.js';
import { interopTargetSchema } from './http.js';

const filePath = z
  .string()
  .min(1)
  .max(1000)
  .refine(
    (path) =>
      !path.startsWith('@external/') &&
      !/^[A-Za-z]:|[\\\r\n\u0000]/u.test(path) &&
      path.split('/').every((part) => part && part !== '.' && part !== '..'),
  );
const digest = z.string().regex(/^[a-f0-9]{64}$/u);
export const diagnosticFileQuery = z.strictObject({
  projectId: identifier,
  path: filePath,
  verify: z.literal('1').optional(),
});
export const diagnosticFileResult = z.looseObject({
  projectId: z.string(),
  path: z.string(),
  contentVersion: z.string(),
  freshness: z.enum(['fresh', 'stale', 'timeout', 'unavailable', 'cached']).optional(),
  total: z.int().nonnegative().optional(),
});
export const selectedDiagnostic = z
  .strictObject({
    ...lspDiagnosticSchema.shape,
    path: filePath,
    message: z.string().min(1).max(8192),
    source: z.string().max(256).optional(),
    code: z.union([z.string().max(256), z.number()]).optional(),
    serverId: z.string().max(256).optional(),
  })
  .refine((d) => d.endLine > d.line || (d.endLine === d.line && d.endColumn >= d.column));
export const diagnosticHandoffSchema = z.strictObject({
  eventId: z.uuid(),
  locale: uiLocaleSchema,
  target: z.strictObject({
    ...interopTargetSchema.shape,
    scope: z.strictObject(interopTargetSchema.shape.scope.shape),
  }),
  model: identifier.optional(),
  diagnostic: selectedDiagnostic,
  origin: z.enum(['lsp', 'marker']),
  documentVersion: z.int().positive(),
  editorVersion: digest,
  contentVersion: digest,
  snippet: z
    .string()
    .min(1)
    .max(2400)
    .regex(/^[^\n\r]+$/u)
    .optional(),
});
export type DiagnosticHandoff = z.infer<typeof diagnosticHandoffSchema>;
