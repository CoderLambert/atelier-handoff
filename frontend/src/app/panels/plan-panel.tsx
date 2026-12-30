/**
 * @file 在工作区右侧以只读方式预览固定的方案修订。
 * @implementation 按会话、运行与修订读取正文，复用 Markdown 和面板布局；自动停靠时不抢焦点。
 * @updated 2026-12-29T22:40:00-08:00
 */
import { useEffect, useRef } from 'react';
import { ClipboardList, X } from 'lucide-react';
import { PanelLayoutButtons } from '@components/panel-layout-buttons';
import { Button } from '@components/ui/button';
import { Markdown } from '@features/chat';
import { useUiTranslation } from '@/i18n';
import {
  BUILTIN_PANEL_IDS,
  type PanelInstance,
  type PanelViewProps,
  type SessionPanelTarget,
} from '@/panel-sdk';
import { usePlanRevision } from '@/use-query/sessions/use-plan-revision';
import { AppTooltip } from '@components/ui/tooltip';

export interface PlanPanelProps extends PanelViewProps<
  PanelInstance<typeof BUILTIN_PANEL_IDS.plan, SessionPanelTarget>
> {
  runId: string;
  revision: string;
  automatic: boolean;
  onClose: () => void;
}

export default function PlanPanel({
  instance,
  runId,
  revision,
  automatic,
  onClose,
  visible,
  ...layout
}: PlanPanelProps) {
  const { t } = useUiTranslation('chat');
  const heading = useRef<HTMLHeadingElement>(null);
  const query = usePlanRevision(instance.target.sessionId, runId, revision, visible);
  const focusOnOpen = !automatic || layout.expanded;
  useEffect(() => {
    if (visible && focusOnOpen) heading.current?.focus({ preventScroll: true });
  }, [focusOnOpen, instance.instanceId, visible]);

  return (
    <section
      className="flex h-full min-h-0 flex-col bg-background"
      aria-label={t('commands.previewTitle')}
      role={layout.expanded ? 'dialog' : 'region'}
      aria-modal={layout.expanded || undefined}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.defaultPrevented) return;
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }}
    >
      <header className="flex shrink-0 items-center justify-between gap-2 border-b border-border px-4 py-2">
        <h2
          ref={heading}
          tabIndex={-1}
          className="flex min-w-0 items-center gap-2 text-sm font-semibold focus-visible:outline-none"
        >
          <ClipboardList className="size-4 shrink-0" aria-hidden="true" />
          {t('commands.previewTitle')}
        </h2>
        <div className="flex items-center gap-1">
          <PanelLayoutButtons
            layout={layout}
            expandLabel={t('commands.previewExpand')}
            dockLabel={t('commands.previewDock')}
            collapseLabel={t('commands.previewCollapse')}
          />
          <AppTooltip content={t('commands.previewClose')}>
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              onClick={onClose}
              aria-label={t('commands.previewClose')}
            >
              <X aria-hidden="true" />
            </Button>
          </AppTooltip>
        </div>
      </header>
      <div
        className="min-h-0 flex-1 overflow-auto p-5"
        role="region"
        tabIndex={0}
        aria-label={t('commands.proposalText')}
      >
        {query.data ? (
          <div className="mx-auto max-w-[80ch]">
            <Markdown text={query.data.text} />
          </div>
        ) : query.isError ? (
          <div className="flex flex-col items-start gap-2 text-sm">
            <p className="text-destructive" role="alert">
              {t('commands.previewFailed')}
            </p>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={query.isFetching}
              onClick={() => void query.refetch()}
            >
              {t('commands.previewRetry')}
            </Button>
          </div>
        ) : (
          <p role="status" className="text-sm text-muted-foreground">
            {t('commands.previewLoading')}
          </p>
        )}
      </div>
    </section>
  );
}
