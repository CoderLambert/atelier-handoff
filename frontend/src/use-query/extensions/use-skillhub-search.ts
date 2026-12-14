/**
 * @file 搜索指定范围的公开 SkillHub 市场目录。
 * @implementation 按应用级或项目范围及关键词缓存搜索结果，并传递查询取消信号。
 * @updated 2026-11-30T02:49:00+08:00
 */
import { useQuery } from '@tanstack/react-query';
import { apiLegacy } from '@/api/client';
import { endpoint, extensionKeys, type ExtensionScope } from './keys';

export interface SkillHubItem {
  source: string;
  coordinate: string;
  title: string;
  version: string;
  description: string;
  publisher?: string;
  category?: string;
}

export function useSkillHubSearch(scope: ExtensionScope, query: string) {
  return useQuery({
    queryKey: extensionKeys.skillHubSearch(scope, query),
    queryFn: ({ signal }) =>
      apiLegacy<{ items: SkillHubItem[] }>(
        `${endpoint(scope, 'skillhub-search')}?q=${encodeURIComponent(query)}`,
        { signal },
      ),
  });
}
