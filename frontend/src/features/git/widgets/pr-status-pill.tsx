/**
 * @file 渲染当前分支的紧凑 PR/CI 状态徽标或 Create PR 入口。
 * @implementation gh 不可用、未登录或非 GitHub 仓库时静默返回 null（零噪音）；有 PR 时展示编号、状态与 CI 通过/失败/待定计数及外链。
 * @updated 2026-12-29T21:15:00-06:00
 */
import {
  CheckCircle2,
  Clock,
  ExternalLink,
  GitPullRequest,
  GitPullRequestClosed,
  GitMerge,
  XCircle,
} from 'lucide-react';
import { Button } from '@components/ui/button';
import { useUiTranslation } from '@/i18n';
import type { GitPrCheckItem, GitPrCurrentResponse } from '@shared/git/git-workbench';
import { AppTooltip } from '@components/ui/tooltip';

const PASS_VALUES = new Set(['SUCCESS', 'NEUTRAL', 'SKIPPED']);
const FAIL_VALUES = new Set([
  'FAILURE',
  'ERROR',
  'TIMED_OUT',
  'CANCELLED',
  'ACTION_REQUIRED',
  'STARTUP_FAILURE',
  'STALE',
]);

function isSafeHttpUrl(url: string): boolean {
  try {
    const protocol = new URL(url).protocol;
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
}

function summarizeChecks(checks: readonly GitPrCheckItem[]) {
  let passed = 0;
  let failed = 0;
  let pending = 0;
  for (const check of checks) {
    const token = (check.conclusion ?? check.status).toUpperCase();
    if (PASS_VALUES.has(token)) passed += 1;
    else if (FAIL_VALUES.has(token)) failed += 1;
    else pending += 1;
  }
  return { passed, failed, pending };
}

export interface PrStatusPillProps {
  data?: GitPrCurrentResponse;
  onCreatePr?: () => void;
  className?: string;
}

export function PrStatusPill({ data, onCreatePr, className }: PrStatusPillProps) {
  const { t } = useUiTranslation('git');

  if (!data || !data.available) return null;

  if (!data.pr) {
    if (!onCreatePr) return null;
    return (
      <Button
        type="button"
        variant="outline"
        size="sm"
        className={className ? `h-6 gap-1 px-2 text-xs ${className}` : 'h-6 gap-1 px-2 text-xs'}
        onClick={onCreatePr}
      >
        <GitPullRequest className="size-3" aria-hidden="true" />
        <span>{t('pr.create')}</span>
      </Button>
    );
  }

  const { pr } = data;
  const summary = summarizeChecks(pr.checks);
  const StateIcon =
    pr.state === 'MERGED'
      ? GitMerge
      : pr.state === 'CLOSED'
        ? GitPullRequestClosed
        : GitPullRequest;
  const stateLabel =
    pr.state === 'MERGED'
      ? t('pr.state.merged')
      : pr.state === 'CLOSED'
        ? t('pr.state.closed')
        : pr.isDraft
          ? t('pr.state.draft')
          : t('pr.state.open');

  if (!isSafeHttpUrl(pr.url)) return null;

  return (
    <AppTooltip content={pr.title || `#${pr.number}`} side="top">
      <a
        href={pr.url}
        target="_blank"
        rel="noopener noreferrer"

        className={[
          'inline-flex h-6 items-center gap-1.5 rounded-full border border-border bg-muted/60 px-2 text-xs font-medium text-foreground transition-colors hover:bg-muted',
          className ?? '',
        ]
          .filter(Boolean)
          .join(' ')}
      >
        <StateIcon className="size-3 shrink-0" aria-hidden="true" />
        <span className="tabular-nums">#{pr.number}</span>
        <span className="text-muted-foreground">{stateLabel}</span>
        {summary.passed > 0 && (
          <span
            className="inline-flex items-center gap-0.5 tabular-nums text-[var(--ui-success)]"
            aria-label={t('pr.checks.passed', { count: summary.passed })}
          >
            <CheckCircle2 className="size-3" aria-hidden="true" />
            {summary.passed}
          </span>
        )}
        {summary.failed > 0 && (
          <span
            className="inline-flex items-center gap-0.5 tabular-nums text-destructive"
            aria-label={t('pr.checks.failed', { count: summary.failed })}
          >
            <XCircle className="size-3" aria-hidden="true" />
            {summary.failed}
          </span>
        )}
        {summary.pending > 0 && (
          <span
            className="inline-flex items-center gap-0.5 tabular-nums text-[var(--ui-warning)]"
            aria-label={t('pr.checks.pending', { count: summary.pending })}
          >
            <Clock className="size-3" aria-hidden="true" />
            {summary.pending}
          </span>
        )}
        <ExternalLink className="size-2.5 shrink-0 text-muted-foreground" aria-hidden="true" />
      </a>
    </AppTooltip>
  );
}
