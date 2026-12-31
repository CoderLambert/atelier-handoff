/**
 * @file 在规则建议采用后向项目记忆表单安装保存前检查。
 * @implementation 复查原始证据且独立于已编辑的建议草稿；仅用户显式放弃时恢复原文并释放保护。
 * @updated 2027-01-01T01:34:00+08:00
 */
import { useLayoutEffect, useRef, useState } from 'react';
import type { RuleReviewProps } from '@shared/memory/rule-review';
import { usePreviewRule } from '@/use-query/memory/use-preview-rule';
import { workbenchPluginBridge } from '../workbench-bridge';
import { checkContext, failure, recheck, type Snapshot } from './evidence';

export function useReviewGuard({ projectId, title, content, onApply, bindGuard }: RuleReviewProps) {
  const read = usePreviewRule(projectId);
  const [applied, setApplied] = useState<{ snapshot: Snapshot; note: boolean }>();
  const [error, setError] = useState<ReturnType<typeof failure>>();
  const [checking, setChecking] = useState(false);
  const active = useRef<Snapshot | null>(null);
  const pending = useRef<AbortController | null>(null);
  useLayoutEffect(
    () => () => {
      active.current = null;
    },
    [],
  );
  useLayoutEffect(
    () => () => {
      pending.current?.abort();
    },
    [title, content],
  );
  function adopt(snapshot: Snapshot, value: string, note: boolean) {
    active.current = snapshot;
    bindGuard(async () => {
      if (active.current !== snapshot || pending.current) return false;
      const controller = new AbortController();
      pending.current = controller;
      setChecking(true);
      try {
        await recheck(snapshot, read, controller.signal);
        checkContext(projectId, snapshot.draft, controller.signal);
        if (active.current !== snapshot) return false;
        setError(undefined);
        return true;
      } catch (error) {
        if (active.current === snapshot)
          setError(controller.signal.aborted ? 'review.stale' : failure(error));
        return false;
      } finally {
        pending.current = null;
        if (active.current === snapshot) setChecking(false);
      }
    });
    setApplied({ snapshot, note });
    onApply(value, note);
  }
  function discard() {
    if (!applied || pending.current) return;
    if (workbenchPluginBridge.getActiveContext().projectId !== projectId) {
      setError('review.context');
      return;
    }
    active.current = null;
    bindGuard(null);
    setApplied(undefined);
    setError(undefined);
    onApply(applied.snapshot.original, false);
  }
  return { applied, error, checking, adopt, discard };
}
