/**
 * @file 定义 AST 规则引擎的跨端共享 Zod 契约与类型（规则元数据、规则目录与扫描命中项）。
 * @implementation 保持零 Node 与 React 依赖，所有坐标统一复用 #shared/lsp/types.js 的 UTF-16 1-based 行列号契约。
 * @updated 2026-12-27T12:41:00-08:00
 */
import { z } from 'zod';
import { lspDiagnosticSchema, lspSeveritySchema, lspTextEditSchema } from '#shared/lsp/types.js';

export const astFixStrategySchema = z.enum(['deterministic', 'ai-assisted']);
export type AstFixStrategy = z.infer<typeof astFixStrategySchema>;

export const astRuleLanguageSchema = z.enum([
  'typescript',
  'tsx',
  'javascript',
  'jsx',
  'css',
  'html',
]);
export type AstRuleLanguage = z.infer<typeof astRuleLanguageSchema>;

export const astRuleMetadataSchema = z.strictObject({
  fixStrategy: astFixStrategySchema,
  referenceFiles: z.array(z.string().min(1).max(260)).max(6).default([]),
  category: z.enum(['security', 'correctness', 'ui', 'hygiene']).default('correctness'),
});
export type AstRuleMetadata = z.infer<typeof astRuleMetadataSchema>;

export const astRuleExamplesSchema = z.strictObject({
  valid: z.array(z.string().max(1000)).max(6).default([]),
  invalid: z.array(z.string().max(1000)).max(6).default([]),
});
export type AstRuleExamples = z.infer<typeof astRuleExamplesSchema>;

export const astRuleSummarySchema = z.strictObject({
  id: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u),
  canonicalId: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u),
  language: astRuleLanguageSchema,
  severity: lspSeveritySchema,
  message: z.string().min(1).max(300),
  note: z.string().max(2000).optional(),
  fixStrategy: astFixStrategySchema,
  referenceFiles: z.array(z.string()).default([]),
  ignores: z.array(z.string()).default([]),
  sourcePath: z.string(),
  yamlSnippet: z.string().max(8000).optional(),
  rulePattern: z.string().max(4000).optional(),
  ruleFix: z.string().max(4000).optional(),
  examples: astRuleExamplesSchema.optional(),
});
export type AstRuleSummary = z.infer<typeof astRuleSummarySchema>;

export const astRulesCatalogResponseSchema = z.strictObject({
  projectId: z.string().min(1),
  configSource: z.enum(['workspace-root', 'atelier-dir', 'builtin']),
  rules: z.array(astRuleSummarySchema),
});
export type AstRulesCatalogResponse = z.infer<typeof astRulesCatalogResponseSchema>;

export const astScanMatchSchema = z.strictObject({
  ruleId: z.string(),
  canonicalRuleId: z.string(),
  diagnostic: lspDiagnosticSchema,
  fixStrategy: astFixStrategySchema,
  deterministicEdit: lspTextEditSchema.optional(),
  note: z.string().optional(),
  referenceFiles: z.array(z.string()).default([]),
});
export type AstScanMatch = z.infer<typeof astScanMatchSchema>;
