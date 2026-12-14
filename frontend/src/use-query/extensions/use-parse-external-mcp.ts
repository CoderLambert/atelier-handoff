/**
 * @file 解析粘贴的外部 MCP 配置文本为 Atelier 标准候选列表。
 * @implementation 通过项目级 mcp-parse 接口单向归一化 JSON/JSONC/JSON5/Codex TOML 片段。
 * @updated 2026-12-08T04:05:00-06:00
 */
import { useMutation } from '@tanstack/react-query';
import { apiLegacy } from '@/api/client';
import type { McpAdapterCandidate, McpParseTextInput } from '@shared/extensions/mcp-adapters';
import { endpoint } from './keys';

export function useParseExternalMcp(projectId: string) {
  return useMutation({
    mutationFn: async (input: McpParseTextInput) => {
      const result = await apiLegacy<{ items: McpAdapterCandidate[] }>(
        endpoint(projectId, 'mcp-parse'),
        {
          method: 'POST',
          body: input,
        },
      );
      return Array.isArray(result?.items) ? result.items : [];
    },
  });
}
