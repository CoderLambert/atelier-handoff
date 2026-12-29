/**
 * @file examples/plugins/notify-hub/src/client/console/NotifyConsoleSurface.tsx
 * @implementation Notify Hub 通知配置控制台主面板：管理触发策略、渠道列表与投递历史。
 * @updated 2026-12-26
 */

import type { ComponentType, FormEvent } from 'react';
import { useCallback, useEffect, useState } from 'react';
import type {
  AtelierHostBadgeProps,
  AtelierHostButtonProps,
  AtelierHostInputProps,
  AtelierHostSDK,
  AtelierHostSwitchProps,
  PluginSurfaceRenderProps,
} from '@atelier/plugin-sdk';
import { AlertCircle, Bell, CheckCircle2, Lock, Send, Trash2, XCircle } from 'lucide-react';
import { toErrorMessage, type NotifyConfigClient } from '../config-client';
import {
  PROVIDER_LABELS,
  PROVIDERS,
  type DeliveryRecord,
  type HistoryListResult,
  type NotifyChannel,
  type NotifyConfig,
  type NotifyProviderId,
  type RemoveChannelResult,
  type SendTestResult,
  type SetChannelResult,
} from '../types';
import { AddChannelForm } from './AddChannelForm';
import { DeliveryHistorySection } from './DeliveryHistorySection';

export interface NotifyConsoleSurfaceProps extends PluginSurfaceRenderProps {
  readonly sdk: AtelierHostSDK;
  readonly configClient: NotifyConfigClient;
  readonly HostButton: ComponentType<AtelierHostButtonProps>;
  readonly HostBadge: ComponentType<AtelierHostBadgeProps>;
  readonly HostInput: ComponentType<AtelierHostInputProps>;
  readonly HostSwitch: ComponentType<AtelierHostSwitchProps>;
}

export function NotifyConsoleSurface({
  projectId,
  refreshSeq: _refreshSeq,
  sdk,
  configClient,
  HostButton,
  HostBadge,
  HostInput,
  HostSwitch,
}: NotifyConsoleSurfaceProps) {
  const sharedConfig = configClient.getSharedConfig();
  const { broadcastConfig, persistMetadata, hydrateConfig } = configClient;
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
  }, [sdk.worker]);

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
  }, [hydrateConfig, projectId, refreshHistory]);

  useEffect(() => {
    let alive = true;
    const onUpdate = (next: NotifyConfig) => {
      if (alive) setCfg(next);
    };
    const unsubStore = configClient.subscribe(onUpdate);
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
      unsubStore();
      unsubEvent?.();
    };
  }, [broadcastConfig, configClient, refreshAll, refreshHistory, sdk.worker]);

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
                Skip notifications for successful completions and alert only on errors or timeouts.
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
        <AddChannelForm
          HostButton={HostButton}
          HostInput={HostInput}
          provider={provider}
          selectedProviderMeta={selectedProviderMeta}
          label={label}
          webhookUrl={webhookUrl}
          token={token}
          busy={busy}
          setProvider={setProvider}
          setLabel={setLabel}
          setWebhookUrl={setWebhookUrl}
          setToken={setToken}
          handleAddChannel={handleAddChannel}
        />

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

      <DeliveryHistorySection
        HostBadge={HostBadge}
        HostButton={HostButton}
        history={history}
        loading={loading}
        busy={busy}
        testingId={testingId}

        hasEnabledChannels={hasEnabledChannels}

        refreshAll={refreshAll}

        handleTestChannel={handleTestChannel}

        handleClearHistory={handleClearHistory}
      />
    </div>
  );
}
