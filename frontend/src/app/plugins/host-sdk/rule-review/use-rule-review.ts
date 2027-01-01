/**
 * @file 编排本地规则预览、单次授权复核及草稿采用。
 * @implementation 用可取消请求绑定工作台上下文与预览版本，拒绝过期回复、无来源判断和重入提交。
 * @updated 2027-01-01T01:34:00+08:00
 */
import { useLayoutEffect, useRef, useState } from 'react';
import {
  ruleReviewDraftSchema,
  type RuleReviewProps,
  type RuleReviewResult,
} from '@shared/memory/rule-review';
import { usePreviewRule } from '@/use-query/memory/use-preview-rule';
import { useReviewRule } from '@/use-query/memory/use-review-rule';
import { workbenchPluginBridge } from '../workbench-bridge';
import { ReviewError, canSend, checkContext, failure, recheck, type Snapshot } from './evidence';

type Stage =
  | { kind: 'closed' | 'reading' | 'running' }
  | { kind: 'error'; error: ReturnType<typeof failure> }
  | { kind: 'preview'; snapshot: Snapshot }
  | {
      kind: 'result';
      snapshot: Snapshot;
      result: RuleReviewResult;
      checking: boolean;
      retryError?: ReturnType<typeof failure>;
    };

export function useRuleReview(
  props: RuleReviewProps,
  locale: 'en' | 'zh',
  adopt: (snapshot: Snapshot, value: string, note: boolean) => void,
) {
  const { projectId, id, title, content, disabled } = props;
  const read = usePreviewRule(projectId);
  const { mutateAsync, reset } = useReviewRule(projectId);
  const [stage, setStage] = useState<Stage>({ kind: 'closed' });
  const current = useRef<AbortController | null>(null);
  useLayoutEffect(
    () => () => {
      current.current?.abort();
    },
    [],
  );

  async function run(task: (signal: AbortSignal) => Promise<void>) {
    if (disabled || current.current) return;
    const controller = new AbortController();
    current.current = controller;
    try {
      await task(controller.signal);
    } catch (error) {
      if (controller.signal.aborted) return;
      const reason = failure(error);
      if (
        stage.kind === 'result' &&
        (reason === 'review.failed' ||
          reason === 'review.unavailable' ||
          reason === 'review.timeout')
      ) {
        setStage({ ...stage, checking: false, retryError: reason });
      } else setStage({ kind: 'error', error: reason });
    } finally {
      if (current.current === controller) current.current = null;
    }
  }
  function close() {
    current.current?.abort();
    current.current = null;
    reset();
    setStage({ kind: 'closed' });
  }
  function preview() {
    void run(async (signal) => {
      const { sessionId } = workbenchPluginBridge.getActiveContext();
      const parsed = ruleReviewDraftSchema.safeParse({
        sessionId: sessionId ?? undefined,
        id,
        title,
        content,
        locale,
      });
      if (!parsed.success) throw new ReviewError('review.invalidDraft');
      const draft = parsed.data;
      checkContext(projectId, draft, signal);
      setStage({ kind: 'reading' });
      const data = await read(draft, signal);
      checkContext(projectId, draft, signal);
      setStage({
        kind: 'preview',
        snapshot: { projectId, draft, preview: data, original: content },
      });
    });
  }
  function send() {
    if (stage.kind !== 'preview' || !canSend(stage.snapshot.preview)) return;
    const { snapshot } = stage;
    const { draft, preview } = snapshot;
    void run(async (signal) => {
      checkContext(projectId, draft, signal);
      setStage({ kind: 'running' });
      const result = await mutateAsync({
        request: { draft, revision: preview.revision, confirmed: true },
        signal,
      });
      checkContext(projectId, draft, signal);
      if (result.revision !== preview.revision) throw new ReviewError('review.stale');
      if (
        result.findings.some(
          (finding) => !preview.evidence.some((item) => item.id === finding.evidenceId),
        )
      )
        throw new ReviewError('review.invalid');
      setStage({ kind: 'result', snapshot, result, checking: false });
    });
  }
  function apply(value: string, note: boolean) {
    if (stage.kind !== 'result' || !value.trim() || value.length > 2000) return;
    void run(async (signal) => {
      setStage({ ...stage, checking: true, retryError: undefined });
      await recheck(stage.snapshot, read, signal);
      checkContext(projectId, stage.snapshot.draft, signal);
      adopt(stage.snapshot, value, note);
    });
  }
  return { stage, close, preview, send, apply };
}
