/**
 * @file 定义 AST 规则本地个人偏好（SQLite 0034）与 Before/After 造规则预览（含示例改写预览与 Blast Radius 预警）的跨端共享 Zod 契约。
 * @implementation 保持零 Node 与 React 依赖，供服务端 SQLite Repository、REST 路由与 code-explorer-ide 插件共享。
 * @updated 2026-12-27T13:06:00-08:00
 */
import { z } from 'zod';
import { astRuleLanguageSchema } from './types.js';

export const AST_RULE_BLAST_RADIUS_WARNING_THRESHOLD = 50;

export const astRuleIdSchema = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u);

export const astRulePreferenceSchema = z.strictObject({
  projectId: z.string().min(1),
  ruleId: astRuleIdSchema,
  enabled: z.boolean(),
  localNote: z.string().max(500),
  updatedAt: z.string().min(1),
});
export type AstRulePreference = z.infer<typeof astRulePreferenceSchema>;

export const astRulePreferenceUpsertSchema = z.strictObject({
  enabled: z.boolean(),
  localNote: z.string().max(500).default(''),
});
export type AstRulePreferenceUpsert = z.infer<typeof astRulePreferenceUpsertSchema>;

export const astRulePreferencesResponseSchema = z.strictObject({
  projectId: z.string().min(1),
  preferences: z.array(astRulePreferenceSchema),
});
export type AstRulePreferencesResponse = z.infer<typeof astRulePreferencesResponseSchema>;

export const astRulePreviewRequestSchema = z.strictObject({
  id: astRuleIdSchema,
  language: astRuleLanguageSchema,
  severity: z.enum(['error', 'warning']).default('warning'),
  message: z.string().trim().min(1).max(300),
  beforeCode: z.string().trim().min(1).max(4_000),
  afterCode: z.string().max(4_000).optional(),
  removeMatch: z.boolean().optional(),
  validExamples: z.array(z.string().min(1).max(2_000)).max(5).default([]),
  invalidExamples: z.array(z.string().min(1).max(2_000)).max(5).default([]),
  yamlOverride: z.string().max(8_000).optional(),
});
export type AstRulePreviewRequest = z.infer<typeof astRulePreviewRequestSchema>;

export const astRuleBlastRadiusMatchSchema = z.strictObject({
  filePath: z.string().min(1),
  line: z.number().int().min(1),
  snippet: z.string().max(300),
});
export type AstRuleBlastRadiusMatch = z.infer<typeof astRuleBlastRadiusMatchSchema>;

export const astRuleExamplePreviewSchema = z.strictObject({
  before: z.string().max(2_000),
  after: z.string().max(2_000).nullable(),
  matched: z.boolean(),
  changed: z.boolean(),
});
export type AstRuleExamplePreview = z.infer<typeof astRuleExamplePreviewSchema>;

export const astRulePreviewResponseSchema = z.strictObject({
  yaml: z.string().min(1),
  testPassed: z.boolean(),
  testOutput: z.string().max(4_000),
  blastRadiusCount: z.number().int().min(0),
  blastRadiusWarning: z.boolean(),
  sampleMatches: z.array(astRuleBlastRadiusMatchSchema).max(10),
  exampleResults: z.array(astRuleExamplePreviewSchema).max(5).default([]),
});
export type AstRulePreviewResponse = z.infer<typeof astRulePreviewResponseSchema>;
