/**
 * @file 定义代码工作台 AST 结构化搜索与安全替换的共享 Zod 契约与类型。
 * @implementation 支持组合语言族（ts-tsx / js-jsx）与单语言搜索、真实重写预览、单条乐观锁替换与脏文件跳过列表，零服务端/前端运行时依赖。
 * @updated 2026-12-27T20:22:00-08:00
 */
import { z } from 'zod';

export const DEFAULT_AST_SEARCH_MAX_MATCHES = 120;
export const MAX_AST_SEARCH_MATCHES = 500;
export const DEFAULT_AST_SEARCH_TIMEOUT_MS = 15_000;
export const MAX_AST_SEARCH_TIMEOUT_MS = 30_000;

export const astSearchLanguageSchema = z.enum([
  'ts-tsx',
  'js-jsx',
  'typescript',
  'tsx',
  'javascript',
  'jsx',
  'python',
  'go',
  'rust',
  'css',
  'html',
]);
export type AstSearchLanguage = z.infer<typeof astSearchLanguageSchema>;

export const astSearchRequestSchema = z.object({
  pattern: z.string().trim().min(1).max(4000),
  rewrite: z.string().max(4000).optional(),
  language: astSearchLanguageSchema.default('ts-tsx'),
  include: z.string().max(500).optional(),
  exclude: z.string().max(500).optional(),
  maxMatches: z.number().int().min(1).max(MAX_AST_SEARCH_MATCHES).optional(),
  timeoutMs: z.number().int().min(1000).max(MAX_AST_SEARCH_TIMEOUT_MS).optional(),
});
export type AstSearchRequest = z.infer<typeof astSearchRequestSchema>;

export const astSearchMatchSchema = z.object({
  path: z.string().min(1),
  line: z.number().int().min(1),
  column: z.number().int().min(1),
  endLine: z.number().int().min(1),
  endColumn: z.number().int().min(1),
  matchText: z.string(),
  preview: z.string(),
  replacement: z.string().optional(),
  language: z.string().min(1),
});
export type AstSearchMatch = z.infer<typeof astSearchMatchSchema>;

export const astSearchResponseSchema = z.object({
  matches: z.array(astSearchMatchSchema),
  scannedFiles: z.number().int().min(0),
  truncated: z.boolean(),
  truncatedReason: z.enum(['maxMatches', 'maxFiles', 'timeout']).nullable(),
  binaryUnavailable: z.boolean().default(false),
  durationMs: z.number().int().min(0),
});
export type AstSearchResponse = z.infer<typeof astSearchResponseSchema>;

export const astReplaceSingleMatchSchema = z.object({
  path: z.string().min(1),
  line: z.number().int().min(1),
  column: z.number().int().min(1),
  endLine: z.number().int().min(1),
  endColumn: z.number().int().min(1),
  expectedText: z.string(),
});
export type AstReplaceSingleMatch = z.infer<typeof astReplaceSingleMatchSchema>;

export const astReplaceRequestSchema = z.object({
  pattern: z.string().trim().min(1).max(4000),
  rewrite: z.string().max(4000),
  language: astSearchLanguageSchema.default('ts-tsx'),
  include: z.string().max(500).optional(),
  exclude: z.string().max(500).optional(),
  paths: z.array(z.string().min(1)).max(500).optional(),
  skipPaths: z.array(z.string().min(1)).max(500).optional(),
  singleMatch: astReplaceSingleMatchSchema.optional(),
});
export type AstReplaceRequest = z.infer<typeof astReplaceRequestSchema>;

export const astReplaceResponseSchema = z.object({
  filesChanged: z.number().int().min(0),
  replacements: z.number().int().min(0),
  changedPaths: z.array(z.string()),
  skippedPaths: z.array(z.string()),
  conflict: z.boolean().default(false),
  truncated: z.boolean().default(false),
});
export type AstReplaceResponse = z.infer<typeof astReplaceResponseSchema>;
