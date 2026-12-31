/**
 * @file 定义宿主规则复核所绑定的工作台范围和证据。
 * @implementation 每次操作前后校验当前项目与会话，本地复查沿用原始草稿和证据版本。
 * @updated 2027-01-01T01:34:00+08:00
 */
import type { RuleReviewDraft, RuleReviewPreview } from '@shared/memory/rule-review';
import { ApiError } from '@/api/client';
import type { usePreviewRule } from '@/use-query/memory/use-preview-rule';
import { workbenchPluginBridge } from '../workbench-bridge';

export type Snapshot = {
  projectId: string;
  draft: RuleReviewDraft;
  preview: RuleReviewPreview;
  original: string;
};

export class ReviewError extends Error {
  constructor(
    readonly key: 'review.stale' | 'review.context' | 'review.invalid' | 'review.invalidDraft',
  ) {
    super(key);
  }
}

export function failure(
  error: unknown,
):
  | ReviewError['key']
  | 'review.forbidden'
  | 'review.timeout'
  | 'review.unavailable'
  | 'review.failed'
  | 'review.busy' {
  if (error instanceof ReviewError) return error.key;
  if (error instanceof ApiError) {
    if (error.code === 'RULE_REVIEW_BUSY') return 'review.busy';
    if (error.status === 409) return 'review.stale';
    if (error.status === 403) return 'review.forbidden';
    if (error.code === 'RULE_REVIEW_TIMEOUT') return 'review.timeout';
    if (error.code === 'RULE_REVIEW_UNAVAILABLE') return 'review.unavailable';
    if (error.code === 'RULE_REVIEW_INVALID') return 'review.invalid';
  }
  return 'review.failed';
}

export function checkContext(projectId: string, draft: RuleReviewDraft, signal: AbortSignal) {
  signal.throwIfAborted();
  const context = workbenchPluginBridge.getActiveContext();
  if (context.projectId !== projectId || (context.sessionId ?? undefined) !== draft.sessionId)
    throw new ReviewError('review.context');
}

export function canSend(
  preview: RuleReviewPreview,
): preview is RuleReviewPreview & { model: string } {
  return !preview.sensitive && Boolean(preview.model) && preview.evidence.length > 0;
}

export async function recheck(
  snapshot: Snapshot,
  read: ReturnType<typeof usePreviewRule>,
  signal: AbortSignal,
) {
  const { projectId, draft, preview } = snapshot;
  checkContext(projectId, draft, signal);
  const current = await read(draft, signal);
  checkContext(projectId, draft, signal);
  if (!canSend(current) || current.revision !== preview.revision || current.model !== preview.model)
    throw new ReviewError('review.stale');
}
