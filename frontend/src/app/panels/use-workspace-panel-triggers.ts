/**
 * @file 维护右栏工具按钮引用并支持收起面板时恢复焦点。
 * @implementation 按 panelId 注册内置与外部插件触发器 ref，收起时仅当焦点仍在右栏内才回退到对应触发按钮。
 * @updated 2026-12-27T02:40:00-06:00
 */
import { useCallback, useRef } from 'react';
import { BUILTIN_PANEL_IDS } from './registry';

export function useWorkspacePanelTriggers() {
  const gitTrigger = useRef<HTMLButtonElement>(null);
  const browserTrigger = useRef<HTMLButtonElement>(null);
  const terminalTrigger = useRef<HTMLButtonElement>(null);
  const sideChatTrigger = useRef<HTMLButtonElement>(null);
  const externalToolTriggers = useRef(new Map<string, HTMLButtonElement | null>());

  const registerRailToolTrigger = useCallback(
    (panelId: string, element: HTMLButtonElement | null) => {
      if (panelId === BUILTIN_PANEL_IDS.git) {
        (gitTrigger as { current: HTMLButtonElement | null }).current = element;
      } else if (panelId === BUILTIN_PANEL_IDS.terminal) {
        (terminalTrigger as { current: HTMLButtonElement | null }).current = element;
      } else if (panelId === BUILTIN_PANEL_IDS.browser) {
        (browserTrigger as { current: HTMLButtonElement | null }).current = element;
      } else if (element) {
        externalToolTriggers.current.set(panelId, element);
      } else {
        externalToolTriggers.current.delete(panelId);
      }
    },
    [],
  );

  const focusExternalTrigger = useCallback((pluginId: string) => {
    requestAnimationFrame(() => {
      const trigger = externalToolTriggers.current.get(pluginId);
      if (trigger?.isConnected) {
        trigger.scrollIntoView?.({ block: 'nearest' });
        trigger.focus({ preventScroll: true });
      }
    });
  }, []);

  const focusActiveTrigger = useCallback((activePanel?: string) => {
    requestAnimationFrame(() => {
      const trigger =
        activePanel === 'git'
          ? gitTrigger.current
          : activePanel === 'terminal'
            ? terminalTrigger.current
            : activePanel === 'side-chat'
              ? sideChatTrigger.current
              : activePanel === 'browser'
                ? browserTrigger.current
                : activePanel
                  ? (externalToolTriggers.current.get(activePanel) ?? null)
                  : null;
      trigger?.scrollIntoView?.({ block: 'nearest' });
      trigger?.focus({ preventScroll: true });
    });
  }, []);

  return {
    gitTrigger,
    browserTrigger,
    terminalTrigger,
    sideChatTrigger,
    registerRailToolTrigger,
    focusExternalTrigger,
    focusActiveTrigger,
  };
}
