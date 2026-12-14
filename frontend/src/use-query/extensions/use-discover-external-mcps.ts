/**
 * @file 查询当前项目与本机主流客户端中可导入的外部 MCP 配置。
 * @implementation 调用项目级只读发现接口并按项目缓存结果，支持手动重新扫描。
 * @updated 2026-12-08T04:05:00-06:00
 */
import { useQuery } from '@tanstack/react-query';
import { apiLegacy } from '@/api/client';
import type { McpDiscoverSourceResult } from '@shared/extensions/mcp-adapters';
import { endpoint, extensionKeys } from './keys';

export function useDiscoverExternalMcps(projectId: string, enabled = true) {
  return useQuery({
    queryKey: extensionKeys.mcpDiscover(projectId),
    queryFn: async ({ signal }) => {
      const result = await apiLegacy<{ sources: McpDiscoverSourceResult[] }>(
        endpoint(projectId, 'mcp-discover'),
        { signal },
      );
      return Array.isArray(result?.sources) ? result.sources : [];
    },
    enabled: enabled && Boolean(projectId),
    retry: false,
    refetchOnWindowFocus: false,
  });
}
