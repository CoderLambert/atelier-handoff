/**
 * @file 管理用户显式触发的片段与 Diff 预览，不重试、不离线排队。
 * @implementation 每次点击把当前不可变输入快照关联到独立版本；切换时同步撤销，取消后脱离旧 mutation，防止迟到结果覆盖新请求。
 * @updated 2026-12-31T22:57:00+08:00
 */
import { useLayoutEffect, useRef } from 'react';
import { useMutation } from '@tanstack/react-query';
import type { SubagentOperationInput } from '@shared/subagents/operations';
import {
  ExpiredOperationError,
  InvalidOperationInputError,
  invokeSubagentOperation,
} from '@/api/subagent-operations';

type WithoutVersion<T> = T extends SubagentOperationInput ? Omit<T, 'objectVersion'> : never;
type Preview = WithoutVersion<SubagentOperationInput>;

interface Invocation {
  projectId: string;
  source: Preview;
  baseline: string;
  signal: AbortSignal;
}

// Callers memoize source with all draft dependencies, including unsent local edits.
export function useSubagentPreview(projectId: string, source: Preview, baseline: string) {
  const active = useRef<AbortController | null>(null);
  const mutation = useMutation({
    networkMode: 'always',
    retry: false,
    gcTime: 0,
    mutationFn: (invocation: Invocation) =>
      invokeSubagentOperation(
        invocation.projectId,
        { ...invocation.source, objectVersion: `${invocation.baseline}:${crypto.randomUUID()}` },
        AbortSignal.any([invocation.signal, AbortSignal.timeout(180_000)]),
      ),
  });
  useLayoutEffect(
    () => () => {
      active.current?.abort();
      active.current = null;
    },
    [projectId, source, baseline],
  );

  const sent = mutation.variables;
  const expired = Boolean(
    sent &&
    (sent.projectId !== projectId ||
      sent.source !== source ||
      sent.baseline !== baseline ||
      sent.signal.aborted ||
      mutation.error instanceof ExpiredOperationError),
  );
  const pending = !expired && mutation.isPending;
  function start() {
    if (!projectId || pending || active.current) return;
    const controller = new AbortController();
    active.current = controller;
    mutation.mutate(
      { projectId, source, baseline, signal: controller.signal },
      {
        onSettled: () => {
          if (active.current === controller) active.current = null;
        },
      },
    );
  }
  function clear() {
    active.current?.abort();
    active.current = null;
    mutation.reset();
  }
  return {
    start,
    clear,
    pending,
    expired,
    invalid: !expired && mutation.error instanceof InvalidOperationInputError,
    failed: !expired && mutation.isError,
    result: expired ? undefined : mutation.data,
  };
}
