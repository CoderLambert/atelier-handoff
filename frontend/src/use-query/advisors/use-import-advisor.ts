/**
 * @file 保存导入的专家顾问 Markdown 到个人或项目目录。
 * @implementation 调用 POST /api/advisors/import，成功后自动失效 advisorKeys.all 缓存刷新目录。
 * @updated 2026-12-11T06:04:00-08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { AdvisorImportInput, AdvisorImportResponse } from '@shared/advisors';
import { api } from '@/api/client';
import { advisorKeys } from './keys';

export function useImportAdvisor() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: AdvisorImportInput) =>
      api<AdvisorImportResponse>('/api/advisors/import', {
        method: 'POST',
        body: input,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: advisorKeys.all });
    },
  });
}
