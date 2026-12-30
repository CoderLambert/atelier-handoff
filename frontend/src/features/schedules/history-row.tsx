/**
 * @file 渲染单条定时任务运行记录行及运行中脚本的实时流式输出区。
 * @implementation 仅对 dispatched 运行记录订阅外部 live-output-store 与晚打开快照补齐，支持自动滚底、手动上滚暂停与一键回底按钮，隔离高频更新并保持渲染纯度。
 * @updated 2026-12-29T22:40:00-08:00
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  FileText,
  Loader2,
  Terminal,
  X,
} from 'lucide-react';
import type { ScheduledTaskRun, ScheduleExecutorKind } from '@shared/types';
import { Button } from '@components/ui/button';
import { useUiTranslation } from '@/i18n';
import { useLiveScriptOutput } from '@/use-query/schedules/use-live-script-output';
import {
  hydrateLiveScriptOutput,
  useLiveScriptOutputSnapshot,
  type LiveScriptOutputSnapshot,
} from './live-output-store';
import { AppTooltip } from '@components/ui/tooltip';

export type InnerTab = 'output' | 'snapshot';

const AUTO_FOLLOW_THRESHOLD_PX = 24;
const textEncoder = new TextEncoder();

function measureText(text: string): { lines: number; bytes: number } {
  return {
    lines: text ? text.split(/\r?\n/u).length : 0,
    bytes: textEncoder.encode(text).length,
  };
}

function formatRelativeTime(iso: string, locale: string, nowMs: number): string {
  const diffSec = Math.round((nowMs - new Date(iso).getTime()) / 1000);
  const abs = Math.abs(diffSec);
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
  if (abs < 60) return rtf.format(-diffSec, 'second');
  if (abs < 3600) return rtf.format(-Math.round(diffSec / 60), 'minute');
  if (abs < 86400) return rtf.format(-Math.round(diffSec / 3600), 'hour');
  return rtf.format(-Math.round(diffSec / 86400), 'day');
}

function lastNonEmptyLine(text: string): string | undefined {
  const lines = text.trim().split(/\r?\n/u);
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const trimmed = lines[i]?.trim();
    if (trimmed) return trimmed;
  }
  return undefined;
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

function LiveScrollablePre({
  text,
  isLive,
  isError,
  jumpLabel,
}: {
  text: string;
  isLive: boolean;
  isError?: boolean;
  jumpLabel: string;
}) {
  const preRef = useRef<HTMLPreElement | null>(null);
  const [autoFollow, setAutoFollow] = useState(true);

  useEffect(() => {
    const el = preRef.current;
    if (!el || !isLive || !autoFollow) return;
    el.scrollTop = el.scrollHeight;
  }, [text, isLive, autoFollow]);

  const handleScroll = () => {
    if (!isLive) return;
    const el = preRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    setAutoFollow(distanceFromBottom <= AUTO_FOLLOW_THRESHOLD_PX);
  };

  const jumpToBottom = () => {
    const el = preRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
    setAutoFollow(true);
  };

  return (
    <div className="schedules-history-pre-wrap">
      <pre
        ref={preRef}
        onScroll={handleScroll}
        className={
          isError ? 'schedules-history-pre schedules-history-pre-err' : 'schedules-history-pre'
        }
      >
        {text}
      </pre>
      {isLive && !autoFollow ? (
        <Button
          type="button"
          variant="secondary"
          size="xs"
          className="schedules-history-jump-bottom"
          onClick={jumpToBottom}
        >
          <ArrowDown className="size-3" aria-hidden="true" />
          <span>{jumpLabel}</span>
        </Button>
      ) : null}
    </div>
  );
}

export function ScheduleRunRow({
  entry,
  executorKind,
  expanded,
  innerTab,
  copied,
  onToggleExpand,
  onSelectInnerTab,
  onCopyOutput,
  onOpenSession,
}: {
  entry: ScheduledTaskRun;
  executorKind: ScheduleExecutorKind;
  expanded: boolean;
  innerTab: InnerTab;
  copied: boolean;
  onToggleExpand: () => void;
  onSelectInnerTab: (tab: InnerTab) => void;
  onCopyOutput: (entry: ScheduledTaskRun, live: LiveScriptOutputSnapshot | null) => void;
  onOpenSession: (sessionId: string) => void;
}) {
  const { t, locale } = useUiTranslation('schedules');
  const isScriptRun = executorKind === 'script' || entry.exitCode !== null || entry.stderr !== null;
  const isLive = isScriptRun && entry.status === 'dispatched';

  const liveOutput = useLiveScriptOutputSnapshot(isLive ? entry.id : undefined);
  const liveSnapshotQuery = useLiveScriptOutput(
    entry.taskId,
    entry.id,
    isLive && !liveOutput?.hydrated,
  );
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!isLive) return;
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isLive]);

  useEffect(() => {
    const data = liveSnapshotQuery.data;
    if (data?.active) {
      hydrateLiveScriptOutput({
        taskId: data.taskId,
        runRecordId: data.runRecordId,
        stdout: data.stdout,
        stderr: data.stderr,
        truncated: data.truncated,
        seq: data.seq,
        elapsedMs: data.elapsedMs,
      });
    }
  }, [liveSnapshotQuery.data]);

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

  const stdoutText = isLive ? (liveOutput?.stdout ?? entry.stdout ?? '') : (entry.stdout ?? '');
  const stderrText = isLive ? (liveOutput?.stderr ?? entry.stderr ?? '') : (entry.stderr ?? '');
  const isTruncated = Boolean(entry.outputTruncated || (isLive && liveOutput?.truncated));
  const hasStdout = stdoutText.trim().length > 0;
  const hasStderr = stderrText.trim().length > 0;
  const stdoutStats = useMemo(() => measureText(stdoutText.trimEnd()), [stdoutText]);
  const stderrStats = useMemo(() => measureText(stderrText.trimEnd()), [stderrText]);
  const isFailed = entry.status === 'failed';
  const isCompleted = entry.status === 'completed';

  const createdAtMs = Date.parse(entry.createdAt);
  const tickElapsedMs =
    isLive && Number.isFinite(createdAtMs) ? Math.max(0, nowMs - createdAtMs) : 0;
  const liveElapsedMs = isLive ? Math.max(liveOutput?.elapsedMs ?? 0, tickElapsedMs) : null;
  const displayDurationMs = isLive ? liveElapsedMs : entry.durationMs;

  const livePreviewLine = isLive
    ? (lastNonEmptyLine(stdoutText) ?? lastNonEmptyLine(stderrText))
    : undefined;
  const summaryLine = isLive
    ? livePreviewLine
      ? `${t('history.runningLive')} · ${livePreviewLine.slice(0, 120)}`
      : `${t('history.runningLive')} · ${formatDuration(liveElapsedMs ?? 0)}`
    : firstSummaryLine(entry, t(`runStatus.${entry.status}`));

  return (
    <li className={expanded ? 'schedules-run-row schedules-run-row-open' : 'schedules-run-row'}>
      <button
        type="button"
        className="schedules-run-row-head"
        aria-expanded={expanded}
        onClick={onToggleExpand}
      >
        <span className="schedules-run-row-left">
          <span
            className={
              isLive
                ? 'schedules-run-status-icon schedules-run-status-live'
                : isFailed
                  ? 'schedules-run-status-icon schedules-run-status-fail'
                  : isCompleted
                    ? 'schedules-run-status-icon schedules-run-status-ok'
                    : 'schedules-run-status-icon schedules-run-status-idle'
            }
            aria-hidden="true"
          >
            {isLive ? (
              <Loader2 className="size-3 schedules-run-spinner" />
            ) : isFailed ? (
              <X className="size-3" />
            ) : isCompleted ? (
              <Check className="size-3" />
            ) : (
              <Clock className="size-3" />
            )}
          </span>
          <AppTooltip
            content={
              entry.finishedAt
                ? `${formatTime(entry.createdAt)} → ${formatTime(entry.finishedAt)}`
                : formatTime(entry.createdAt)
            }
          >
            <span className="schedules-run-reltime">
              {formatRelativeTime(entry.createdAt, locale, nowMs)}
            </span>
          </AppTooltip>
          <span
            className={
              isFailed
                ? 'schedules-run-summary schedules-run-summary-err'
                : isLive
                  ? 'schedules-run-summary schedules-run-summary-live'
                  : 'schedules-run-summary'
            }
          >
            {summaryLine}
          </span>
        </span>

        <span className="schedules-run-row-right">
          {isLive ? (
            <span className="schedules-run-pill schedules-run-pill-live">
              ● {t('history.runningLive')}
            </span>
          ) : isScriptRun && isFailed && entry.exitCode !== null ? (
            <span className="schedules-run-pill schedules-run-pill-err">
              {t('history.exitCode', { code: entry.exitCode })}
            </span>
          ) : isScriptRun && entry.outputChanged === true ? (
            <span className="schedules-run-pill schedules-run-pill-changed">
              ● {t('history.outputChanged')}
            </span>
          ) : isScriptRun && entry.outputChanged === false ? (
            <span className="schedules-run-muted-tag">{t('history.outputUnchanged')}</span>
          ) : null}
          {displayDurationMs !== null ? (
            <span className="schedules-run-duration">{formatDuration(displayDurationMs)}</span>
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
                  onClick={() => onCopyOutput(entry, liveOutput)}
                >
                  {copied ? (
                    <Check className="size-3" aria-hidden="true" />
                  ) : (
                    <Copy className="size-3" aria-hidden="true" />
                  )}
                  <span>{copied ? t('remote.copied') : t('history.copyFullLog')}</span>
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
              onClick={() => onSelectInnerTab('output')}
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
              onClick={() => onSelectInnerTab('snapshot')}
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
                      {isTruncated ? ` ${t('history.truncated')}` : ''}
                    </span>
                  </span>
                  <LiveScrollablePre
                    text={stdoutText}
                    isLive={isLive}
                    jumpLabel={t('history.scrollToBottom')}
                  />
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
                      {!hasStdout && isTruncated ? ` ${t('history.truncated')}` : ''}
                    </span>
                  </span>
                  <LiveScrollablePre
                    text={stderrText}
                    isLive={isLive}
                    isError
                    jumpLabel={t('history.scrollToBottom')}
                  />
                </div>
              ) : null}

              {isLive && !hasStdout && !hasStderr ? (
                <p className="schedules-history-waiting">
                  <Loader2 className="size-3.5 schedules-run-spinner" aria-hidden="true" />
                  <span>{t('history.liveWaitingOutput')}</span>
                </p>
              ) : null}

              {!isLive && !hasStdout && !hasStderr && entry.status === 'completed' ? (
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
}
