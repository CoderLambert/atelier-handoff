/**
 * @file 展示轻量快速提交弹窗，支持包含未暂存改动与留空 AI 自动生成提交说明。
 * @implementation 实时显示目标分支与增删统计，支持回车提交与 Shift+Enter 换行，提交后由外部工具栏承接非阻塞进度。
 * @updated 2026-12-02T01:44:00+08:00
 */
import { CornerDownLeft, GitBranch } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { translateError, useUiTranslation } from '@/i18n';
import type { useGitQuickCommit } from './hooks/use-git-quick-commit';

export function GitQuickCommitDialog({
  quick,
  fallbackBranch,
  restoreFocus,
}: {
  quick: ReturnType<typeof useGitQuickCommit>;
  fallbackBranch: string | null;
  restoreFocus: () => void;
}) {
  const { t, locale } = useUiTranslation('git');
  const { t: diff } = useUiTranslation('inspector');
  const count = new Intl.NumberFormat(locale);
  const branchName = quick.summary?.branch ?? fallbackBranch;
  const branchLabel = branchName ?? t('worktree.detached');

  return (
    <Dialog
      open={quick.open}
      onOpenChange={(open) => {
        if (!open) quick.close();
      }}
    >
      <DialogContent
        className="max-w-lg"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          restoreFocus();
        }}
      >
        <DialogHeader>
          <DialogTitle>{t('commit.quickDialogTitle')}</DialogTitle>
          <DialogDescription asChild>
            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 pt-1 text-sm text-foreground">
              <span>{t('commit.quickSummaryPrefix', { count: quick.activeStats.fileCount })}</span>
              <span
                className="inline-flex min-w-0 items-center gap-1 font-medium text-foreground"
                title={branchName ?? undefined}
              >
                <GitBranch
                  className="h-3.5 w-3.5 shrink-0 text-muted-foreground"
                  aria-hidden="true"
                />
                <span className="max-w-60 truncate">{branchLabel}</span>
              </span>
              {quick.summaryReady ? (
                <span className="git-patch-stats ml-1 font-medium">
                  <span aria-label={diff('diff.addedLines', { count: quick.activeStats.added })}>
                    +{count.format(quick.activeStats.added)}
                  </span>
                  <span
                    aria-label={diff('diff.removedLines', { count: quick.activeStats.removed })}
                  >
                    −{count.format(quick.activeStats.removed)}
                  </span>
                </span>
              ) : null}
            </div>
          </DialogDescription>
        </DialogHeader>

        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            void quick.submit();
          }}
        >
          <label className="inline-flex cursor-pointer select-none items-center gap-2 text-sm text-foreground">
            <input
              type="checkbox"
              checked={quick.includeUnstaged}
              onChange={(event) => quick.setIncludeUnstaged(event.target.checked)}
              className="h-4 w-4 rounded border-input accent-primary"
            />
            <span>{t('commit.includeUnstaged')}</span>
          </label>

          <div>
            <Textarea
              autoFocus
              rows={4}
              maxLength={8240}
              value={quick.message}
              onChange={(event) => quick.setMessage(event.target.value)}
              onKeyDown={(event) => {
                if (
                  !event.nativeEvent.isComposing &&
                  event.key === 'Enter' &&
                  (!event.shiftKey || event.ctrlKey || event.metaKey)
                ) {
                  event.preventDefault();
                  void quick.submit();
                }
              }}
              aria-label={t('commit.quickMessage')}
              placeholder={t('commit.quickAutoPlaceholder')}
              className="min-h-28 resize-y"
            />
            {quick.summaryError ? (
              <p role="alert" className="mt-2 text-xs text-destructive">
                {translateError(quick.summaryError, t('errors.failed'))}
              </p>
            ) : null}
            {quick.validationError ? (
              <p role="alert" className="mt-2 text-xs text-destructive">
                {quick.validationError}
              </p>
            ) : null}
            {!quick.summaryError && !quick.hasChangesInScope ? (
              <p className="mt-2 text-xs text-muted-foreground">{t('commit.quickNoStagedHint')}</p>
            ) : null}
          </div>

          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={quick.close}>
              {t('commit.cancel')}
            </Button>
            <Button type="submit" disabled={!quick.canSubmit}>
              <span>{t('commit.quickSubmitButton')}</span>
              <CornerDownLeft className="h-3.5 w-3.5" data-icon="inline-end" aria-hidden="true" />
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
