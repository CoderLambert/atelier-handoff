/**
 * @file examples/plugins/notify-hub/src/client/NotifyStatusItem.tsx
 * @implementation Notify Hub 状态栏铃铛指示器插槽组件。
 * @updated 2026-12-29T22:45:00-08:00
 */

import { useEffect, useState } from 'react';
import type { AtelierHostSDK, PluginSlotRenderProps } from '@atelier/plugin-sdk';
import { Bell, BellRing } from 'lucide-react';
import type { NotifyConfigClient } from './config-client';
import type { NotifyConfig } from './types';
import { HostTooltip } from './host-tooltip';

export interface NotifyStatusItemProps extends PluginSlotRenderProps {
  readonly sdk: AtelierHostSDK;
  readonly configClient: NotifyConfigClient;
  readonly onOpenConsole: () => void;
}

export function NotifyStatusItem({
  projectId,
  sdk,
  configClient,
  onOpenConsole,
}: NotifyStatusItemProps) {
  const [cfg, setCfg] = useState<NotifyConfig>(() => configClient.getSharedConfig());

  useEffect(() => {
    let alive = true;
    const unsubStore = configClient.subscribe((next) => {
      if (alive) setCfg(next);
    });
    void configClient.hydrateConfig(projectId);

    let unsubEvent: (() => void) | null = null;
    void sdk.worker
      .onEvent((evt) => {
        if (!alive || evt?.event !== 'notify.updated') return;
        void sdk.worker
          .call<NotifyConfig>('config.get', {})
          .then((next) => {
            if (alive) configClient.broadcastConfig(next);
          })
          .catch(() => undefined);
      })
      .then((fn) => {
        if (alive) unsubEvent = fn;
        else fn?.();
      })
      .catch(() => undefined);

    return () => {
      alive = false;
      unsubStore();
      unsubEvent?.();
    };
  }, [projectId, sdk, configClient]);

  const activeCount = cfg.channels.filter((c) => c.enabled && c.configured !== false).length;
  const isOn = cfg.enabled;
  const dotState = !isOn ? 'off' : activeCount > 0 ? 'active' : 'idle';

  return (
    <HostTooltip content="Open Notify Hub — Configure Webhooks & Notifications">
      <button type="button" className="nh-status-btn" onClick={onOpenConsole}>
        {isOn && activeCount > 0 ? (
          <BellRing size={12} aria-hidden="true" />
        ) : (
          <Bell size={12} aria-hidden="true" />
        )}
        <span className="nh-status-dot" data-state={dotState} />
        <span className="nh-status-label" data-muted={!isOn}>
          {isOn ? `Notify: On (${activeCount})` : 'Notify: Off'}
        </span>
      </button>
    </HostTooltip>
  );
}
