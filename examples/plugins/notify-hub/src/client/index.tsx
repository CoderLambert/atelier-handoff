/**
 * @file examples/plugins/notify-hub/src/client/index.tsx
 * @implementation Notify Hub 客户端入口：注入样式、注册状态栏插槽、控制台面板与命令。
 * @updated 2026-12-29T22:45:00-08:00
 */

import type { ComponentType } from 'react';
import type {
  AtelierHostBadgeProps,
  AtelierHostButtonProps,
  AtelierHostInputProps,
  AtelierHostSDK,
  AtelierHostSwitchProps,
  PluginSlotRenderProps,
  PluginSurfaceRenderProps,
} from '@atelier/plugin-sdk';
import { createNotifyConfigClient, PLUGIN_ID } from './config-client';
import { NotifyConsoleSurface } from './console/NotifyConsoleSurface';
import { NotifyStatusItem } from './NotifyStatusItem';
import stylesText from './styles.css';
import { clearPluginHostTooltip, setPluginHostTooltip } from './host-tooltip';

function injectStyles(): () => void {
  if (typeof document === 'undefined') return () => {};
  const attr = 'data-atelier-plugin';
  const selector = `style[${attr}="${PLUGIN_ID}"]`;
  let el = document.head.querySelector<HTMLStyleElement>(selector);
  if (!el) {
    el = document.createElement('style');
    el.setAttribute(attr, PLUGIN_ID);
    el.textContent = stylesText;
    document.head.appendChild(el);
  }
  return () => {
    const existing = document.head.querySelector(selector);
    if (existing) existing.remove();
  };
}

let cleanupStyles: (() => void) | null = null;

export function activate(sdk: AtelierHostSDK): void {
  setPluginHostTooltip(sdk);
  cleanupStyles = injectStyles();

  const HostButton = sdk.ui.components.Button as ComponentType<AtelierHostButtonProps>;
  const HostBadge = sdk.ui.components.Badge as ComponentType<AtelierHostBadgeProps>;
  const HostInput = sdk.ui.components.Input as ComponentType<AtelierHostInputProps>;
  const HostSwitch = sdk.ui.components.Switch as ComponentType<AtelierHostSwitchProps>;
  const configClient = createNotifyConfigClient(sdk);

  const openConsoleSurface = (): void => {
    sdk.ui.openSurface({
      surfaceId: 'notify-console',
      resourceKey: 'notify-console',
      title: 'Notify Hub',
    });
  };

  sdk.ui.registerSlot({
    id: 'notify-status',
    slot: 'status-bar',
    order: 40,
    render: (props: PluginSlotRenderProps) => (
      <NotifyStatusItem
        {...props}
        sdk={sdk}
        configClient={configClient}
        onOpenConsole={openConsoleSurface}
      />
    ),
  });

  sdk.ui.registerSurface({
    id: 'notify-console',
    title: 'Notify Hub',
    singleton: true,
    render: (props: PluginSurfaceRenderProps) => (
      <NotifyConsoleSurface
        {...props}
        sdk={sdk}
        configClient={configClient}
        HostButton={HostButton}
        HostBadge={HostBadge}
        HostInput={HostInput}
        HostSwitch={HostSwitch}
      />
    ),
  });

  sdk.ui.registerCommand({
    id: 'open-hub',
    title: 'Notify Hub: Configure Webhooks & Notifications',
    titleZh: '通知中心：配置 Webhook 与通知',
    description: 'Manage Feishu, DingTalk, Slack, and custom webhooks',
    descriptionZh: '管理飞书、钉钉、Slack 与自定义 Webhook 通知',
    run: () => openConsoleSurface(),
  });
}

export function deactivate(): void {
  clearPluginHostTooltip();
  cleanupStyles?.();
  cleanupStyles = null;
}
