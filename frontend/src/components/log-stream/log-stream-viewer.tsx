/**
 * @file 通用实时任务进度与滚动终端日志查看器基础组件（LogStreamViewer）。
 * @implementation 纯 Props 驱动（零 API/Query/Redux 耦合，支持宿主页面与 Tier 2 插件经 sdk.ui.components 共用）；支持 compact 卡片内嵌态与 full 完整检视态，具备步骤级进度条、动态计时、轻量大列表虚拟窗口、自动贴底与上滚暂停、ANSI 语义着色、关键词/错误过滤、复制与原始日志下载。
 * @updated 2026-12-26T12:30:00+08:00
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AtelierHostLogStreamStep, AtelierHostLogStreamViewerProps } from '@shared/plugins';
import { Badge } from '@components/ui/badge';
import { Button } from '@components/ui/button';
import { Input } from '@components/ui/input';
import { useUiTranslation } from '@/i18n';
import {
  ArrowDown,
  Ban,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  Filter,
  Loader2,
  Maximize2,
  RotateCcw,
  Square,
  XCircle,
} from 'lucide-react';
import { parseLogTextLines, type AnsiSemanticTone, type ParsedLogLine } from './ansi-parser';

export type LogStreamViewerProps = AtelierHostLogStreamViewerProps;

const VIRTUAL_THRESHOLD_LINES = 250;
const VIRTUAL_ROW_HEIGHT_PX = 20;
const VIRTUAL_OVERSCAN_ROWS = 24;

function toneClassName(tone: AnsiSemanticTone): string {
  switch (tone) {
    case 'error':
      return 'text-destructive';
    case 'success':
      return 'text-success';
    case 'warning':
      return 'text-warning';
    case 'info':
      return 'text-info';
    case 'primary':
      return 'text-primary';
    case 'muted':
      return 'text-muted-foreground';
    default:
      return 'text-foreground';
  }
}

function formatDurationSec(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1_000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return mins > 0
    ? `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
    : `${secs}s`;
}

function renderStatusIcon(status: AtelierHostLogStreamViewerProps['status']) {
  switch (status) {
    case 'running':
      return (
        <Loader2 className="h-3.5 w-3.5 animate-spin text-primary shrink-0" aria-hidden="true" />
      );
    case 'succeeded':
      return <CheckCircle2 className="h-3.5 w-3.5 text-success shrink-0" aria-hidden="true" />;
    case 'failed':
      return <XCircle className="h-3.5 w-3.5 text-destructive shrink-0" aria-hidden="true" />;
    case 'cancelled':
      return <Ban className="h-3.5 w-3.5 text-muted-foreground shrink-0" aria-hidden="true" />;
    default:
      return <Clock className="h-3.5 w-3.5 text-muted-foreground shrink-0" aria-hidden="true" />;
  }
}

function renderStepDot(status: AtelierHostLogStreamStep['status']) {
  switch (status) {
    case 'running':
      return <Loader2 className="h-3 w-3 animate-spin text-primary shrink-0" aria-hidden="true" />;
    case 'succeeded':
      return <CheckCircle2 className="h-3 w-3 text-success shrink-0" aria-hidden="true" />;
    case 'failed':
      return <XCircle className="h-3 w-3 text-destructive shrink-0" aria-hidden="true" />;
    case 'cancelled':
    case 'skipped':
      return <Ban className="h-3 w-3 text-muted-foreground shrink-0" aria-hidden="true" />;
    default:
      return <Clock className="h-3 w-3 text-muted-foreground shrink-0" aria-hidden="true" />;
  }
}

function LogLineRow({ line, showLineNumbers }: { line: ParsedLogLine; showLineNumbers: boolean }) {
  return (
    <div
      className={`flex items-baseline gap-2 px-2.5 leading-5 font-mono text-xs ${
        line.isErrorLike ? 'bg-destructive-soft/60 text-destructive' : ''
      }`}
    >
      {showLineNumbers ? (
        <span className="w-9 shrink-0 select-none text-right text-muted-foreground/70">
          {line.lineNumber}
        </span>
      ) : null}
      <span className="min-w-0 flex-1 whitespace-pre-wrap break-all">
        {line.segments.length === 0
          ? ' '
          : line.segments.map((seg, idx) => (
              <span
                key={idx}
                className={`${line.isErrorLike && seg.tone === 'default' ? 'text-destructive' : toneClassName(seg.tone)}${
                  seg.bold ? ' font-semibold' : ''
                }${seg.dim ? ' opacity-75' : ''}`}
              >
                {seg.text}
              </span>
            ))}
      </span>
    </div>
  );
}

export function LogStreamViewer(props: LogStreamViewerProps) {
  const {
    text,
    status = 'running',
    title,
    steps = [],
    activeStepIndex = -1,
    truncated = false,
    isLoading = false,
    error = null,
    variant = 'full',
    maxCompactLines = 10,
    startedAt,
    finishedAt,
    downloadUrl,
    onCancel,
    isCancelling = false,
    onExpand,
    onRetry,
    className = '',
  } = props;

  const { t } = useUiTranslation('workbench');
  const [selectedStepIdx, setSelectedStepIdx] = useState<number | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [errorsOnly, setErrorsOnly] = useState(false);
  const [stickToBottom, setStickToBottom] = useState(true);
  const [copied, setCopied] = useState(false);
  const [nowTickMs, setNowTickMs] = useState(() => Date.now());
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(360);
  const viewportRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (status !== 'running') return;
    const timer = setInterval(() => setNowTickMs(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, [status]);

  // Reset selected step filter when steps list shrinks or switches stream.
  useEffect(() => {
    if (selectedStepIdx !== null && selectedStepIdx >= steps.length) {
      setSelectedStepIdx(null);
    }
  }, [selectedStepIdx, steps.length]);

  const activeStep = useMemo(() => {
    if (activeStepIndex >= 0 && activeStepIndex < steps.length) {
      return steps[activeStepIndex];
    }
    return steps.find((s) => s.status === 'running') ?? steps.find((s) => s.status === 'failed');
  }, [activeStepIndex, steps]);

  const completedStepsCount = useMemo(
    () => steps.filter((s) => s.status === 'succeeded').length,
    [steps],
  );

  const elapsedLabel = useMemo(() => {
    const startStr = startedAt ?? steps[0]?.startedAt;
    if (!startStr) return null;
    const startMs = Date.parse(startStr);
    if (!Number.isFinite(startMs)) return null;
    const endMs = finishedAt ? Date.parse(finishedAt) : nowTickMs;
    if (!Number.isFinite(endMs)) return null;
    return formatDurationSec(Math.max(0, endMs - startMs));
  }, [finishedAt, nowTickMs, startedAt, steps]);

  const scopedText = useMemo(() => {
    if (variant === 'compact' || selectedStepIdx === null) return text;
    const step = steps[selectedStepIdx];
    if (!step) return text;
    return text.slice(step.startOffset, step.endOffset ?? text.length);
  }, [selectedStepIdx, steps, text, variant]);

  const parsedLines = useMemo(() => parseLogTextLines(scopedText), [scopedText]);

  const visibleLines = useMemo(() => {
    if (variant === 'compact') {
      return parsedLines.slice(-Math.max(3, maxCompactLines));
    }
    const q = searchQuery.trim().toLowerCase();
    if (!q && !errorsOnly) return parsedLines;
    return parsedLines.filter((line) => {
      if (errorsOnly && !line.isErrorLike) return false;
      if (q && !line.plainText.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [errorsOnly, maxCompactLines, parsedLines, searchQuery, variant]);

  useEffect(() => {
    const el = viewportRef.current;
    if (!el || !stickToBottom) return;
    el.scrollTop = el.scrollHeight;
  }, [stickToBottom, visibleLines.length, scopedText.length]);

  const handleScroll = useCallback(() => {
    const el = viewportRef.current;
    if (!el) return;
    setScrollTop(el.scrollTop);
    if (el.clientHeight > 0) setViewportHeight(el.clientHeight);
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    setStickToBottom(distanceFromBottom <= 36);
  }, []);

  const jumpToBottom = useCallback(() => {
    const el = viewportRef.current;
    setStickToBottom(true);
    if (el) el.scrollTop = el.scrollHeight;
  }, []);

  const handleCopy = useCallback(async () => {
    try {
      const payload = visibleLines.map((l) => l.plainText).join('\n');
      await navigator.clipboard.writeText(payload);
      setCopied(true);
      setTimeout(() => setCopied(false), 1_500);
    } catch {
      // Clipboard write may fail in restricted headless contexts.
    }
  }, [visibleLines]);

  if (variant === 'compact') {
    const totalSteps = steps.length;
    const progressPct =
      totalSteps > 0
        ? Math.min(
            100,
            Math.round(
              ((completedStepsCount + (status === 'running' ? 0.35 : 0)) / totalSteps) * 100,
            ),
          )
        : status === 'succeeded'
          ? 100
          : 30;

    const borderTone =
      status === 'failed'
        ? 'border-destructive/40 bg-destructive-soft/25'
        : status === 'succeeded'
          ? 'border-border bg-success-soft/20'
          : 'border-border bg-muted/35';

    return (
      <div className={`rounded-md border ${borderTone} p-2 text-xs space-y-1.5 ${className}`}>
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex min-w-0 items-center gap-1.5">
            {renderStatusIcon(status)}
            {totalSteps > 0 ? (
              <Badge variant="outline" className="font-mono shrink-0">
                {status === 'succeeded'
                  ? `${totalSteps}/${totalSteps}`
                  : `${Math.min(totalSteps, Math.max(1, (activeStep?.index ?? completedStepsCount) + 1))}/${totalSteps}`}
              </Badge>
            ) : null}
            <span className="truncate font-medium">
              {activeStep?.label ?? title ?? t(`logStream.status.${status}`)}
            </span>
            {elapsedLabel ? (
              <span className="font-mono text-muted-foreground shrink-0">{elapsedLabel}</span>
            ) : null}
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {status === 'running' && onCancel ? (
              <Button
                type="button"
                size="xs"
                variant="ghost"
                disabled={isCancelling}
                onClick={onCancel}
              >
                <Square className="h-3 w-3 mr-1" aria-hidden="true" />
                {isCancelling ? t('logStream.cancelling') : t('logStream.cancel')}
              </Button>
            ) : null}
            {onExpand ? (
              <Button type="button" size="xs" variant="outline" onClick={onExpand}>
                <Maximize2 className="h-3 w-3 mr-1" aria-hidden="true" />
                {t('logStream.viewFullLog')}
              </Button>
            ) : null}
          </div>
        </div>

        {totalSteps > 0 && status === 'running' ? (
          <div
            className="h-1 w-full overflow-hidden rounded-full bg-muted"
            role="progressbar"
            aria-label={t('logStream.progressAria')}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progressPct}
          >
            <div
              className="h-full bg-primary transition-[width] duration-200"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        ) : null}

        {error ? (
          <div className="flex items-center justify-between gap-2 text-destructive">
            <span className="truncate">{error}</span>
            {onRetry ? (
              <Button type="button" size="xs" variant="outline" onClick={onRetry}>
                <RotateCcw className="h-3 w-3 mr-1" aria-hidden="true" />
                {t('logStream.retry')}
              </Button>
            ) : null}
          </div>
        ) : null}

        <div
          ref={viewportRef}
          onScroll={handleScroll}
          className="max-h-32 overflow-y-auto rounded border border-border-subtle bg-card py-1"
        >
          {visibleLines.length === 0 ? (
            <div className="px-2.5 py-1.5 text-muted-foreground font-mono">
              {isLoading || status === 'running'
                ? t('logStream.waitingOutput')
                : t('logStream.emptyOutput')}
            </div>
          ) : (
            visibleLines.map((line) => (
              <LogLineRow key={line.lineNumber} line={line} showLineNumbers={false} />
            ))
          )}
        </div>
      </div>
    );
  }

  // Full inspection mode (with virtualization for large logs)
  const useVirtual = visibleLines.length > VIRTUAL_THRESHOLD_LINES;
  const startIdx = useVirtual
    ? Math.max(0, Math.floor(scrollTop / VIRTUAL_ROW_HEIGHT_PX) - VIRTUAL_OVERSCAN_ROWS)
    : 0;
  const visibleCount = useVirtual
    ? Math.ceil(viewportHeight / VIRTUAL_ROW_HEIGHT_PX) + VIRTUAL_OVERSCAN_ROWS * 2
    : visibleLines.length;
  const endIdx = useVirtual
    ? Math.min(visibleLines.length, startIdx + visibleCount)
    : visibleLines.length;
  const renderedSlice = useVirtual ? visibleLines.slice(startIdx, endIdx) : visibleLines;
  const topSpacerPx = useVirtual ? startIdx * VIRTUAL_ROW_HEIGHT_PX : 0;
  const bottomSpacerPx = useVirtual ? (visibleLines.length - endIdx) * VIRTUAL_ROW_HEIGHT_PX : 0;

  return (
    <div className={`flex min-h-0 flex-1 flex-col gap-2.5 ${className}`}>
      {/* Header + Steps bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          {renderStatusIcon(status)}
          <span className="font-medium text-sm truncate">
            {title ?? t(`logStream.status.${status}`)}
          </span>
          <Badge variant="outline">{t(`logStream.status.${status}`)}</Badge>
          {elapsedLabel ? (
            <span className="font-mono text-xs text-muted-foreground">{elapsedLabel}</span>
          ) : null}
          {truncated ? <Badge variant="secondary">{t('logStream.truncated')}</Badge> : null}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            type="button"
            size="xs"
            variant={errorsOnly ? 'secondary' : 'outline'}
            aria-pressed={errorsOnly}
            onClick={() => setErrorsOnly((prev) => !prev)}
          >
            <Filter className="h-3 w-3 mr-1" aria-hidden="true" />
            {t('logStream.errorsOnly')}
          </Button>
          <Button
            type="button"
            size="xs"
            variant="outline"
            disabled={visibleLines.length === 0}
            onClick={() => void handleCopy()}
          >
            {copied ? (
              <Check className="h-3 w-3 mr-1 text-success" aria-hidden="true" />
            ) : (
              <Copy className="h-3 w-3 mr-1" aria-hidden="true" />
            )}
            {copied ? t('logStream.copied') : t('logStream.copy')}
          </Button>
          {downloadUrl ? (
            <Button asChild size="xs" variant="outline">
              <a href={downloadUrl} download>
                <Download className="h-3 w-3 mr-1" aria-hidden="true" />
                {t('logStream.download')}
              </a>
            </Button>
          ) : null}
          {status === 'running' && onCancel ? (
            <Button
              type="button"
              size="xs"
              variant="destructive"
              disabled={isCancelling}
              onClick={onCancel}
            >
              <Square className="h-3 w-3 mr-1" aria-hidden="true" />
              {isCancelling ? t('logStream.cancelling') : t('logStream.cancel')}
            </Button>
          ) : null}
        </div>
      </div>

      {steps.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            type="button"
            size="xs"
            variant={selectedStepIdx === null ? 'secondary' : 'outline'}
            onClick={() => setSelectedStepIdx(null)}
          >
            {t('logStream.allSteps', { count: steps.length })}
          </Button>
          {steps.map((step, idx) => (
            <Button
              key={step.id}
              type="button"
              size="xs"
              variant={selectedStepIdx === idx ? 'secondary' : 'ghost'}
              className="max-w-64"
              onClick={() => setSelectedStepIdx(idx)}
            >
              {renderStepDot(step.status)}
              <span className="truncate ml-1">
                {idx + 1}. {step.label}
              </span>
              {step.durationMs !== undefined ? (
                <span className="ml-1 font-mono text-muted-foreground shrink-0">
                  {formatDurationSec(step.durationMs)}
                </span>
              ) : null}
            </Button>
          ))}
        </div>
      ) : null}

      <div className="flex items-center gap-2">
        <Input
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder={t('logStream.searchPlaceholder')}
          aria-label={t('logStream.searchPlaceholder')}
          className="h-8 text-xs"
        />
        <span className="text-xs text-muted-foreground whitespace-nowrap font-mono">
          {t('logStream.lineCount', { count: visibleLines.length })}
        </span>
      </div>

      {error ? (
        <div className="flex items-center justify-between gap-2 rounded border border-destructive/40 bg-destructive-soft/30 px-3 py-2 text-xs text-destructive">
          <span>{error}</span>
          {onRetry ? (
            <Button type="button" size="xs" variant="outline" onClick={onRetry}>
              <RotateCcw className="h-3 w-3 mr-1" aria-hidden="true" />
              {t('logStream.retry')}
            </Button>
          ) : null}
        </div>
      ) : null}

      <div className="relative flex min-h-64 flex-1 flex-col overflow-hidden rounded-md border border-border bg-card">
        <div
          ref={viewportRef}
          onScroll={handleScroll}
          tabIndex={0}
          aria-label={t('logStream.outputAria')}
          className="min-h-0 flex-1 overflow-y-auto py-2"
        >
          {visibleLines.length === 0 ? (
            <div className="px-4 py-6 text-center text-xs text-muted-foreground font-mono">
              {isLoading || status === 'running'
                ? t('logStream.waitingOutput')
                : searchQuery || errorsOnly
                  ? t('logStream.noFilterMatch')
                  : t('logStream.emptyOutput')}
            </div>
          ) : (
            <>
              {topSpacerPx > 0 ? <div style={{ height: `${topSpacerPx}px` }} /> : null}
              {renderedSlice.map((line) => (
                <LogLineRow key={line.lineNumber} line={line} showLineNumbers />
              ))}
              {bottomSpacerPx > 0 ? <div style={{ height: `${bottomSpacerPx}px` }} /> : null}
            </>
          )}
        </div>

        {!stickToBottom && visibleLines.length > 0 ? (
          <div className="pointer-events-none absolute right-3 bottom-3">
            <Button
              type="button"
              size="xs"
              variant="secondary"
              className="pointer-events-auto shadow-sm"
              onClick={jumpToBottom}
            >
              <ArrowDown className="h-3 w-3 mr-1" aria-hidden="true" />
              {t('logStream.jumpToLatest')}
            </Button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
