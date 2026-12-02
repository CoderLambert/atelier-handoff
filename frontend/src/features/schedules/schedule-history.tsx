/**
 * @file 展示定时任务的运行历史记录列表。
 * @implementation 展示完整时间链路（开始/结束/耗时/输出指纹）、分离展示标准输出(stdout)/标准错误(stderr)或 AI 执行结果，并支持折叠查看脚本/提示词快照与一键复制完整追踪日志。
 * @updated 2026-12-02T08:50:00-06:00
 */
import { useState } from 'react';
import { ArrowUpRight, Check, Clock, Copy, FileText, Terminal } from 'lucide-react';
import type { ScheduledTaskRun, ScheduleExecutorKind } from '@shared/types';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useUiTranslation } from '@/i18n';

function statusVariant(status: ScheduledTaskRun['status']) {
  switch (status) {
    case 'completed':
      return 'secondary' as const;
    case 'failed':
      return 'destructive' as const;
    default:
      return 'outline' as const;
  }
}

function measureText(text: string): { lines: number; bytes: number } {
  return {
    lines: text ? text.split(/\r?\n/u).length : 0,
    bytes: new TextEncoder().encode(text).length,
  };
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
  const [copiedId, setCopiedId] = useState<string | null>(null);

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
    <ul className="schedules-history-list">
      {runs.map((entry) => {
        const isScriptRun =
          executorKind === 'script' || entry.exitCode !== null || entry.stderr !== null;
        const stdoutText = entry.stdout ?? '';
        const stderrText = entry.stderr ?? '';
        const hasStdout = stdoutText.trim().length > 0;
        const hasStderr = stderrText.trim().length > 0;
        const stdoutStats = measureText(stdoutText.trimEnd());
        const stderrStats = measureText(stderrText.trimEnd());

        return (
          <li key={entry.id} className="schedules-history-item">
            <div className="schedules-history-head">
              <div className="schedules-history-time-group">
                <span className="schedules-history-time">
                  <Clock className="size-3.5" aria-hidden="true" />
                  {formatTime(entry.createdAt)}
                </span>
                {entry.finishedAt ? (
                  <span className="schedules-muted">
                    {t('history.finishedAt', { time: formatTime(entry.finishedAt) })}
                  </span>
                ) : null}
                {entry.outputHash ? (
                  <span className="schedules-history-hash">
                    {t('history.hash', { hash: entry.outputHash.slice(0, 8) })}
                  </span>
                ) : null}
              </div>

              <div className="schedules-history-badges">
                <Badge variant="outline">{t(`trigger.${entry.triggerKind}`)}</Badge>
                <Badge variant={statusVariant(entry.status)}>
                  {t(`runStatus.${entry.status}`)}
                </Badge>
                {isScriptRun && entry.exitCode !== null ? (
                  <Badge variant={entry.exitCode === 0 ? 'outline' : 'destructive'}>
                    {t('history.exitCode', { code: entry.exitCode })}
                  </Badge>
                ) : null}
                {entry.durationMs !== null ? (
                  <Badge variant="outline">{formatDuration(entry.durationMs)}</Badge>
                ) : null}
                {isScriptRun && entry.outputChanged !== null ? (
                  <Badge variant={entry.outputChanged ? 'default' : 'outline'}>
                    {entry.outputChanged
                      ? t('history.outputChanged')
                      : t('history.outputUnchanged')}
                  </Badge>
                ) : null}
                {!isScriptRun && entry.targetSessionId ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => onOpenSession(entry.targetSessionId!)}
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
                      {copiedId === entry.id ? t('remote.copied') : t('actions.copyOutput')}
                    </span>
                  </Button>
                ) : null}
              </div>
            </div>

            {hasStdout ? (
              <div className="schedules-history-output">
                <div className="schedules-history-output-bar">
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
                </div>
                <pre className="schedules-history-pre">{stdoutText}</pre>
              </div>
            ) : null}

            {hasStderr ? (
              <div className="schedules-history-output">
                <div className="schedules-history-output-bar">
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
                </div>
                <pre className="schedules-history-pre schedules-history-pre-err">{stderrText}</pre>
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

            <details className="schedules-history-snapshot-details">
              <summary className="schedules-history-snapshot-summary">
                {isScriptRun ? t('history.scriptSnapshot') : t('history.promptSnapshot')}
              </summary>
              <pre className="schedules-history-command">{entry.promptSnapshot}</pre>
            </details>
          </li>
        );
      })}
    </ul>
  );
}
