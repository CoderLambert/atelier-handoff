/**
 * @file 管理原生草稿预览与一次性确认变更。
 * @implementation 禁止自动重试或离线排队，项目落盘后失效所有模式目录，不缓存未提交的正文和票据。
 * @updated 2026-12-31T22:23:00+08:00
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { applyDraft, previewDraft, type DraftInput, type DraftPreview } from '@/api/subagents';
import { subagentProjectKey } from './use-project-subagents';

export type ReviewedDraft = { input: DraftInput; preview: DraftPreview };
const readTools = new Set(['Read', 'Glob', 'Grep']);
export function canApply({ input, preview }: ReviewedDraft) {
  return (
    input.scope === 'project' &&
    preview.conflictsChecked &&
    Boolean(preview.confirmationId && preview.digest) &&
    preview.target === `.claude/agents/${input.file}` &&
    preview.warnings.length === 0 &&
    preview.tools.length > 0 &&
    (input.draft.kind !== 'fields' ||
      !input.draft.tools ||
      input.draft.tools.every((tool) => readTools.has(tool))) &&
    preview.tools.every((tool) => readTools.has(tool))
  );
}

export function useDraftMutations(projectId: string) {
  const client = useQueryClient();
  const options = { gcTime: 0, retry: false, networkMode: 'always' } as const;
  const preview = useMutation({
    ...options,
    mutationKey: ['subagents', projectId, 'preview'],
    mutationFn: ({ input, signal }: { input: DraftInput; signal: AbortSignal }) =>
      previewDraft(projectId, input, signal),
  });
  const apply = useMutation({
    ...options,
    mutationKey: ['subagents', projectId, 'apply'],
    mutationFn: ({ review, signal }: { review: ReviewedDraft; signal: AbortSignal }) => {
      const {
        input,
        preview: { digest, confirmationId },
      } = review;
      if (!confirmationId || !canApply(review)) throw new Error('SUBAGENT_CONFIRMATION_REQUIRED');
      return applyDraft(projectId, input, digest, confirmationId, signal);
    },
    // An interrupted request can already have committed. Refresh reads only.
    onSettled: () => {
      void client.invalidateQueries({ queryKey: subagentProjectKey(projectId) });
    },
  });
  return { preview, apply };
}
