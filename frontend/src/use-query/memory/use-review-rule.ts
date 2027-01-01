/**
 * @file 发送一次已确认的网关规则复核。
 * @implementation 以预览版本绑定确认请求，透传取消信号，禁用重试和断线恢复补发。
 * @updated 2027-01-01T01:33:00+08:00
 */
import { useMutation } from '@tanstack/react-query';
import type { RuleReviewRequest } from '@shared/memory/rule-review';
import { api } from '@/api/client';
import { ruleReviewResultResponseSchema } from '@/api/rule-review';

export function useReviewRule(projectId: string) {
  return useMutation({
    mutationFn: ({ request, signal }: { request: RuleReviewRequest; signal: AbortSignal }) =>
      api(`/api/projects/${encodeURIComponent(projectId)}/memory-review/analyze`, {
        method: 'POST',
        body: request,
        signal,
        schema: ruleReviewResultResponseSchema,
      }),
    networkMode: 'always',
    retry: false,
    gcTime: 0,
  });
}
