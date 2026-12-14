/**
 * @file 定义外部 MCP 生态适配转换与跨客户端发现的共享契约。
 * @implementation 提供粘贴解析入参校验及归一化候选条目、生态来源发现结果的前后端共享类型。
 * @updated 2026-12-08T03:55:00-06:00
 */
import { z } from 'zod';
import { mcpTransportWireSchema, type McpTransport } from './extensions.js';

export type McpAdapterSource =
  | 'paste'
  | 'project'
  | 'mcporter'
  | 'claude-code'
  | 'claude-desktop'
  | 'cursor'
  | 'workbuddy'
  | 'openclaw'
  | 'codex';

export interface McpAdapterCandidate {
  rawName: string;
  name: string;
  description: string;
  enabled: boolean;
  source: McpAdapterSource;
  transport: McpTransport;
  valid: boolean;
  warnings: string[];
}

export interface McpDiscoverSourceResult {
  source: Exclude<McpAdapterSource, 'paste'>;
  filePath: string;
  items: McpAdapterCandidate[];
}

export const mcpParseTextInputSchema = z.object({
  text: z.string().trim().min(1).max(128_000),
  source: z
    .enum([
      'paste',
      'project',
      'mcporter',
      'claude-code',
      'claude-desktop',
      'cursor',
      'workbuddy',
      'openclaw',
      'codex',
    ])
    .optional(),
});

export type McpParseTextInput = z.infer<typeof mcpParseTextInputSchema>;

export const mcpAdapterSourceSchema = z.enum([
  'paste',
  'project',
  'mcporter',
  'claude-code',
  'claude-desktop',
  'cursor',
  'workbuddy',
  'openclaw',
  'codex',
]);

export const mcpDiscoverSourceSchema = z.enum([
  'project',
  'mcporter',
  'claude-code',
  'claude-desktop',
  'cursor',
  'workbuddy',
  'openclaw',
  'codex',
]);

export const mcpAdapterCandidateSchema: z.ZodType<McpAdapterCandidate> = z.object({
  rawName: z.string(),
  name: z.string(),
  description: z.string(),
  enabled: z.boolean(),
  source: mcpAdapterSourceSchema,
  transport: mcpTransportWireSchema,
  valid: z.boolean(),
  warnings: z.array(z.string()),
});

export const mcpDiscoverSourceResultSchema: z.ZodType<McpDiscoverSourceResult> = z.object({
  source: mcpDiscoverSourceSchema,
  filePath: z.string(),
  items: z.array(mcpAdapterCandidateSchema),
});

export const mcpDiscoverResponseSchema = z.object({
  sources: z.array(mcpDiscoverSourceResultSchema),
});

export const mcpParseResponseSchema = z.object({
  items: z.array(mcpAdapterCandidateSchema),
});
