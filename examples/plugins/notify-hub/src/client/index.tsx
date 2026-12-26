/**
 * Notify Hub — Tier 2 Trusted Host UI Bundle (TypeScript + React 19 JSX)
 *
 * - Persists ONLY non-secret channel metadata & trigger flags in `sdk.storage`
 * - Stores webhook URLs and optional tokens strictly in the encrypted host vault
 *   via worker RPC (`credentials.setChannel` / `credentials.removeChannel`)
 * - Contributes a compact status-bar bell widget and a 2-section Notify Hub console
 */
import type { ComponentType, FormEvent } from 'react';
import { useCallback, useEffect, useState } from 'react';
import type {
  AtelierHostBadgeProps,
  AtelierHostButtonProps,
  AtelierHostInputProps,
  AtelierHostSDK,
  AtelierHostSwitchProps,
  PluginSlotRenderProps,
  PluginSurfaceRenderProps,
} from '@atelier/plugin-sdk';
import {
  AlertCircle,
  Bell,
  BellRing,
  CheckCircle2,
  Lock,
  Plus,
  RefreshCw,
  Send,
  Trash2,
  XCircle,
} from 'lucide-react';
import stylesText from './styles.css';
import {
  PROVIDERS,
  PROVIDER_LABELS,
  type DeliveryRecord,
  type HistoryListResult,
  type NotifyChannel,
  type NotifyConfig,
  type NotifyProviderId,
  type RemoveChannelResult,
  type SendTestResult,
  type SetChannelResult,
} from './types';

const PLUGIN_ID = 'community.notify-hub';
const STORAGE_KEY = 'notify-hub-config';

function injectStyles(): () => void {
  if (typeof document === 'undefined') return () => {};
  const selector = `style[data-atelier-plugin="${PLUGIN_ID}"]`;
  let styleEl = document.head.querySelector<HTMLStyleElement>(selector);
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.setAttribute('data-atelier-plugin', PLUGIN_ID);
    styleEl.textContent = stylesText;
    document.head.appendChild(styleEl);
  }
  return () => {
    const existing = document.head.querySelector<HTMLStyleElement>(selector);
    if (existing) existing.remove();
  };
}

function formatTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso);
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  } catch {
    return String(iso);
  }
}

function stripSecretsForStorage(cfg: Partial<NotifyConfig> | null | undefined): NotifyConfig {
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

function toErrorMessage(err: unknown): string {
  if (err instanceof Error && err.message) return err.message;
  return String(err);
}

let cleanupStyles: (() => void) | null = null;

export function activate(sdk: AtelierHostSDK): void {
  cleanupStyles = injectStyles();

  const HostButton = sdk.ui.components.Button as ComponentType<AtelierHostButtonProps>;
  const HostBadge = sdk.ui.components.Badge as ComponentType<AtelierHostBadgeProps>;
  const HostInput = sdk.ui.components.Input as ComponentType<AtelierHostInputProps>;
  const HostSwitch = sdk.ui.components.Switch as ComponentType<AtelierHostSwitchProps>;

  /* ── Shared Reactive Config Store (hydrated from sdk.storage -> worker) ── */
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

  const openConsoleSurface = (): void => {
    sdk.ui.openSurface({
      surfaceId: 'notify-console',
      resourceKey: 'notify-console',
      title: 'Notify Hub',
    });
  };

  /* ── 1. Compact Status Bar Bell Indicator ── */
  function NotifyStatusItem({ projectId }: PluginSlotRenderProps) {
    const [cfg, setCfg] = useState<NotifyConfig>(sharedConfig);

    useEffect(() => {
      let alive = true;
      const onUpdate = (next: NotifyConfig) => {
        if (alive) setCfg(next);
      };
      listeners.add(onUpdate);
      void hydrateConfig(projectId);

      let unsubEvent: (() => void) | null = null;
      void sdk.worker
        .onEvent((evt) => {
          if (!alive || evt?.event !== 'notify.updated') return;
          void sdk.worker
            .call<NotifyConfig>('config.get', {})
            .then((next) => {
              if (alive) broadcastConfig(next);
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
        listeners.delete(onUpdate);
        unsubEvent?.();
      };
    }, [projectId]);

    const activeCount = cfg.channels.filter((c) => c.enabled && c.configured !== false).length;
    const isOn = cfg.enabled;
    const dotState = !isOn ? 'off' : activeCount > 0 ? 'active' : 'idle';

    return (
      <button
        type="button"
        className="nh-status-btn"
        onClick={openConsoleSurface}
        title="Open Notify Hub — Configure Webhooks & Notifications"
      >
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
    );
  }

  /* ── 2. Notify Hub Console Surface ── */
  function NotifyConsoleSurface({ projectId }: PluginSurfaceRenderProps) {
    const [cfg, setCfg] = useState<NotifyConfig>(sharedConfig);
    const [history, setHistory] = useState<DeliveryRecord[]>([]);
    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState(false);
    const [testingId, setTestingId] = useState('');
    const [error, setError] = useState('');

    // Add channel form state
    const [provider, setProvider] = useState<NotifyProviderId>('slack');
    const [label, setLabel] = useState('');
    const [webhookUrl, setWebhookUrl] = useState('');
    const [token, setToken] = useState('');

    const refreshHistory = useCallback(async () => {
      try {
        const res = await sdk.worker.call<HistoryListResult>('history.list', { limit: 50 });
        setHistory(Array.isArray(res?.items) ? res.items : []);
      } catch {
        setHistory([]);
      }
    }, []);

    const refreshAll = useCallback(async () => {
      setLoading(true);
      try {
        await hydrateConfig(projectId);
        await refreshHistory();
        setError('');
      } catch (err) {
        setError(toErrorMessage(err));
      } finally {
        setLoading(false);
      }
    }, [projectId, refreshHistory]);

    useEffect(() => {
      let alive = true;
      const onUpdate = (next: NotifyConfig) => {
        if (alive) setCfg(next);
      };
      listeners.add(onUpdate);
      void refreshAll();

      let unsubEvent: (() => void) | null = null;
      void sdk.worker
        .onEvent((evt) => {
          if (!alive || evt?.event !== 'notify.updated') return;
          void sdk.worker
            .call<NotifyConfig>('config.get', {})
            .then((next) => {
              if (alive) broadcastConfig(next);
            })
            .catch(() => undefined);
          void refreshHistory();
        })
        .then((fn) => {
          if (alive) unsubEvent = fn;
          else fn?.();
        })
        .catch(() => undefined);

      return () => {
        alive = false;
        listeners.delete(onUpdate);
        unsubEvent?.();
      };
    }, [refreshAll, refreshHistory]);

    const saveConfigPatch = async (patch: Partial<NotifyConfig>) => {
      setBusy(true);
      setError('');
      try {
        const nextPayload = {
          enabled: patch.enabled ?? cfg.enabled,
          onlyOnError: patch.onlyOnError ?? cfg.onlyOnError,
          channels: patch.channels ?? cfg.channels,
        };
        const saved = await sdk.worker.call<NotifyConfig>('config.save', nextPayload);
        broadcastConfig(saved);
        await persistMetadata(projectId, saved);
      } catch (err) {
        setError(toErrorMessage(err));
      } finally {
        setBusy(false);
      }
    };

    const handleAddChannel = async (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      const trimmedUrl = webhookUrl.trim();
      if (!trimmedUrl) {
        setError('Please enter a webhook URL.');
        return;
      }
      setBusy(true);
      setError('');
      try {
        const res = await sdk.worker.call<SetChannelResult>('credentials.setChannel', {
          provider,
          label: label.trim() || `${PROVIDER_LABELS[provider] || provider} Webhook`,
          webhookUrl: trimmedUrl,
          token: token.trim() || undefined,
          enabled: true,
        });
        if (res?.config) {
          broadcastConfig(res.config);
          await persistMetadata(projectId, res.config);
        }
        setLabel('');
        setWebhookUrl('');
        setToken('');
        sdk.ui.toast({
          message: `Saved encrypted channel "${res?.channel?.label || label || provider}"`,
          tone: 'success',
          durationMs: 2400,
        });
      } catch (err) {
        setError(toErrorMessage(err));
      } finally {
        setBusy(false);
      }
    };

    const handleToggleChannel = async (channelId: string, nextEnabled: boolean) => {
      const nextChannels = cfg.channels.map((ch) =>
        ch.id === channelId ? { ...ch, enabled: nextEnabled } : ch,
      );
      await saveConfigPatch({ channels: nextChannels });
    };

    const handleRemoveChannel = async (channel: NotifyChannel) => {
      setBusy(true);
      setError('');
      try {
        const res = await sdk.worker.call<RemoveChannelResult>('credentials.removeChannel', {
          id: channel.id,
        });
        if (res?.config) {
          broadcastConfig(res.config);
          await persistMetadata(projectId, res.config);
        }
        sdk.ui.toast({
          message: `Removed channel "${channel.label}"`,
          tone: 'info',
          durationMs: 2000,
        });
      } catch (err) {
        setError(toErrorMessage(err));
      } finally {
        setBusy(false);
      }
    };

    const handleTestChannel = async (channelId = '') => {
      setTestingId(channelId || '__all__');
      setError('');
      try {
        const res = await sdk.worker.call<SendTestResult>(
          'notify.sendTest',
          channelId ? { channelId } : {},
        );
        await refreshHistory();
        const okCount = Number(res?.delivered || 0);
        const failCount = Number(res?.failed || 0);
        sdk.ui.toast({
          message:
            failCount === 0
              ? `Test notification delivered (${okCount})`
              : `Test finished: ${okCount} delivered, ${failCount} failed`,
          tone: failCount === 0 ? 'success' : 'error',
          durationMs: 2600,
        });
      } catch (err) {
        setError(toErrorMessage(err));
      } finally {
        setTestingId('');
      }
    };

    const handleClearHistory = async () => {
      setBusy(true);
      try {
        await sdk.worker.call('history.clear', {});
        setHistory([]);
      } catch (err) {
        setError(toErrorMessage(err));
      } finally {
        setBusy(false);
      }
    };

    const selectedProviderMeta = PROVIDERS.find((p) => p.id === provider) ?? PROVIDERS[0];
    const hasEnabledChannels = cfg.channels.some((c) => c.enabled);

    return (
      <div className="nh-console">
        {/* Header */}
        <header className="nh-header">
          <div className="nh-header-lead">
            <div className="nh-header-icon">
              <Bell size={16} aria-hidden="true" />
            </div>
            <div>
              <div className="nh-title">Notify Hub</div>
              <div className="nh-subtitle">
                Encrypted webhook delivery for Atelier run completions &amp; slash commands
              </div>
            </div>
          </div>
          <HostBadge variant="outline" className="nh-badge nh-badge-vault">
            <Lock size={11} aria-hidden="true" />
            <span>AES-256-GCM Host Vault</span>
          </HostBadge>
        </header>

        {error && (
          <div className="nh-error" role="alert">
            <AlertCircle size={14} aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        {/* Section 1: Channels & Triggers */}
        <section className="nh-section">
          <div className="nh-section-header">
            <div className="nh-section-title">Channels &amp; Triggers</div>
            <span className="nh-section-meta">
              {cfg.channels.length} channel{cfg.channels.length === 1 ? '' : 's'} configured
            </span>
          </div>

          {/* Trigger toggles */}
          <div className="nh-triggers">
            <div className="nh-toggle-row">
              <div className="nh-toggle-text">
                <div className="nh-toggle-label">Enable notifications</div>
                <div className="nh-toggle-desc">
                  Dispatch webhook alerts when agent runs complete.
                </div>
              </div>
              <HostSwitch
                checked={cfg.enabled}
                disabled={busy}
                aria-label="Enable notifications"
                onCheckedChange={(val) => void saveConfigPatch({ enabled: val })}
              />
            </div>

            <div className="nh-toggle-row">
              <div className="nh-toggle-text">
                <div className="nh-toggle-label">Only notify on failed runs</div>
                <div className="nh-toggle-desc">
                  Skip notifications for successful completions and alert only on errors or
                  timeouts.
                </div>
              </div>
              <HostSwitch
                checked={cfg.onlyOnError}
                disabled={busy || !cfg.enabled}
                aria-label="Only notify on failed runs"
                onCheckedChange={(val) => void saveConfigPatch({ onlyOnError: val })}
              />
            </div>
          </div>

          {/* Add Channel Form */}
          <form className="nh-form" onSubmit={(e) => void handleAddChannel(e)}>
            <div className="nh-field nh-field-full">
              <span id="nh-provider-label">Provider</span>
              <div
                className="nh-provider-group"
                role="radiogroup"
                aria-labelledby="nh-provider-label"
              >
                {PROVIDERS.map((p, index) => {
                  const active = provider === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      tabIndex={active ? 0 : -1}
                      className={`nh-provider-pill${active ? ' is-active' : ''}`}
                      onClick={() => setProvider(p.id)}
                      onKeyDown={(event) => {
                        let nextIndex = -1;
                        if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
                          nextIndex = (index + 1) % PROVIDERS.length;
                        } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
                          nextIndex = (index - 1 + PROVIDERS.length) % PROVIDERS.length;
                        } else if (event.key === 'Home') {
                          nextIndex = 0;
                        } else if (event.key === 'End') {
                          nextIndex = PROVIDERS.length - 1;
                        }
                        if (nextIndex >= 0) {
                          event.preventDefault();
                          const next = PROVIDERS[nextIndex];
                          if (next) {
                            setProvider(next.id);
                            const radios = event.currentTarget
                              .closest('[role="radiogroup"]')
                              ?.querySelectorAll<HTMLButtonElement>('[role="radio"]');
                            radios?.[nextIndex]?.focus();
                          }
                        }
                      }}
                    >
                      {p.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <label className="nh-field">
              <span>Label</span>
              <HostInput
                type="text"
                className="nh-input"
                value={label}
                placeholder="#dev-alerts"
                aria-label="Channel label"
                onChange={(e) => setLabel(e.target.value.slice(0, 64))}
              />
            </label>

            <label className="nh-field nh-field-full">
              <span>Webhook URL (stored encrypted in host vault)</span>
              <HostInput
                type="password"
                className="nh-input nh-mono"
                value={webhookUrl}
                placeholder={selectedProviderMeta.placeholder}
                aria-label="Webhook URL"
                onChange={(e) => setWebhookUrl(e.target.value)}
              />
            </label>

            <label className="nh-field nh-field-full">
              <span>Signing / Bearer Token ({selectedProviderMeta.tokenHint})</span>
              <HostInput
                type="password"
                className="nh-input nh-mono"
                value={token}
                placeholder="Leave blank if not required"
                aria-label="Signing or Bearer token"
                onChange={(e) => setToken(e.target.value)}
              />
            </label>

            <div className="nh-form-footer">
              <span className="nh-vault-note">
                <Lock size={11} aria-hidden="true" />
                <span>Raw secrets never leave the worker process.</span>
              </span>
              <HostButton type="submit" variant="default" size="xs" disabled={busy}>
                <Plus size={12} aria-hidden="true" />
                <span>Add Channel</span>
              </HostButton>
            </div>
          </form>

          {/* Configured channels list */}
          {loading && cfg.channels.length === 0 ? (
            <div className="nh-empty">Loading channels...</div>
          ) : cfg.channels.length === 0 ? (
            <div className="nh-empty">
              No webhook channels configured yet. Add a channel above or test with /notify-test.
            </div>
          ) : (
            <div className="nh-channel-list">
              {cfg.channels.map((ch) => (
                <div key={ch.id} className="nh-channel-row">
                  <div className="nh-channel-info">
                    <div className="nh-channel-heading">
                      <span className="nh-channel-name">{ch.label}</span>
                      <HostBadge variant="secondary" className="nh-badge">
                        {PROVIDER_LABELS[ch.provider] || ch.provider}
                      </HostBadge>
                      {ch.configured !== false ? (
                        <HostBadge variant="outline" className="nh-badge nh-badge-success">
                          <CheckCircle2 size={10} aria-hidden="true" />
                          <span>Encrypted</span>
                        </HostBadge>
                      ) : (
                        <HostBadge variant="outline" className="nh-badge nh-badge-danger">
                          <XCircle size={10} aria-hidden="true" />
                          <span>Missing Secret</span>
                        </HostBadge>
                      )}
                    </div>
                    <div className="nh-channel-url nh-mono">
                      <Lock size={11} aria-hidden="true" />
                      <span>
                        {ch.maskedUrl || 'https://•••'}
                        {ch.hasToken ? ' · token set' : ''}
                      </span>
                    </div>
                  </div>

                  <div className="nh-actions">
                    <HostSwitch
                      checked={ch.enabled}
                      disabled={busy}
                      aria-label={ch.enabled ? `Disable ${ch.label}` : `Enable ${ch.label}`}
                      onCheckedChange={(val) => void handleToggleChannel(ch.id, val)}
                    />
                    <HostButton
                      type="button"
                      variant="outline"
                      size="xs"
                      disabled={busy || Boolean(testingId) || ch.configured === false}
                      onClick={() => void handleTestChannel(ch.id)}
                    >
                      <Send size={12} aria-hidden="true" />
                      <span>{testingId === ch.id ? 'Sending...' : 'Test'}</span>
                    </HostButton>
                    <HostButton
                      type="button"
                      variant="outline"
                      size="xs"
                      className="nh-btn-danger-ghost"
                      disabled={busy}
                      title="Remove channel and delete encrypted secret"
                      onClick={() => void handleRemoveChannel(ch)}
                    >
                      <Trash2 size={12} aria-hidden="true" />
                      <span>Remove</span>
                    </HostButton>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Section 2: Delivery History */}
        <section className="nh-section">
          <div className="nh-section-header">
            <div>
              <div className="nh-section-title">Delivery History</div>
              <div className="nh-section-meta">
                {history.length} recent notification{history.length === 1 ? '' : 's'}
              </div>
            </div>
            <div className="nh-actions">
              <HostButton
                type="button"
                variant="outline"
                size="xs"
                disabled={loading || busy}
                title="Refresh channels and delivery history"
                onClick={() => void refreshAll()}
              >
                <RefreshCw
                  size={12}
                  className={loading ? 'nh-spin' : undefined}
                  aria-hidden="true"
                />
                <span>Refresh</span>
              </HostButton>
              <HostButton
                type="button"
                variant="outline"
                size="xs"
                disabled={busy || Boolean(testingId) || !hasEnabledChannels}
                onClick={() => void handleTestChannel('')}
              >
                <Send size={12} aria-hidden="true" />
                <span>{testingId === '__all__' ? 'Sending...' : 'Test All'}</span>
              </HostButton>
              <HostButton
                type="button"
                variant="outline"
                size="xs"
                disabled={busy || history.length === 0}
                onClick={() => void handleClearHistory()}
              >
                <Trash2 size={12} aria-hidden="true" />
                <span>Clear</span>
              </HostButton>
            </div>
          </div>

          {history.length === 0 ? (
            <div className="nh-empty">No notifications delivered yet in this worker session.</div>
          ) : (
            <div className="nh-table-wrap">
              <table className="nh-table">
                <thead>
                  <tr>
                    <th>Time</th>
                    <th>Channel</th>
                    <th>Trigger</th>
                    <th>Status</th>
                    <th className="nh-col-right">Latency</th>
                  </tr>
                </thead>
                <tbody>
                  {history.map((item) => (
                    <tr key={item.id}>
                      <td className="nh-mono nh-cell-time">{formatTime(item.timestamp)}</td>
                      <td>
                        <div className="nh-cell-channel">{item.channelLabel}</div>
                        <div className="nh-cell-provider">
                          {PROVIDER_LABELS[item.provider] || item.provider}
                        </div>
                      </td>
                      <td>
                        <HostBadge
                          variant="secondary"
                          className={
                            item.trigger === 'run-completed'
                              ? 'nh-badge nh-badge-trigger-run'
                              : 'nh-badge'
                          }
                        >
                          {item.trigger}
                        </HostBadge>
                      </td>
                      <td>
                        <span title={item.error || item.summary || ''}>
                          <HostBadge
                            variant="outline"
                            className={`nh-badge nh-mono ${item.ok ? 'nh-badge-success' : 'nh-badge-danger'}`}
                          >
                            {item.ok ? (
                              <CheckCircle2 size={10} aria-hidden="true" />
                            ) : (
                              <XCircle size={10} aria-hidden="true" />
                            )}
                            <span>
                              {item.ok
                                ? `HTTP ${item.statusCode ?? 200}`
                                : item.statusCode
                                  ? `HTTP ${item.statusCode}`
                                  : 'ERROR'}
                            </span>
                          </HostBadge>
                        </span>
                        {item.error && (
                          <div className="nh-cell-error" title={item.error}>
                            {item.error}
                          </div>
                        )}
                      </td>
                      <td className="nh-mono nh-col-right nh-cell-latency">{item.latencyMs} ms</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    );
  }

  sdk.ui.registerSlot({
    id: 'notify-status',
    slot: 'status-bar',
    order: 40,
    render: NotifyStatusItem,
  });

  sdk.ui.registerSurface({
    id: 'notify-console',
    title: 'Notify Hub',
    singleton: true,
    render: NotifyConsoleSurface,
  });

  sdk.ui.registerCommand({
    id: 'open-hub',
    title: 'Notify Hub: Configure Webhooks & Notifications',
    run: () => openConsoleSurface(),
  });
}

export function deactivate(): void {
  cleanupStyles?.();
  cleanupStyles = null;
}
