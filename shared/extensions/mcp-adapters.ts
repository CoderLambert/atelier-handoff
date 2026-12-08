/**
 * @file 定义外部 MCP 生态适配转换与跨客户端发现的共享契约。
 * @implementation 提供粘贴解析入参校验及归一化候选条目、生态来源发现结果的前后端共享类型。
 * @updated 2026-12-08T03:55:00-06:00
 */
import { z } from 'zod';
import type { McpTransport } from './extensions.js';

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
