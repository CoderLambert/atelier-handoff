/**
 * @file 触发所选工作树的分支对比 AI 预审检查。
 * @implementation 通过项目工作树 compare-ai-review 接口提交 baseRef/headRef，并用 Zod 校验返回的检查清单与上下文摘要。
 * @updated 2026-12-29T21:35:00-06:00
 */
import { useMutation } from '@tanstack/react-query';
import { z } from 'zod';
import { api } from '@/api/client';
import { gitSafeRef } from '@shared/git/git-workbench';
import { gitTreeUrl } from './keys';

export const compareAiReviewChecklistSeveritySchema = z.enum(['high', 'medium', 'info']);
export const compareAiReviewChecklistCategorySchema = z.enum([
  'security',
  'schema',
  'config',
  'tests',
  'scale',
  'general',
]);
export const compareAiReviewChecklistItemSchema = z.strictObject({
  id: z.string().min(1),
  severity: compareAiReviewChecklistSeveritySchema,
  category: compareAiReviewChecklistCategorySchema,
  title: z.string().min(1),
  detail: z.string().min(1),
  paths: z.array(z.string()),
});
export const compareAiReviewResponseSchema = z.strictObject({
  baseRef: gitSafeRef,
  headRef: gitSafeRef,
  ahead: z.number().int().nonnegative(),
  behind: z.number().int().nonnegative(),
  fileCount: z.number().int().nonnegative(),
  totalAdded: z.number().int().nonnegative(),
  totalRemoved: z.number().int().nonnegative(),
  checklist: z.array(compareAiReviewChecklistItemSchema),
  promptContext: z.string().max(12_000),
});

export type CompareAiReviewChecklistSeverity = z.infer<
  typeof compareAiReviewChecklistSeveritySchema
>;
export type CompareAiReviewChecklistItem = z.infer<typeof compareAiReviewChecklistItemSchema>;
export type CompareAiReviewResponse = z.infer<typeof compareAiReviewResponseSchema>;

export interface CompareAiReviewInput {
  baseRef: string;
  headRef: string;
  maxFiles?: number;
}

export function useGitCompareAiReview(projectId: string, treeId: string) {
  return useMutation({
    mutationFn: async (body: CompareAiReviewInput) =>
      await api(`${gitTreeUrl(projectId, treeId)}/compare-ai-review`, {
        method: 'POST',
        body,
        schema: compareAiReviewResponseSchema,
      }),
  });
}
