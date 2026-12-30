/**
 * @file 代码片段列表与详情的 TanStack Query 查询 Hook。
 * @implementation 声明 meta.refreshOnSseReconnect 确保 SSE 重连后自动刷新四源合并状态。
 * @updated 2026-12-30T15:55:00+08:00
 */
import { useQuery } from '@tanstack/react-query';
import type { SnippetPackSourceLayer } from '@shared/editor-extensions';
import { getSnippetPack, listSnippetPacks } from '@/api/snippets';
import { snippetKeys } from './keys';

export function useSnippetPacks(projectId?: string | null, enabled = true) {
  return useQuery({
    queryKey: snippetKeys.packs(projectId),
    queryFn: ({ signal }) => listSnippetPacks(projectId, signal),
    enabled,
    staleTime: 30_000,
    meta: { refreshOnSseReconnect: true },
  });
}

export function useSnippetPackDetail(
  layer: SnippetPackSourceLayer | null,
  packId: string | null,
  projectId?: string | null,
  enabled = true,
) {
  return useQuery({
    queryKey:
      layer && packId
        ? snippetKeys.detail(layer, packId, projectId)
        : (['snippets', 'detail', 'none'] as const),
    queryFn: ({ signal }) => {
      if (!layer || !packId) {
        throw new Error('Missing layer or packId');
      }
      return getSnippetPack(layer, packId, projectId, signal);
    },
    enabled: enabled && Boolean(layer) && Boolean(packId),
    staleTime: 15_000,
    meta: { refreshOnSseReconnect: true },
  });
}
