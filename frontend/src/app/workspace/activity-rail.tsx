/**
 * @file 渲染工作台最左侧的三段式统一插件栏（Activity Rail）。
 * @implementation 单源消费插件注册表派生的 workspace / tools / manage 三组入口，实施主视图（3px 左竖条 + aria-current）与右侧面板开关（胶囊底色 + aria-pressed）双语义隔离、竖向溢出渐变遮罩及原地 KeyTips 角标。
 * @updated 2026-12-29T23:12:00+08:00
 */
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Search, Settings } from 'lucide-react';
import { cn } from '@components/ui/utils';
import { translateUiMessage, useUiTranslation } from '@/i18n';
import type { PrimaryNavId } from '../types';
import {
  deriveRailPluginGroups,
  pluginSurfaceRegistry,
  trustedPluginLoader,
  resolveWorkbenchPlugins,
  type ActivityRailPluginEntry,
  type ActivityRailPluginGroups,
} from '../plugins';
import {
  RAIL_KEYTIP_FOOTER_KEYS,
  resolveRailKeyTips,
  type ResolvedRailKeyTip,
} from '@features/shortcuts';
import './activity-rail.css';
import { AppTooltip } from '@components/ui/tooltip';

const defaultFallbackGroups: ActivityRailPluginGroups = deriveRailPluginGroups(
  resolveWorkbenchPlugins({
    environment: {
      isDesktopHost: true,
      supportsNativeBrowser: true,
      supportsPtyTerminal: true,
      supportsLocalGit: true,
      supportsSideChat: true,
    },
  }),
);

export type WorkspaceArea = 'sessions' | 'tickets';

export interface ActivityRailProps {
  activeNav: PrimaryNavId | string;
  openPanelId?: string;
  hasSessionContext?: boolean;
  railGroups?: ActivityRailPluginGroups;
  railKeyTipsById?: ReadonlyMap<string, ResolvedRailKeyTip>;
  needsAttentionCount: number;
  onSelectNav: (id: PrimaryNavId) => void;
  onSelectPluginView?: (viewPath: string) => void;
  onToggleToolPanel?: (panelId: string, button: HTMLButtonElement) => void;
  onToolButtonRef?: (panelId: string, element: HTMLButtonElement | null) => void;
  onOpenSearch: () => void;
  onOpenSettings: () => void;
}

export function ActivityRail({
  activeNav,
  openPanelId,
  hasSessionContext = true,
  railGroups = defaultFallbackGroups,
  railKeyTipsById: externalRailKeyTipsById,
  needsAttentionCount,
  onSelectNav,
  onSelectPluginView,
  onToggleToolPanel,
  onToolButtonRef,
  onOpenSearch,
  onOpenSettings,
}: ActivityRailProps) {
  const { t } = useUiTranslation('tickets');
  const { t: nav } = useUiTranslation('navigation');
  const { t: plug } = useUiTranslation('plugins');
  const { t: wb } = useUiTranslation('workbench');
  const navRef = useRef<HTMLElement | null>(null);
  const surfaceSnapshot = useSyncExternalStore(
    pluginSurfaceRegistry.subscribe,
    pluginSurfaceRegistry.getSnapshot,
    pluginSurfaceRegistry.getSnapshot,
  );
  const [overflow, setOverflow] = useState<{ top: boolean; bottom: boolean }>({
    top: false,
    bottom: false,
  });

  const attentionLabel =
    needsAttentionCount > 0 ? t('rail.attentionBadge', { count: needsAttentionCount }) : undefined;

  const syncOverflow = useCallback(() => {
    const el = navRef.current;
    if (!el) return;
    const top = el.scrollTop > 2;
    const bottom = el.scrollHeight - el.clientHeight - el.scrollTop > 2;
    setOverflow((prev) => (prev.top === top && prev.bottom === bottom ? prev : { top, bottom }));
  }, []);

  useEffect(() => {
    syncOverflow();
    const el = navRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => syncOverflow());
    observer.observe(el);
    return () => observer.disconnect();
  }, [railGroups, syncOverflow]);

  const fallbackRailKeyTipById = useMemo(() => {
    if (externalRailKeyTipsById) return externalRailKeyTipsById;
    const allEntries = [...railGroups.workspace, ...railGroups.tools, ...railGroups.manage];
    return resolveRailKeyTips([
      ...allEntries.map((entry) => {
        const isBuiltin = entry.pluginId.startsWith('atelier.');
        const isRightPanel = entry.kind === 'right-panel' && Boolean(entry.panelId);
        const disabled =
          isRightPanel &&
          (entry.availability === 'unavailable' ||
            (entry.panelScope === 'session' && !hasSessionContext) ||
            !onToggleToolPanel);
        return {
          id: entry.pluginId,
          label: entry.labelKey
            ? translateUiMessage(entry.labelKey)
            : (entry.label ?? entry.pluginId),
          source: isBuiltin ? ('builtin' as const) : ('external' as const),
          quickKey: entry.quickKey,
          disabled,
        };
      }),
      {
        id: 'footer.search',
        label: nav('sidebar.search'),
        source: 'footer' as const,
        quickKey: RAIL_KEYTIP_FOOTER_KEYS.search,
      },
      {
        id: 'footer.settings',
        label: nav('sidebar.settings'),
        source: 'footer' as const,
        quickKey: RAIL_KEYTIP_FOOTER_KEYS.settings,
      },
    ]).byId;
  }, [externalRailKeyTipsById, hasSessionContext, nav, onToggleToolPanel, railGroups]);
  const railKeyTipById = externalRailKeyTipsById ?? fallbackRailKeyTipById;

  const renderEntry = (entry: ActivityRailPluginEntry) => {
    const Icon = entry.Icon;
    const baseLabel = entry.labelKey
      ? translateUiMessage(entry.labelKey)
      : (entry.label ?? entry.pluginId);
    const isTickets = entry.badgeKind === 'tickets-attention';
    const ariaLabel = isTickets && attentionLabel ? `${baseLabel}（${attentionLabel}）` : baseLabel;
    const keyTip = railKeyTipById.get(entry.pluginId)?.key;

    if (entry.kind === 'plugin-surface' && entry.surfaceId) {
      const surfaceId = entry.surfaceId;
      const existingTab = surfaceSnapshot.tabs.find(
        (tab) => tab.pluginId === entry.pluginId && tab.surfaceId === surfaceId,
      );
      const isSurfaceOpen = Boolean(existingTab);
      const isSurfaceActive = Boolean(
        existingTab && surfaceSnapshot.activeTabKey === existingTab.key,
      );

      return (
        <AppTooltip key={entry.pluginId} content={baseLabel} side="right">
          <button
            type="button"
            data-plugin-id={entry.pluginId}
            data-rail-id={entry.pluginId}
            data-rail-kind="plugin-surface"
            className={cn('activity-rail-btn', isSurfaceOpen && 'is-panel-open')}
            aria-label={ariaLabel}
            aria-pressed={isSurfaceOpen}

            onClick={() => {
              if (existingTab && isSurfaceActive) {
                pluginSurfaceRegistry.closeTab(existingTab.key);
                return;
              }
              if (existingTab) {
                pluginSurfaceRegistry.focusTab(existingTab.key);
                return;
              }
              pluginSurfaceRegistry.requestOpenSurface(entry.pluginId, {
                surfaceId,
                resourceKey: surfaceId,
                title: entry.surfaceTitle ?? baseLabel,
              });
              void trustedPluginLoader.activateByEvent(`onSurface:${surfaceId}`, entry.pluginId);
            }}
          >
            <Icon size={18} strokeWidth={1.9} aria-hidden="true" />
            {keyTip ? (
              <kbd className="activity-rail-keytip" aria-hidden="true">
                {keyTip}
              </kbd>
            ) : null}
          </button>
        </AppTooltip>
      );
    }

    if (entry.kind === 'right-panel' && entry.panelId) {
      const panelId = entry.panelId;
      const isPanelOpen = openPanelId === panelId;
      const envUnavailable = entry.availability === 'unavailable';
      const needsSession = entry.panelScope === 'session' && !hasSessionContext;
      const disabled = envUnavailable || needsSession || !onToggleToolPanel;
      const reason = envUnavailable
        ? entry.missingCapability === 'pty-terminal'
          ? plug('availability.ptyUnavailable')
          : plug('availability.desktopRequired')
        : needsSession
          ? wb('quickActions.reason.noSession')
          : undefined;
      const title = reason ? `${baseLabel} · ${reason}` : baseLabel;

      return (
        <AppTooltip key={entry.pluginId} content={title} side="right">
          <button
            ref={(el) => onToolButtonRef?.(panelId, el)}
            type="button"
            data-plugin-id={entry.pluginId}
            data-rail-id={entry.pluginId}
            data-rail-kind="right-panel"
            className={cn('activity-rail-btn', isPanelOpen && 'is-panel-open')}
            aria-label={ariaLabel}
            aria-pressed={isPanelOpen}
            disabled={disabled}

            onClick={(event) => {
              if (!disabled) onToggleToolPanel?.(panelId, event.currentTarget);
            }}
          >
            <Icon size={18} strokeWidth={1.9} aria-hidden="true" />
            {!disabled && keyTip ? (
              <kbd className="activity-rail-keytip" aria-hidden="true">
                {keyTip}
              </kbd>
            ) : null}
          </button>
        </AppTooltip>
      );
    }

    const viewKey = entry.viewId ?? entry.pluginId;
    const isActive = activeNav === viewKey || (entry.viewPath && activeNav === entry.viewPath);
    const title = isTickets && attentionLabel ? `${baseLabel} · ${attentionLabel}` : baseLabel;

    return (
      <AppTooltip key={entry.pluginId} content={title} side="right">
        <button
          type="button"
          data-plugin-id={entry.pluginId}
          data-rail-id={entry.pluginId}
          data-rail-kind="main-view"
          className={cn('activity-rail-btn', isActive && 'is-active')}
          aria-label={ariaLabel}
          aria-current={isActive ? 'page' : undefined}

          onClick={() => {
            if (
              entry.viewId === 'chat' ||
              entry.viewId === 'tickets' ||
              entry.viewId === 'extensions' ||
              entry.viewId === 'agents' ||
              entry.viewId === 'schedules'
            ) {
              onSelectNav(entry.viewId);
              return;
            }
            if (entry.viewPath) {
              onSelectPluginView?.(entry.viewPath);
            }
          }}
        >
          <Icon size={18} strokeWidth={1.9} aria-hidden="true" />
          {isTickets && needsAttentionCount > 0 ? (
            <span className="activity-rail-badge" aria-hidden="true">
              {needsAttentionCount > 99 ? '99+' : needsAttentionCount}
            </span>
          ) : null}
          {keyTip ? (
            <kbd className="activity-rail-keytip" aria-hidden="true">
              {keyTip}
            </kbd>
          ) : null}
        </button>
      </AppTooltip>
    );
  };

  return (
    <aside className="activity-rail" aria-label={t('rail.ariaLabel')}>
      <div className="activity-rail-brand" aria-hidden="true">
        <span className="brand-symbol">
          <i />
          <i />
          <i />
        </span>
      </div>
      <div
        className="activity-rail-scroll-wrap"
        data-overflow-top={overflow.top ? 'true' : 'false'}
        data-overflow-bottom={overflow.bottom ? 'true' : 'false'}
      >
        <nav
          ref={navRef}
          className="activity-rail-nav"
          aria-label={nav('sidebar.mainNavigation')}
          onScroll={syncOverflow}
        >
          {railGroups.workspace.length > 0 ? (
            <div
              className="activity-rail-group"
              role="group"
              aria-label={nav('sidebar.workspaceNavigation')}
            >
              {railGroups.workspace.map(renderEntry)}
            </div>
          ) : null}
          {railGroups.tools.length > 0 ? (
            <>
              <div className="activity-rail-sep" aria-hidden="true" />
              <div
                className="activity-rail-group"
                role="group"
                aria-label={nav('sidebar.toolsNavigation')}
              >
                {railGroups.tools.map(renderEntry)}
              </div>
            </>
          ) : null}
          {railGroups.manage.length > 0 ? (
            <>
              <div className="activity-rail-sep" aria-hidden="true" />
              <div
                className="activity-rail-group"
                role="group"
                aria-label={nav('sidebar.manageNavigation')}
              >
                {railGroups.manage.map(renderEntry)}
              </div>
            </>
          ) : null}
        </nav>
      </div>
      <div className="activity-rail-footer">
        <AppTooltip content={nav('sidebar.search')} side="right">
          <button
            type="button"
            data-rail-id="footer.search"
            className="activity-rail-btn"
            aria-label={nav('sidebar.search')}

            onClick={onOpenSearch}
          >
            <Search size={18} strokeWidth={1.9} aria-hidden="true" />
            {railKeyTipById.get('footer.search')?.key ? (
              <kbd className="activity-rail-keytip" aria-hidden="true">
                {railKeyTipById.get('footer.search')?.key}
              </kbd>
            ) : null}
          </button>
        </AppTooltip>
        <AppTooltip content={nav('sidebar.settings')} side="right">
          <button
            type="button"
            data-rail-id="footer.settings"
            className={cn('activity-rail-btn', activeNav === 'settings' && 'is-active')}
            aria-label={nav('sidebar.settings')}
            aria-current={activeNav === 'settings' ? 'page' : undefined}

            onClick={onOpenSettings}
          >
            <Settings size={18} strokeWidth={1.9} aria-hidden="true" />
            {railKeyTipById.get('footer.settings')?.key ? (
              <kbd className="activity-rail-keytip" aria-hidden="true">
                {railKeyTipById.get('footer.settings')?.key}
              </kbd>
            ) : null}
          </button>
        </AppTooltip>
      </div>
    </aside>
  );
}
