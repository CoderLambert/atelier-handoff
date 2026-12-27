/**
 * @file 提供 Monaco 行内 AI 修复 Diff 预览区、折叠步骤弹层、1 轮原位微调与版本冲突保护组件。
 * @implementation 复用 monaco-inline-diff-logic.ts 的版本校验与单次 Undo Stop 原子写入模型，refineRound===1 时自动收起微调输入，versionId 不一致时禁用 Accept 防止覆盖用户后续编辑。
 * @updated 2026-12-27T10:55:00-08:00
 */
import { useState, type FormEvent } from 'react';
import type { AtelierInlineDiffPreview } from '@shared/plugins';
import { Badge } from '@components/ui/badge';
import { Button } from '@components/ui/button';
import { Input } from '@components/ui/input';
import { useUiTranslation } from '@/i18n';
import {
  applyInlineDiffEdits,
  computeInlineDiffLines,
  type ApplyInlineDiffResult,
  type InlineDiffLine,
} from './monaco-inline-diff-logic';

export {
  applyInlineDiffEdits,
  computeInlineDiffLines,
  type ApplyInlineDiffResult,
  type InlineDiffLine,
};

export interface MonacoInlineDiffOverlayProps {
  readonly preview: AtelierInlineDiffPreview;
  readonly currentModelVersion?: number | null;
  readonly onAccept?: () => void;
  readonly onReject?: () => void;
  readonly onRefine?: (instruction: string) => void;
  readonly onRegenerate?: () => void;
  readonly onEscalate?: () => void;
}

export function MonacoInlineDiffOverlay({
  preview,
  currentModelVersion,
  onAccept,
  onReject,
  onRefine,
  onRegenerate,
  onEscalate,
}: MonacoInlineDiffOverlayProps) {
  const { t } = useUiTranslation('workbench');
  const [stepsExpanded, setStepsExpanded] = useState(false);
  const [refineText, setRefineText] = useState('');

  const versionMismatch =
    currentModelVersion !== undefined &&
    currentModelVersion !== null &&
    currentModelVersion !== preview.documentVersion;
  const effectiveConflict = preview.conflict || versionMismatch;
  const canRefine = preview.refineRound === 0 && !effectiveConflict && Boolean(onRefine);
  const diffRows = computeInlineDiffLines(preview.previewBefore, preview.previewAfter);

  const handleRefineSubmit = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = refineText.trim();
    if (!trimmed || !canRefine || !onRefine) return;
    onRefine(trimmed);
    setRefineText('');
  };

  return (
    <section
      data-testid="monaco-inline-diff-zone"
      aria-label={t('inlineFix.ariaLabel')}
      className="border-border bg-card text-foreground mx-3 my-2 flex flex-col gap-2 rounded-lg border p-3 shadow-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold">{t('inlineFix.title')}</span>
          {effectiveConflict ? (
            <Badge variant="destructive" data-testid="inline-diff-conflict-badge">
              {t('inlineFix.conflictBadge')}
            </Badge>
          ) : (
            <Badge variant="secondary" data-testid="inline-diff-ready-badge">
              {t('inlineFix.readyBadge', { line: preview.range.line })}
            </Badge>
          )}
          {preview.refineRound === 1 ? (
            <Badge variant="outline" data-testid="inline-diff-refine-exhausted-badge">
              {t('inlineFix.refineExhaustedBadge')}
            </Badge>
          ) : null}
        </div>
        {preview.steps.length > 0 ? (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={() => setStepsExpanded((prev) => !prev)}
            data-testid="inline-diff-steps-toggle"
          >
            {stepsExpanded
              ? t('inlineFix.hideSteps')
              : t('inlineFix.showSteps', { count: preview.steps.length })}
          </Button>
        ) : null}
      </div>

      {preview.statusMessage ? (
        <p className="text-muted-foreground text-xs">{preview.statusMessage}</p>
      ) : null}

      {effectiveConflict ? (
        <div
          role="alert"
          data-testid="inline-diff-conflict-banner"
          className="border-destructive/40 bg-destructive/10 text-destructive flex flex-wrap items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 text-xs"
        >
          <span>{t('inlineFix.conflictMessage')}</span>
          {onRegenerate ? (
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={onRegenerate}
              data-testid="inline-diff-regenerate-btn"
            >
              {t('inlineFix.regenerate')}
            </Button>
          ) : null}
        </div>
      ) : null}

      {stepsExpanded && preview.steps.length > 0 ? (
        <ul
          data-testid="inline-diff-steps-list"
          className="border-border bg-muted/40 flex flex-col gap-1 rounded-md border px-2.5 py-2 text-xs"
        >
          {preview.steps.map((step) => (
            <li key={step.id} className="flex items-center justify-between gap-2">
              <span className="truncate">{step.label}</span>
              <span className="text-muted-foreground shrink-0 font-mono">
                {t('inlineFix.stepMeta', { status: step.status, durationMs: step.durationMs })}
              </span>
            </li>
          ))}
        </ul>
      ) : null}

      <div
        data-testid="inline-diff-lines"
        className="border-border bg-background max-h-56 overflow-auto rounded-md border font-mono text-xs leading-5"
      >
        {diffRows.map((row, index) => {
          const rowClass =
            row.kind === 'added'
              ? 'bg-success-soft text-success'
              : row.kind === 'removed'
                ? 'bg-destructive-soft text-destructive'
                : 'text-muted-foreground';
          const prefix = row.kind === 'added' ? '+' : row.kind === 'removed' ? '-' : ' ';
          return (
            <div key={`${index}-${row.kind}`} className={`whitespace-pre px-2.5 ${rowClass}`}>
              <span className="mr-2 select-none opacity-75">{prefix}</span>
              <span>{row.text}</span>
            </div>
          );
        })}
      </div>

      {canRefine ? (
        <form
          onSubmit={handleRefineSubmit}
          data-testid="inline-diff-refine-form"
          className="flex items-center gap-2"
        >
          <Input
            value={refineText}
            onChange={(event) => setRefineText(event.target.value)}
            placeholder={t('inlineFix.refinePlaceholder')}
            className="h-7 text-xs"
            maxLength={400}
            data-testid="inline-diff-refine-input"
          />
          <Button
            type="submit"
            variant="secondary"
            size="xs"
            disabled={refineText.trim().length === 0}
            data-testid="inline-diff-refine-submit"
          >
            {t('inlineFix.refineSubmit')}
          </Button>
        </form>
      ) : null}

      <div className="flex flex-wrap items-center justify-end gap-2">
        {onEscalate ? (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={onEscalate}
            data-testid="inline-diff-escalate-btn"
          >
            {t('inlineFix.escalate')}
          </Button>
        ) : null}
        {onReject ? (
          <Button
            type="button"
            variant="outline"
            size="xs"
            onClick={onReject}
            data-testid="inline-diff-reject-btn"
          >
            {t('inlineFix.reject')}
          </Button>
        ) : null}
        <Button
          type="button"
          variant="default"
          size="xs"
          disabled={effectiveConflict}
          onClick={onAccept}
          data-testid="inline-diff-accept-btn"
        >
          {t('inlineFix.accept')}
        </Button>
      </div>
    </section>
  );
}
