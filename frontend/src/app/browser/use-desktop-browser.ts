/**
 * @file 封装桌面浏览器的状态订阅与统一面板动作绑定。
 * @implementation 管理原生浏览器状态订阅（优先走 Typed RPC 事件订阅）并接入 Command-First 面板动作处理器，保持 desktop-browser.tsx 聚焦于视图与工具栏编排。
 * @updated 2026-12-14T00:01:00-08:00
 */
import { useEffect, useState } from 'react';
import type { DesktopBrowserState } from '@shared/desktop/browser';
import { subscribeDesktopBrowserState } from '@/desktop-rpc/browser';
import {
  isBrowserActionReady,
  usePanelActionHandlers,
} from '../quick-actions/panel-action-runtime';

export function useDesktopBrowser(projectId: string | undefined) {
  const [state, setState] = useState<DesktopBrowserState>();
  useEffect(() => {
    const bridge = window.atelierDesktop;
    if (!bridge || !projectId) return;
    const cleanup = subscribeDesktopBrowserState((current) => {
      if (current.projectId === projectId) setState(current);
    });
    void bridge.command(projectId, 'state').catch(() => {});
    return cleanup;
  }, [projectId]);
  return state?.projectId === projectId ? state : undefined;
}

export function useDesktopBrowserPanelActions(options: {
  projectId: string;
  hasBridge: boolean;
  hasState: boolean;
  pending: boolean;
  transferring: boolean;
  canReload: boolean;
  onNewTab: () => void;
  onReload: () => void;
}) {
  return usePanelActionHandlers('atelier.browser', {
    projectId: options.projectId,
    ready: isBrowserActionReady({
      hasBridge: options.hasBridge,
      hasState: options.hasState,
      pending: options.pending,
      transferring: options.transferring,
    }),
    handlers: {
      'new-tab': options.onNewTab,
      reload: () => {
        if (options.canReload) options.onReload();
      },
    },
  });
}
