/**
 * @file examples/plugins/notify-hub/src/client/config-client.ts
 * @implementation Notify Hub 客户端配置脱敏持久化、Worker 同步与订阅通知器。
 * @updated 2026-12-26
 */

import type { AtelierHostSDK } from '@atelier/plugin-sdk';
import type { NotifyConfig } from './types';

export const PLUGIN_ID = 'community.notify-hub';
export const STORAGE_KEY = 'notify-hub-config';

export function formatTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso);
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  } catch {
    return String(iso);
  }
}

export function stripSecretsForStorage(
  cfg: Partial<NotifyConfig> | null | undefined,
): NotifyConfig {
  return {
    enabled: cfg?.enabled !== false,
    onlyOnError: Boolean(cfg?.onlyOnError),
    channels: Array.isArray(cfg?.channels)
      ? cfg.channels.map((ch) => ({
          id: String(ch.id || ''),
          provider: String(ch.provider || 'custom'),
          label: String(ch.label || ''),
          enabled: ch.enabled !== false,
          maskedUrl: String(ch.maskedUrl || ''),
          hasToken: Boolean(ch.hasToken),
        }))
      : [],
  };
}

export function toErrorMessage(err: unknown): string {
  if (err instanceof Error && err.message) return err.message;
  return String(err);
}

export interface NotifyConfigClient {
  getSharedConfig: () => NotifyConfig;
  subscribe: (listener: (cfg: NotifyConfig) => void) => () => void;
  broadcastConfig: (next: Partial<NotifyConfig> | null | undefined) => void;
  persistMetadata: (projectId: string | null, cfg: NotifyConfig) => Promise<void>;
  hydrateConfig: (projectId: string | null, force?: boolean) => Promise<NotifyConfig>;
}

export function createNotifyConfigClient(sdk: AtelierHostSDK): NotifyConfigClient {
  let sharedConfig: NotifyConfig = { enabled: true, onlyOnError: false, channels: [] };
  let hydratedScope: string | null = null;
  const listeners = new Set<(cfg: NotifyConfig) => void>();

  function scopeKey(projectId: string | null): string {
    return projectId ? `project:${projectId}` : 'global';
  }

  function broadcastConfig(next: Partial<NotifyConfig> | null | undefined): void {
    sharedConfig = {
      enabled: next?.enabled !== false,
      onlyOnError: Boolean(next?.onlyOnError),
      channels: Array.isArray(next?.channels) ? next.channels : [],
    };
    for (const fn of listeners) fn(sharedConfig);
  }

  async function persistMetadata(projectId: string | null, cfg: NotifyConfig): Promise<void> {
    try {
      await sdk.storage.put(STORAGE_KEY, stripSecretsForStorage(cfg), scopeKey(projectId));
    } catch {
      /* Ignore transient storage write errors. */
    }
  }

  async function hydrateConfig(projectId: string | null, force = false): Promise<NotifyConfig> {
    const scope = scopeKey(projectId);
    try {
      if (force || hydratedScope !== scope) {
        const stored = await sdk.storage.get(STORAGE_KEY, scope);
        if (stored?.value && typeof stored.value === 'object') {
          const synced = await sdk.worker.call<NotifyConfig>(
            'config.save',
            stripSecretsForStorage(stored.value as Partial<NotifyConfig>),
          );
          hydratedScope = scope;
          broadcastConfig(synced);
          return synced;
        }
        hydratedScope = scope;
      }
      const live = await sdk.worker.call<NotifyConfig>('config.get', {});
      broadcastConfig(live);
      return live;
    } catch {
      return sharedConfig;
    }
  }

  return {
    getSharedConfig: () => sharedConfig,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    broadcastConfig,
    persistMetadata,
    hydrateConfig,
  };
}
