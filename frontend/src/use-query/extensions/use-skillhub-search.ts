/**
 * @file 搜索指定范围的公开 SkillHub 市场目录。
 * @implementation 按应用级或项目范围及关键词缓存搜索结果，并传递查询取消信号。
 * @updated 2026-12-14T05:27:00-08:00
 */
import { useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import { api } from '@/api/client';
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

const skillHubItemSchema: z.ZodType<SkillHubItem> = z.object({
  source: z.string(),
  coordinate: z.string(),
  title: z.string(),
  version: z.string(),
  description: z.string(),
  publisher: z.string().optional(),
  category: z.string().optional(),
});

const skillHubSearchResponseSchema = z.object({
  items: z.array(skillHubItemSchema),
});

export function useSkillHubSearch(scope: ExtensionScope, query: string) {
  return useQuery({
    queryKey: extensionKeys.skillHubSearch(scope, query),
    queryFn: ({ signal }) =>
      api(`${endpoint(scope, 'skillhub-search')}?q=${encodeURIComponent(query)}`, {
        signal,
        schema: skillHubSearchResponseSchema,
      }),
  });
}
