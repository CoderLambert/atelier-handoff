/**
 * @file 管理当前项目浏览器内的波次任务队列。
 * @implementation 在预填模式优先恢复缺失的任务页面，保持并发上限及取消边界。
 * @updated 2027-01-02T14:09:40+08:00
 */
import { useEffect, useRef, useState } from 'react';
import { useRefreshWaveDetail } from '@/use-query/branch-orchestration/use-branch-wave-detail';
import type { DesktopBrowserBridge, DesktopBrowserState } from '@shared/desktop/browser';
import type { BranchWaveState } from './use-branch-wave-state';

import { missingPrefills, planCloudQueue } from './cloud-queue';

export interface UseWaveCloudActionsInput {
  projectId: string;
  state?: DesktopBrowserState;
  bridge: DesktopBrowserBridge;
  onStatusChange?: (message: string | null) => void;
  waveState: BranchWaveState;
}

function waitForSlot(signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    function done() {
      clearTimeout(timer);
      signal.removeEventListener('abort', done);
      resolve();
    }
    const timer = setTimeout(done, 4000);
    signal.addEventListener('abort', done, { once: true });
  });
}

export function useCloudQueue({
  projectId,
  state,
  bridge,
  waveState,
  onStatusChange,
}: UseWaveCloudActionsInput) {
  const { t, detail, eligibleCloudTasks, launchCloud, launchMode, setOpen, setLocalError } =
    waveState;
  const refresh = useRefreshWaveDetail(projectId);
  const [limit, setLimit] = useState(6);
  const [progress, setProgress] = useState<string | null>(null);
  const current = useRef<AbortController | null>(null);
  const browser = useRef(state);
  useEffect(() => {
    browser.current = state;
  }, [state]);
  useEffect(
    () => () => {
      current.current?.abort();
      current.current = null;
    },
    [projectId],
  );
  function stop() {
    current.current?.abort();
    current.current = null;
    setProgress(null);
    onStatusChange?.(t('branchWaves.queueStopped'));
  }
  const restore =
    state?.projectId === projectId && detail
      ? missingPrefills(detail.tasks, state.tabs, launchMode)
      : [];
  async function start() {
    if (current.current || !detail || !state || launchCloud.isPending) return;
    const controller = new AbortController();
    current.current = controller;
    const { signal } = controller;
    const waveId = detail.wave.id;
    let waiting = [
      ...restore,
      ...eligibleCloudTasks.map(({ id, updatedAt }) => ({ id, updatedAt })),
    ];
    const launched = new Map<string, string>();
    let dispatched = 0;
    const total = waiting.length;
    function report(text: string) {
      setProgress(text);
      onStatusChange?.(text);
    }
    setOpen(false);
    setLocalError(null);
    report(t('cloudSessions.launchingStatus'));
    try {
      while (waiting.length && !signal.aborted) {
        const latest = await refresh(waveId);
        if (signal.aborted) return;
        if (!['planning', 'active'].includes(latest.wave.status))
          throw new Error(t('branchWaves.queueChanged'));
        const live = browser.current;
        if (!live || live.projectId !== projectId) throw new Error(t('branchWaves.queueChanged'));
        const plan = planCloudQueue(latest.tasks, waiting, launched, live, limit);
        if (plan.pending.length !== waiting.length) throw new Error(t('branchWaves.queueChanged'));
        const summary = t('branchWaves.queueProgress', {
          count: waiting.length,
          active: plan.occupied,
          limit,
        });
        if (!live.transferring && !live.busy) {
          for (const tab of plan.release) {
            if (signal.aborted) return;
            await bridge.command(projectId, 'release-wave-tab', tab.tabId, tab.sessionUrl);
          }
          if (signal.aborted) return;
          if (plan.batch.length) {
            const batch = plan.batch;
            report(
              t('branchWaves.queueSending', {
                count: batch.length,
                waiting: waiting.length - batch.length,
              }),
            );
            const response = await launchCloud.mutateAsync({
              waveId,
              existingTabIds: live.tabs.map((tab) => tab.id),
              payload: {
                providerId: 'gemini-web',
                sessionKind: 'task',
                mode: launchMode,
                staggerMs: 2000,
                taskIds: batch.map((v) => v.id),
                queue: { limit, versions: batch },
              },
            });
            if (signal.aborted) return;
            for (const v of batch) {
              const task = response.detail.tasks.find((row) => row.id === v.id);
              const result = response.results.find((row) => row.branchName === task?.branchName);
              if (!result?.tabId || !['prefilled', 'sent'].includes(result.status))
                throw new Error(result?.message || t('branchWaves.queueChanged'));
              launched.set(v.id, result.tabId);
            }
            const first = response.results[0]?.tabId;
            if (!dispatched && first && !browser.current?.control)
              await bridge.command(projectId, 'select-tab', first);
            if (signal.aborted) return;
            dispatched += batch.length;
            waiting = waiting.filter((v) => !batch.includes(v));
            if (!waiting.length) break;
            report(
              t('branchWaves.queueProgress', {
                count: waiting.length,
                active: plan.occupied + batch.length,
                limit,
              }),
            );
            await waitForSlot(signal);
            continue;
          }
        }
        report(
          summary +
            ' · ' +
            t(
              plan.blocked
                ? 'branchWaves.queueDependencies'
                : live.tabs.length >= 8
                  ? 'branchWaves.queueTabs'
                  : 'branchWaves.queueWaiting',
            ),
        );
        await waitForSlot(signal);
      }
      if (!signal.aborted) onStatusChange?.(t('branchWaves.queueDone', { count: total }));
    } catch (error) {
      if (signal.aborted) return;
      const message = error instanceof Error ? error.message : String(error);
      setLocalError(message, waveId);
      onStatusChange?.(t('cloudSessions.launchFailed', { message }));
    } finally {
      if (current.current === controller) {
        current.current = null;
        setProgress(null);
      }
    }
  }
  return { limit, setLimit, start, stop, progress, restoreCount: restore.length };
}
