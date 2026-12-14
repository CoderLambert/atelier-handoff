/**
 * @file 保存导入的专家顾问 Markdown 到个人或项目目录。
 * @implementation 调用 POST /api/advisors/import，成功后同步写入 catalog 缓存并触发失效刷新，避免自动挂载瞬间被旧缓存清空。
 * @updated 2026-12-14T05:20:00-08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  advisorImportResponseSchema,
  mergeImportedAdvisorIntoCatalog,
  type AdvisorCatalogResponse,
  type AdvisorImportInput,
} from '@shared/advisors';
import { api } from '@/api/client';
import { advisorKeys } from './keys';

export function useImportAdvisor() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: AdvisorImportInput) =>
      api('/api/advisors/import', {
        method: 'POST',
        body: input,
        schema: advisorImportResponseSchema,
      }),
    onSuccess: (result) => {
      for (const [queryKey, cached] of queryClient.getQueriesData<AdvisorCatalogResponse>({
        queryKey: ['advisors', 'catalog'],
      })) {
        const isWorkspaceFree = Array.isArray(queryKey) && queryKey[2] === 'workspace-free';
        const next = mergeImportedAdvisorIntoCatalog(cached, result.item, isWorkspaceFree);
        if (next && next !== cached) {
          queryClient.setQueryData(queryKey, next);
        }
      }
      void queryClient.invalidateQueries({ queryKey: advisorKeys.all });
    },
  });
}
