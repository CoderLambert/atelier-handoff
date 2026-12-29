/**
 * @file 组装工作台 Vim Leader 导航动作与动态 Activity Rail KeyTips 映射。
 * @implementation 从统一插件栏分组与现有快捷键命令单源派生 go/window/session 三组可执行项，保持外部插件路由与跨视图面板打开语义一致。
 * @updated 2026-12-29T06:14:00-08:00
 */
import { useEffect, useMemo, useRef } from 'react';
import {
  RAIL_KEYTIP_FOOTER_KEYS,
  resolveRailKeyTips,
  type RailKeyTipMap,
  type ShortcutCommand,
  type WhichKeyItem,
} from '@features/shortcuts';
import { translateUiMessage, useUiTranslation } from '@/i18n';
import { dispatchWorkspaceCommand } from '@/utils/workspace-commands';
import {
  pluginSurfaceRegistry,
  trustedPluginLoader,
  type ActivityRailPluginGroups,
} from '../plugins';
import type { View } from '../store';

export interface UseLeaderNavigationInput {
  readonly railGroups: ActivityRailPluginGroups;
  readonly activeView: View;
  readonly pathname: string;
  readonly hasSessionContext: boolean;
  readonly fullWindow: boolean;
  readonly shortcutCommands: readonly ShortcutCommand[];
  readonly collapseRight: (focus?: boolean) => void;
  readonly onSelectView: (view: View) => void;
  readonly onSelectPluginView: (viewPath: string) => void;
  readonly onToggleRightPanel: (panelId: string, mode?: 'toggle' | 'open') => void;
  readonly onOpenSearch: () => void;
  readonly onOpenSettings: () => void;
  readonly onNewSession: () => void;
}

export interface LeaderNavigationResult {
  readonly railKeyTips: RailKeyTipMap;
  readonly leaderWindowActions: readonly WhichKeyItem[];
  readonly leaderSessionActions: readonly WhichKeyItem[];
}

export function useLeaderNavigation({
  railGroups,
  activeView,
  pathname,
  hasSessionContext,
  fullWindow,
  shortcutCommands,
  collapseRight,
  onSelectView,
  onSelectPluginView,
  onToggleRightPanel,
  onOpenSearch,
  onOpenSettings,
  onNewSession,
}: UseLeaderNavigationInput): LeaderNavigationResult {
  const { t: sc } = useUiTranslation('shortcuts');
  const { t: nav } = useUiTranslation('navigation');
  const inChatWorkspace =
    pathname !== '/tickets' && !pathname.startsWith('/plugins/') && activeView === 'chat';
  const pendingRightPanelRef = useRef<string | null>(null);
  const pendingRightPanelOriginPathRef = useRef<string | null>(null);

  useEffect(() => {
    const pendingPanel = pendingRightPanelRef.current;
    if (!pendingPanel) return;
    if (inChatWorkspace) {
      pendingRightPanelRef.current = null;
      pendingRightPanelOriginPathRef.current = null;
      onToggleRightPanel(pendingPanel, 'open');
      return;
    }
    if (
      pendingRightPanelOriginPathRef.current !== null &&
      pathname !== pendingRightPanelOriginPathRef.current
    ) {
      pendingRightPanelRef.current = null;
      pendingRightPanelOriginPathRef.current = null;
    }
  }, [inChatWorkspace, onToggleRightPanel, pathname]);

  const railKeyTips = useMemo(() => {
    const allEntries = [...railGroups.workspace, ...railGroups.tools, ...railGroups.manage];

    return resolveRailKeyTips([
      ...allEntries.map((entry) => {
        const isBuiltin = entry.pluginId.startsWith('atelier.');
        const label = entry.labelKey
          ? translateUiMessage(entry.labelKey)
          : (entry.label ?? entry.pluginId);

        if (entry.kind === 'plugin-surface' && entry.surfaceId) {
          const surfaceId = entry.surfaceId;
          return {
            id: entry.pluginId,
            label,
            source: isBuiltin ? ('builtin' as const) : ('external' as const),
            quickKey: entry.quickKey,
            run: () => {
              const snapshot = pluginSurfaceRegistry.getSnapshot();
              const existingTab = snapshot.tabs.find(
                (tab) => tab.pluginId === entry.pluginId && tab.surfaceId === surfaceId,
              );
              if (existingTab && snapshot.activeTabKey === existingTab.key) {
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
                title: entry.surfaceTitle ?? label,
              });
              void trustedPluginLoader.activateByEvent(`onSurface:${surfaceId}`, entry.pluginId);
            },
          };
        }

        if (entry.kind === 'right-panel' && entry.panelId) {
          const panelId = entry.panelId;
          const disabled =
            entry.availability === 'unavailable' ||
            (entry.panelScope === 'session' && !hasSessionContext);
          return {
            id: entry.pluginId,
            label,
            source: isBuiltin ? ('builtin' as const) : ('external' as const),
            quickKey: entry.quickKey,
            disabled,
            run: () => {
              if (!inChatWorkspace) {
                pendingRightPanelRef.current = panelId;
                pendingRightPanelOriginPathRef.current = pathname;
                dispatchWorkspaceCommand('view.chat');
                return;
              }
              onToggleRightPanel(panelId, 'toggle');
            },
          };
        }

        return {
          id: entry.pluginId,
          label,
          source: isBuiltin ? ('builtin' as const) : ('external' as const),
          quickKey: entry.quickKey,
          run: () => {
            if (fullWindow) collapseRight(false);
            if (entry.viewId === 'chat') {
              dispatchWorkspaceCommand('view.chat');
              return;
            }
            if (entry.viewId === 'tickets') {
              dispatchWorkspaceCommand('view.tickets');
              return;
            }
            if (
              entry.viewId === 'extensions' ||
              entry.viewId === 'agents' ||
              entry.viewId === 'schedules'
            ) {
              onSelectView(entry.viewId);
              return;
            }
            if (entry.viewPath) {
              onSelectPluginView(entry.viewPath);
            }
          },
        };
      }),
      {
        id: 'footer.search',
        label: sc('whichKeyGlobalSearch'),
        source: 'footer' as const,
        quickKey: RAIL_KEYTIP_FOOTER_KEYS.search,
        run: onOpenSearch,
      },
      {
        id: 'footer.settings',
        label: nav('sidebar.settings'),
        source: 'footer' as const,
        quickKey: RAIL_KEYTIP_FOOTER_KEYS.settings,
        run: onOpenSettings,
      },
    ]);
  }, [
    collapseRight,
    fullWindow,
    hasSessionContext,
    inChatWorkspace,
    nav,
    onOpenSearch,
    onOpenSettings,
    onSelectPluginView,
    onSelectView,
    onToggleRightPanel,
    pathname,
    railGroups,
    sc,
  ]);

  const { leaderWindowActions, leaderSessionActions } = useMemo(() => {
    const byId = new Map(shortcutCommands.map((cmd) => [cmd.id, cmd]));
    const pick = (key: string, id: string): WhichKeyItem | null => {
      const cmd = byId.get(id);
      if (!cmd) return null;
      return { id, key, label: cmd.label, disabled: !cmd.available, onSelect: cmd.run };
    };

    const windowActions = [
      pick('h', 'layout.toggleLeft'),
      pick('l', 'layout.toggleRight'),
      pick('z', 'panel.toggleFullscreen'),
      pick('x', 'panel.close'),
    ].filter((item): item is WhichKeyItem => item !== null);

    const sessionActions: WhichKeyItem[] = [
      pick('s', 'sessions.switch'),
      { id: 'sessions.new', key: 'n', label: sc('whichKeyNewSession'), onSelect: onNewSession },
      pick('j', 'sessions.next'),
      pick('k', 'sessions.previous'),
      {
        id: 'sessions.search',
        key: '/',
        label: sc('whichKeyGlobalSearch'),
        onSelect: onOpenSearch,
      },
    ].filter((item): item is WhichKeyItem => item !== null);

    return { leaderWindowActions: windowActions, leaderSessionActions: sessionActions };
  }, [onNewSession, onOpenSearch, sc, shortcutCommands]);

  return { railKeyTips, leaderWindowActions, leaderSessionActions };
}
