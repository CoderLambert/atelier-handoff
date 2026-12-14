/**
 * @file 展示定时任务的运行历史记录时间线。
 * @implementation 提供全部/仅变化/仅失败筛选胶囊、默认收起的单行摘要条、展开态元信息与输出日志/执行脚本双页签切换。
 * @updated 2026-12-02T09:10:00-06:00
 */
import { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  FileText,
  Terminal,
  X,
} from 'lucide-react';
import type { ScheduledTaskRun, ScheduleExecutorKind } from '@shared/types';
import { Button } from '@components/ui/button';
import { useUiTranslation } from '@/i18n';

type RunFilter = 'all' | 'changed' | 'failed';
type InnerTab = 'output' | 'snapshot';

function measureText(text: string): { lines: number; bytes: number } {
  return {
    lines: text ? text.split(/\r?\n/u).length : 0,
    bytes: new TextEncoder().encode(text).length,
  };
}

function formatRelativeTime(iso: string, locale: string): string {
  const diffSec = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  const abs = Math.abs(diffSec);
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
  if (abs < 60) return rtf.format(-diffSec, 'second');
  if (abs < 3600) return rtf.format(-Math.round(diffSec / 60), 'minute');
  if (abs < 86400) return rtf.format(-Math.round(diffSec / 3600), 'hour');
  return rtf.format(-Math.round(diffSec / 86400), 'day');
}

function firstSummaryLine(entry: ScheduledTaskRun, fallback: string): string {
  const raw = entry.error || entry.stdout || entry.stderr || entry.skipReason || '';
  const line = raw
    .trim()
    .split(/\r?\n/u)
    .map((item) => item.trim())
    .find(Boolean);
  return line ? line.slice(0, 140) : fallback;
}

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
  const { t, locale } = useUiTranslation('schedules');
  const [filter, setFilter] = useState<RunFilter>('all');
  const [expandedIds, setExpandedIds] = useState<Set<string>>(
    () => new Set(runs[0] ? [runs[0].id] : []),
  );
  const [innerTabs, setInnerTabs] = useState<Record<string, InnerTab>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const latestRunId = runs[0]?.id;
  useEffect(() => {
    if (latestRunId) {
      setExpandedIds((prev) => (prev.size === 0 ? new Set([latestRunId]) : prev));
    }
  }, [latestRunId]);

  const formatTime = (iso: string) =>
    new Intl.DateTimeFormat(locale, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }).format(new Date(iso));

  const formatDuration = (durationMs: number) =>
    durationMs < 1000
      ? t('history.durationMs', { ms: durationMs })
      : t('history.durationSec', { sec: (durationMs / 1000).toFixed(1) });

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

  const copyOutput = async (entry: ScheduledTaskRun) => {
    const sections = [
      `Time: ${entry.createdAt}${entry.finishedAt ? ` -> ${entry.finishedAt}` : ''}`,
      `Status: ${entry.status}${entry.exitCode !== null ? ` (exit ${entry.exitCode})` : ''}`,
      entry.durationMs !== null ? `Duration: ${entry.durationMs}ms` : null,
      entry.outputHash ? `Output Hash: ${entry.outputHash}` : null,
      entry.stdout ? `\n--- stdout ---\n${entry.stdout}` : null,
      entry.stderr ? `\n--- stderr ---\n${entry.stderr}` : null,
      entry.error ? `\n--- error ---\n${entry.error}` : null,
    ].filter(Boolean);
    if (sections.length === 0) return;
    await navigator.clipboard?.writeText(sections.join('\n'));
    setCopiedId(entry.id);
    setTimeout(() => setCopiedId((prev) => (prev === entry.id ? null : prev)), 1800);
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
          {filteredRuns.map((entry) => {
            const isScriptRun =
              executorKind === 'script' || entry.exitCode !== null || entry.stderr !== null;
            const expanded = expandedIds.has(entry.id);
            const innerTab: InnerTab = innerTabs[entry.id] ?? 'output';
            const stdoutText = entry.stdout ?? '';
            const stderrText = entry.stderr ?? '';
            const hasStdout = stdoutText.trim().length > 0;
            const hasStderr = stderrText.trim().length > 0;
            const stdoutStats = measureText(stdoutText.trimEnd());
            const stderrStats = measureText(stderrText.trimEnd());
            const isFailed = entry.status === 'failed';
            const isCompleted = entry.status === 'completed';
            const summaryLine = firstSummaryLine(entry, t(`runStatus.${entry.status}`));

            return (
              <li
                key={entry.id}
                className={
                  expanded ? 'schedules-run-row schedules-run-row-open' : 'schedules-run-row'
                }
              >
                <button
                  type="button"
                  className="schedules-run-row-head"
                  aria-expanded={expanded}
                  onClick={() => toggleExpand(entry.id)}
                >
                  <span className="schedules-run-row-left">
                    <span
                      className={
                        isFailed
                          ? 'schedules-run-status-icon schedules-run-status-fail'
                          : isCompleted
                            ? 'schedules-run-status-icon schedules-run-status-ok'
                            : 'schedules-run-status-icon schedules-run-status-idle'
                      }
                      aria-hidden="true"
                    >
                      {isFailed ? (
                        <X className="size-3" />
                      ) : isCompleted ? (
                        <Check className="size-3" />
                      ) : (
                        <Clock className="size-3" />
                      )}
                    </span>
                    <span
                      className="schedules-run-reltime"
                      title={
                        entry.finishedAt
                          ? `${formatTime(entry.createdAt)} → ${formatTime(entry.finishedAt)}`
                          : formatTime(entry.createdAt)
                      }
                    >
                      {formatRelativeTime(entry.createdAt, locale)}
                    </span>
                    <span
                      className={
                        isFailed
                          ? 'schedules-run-summary schedules-run-summary-err'
                          : 'schedules-run-summary'
                      }
                    >
                      {summaryLine}
                    </span>
                  </span>

                  <span className="schedules-run-row-right">
                    {isScriptRun && isFailed && entry.exitCode !== null ? (
                      <span className="schedules-run-pill schedules-run-pill-err">
                        {t('history.exitCode', { code: entry.exitCode })}
                      </span>
                    ) : isScriptRun && entry.outputChanged === true ? (
                      <span className="schedules-run-pill schedules-run-pill-changed">
                        ● {t('history.outputChanged')}
                      </span>
                    ) : isScriptRun && entry.outputChanged === false ? (
                      <span className="schedules-run-muted-tag">
                        {t('history.outputUnchanged')}
                      </span>
                    ) : null}
                    {entry.durationMs !== null ? (
                      <span className="schedules-run-duration">
                        {formatDuration(entry.durationMs)}
                      </span>
                    ) : null}
                    {expanded ? (
                      <ChevronDown className="size-3.5 schedules-run-chevron" aria-hidden="true" />
                    ) : (
                      <ChevronRight className="size-3.5 schedules-run-chevron" aria-hidden="true" />
                    )}
                  </span>
                </button>

                {expanded ? (
                  <div className="schedules-run-detail">
                    <div className="schedules-run-meta-bar">
                      <div className="schedules-run-meta-items">
                        <span>
                          {formatTime(entry.createdAt)}
                          {entry.finishedAt ? ` → ${formatTime(entry.finishedAt)}` : ''}
                        </span>
                        <span>{t(`trigger.${entry.triggerKind}`)}</span>
                        {isScriptRun && entry.exitCode !== null ? (
                          <span className="schedules-history-hash">
                            {t('history.exitCode', { code: entry.exitCode })}
                          </span>
                        ) : null}
                        {entry.outputHash ? (
                          <span className="schedules-history-hash">
                            {t('history.hash', { hash: entry.outputHash.slice(0, 8) })}
                          </span>
                        ) : null}
                      </div>

                      <div className="schedules-run-meta-actions">
                        {!isScriptRun && entry.targetSessionId ? (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              if (entry.targetSessionId) onOpenSession(entry.targetSessionId);
                            }}
                          >
                            {t('actions.open')}
                            <ArrowUpRight className="size-3.5" aria-hidden="true" />
                          </Button>
                        ) : null}
                        {hasStdout || hasStderr || entry.error ? (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => void copyOutput(entry)}
                          >
                            {copiedId === entry.id ? (
                              <Check className="size-3" aria-hidden="true" />
                            ) : (
                              <Copy className="size-3" aria-hidden="true" />
                            )}
                            <span>
                              {copiedId === entry.id
                                ? t('remote.copied')
                                : t('history.copyFullLog')}
                            </span>
                          </Button>
                        ) : null}
                      </div>
                    </div>

                    <div className="schedules-run-inner-tabs" role="tablist">
                      <button
                        type="button"
                        role="tab"
                        aria-selected={innerTab === 'output'}
                        className={
                          innerTab === 'output'
                            ? 'schedules-run-inner-tab schedules-run-inner-tab-active'
                            : 'schedules-run-inner-tab'
                        }
                        onClick={() => setInnerTabs((prev) => ({ ...prev, [entry.id]: 'output' }))}
                      >
                        {t('history.tabOutput')}
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={innerTab === 'snapshot'}
                        className={
                          innerTab === 'snapshot'
                            ? 'schedules-run-inner-tab schedules-run-inner-tab-active'
                            : 'schedules-run-inner-tab'
                        }
                        onClick={() =>
                          setInnerTabs((prev) => ({ ...prev, [entry.id]: 'snapshot' }))
                        }
                      >
                        {isScriptRun ? t('history.tabScript') : t('history.tabPrompt')}
                      </button>
                    </div>

                    {innerTab === 'output' ? (
                      <div className="schedules-history-script-block">
                        {hasStdout ? (
                          <div className="schedules-history-output">
                            <span className="schedules-history-output-label">
                              {isScriptRun ? (
                                <Terminal className="size-3" aria-hidden="true" />
                              ) : (
                                <FileText className="size-3" aria-hidden="true" />
                              )}
                              <span>
                                {isScriptRun ? t('history.stdout') : t('history.aiResult')}
                                {' · '}
                                {t('history.linesBytes', {
                                  lines: stdoutStats.lines,
                                  bytes: stdoutStats.bytes,
                                })}
                                {entry.outputTruncated ? ` ${t('history.truncated')}` : ''}
                              </span>
                            </span>
                            <pre className="schedules-history-pre">{stdoutText}</pre>
                          </div>
                        ) : null}

                        {hasStderr ? (
                          <div className="schedules-history-output">
                            <span className="schedules-history-output-label schedules-history-output-label-err">
                              <Terminal className="size-3" aria-hidden="true" />
                              <span>
                                {t('history.stderr')}
                                {' · '}
                                {t('history.linesBytes', {
                                  lines: stderrStats.lines,
                                  bytes: stderrStats.bytes,
                                })}
                              </span>
                            </span>
                            <pre className="schedules-history-pre schedules-history-pre-err">
                              {stderrText}
                            </pre>
                          </div>
                        ) : null}

                        {!hasStdout && !hasStderr && entry.status === 'completed' ? (
                          <p className="schedules-muted">{t('history.noOutput')}</p>
                        ) : null}

                        {entry.error ? (
                          <p className="schedules-history-error" role="alert">
                            {entry.error}
                          </p>
                        ) : entry.skipReason ? (
                          <p className="schedules-muted">{entry.skipReason}</p>
                        ) : null}
                      </div>
                    ) : (
                      <pre className="schedules-history-command">{entry.promptSnapshot}</pre>
                    )}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
