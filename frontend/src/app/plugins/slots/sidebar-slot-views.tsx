/**
 * @file 渲染插件 sidebar-section 与 terminal-sidebar 折叠侧栏槽位视图。
 * @implementation 为 sidebar-section 提供手风琴折叠分区，为 terminal-sidebar 提供可收起侧栏面板并包裹 PluginErrorBoundary。
 * @updated 2026-12-26T06:50:00-08:00
 */
import type { ComponentType } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import type { PluginSlotRenderProps } from '@shared/plugins';
import { Button } from '@components/ui/button';
import { cn } from '@components/ui/utils';
import { useUiTranslation } from '@/i18n';
import type { RegisteredSlotContribution } from '../host-sdk/slot-registry';
import { PluginErrorBoundary } from './plugin-error-boundary';
import { pluginLayoutStore, type PluginLayoutSnapshot } from './plugin-layout-store';

export interface SidebarSlotViewProps {
  readonly items: readonly RegisteredSlotContribution[];
  readonly layout: PluginLayoutSnapshot;
  readonly resolvedProjectId: string | null;
  readonly className?: string;
  readonly onDisablePlugin: (pluginId: string) => void;
}

export function SidebarSectionSlotView({
  items,
  layout,
  resolvedProjectId,
  className,
  onDisablePlugin,
}: SidebarSlotViewProps) {
  const { t } = useUiTranslation('plugins');
  if (items.length === 0) return null;

  return (
    <div
      data-plugin-slot="sidebar-section"
      className={cn(
        'border-border/60 flex max-h-72 shrink-0 flex-col divide-y divide-border/50 overflow-y-auto border-t text-xs',
        className,
      )}
    >
      {items.map((item) => {
        const sectionKey = `${item.pluginId}:${item.id}`;
        const collapsed = layout.collapsedSidebarSections[sectionKey] === true;
        const sectionTitle = item.title ?? item.id;
        const Contribution = item.render as ComponentType<PluginSlotRenderProps>;
        return (
          <div
            key={sectionKey}
            data-plugin-id={item.pluginId}
            data-plugin-slot-item={item.id}
            className="flex min-w-0 flex-col"
          >
            <button
              type="button"
              aria-expanded={!collapsed}
              aria-label={t('sidebar.toggleSection', { title: sectionTitle })}
              onClick={() => pluginLayoutStore.toggleSidebarSection(sectionKey)}
              className="text-muted-foreground hover:bg-accent/50 hover:text-foreground flex w-full items-center gap-1.5 px-2.5 py-1.5 text-left text-[11px] font-medium transition-colors"
            >
              {collapsed ? (
                <ChevronRight className="size-3.5 shrink-0" aria-hidden="true" />
              ) : (
                <ChevronDown className="size-3.5 shrink-0" aria-hidden="true" />
              )}
              <span className="truncate">{sectionTitle}</span>
            </button>
            {!collapsed ? (
              <div className="px-2 pb-2">
                <PluginErrorBoundary
                  pluginId={item.pluginId}
                  compact={false}
                  onDisablePlugin={onDisablePlugin}
                >
                  <Contribution
                    pluginId={item.pluginId}
                    slotId="sidebar-section"
                    contributionId={item.id}
                    projectId={resolvedProjectId}
                  />
                </PluginErrorBoundary>
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

export function TerminalSidebarSlotView({
  items,
  layout,
  resolvedProjectId,
  className,
  onDisablePlugin,
}: SidebarSlotViewProps) {
  const { t } = useUiTranslation('plugins');
  if (items.length === 0) return null;
  const collapsed = layout.collapsedSidebarSections['host:terminal-sidebar'] === true;

  return (
    <aside
      data-plugin-slot="terminal-sidebar"
      aria-label={t('terminal.sidebarRegion')}
      className={cn(
        'border-border/70 bg-muted/20 hidden shrink-0 flex-col border-r text-xs md:flex',
        collapsed ? 'w-8' : 'w-56 max-w-[38%]',
        className,
      )}
    >
      <div className="border-border/60 flex items-center justify-between gap-1 border-b px-1.5 py-1">
        {!collapsed ? (
          <span className="text-muted-foreground truncate pl-1 text-[11px] font-medium">
            {items.length === 1
              ? (items[0]?.title ?? t('terminal.sidebarTitle'))
              : t('terminal.sidebarTitle')}
          </span>
        ) : null}
        <Button
          type="button"
          size="icon-xs"
          variant="ghost"
          aria-expanded={!collapsed}
          aria-label={t('terminal.toggleSidebar')}
          onClick={() => pluginLayoutStore.toggleSidebarSection('host:terminal-sidebar')}
        >
          {collapsed ? (
            <ChevronRight className="size-3.5" aria-hidden="true" />
          ) : (
            <ChevronDown className="size-3.5" aria-hidden="true" />
          )}
        </Button>
      </div>
      {!collapsed ? (
        <div className="divide-border/50 min-h-0 flex-1 space-y-2 divide-y overflow-y-auto p-2">
          {items.map((item) => {
            const Contribution = item.render as ComponentType<PluginSlotRenderProps>;
            return (
              <div
                key={`${item.pluginId}:${item.id}`}
                data-plugin-id={item.pluginId}
                data-plugin-slot-item={item.id}
                className="min-w-0"
              >
                <PluginErrorBoundary
                  pluginId={item.pluginId}
                  compact={false}
                  onDisablePlugin={onDisablePlugin}
                >
                  <Contribution
                    pluginId={item.pluginId}
                    slotId="terminal-sidebar"
                    contributionId={item.id}
                    projectId={resolvedProjectId}
                  />
                </PluginErrorBoundary>
              </div>
            );
          })}
        </div>
      ) : null}
    </aside>
  );
}
