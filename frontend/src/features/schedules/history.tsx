/**
 * @file 展示定时任务的运行历史记录时间线。
 * @implementation 提供全部/仅变化/仅失败筛选胶囊、自动展开最新运行中记录，并委托 ScheduleRunRow 渲染单条实时日志与历史详情。
 * @updated 2026-12-29T04:12:00-08:00
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ScheduledTaskRun, ScheduleExecutorKind } from '@shared/types';
import { useUiTranslation } from '@/i18n';
import { ScheduleRunRow, type InnerTab } from './history-row';
import type { LiveScriptOutputSnapshot } from './live-output-store';

type RunFilter = 'all' | 'changed' | 'failed';

export function ScheduleHistory({
  runs,
  loading,
  executorKind = 'agent',
  onOpenSession,
}: {
  runs: readonly ScheduledTaskRun[];
  loading: boolean;
  executorKind?: ScheduleExecutorKind;
  onOpenSession: (sessionId: string) => void;
}) {
  const { t } = useUiTranslation('schedules');
  const [filter, setFilter] = useState<RunFilter>('all');
  const [expandedIds, setExpandedIds] = useState<Set<string>>(
    () => new Set(runs[0] ? [runs[0].id] : []),
  );
  const [innerTabs, setInnerTabs] = useState<Record<string, InnerTab>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current !== null) {
        clearTimeout(copiedTimerRef.current);
        copiedTimerRef.current = null;
      }
    };
  }, []);

  const latestRunId = runs[0]?.id;
  const latestRunStatus = runs[0]?.status;
  useEffect(() => {
    if (!latestRunId) return;
    setExpandedIds((prev) => {
      if (latestRunStatus === 'dispatched') {
        if (prev.has(latestRunId)) return prev;
        const next = new Set(prev);
        next.add(latestRunId);
        return next;
      }
      return prev.size === 0 ? new Set([latestRunId]) : prev;
    });
  }, [latestRunId, latestRunStatus]);

  const changedCount = useMemo(
    () => runs.filter((entry) => entry.outputChanged === true).length,
    [runs],
  );
  const failedCount = useMemo(
    () => runs.filter((entry) => entry.status === 'failed').length,
    [runs],
  );
  const filteredRuns = useMemo(() => {
    if (filter === 'changed') return runs.filter((entry) => entry.outputChanged === true);
    if (filter === 'failed') return runs.filter((entry) => entry.status === 'failed');
    return runs;
  }, [filter, runs]);

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const copyOutput = async (entry: ScheduledTaskRun, live: LiveScriptOutputSnapshot | null) => {
    const stdout = entry.status === 'dispatched' ? (live?.stdout ?? entry.stdout) : entry.stdout;
    const stderr = entry.status === 'dispatched' ? (live?.stderr ?? entry.stderr) : entry.stderr;
    const sections = [
      `Time: ${entry.createdAt}${entry.finishedAt ? ` -> ${entry.finishedAt}` : ''}`,
      `Status: ${entry.status}${entry.exitCode !== null ? ` (exit ${entry.exitCode})` : ''}`,
      entry.durationMs !== null ? `Duration: ${entry.durationMs}ms` : null,
      entry.outputHash ? `Output Hash: ${entry.outputHash}` : null,
      stdout ? `\n--- stdout ---\n${stdout}` : null,
      stderr ? `\n--- stderr ---\n${stderr}` : null,
      entry.error ? `\n--- error ---\n${entry.error}` : null,
    ].filter(Boolean);
    if (sections.length === 0) return;
    try {
      await navigator.clipboard?.writeText(sections.join('\n'));
      setCopiedId(entry.id);
      if (copiedTimerRef.current !== null) {
        clearTimeout(copiedTimerRef.current);
      }
      copiedTimerRef.current = setTimeout(() => {
        copiedTimerRef.current = null;
        setCopiedId((prev) => (prev === entry.id ? null : prev));
      }, 1800);
    } catch {
      // Ignore clipboard permission errors in restricted contexts.
    }
  };

  if (loading && runs.length === 0) {
    return <p className="schedules-muted">…</p>;
  }
  if (runs.length === 0) {
    return <p className="schedules-muted">{t('meta.historyEmpty')}</p>;
  }

  return (
    <div className="schedules-history-wrap">
      <div className="schedules-run-filters" role="group" aria-label={t('tabs.history')}>
        <button
          type="button"
          className={
            filter === 'all'
              ? 'schedules-run-filter schedules-run-filter-active'
              : 'schedules-run-filter'
          }
          onClick={() => setFilter('all')}
        >
          {t('history.filterAll', { count: runs.length })}
        </button>
        {executorKind === 'script' ? (
          <button
            type="button"
            className={
              filter === 'changed'
                ? 'schedules-run-filter schedules-run-filter-active'
                : 'schedules-run-filter'
            }
            onClick={() => setFilter('changed')}
          >
            {t('history.filterChanged', { count: changedCount })}
          </button>
        ) : null}
        <button
          type="button"
          className={
            filter === 'failed'
              ? 'schedules-run-filter schedules-run-filter-active'
              : 'schedules-run-filter'
          }
          onClick={() => setFilter('failed')}
        >
          {t('history.filterFailed', { count: failedCount })}
        </button>
      </div>

      {filteredRuns.length === 0 ? (
        <p className="schedules-muted">{t('history.filterEmpty')}</p>
      ) : (
        <ul className="schedules-history-list">
          {filteredRuns.map((entry) => (
            <ScheduleRunRow
              key={entry.id}
              entry={entry}
              executorKind={executorKind}
              expanded={expandedIds.has(entry.id)}
              innerTab={innerTabs[entry.id] ?? 'output'}
              copied={copiedId === entry.id}
              onToggleExpand={() => toggleExpand(entry.id)}
              onSelectInnerTab={(nextTab) =>
                setInnerTabs((prev) => ({ ...prev, [entry.id]: nextTab }))
              }
              onCopyOutput={(target, live) => void copyOutput(target, live)}
              onOpenSession={onOpenSession}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
