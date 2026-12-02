/**
 * @file 展示定时任务的运行历史记录列表。
 * @implementation 支持 AI 任务会话跳转与脚本任务退出码、耗时、变更状态及 stdout/stderr 日志展示。
 * @updated 2026-12-02T07:25:00-06:00
 */
import { useState } from 'react';
import { ArrowUpRight, Check, Clock, Copy, Terminal } from 'lucide-react';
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
    const text = [entry.stdout, entry.stderr].filter(Boolean).join('\n--- stderr ---\n');
    if (!text) return;
    await navigator.clipboard?.writeText(text);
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
          executorKind === 'script' ||
          entry.exitCode !== null ||
          entry.stdout !== null ||
          entry.stderr !== null;
        const hasOutput = Boolean(entry.stdout?.trim() || entry.stderr?.trim());

        return (
          <li key={entry.id} className="schedules-history-item">
            <div className="schedules-history-head">
              <span className="schedules-history-time">
                <Clock className="size-3.5" aria-hidden="true" />
                {formatTime(entry.createdAt)}
              </span>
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
                {isScriptRun && entry.durationMs !== null ? (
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
              </div>
            </div>

            {isScriptRun ? (
              <div className="schedules-history-script-block">
                <pre className="schedules-history-command">{entry.promptSnapshot}</pre>
                {hasOutput ? (
                  <div className="schedules-history-output">
                    <div className="schedules-history-output-bar">
                      <span className="schedules-history-output-label">
                        <Terminal className="size-3" aria-hidden="true" />
                        <span>
                          {entry.stdout?.trim() ? t('history.stdout') : t('history.stderr')}
                          {entry.outputTruncated ? ` ${t('history.truncated')}` : ''}
                        </span>
                      </span>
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
                    </div>
                    {entry.stdout?.trim() ? (
                      <pre className="schedules-history-pre">{entry.stdout}</pre>
                    ) : null}
                    {entry.stderr?.trim() ? (
                      <pre className="schedules-history-pre schedules-history-pre-err">
                        {entry.stderr}
                      </pre>
                    ) : null}
                  </div>
                ) : entry.status === 'completed' ? (
                  <p className="schedules-muted">{t('history.noOutput')}</p>
                ) : null}
              </div>
            ) : (
              <p className="schedules-history-prompt">{entry.promptSnapshot}</p>
            )}

            {entry.error ? (
              <p className="schedules-history-error" role="alert">
                {entry.error}
              </p>
            ) : entry.skipReason ? (
              <p className="schedules-muted">{entry.skipReason}</p>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
