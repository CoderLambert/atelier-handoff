/**
 * @file 查询交付物分页列表。
 * @implementation 按项目、会话和分页条件构造可取消查询，未提供筛选条件时跳过请求。
 * @updated 2026-12-25T18:42:00-08:00
 */
import { queryOptions, skipToken, useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import { artifactSchema } from '@shared/types';
import { api } from '@/api/client';
import { artifactKeys, type ArtifactListFilters } from './keys';

const artifactPageSchema = z.object({
  items: z.array(artifactSchema),
  total: z.number(),
  nextOffset: z.number().nullable(),
});

export const artifactsQuery = (filters: ArtifactListFilters | undefined) =>
  queryOptions({
    queryKey: artifactKeys.list(filters),
    meta: { refreshOnSseReconnect: true },
    queryFn: !filters
      ? skipToken
      : ({ signal }) => {
          const query = new URLSearchParams({
            limit: String(filters.limit),
            offset: String(filters.offset),
          });
          if (filters.projectId) query.set('projectId', filters.projectId);
          if (filters.sessionId) query.set('sessionId', filters.sessionId);
          return api(`/api/artifacts?${query}`, { signal, schema: artifactPageSchema });
        },
    retry: false,
    staleTime: 0,
  });

export function useArtifacts(filters: ArtifactListFilters | undefined) {
  return useQuery(artifactsQuery(filters));
}
