/**
 * @file 解析粘贴的外部 MCP 配置文本为 Atelier 标准候选列表。
 * @implementation 通过项目级 mcp-parse 接口单向归一化 JSON/JSONC/JSON5/Codex TOML 片段。
 * @updated 2026-12-14T05:27:00-08:00
 */
import { useMutation } from '@tanstack/react-query';
import { api } from '@/api/client';
import { mcpParseResponseSchema, type McpParseTextInput } from '@shared/extensions/mcp-adapters';
import { endpoint } from './keys';

export function useParseExternalMcp(projectId: string) {
  return useMutation({
    mutationFn: async (input: McpParseTextInput) => {
      const result = await api(endpoint(projectId, 'mcp-parse'), {
        method: 'POST',
        body: input,
        schema: mcpParseResponseSchema,
      });
      return result.items;
    },
  });
}
