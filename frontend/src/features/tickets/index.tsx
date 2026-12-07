/**
 * @file 提供项目工单看板顶层视图入口。
 * @implementation 承接项目列表与加载状态，后续在 T3.2–T3.4 装配五列看板、新建弹窗与内嵌会话详情抽屉。
 * @updated 2026-12-07T07:23:00-06:00
 */
import type { Project } from '@shared/types';
import { useUiTranslation } from '@/i18n';
import { useTickets } from '@/use-query/tickets/use-tickets';

export interface TicketsWorkspaceProps {
  projects: readonly Project[];
  active: boolean;
}

export default function TicketsWorkspace({ projects, active }: TicketsWorkspaceProps) {
  const { t } = useUiTranslation('tickets');
  const query = useTickets(undefined, active);

  return (
    <section
      className="flex h-full flex-col bg-[var(--ui-background)]"
      aria-label={t('board.title')}
    >
      <header className="flex h-[52px] shrink-0 items-center justify-between border-b border-[var(--ui-border)] bg-[var(--ui-card)] px-4">
        <h1 className="text-[15px] font-semibold text-[var(--ui-foreground)]">
          {t('board.title')}
        </h1>
        <span className="text-xs text-[var(--ui-muted-foreground)]">
          {projects.length === 0 ? t('board.emptyProjects') : `${query.data?.tickets.length ?? 0}`}
        </span>
      </header>
      <div className="flex-1 overflow-auto p-5 text-sm text-[var(--ui-muted-foreground)]">
        {query.isPending ? t('board.loading') : null}
        {query.isError ? t('board.loadFailed') : null}
      </div>
    </section>
  );
}
