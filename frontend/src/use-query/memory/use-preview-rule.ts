/**
 * @file 按需查询本地规则证据和版本。
 * @implementation 每次预览、采用与保存独立查询，取消与卸载终止请求，不复用旧结果。
 * @updated 2027-01-01T01:33:00+08:00
 */
import { useQueryClient } from '@tanstack/react-query';
import type { RuleReviewDraft } from '@shared/memory/rule-review';
import { api } from '@/api/client';
import { ruleReviewPreviewResponseSchema } from '@/api/rule-review';
import { memoryKeys } from './keys';

export function usePreviewRule(projectId: string) {
  const client = useQueryClient();
  return (draft: RuleReviewDraft, signal: AbortSignal) =>
    client.fetchQuery({
      queryKey: memoryKeys.rulePreview(projectId, draft.sessionId, crypto.randomUUID()),
      queryFn: ({ signal: querySignal }) =>
        api(`/api/projects/${encodeURIComponent(projectId)}/memory-review/preview`, {
          method: 'POST',
          body: draft,
          signal: AbortSignal.any([querySignal, signal]),
          schema: ruleReviewPreviewResponseSchema,
        }),
      networkMode: 'always',
      retry: false,
      gcTime: 0,
      staleTime: 0,
    });
}
