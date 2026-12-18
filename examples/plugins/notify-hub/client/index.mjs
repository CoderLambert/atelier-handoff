/**
 * Notify Hub — Tier 2 Trusted Host UI Bundle (Native ESM via Import Map)
 *
 * - Persists ONLY non-secret channel metadata & trigger flags in `sdk.storage`
 * - Stores webhook URLs and optional tokens strictly in the encrypted host vault
 *   via worker RPC (`credentials.setChannel` / `credentials.removeChannel`)
 * - Contributes a compact status-bar bell widget and a 2-section Notify Hub console
 */
import React, { useCallback, useEffect, useState } from 'react';

const h = React.createElement;
const PLUGIN_ID = 'community.notify-hub';
const STYLE_ID = 'notify-hub-scoped-styles';
const STORAGE_KEY = 'notify-hub-config';

const PROVIDERS = [
  { id: 'slack', label: 'Slack', placeholder: 'https://hooks.slack.com/services/T000/B000/XXX', tokenHint: 'Optional Bearer token' },
  { id: 'discord', label: 'Discord', placeholder: 'https://discord.com/api/webhooks/123456/token', tokenHint: 'Optional Bearer token' },
  { id: 'feishu', label: 'Feishu (Lark)', placeholder: 'https://open.feishu.cn/open-apis/bot/v2/hook/xxx', tokenHint: 'Optional signing secret' },
  { id: 'dingtalk', label: 'DingTalk', placeholder: 'https://oapi.dingtalk.com/robot/send?access_token=xxx', tokenHint: 'Optional SEC... signing secret' },
  { id: 'custom', label: 'Custom JSON', placeholder: 'https://example.com/webhooks/atelier', tokenHint: 'Optional Bearer token' },
];

const PROVIDER_LABELS = Object.fromEntries(PROVIDERS.map((p) => [p.id, p.label]));

const SCOPED_CSS = `
[data-plugin-id="${PLUGIN_ID}"] {
  --nh-radius: 7px;
  --nh-hover: color-mix(in srgb, var(--foreground, #1f2937) 6%, transparent);
  --nh-active: color-mix(in srgb, var(--primary, #2f6f4e) 12%, transparent);
  --nh-border: var(--border, rgba(128, 128, 128, 0.22));
  --nh-muted: var(--muted-foreground, #6b7280);
  --nh-surface: var(--muted, rgba(128, 128, 128, 0.08));
  --nh-card: var(--card, var(--background, transparent));
  --nh-primary: var(--primary, #2f6f4e);
  --nh-primary-fg: var(--primary-foreground, #ffffff);
  --nh-danger: var(--destructive, #dc2626);
  color: var(--foreground, inherit);
}
[data-plugin-id="${PLUGIN_ID}"] .nh-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  border: 1px solid transparent;
  background: transparent;
  color: inherit;
  border-radius: var(--nh-radius);
  padding: 4px 9px;
  font-size: 12px;
  line-height: 1.35;
  cursor: pointer;
  transition: background-color 120ms ease, border-color 120ms ease, opacity 120ms ease;
  white-space: nowrap;
}
[data-plugin-id="${PLUGIN_ID}"] .nh-btn:hover:not(:disabled) {
  background: var(--nh-hover);
}
[data-plugin-id="${PLUGIN_ID}"] .nh-btn:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}
[data-plugin-id="${PLUGIN_ID}"] .nh-btn-outline {
  border-color: var(--nh-border);
  background: var(--background, transparent);
}
[data-plugin-id="${PLUGIN_ID}"] .nh-btn-primary {
  background: var(--nh-primary);
  color: var(--nh-primary-fg);
  border-color: var(--nh-primary);
  font-weight: 500;
}
[data-plugin-id="${PLUGIN_ID}"] .nh-btn-primary:hover:not(:disabled) {
  opacity: 0.92;
  background: var(--nh-primary);
}
[data-plugin-id="${PLUGIN_ID}"] .nh-btn-danger {
  color: var(--nh-danger);
  border-color: color-mix(in srgb, var(--nh-danger) 28%, transparent);
}
[data-plugin-id="${PLUGIN_ID}"] .nh-btn-danger:hover:not(:disabled) {
  background: color-mix(in srgb, var(--nh-danger) 10%, transparent);
}
[data-plugin-id="${PLUGIN_ID}"] .nh-status-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  border: 1px solid transparent;
  background: transparent;
  color: inherit;
  border-radius: 5px;
  padding: 2px 6px;
  font-size: 11px;
  line-height: 1.35;
  cursor: pointer;
  white-space: nowrap;
  transition: background-color 120ms ease;
}
[data-plugin-id="${PLUGIN_ID}"] .nh-status-btn:hover {
  background: var(--nh-hover);
}
[data-plugin-id="${PLUGIN_ID}"] .nh-section {
  border: 1px solid var(--nh-border);
  border-radius: 10px;
  background: var(--nh-card);
  padding: 14px 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
[data-plugin-id="${PLUGIN_ID}"] .nh-input,
[data-plugin-id="${PLUGIN_ID}"] .nh-select {
  width: 100%;
  min-width: 0;
  height: 30px;
  padding: 0 9px;
  border-radius: var(--nh-radius);
  border: 1px solid var(--nh-border);
  background: var(--background, transparent);
  color: inherit;
  font-size: 12px;
  outline: none;
  box-sizing: border-box;
}
[data-plugin-id="${PLUGIN_ID}"] .nh-input:focus,
[data-plugin-id="${PLUGIN_ID}"] .nh-select:focus {
  border-color: var(--nh-primary);
}
[data-plugin-id="${PLUGIN_ID}"] .nh-toggle {
  position: relative;
  display: inline-flex;
  align-items: center;
  width: 34px;
  height: 19px;
  border-radius: 999px;
  border: 1px solid var(--nh-border);
  background: var(--nh-surface);
  cursor: pointer;
  padding: 2px;
  transition: background-color 150ms ease, border-color 150ms ease;
  flex-shrink: 0;
}
[data-plugin-id="${PLUGIN_ID}"] .nh-toggle[data-checked="true"] {
  background: var(--nh-primary);
  border-color: var(--nh-primary);
}
[data-plugin-id="${PLUGIN_ID}"] .nh-toggle-thumb {
  width: 13px;
  height: 13px;
  border-radius: 999px;
  background: #ffffff;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.22);
  transform: translateX(0);
  transition: transform 150ms ease;
}
[data-plugin-id="${PLUGIN_ID}"] .nh-toggle[data-checked="true"] .nh-toggle-thumb {
  transform: translateX(15px);
}
[data-plugin-id="${PLUGIN_ID}"] .nh-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  border-radius: 999px;
  padding: 2px 8px;
  font-size: 11px;
  font-weight: 500;
  line-height: 1.3;
  white-space: nowrap;
}
[data-plugin-id="${PLUGIN_ID}"] .nh-mono {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
}
[data-plugin-id="${PLUGIN_ID}"] .nh-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12px;
}
[data-plugin-id="${PLUGIN_ID}"] .nh-table th {
  text-align: left;
  font-size: 11px;
  font-weight: 500;
  color: var(--nh-muted);
  padding: 6px 8px;
  border-bottom: 1px solid var(--nh-border);
  white-space: nowrap;
}
[data-plugin-id="${PLUGIN_ID}"] .nh-table td {
  padding: 7px 8px;
  border-bottom: 1px solid color-mix(in srgb, var(--nh-border) 60%, transparent);
  vertical-align: middle;
}
[data-plugin-id="${PLUGIN_ID}"] .nh-table tr:last-child td {
  border-bottom: none;
}
`;

function injectStyles() {
  if (typeof document === 'undefined') return () => {};
  let styleEl = document.getElementById(STYLE_ID);
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = STYLE_ID;
    styleEl.textContent = SCOPED_CSS;
    document.head.appendChild(styleEl);
  }
  return () => {
    const existing = document.getElementById(STYLE_ID);
    if (existing) existing.remove();
  };
}

function Icon({ name, size = 13, color }) {
  const common = {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: color || 'currentColor',
    strokeWidth: 1.8,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    style: { flexShrink: 0, display: 'inline-block' },
    'aria-hidden': true,
  };
  switch (name) {
    case 'bell':
      return h(
        'svg',
        common,
        h('path', { d: 'M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9' }),
        h('path', { d: 'M13.73 21a2 2 0 0 1-3.46 0' }),
      );
    case 'send':
      return h(
        'svg',
        common,
        h('line', { x1: 22, y1: 2, x2: 11, y2: 13 }),
        h('polygon', { points: '22 2 15 22 11 13 2 9 22 2' }),
      );
    case 'lock':
      return h(
        'svg',
        common,
        h('rect', { x: 3, y: 11, width: 18, height: 11, rx: 2, ry: 2 }),
        h('path', { d: 'M7 11V7a5 5 0 0 1 10 0v4' }),
      );
    case 'check':
      return h('svg', common, h('polyline', { points: '20 6 9 17 4 12' }));
    case 'trash':
      return h(
        'svg',
        common,
        h('polyline', { points: '3 6 5 6 21 6' }),
        h('path', { d: 'M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6' }),
        h('path', { d: 'M10 11v6' }),
        h('path', { d: 'M14 11v6' }),
        h('path', { d: 'M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2' }),
      );
    case 'plus':
      return h(
        'svg',
        common,
        h('line', { x1: 12, y1: 5, x2: 12, y2: 19 }),
        h('line', { x1: 5, y1: 12, x2: 19, y2: 12 }),
      );
    case 'alert':
      return h(
        'svg',
        common,
        h('circle', { cx: 12, cy: 12, r: 9 }),
        h('line', { x1: 12, y1: 8, x2: 12, y2: 12 }),
        h('line', { x1: 12, y1: 16, x2: 12.01, y2: 16 }),
      );
    default:
      return null;
  }
}

function Toggle({ checked, onChange, label, description, disabled }) {
  return h(
    'div',
    {
      style: {
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '12px',
      },
    },
    h(
      'div',
      { style: { minWidth: 0 } },
      h('div', { style: { fontSize: '12px', fontWeight: 500 } }, label),
      description
        ? h('div', { style: { fontSize: '11px', color: 'var(--nh-muted)', marginTop: '1px' } }, description)
        : null,
    ),
    h(
      'button',
      {
        type: 'button',
        role: 'switch',
        'aria-checked': Boolean(checked),
        className: 'nh-toggle',
        'data-checked': Boolean(checked),
        disabled: Boolean(disabled),
        onClick: () => onChange(!checked),
      },
      h('span', { className: 'nh-toggle-thumb' }),
    ),
  );
}

function formatTime(iso) {
  if (!iso) return '—';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso);
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  } catch {
    return String(iso);
  }
}

function stripSecretsForStorage(cfg) {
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

let cleanupStyles = null;

export function activate(sdk) {
  cleanupStyles = injectStyles();

  /* ── Shared Reactive Config Store (hydrated from sdk.storage -> worker) ── */
  let sharedConfig = { enabled: true, onlyOnError: false, channels: [] };
  let hydratedScope = null;
  const listeners = new Set();

  function scopeKey(projectId) {
    return projectId ? `project:${projectId}` : 'global';
  }

  function broadcastConfig(next) {
    sharedConfig = {
      enabled: next?.enabled !== false,
      onlyOnError: Boolean(next?.onlyOnError),
      channels: Array.isArray(next?.channels) ? next.channels : [],
    };
    for (const fn of listeners) fn(sharedConfig);
  }

  async function persistMetadata(projectId, cfg) {
    try {
      await sdk.storage.put(STORAGE_KEY, stripSecretsForStorage(cfg), scopeKey(projectId));
    } catch {
      /* Ignore transient storage write errors. */
    }
  }

  async function hydrateConfig(projectId, force = false) {
    const scope = scopeKey(projectId);
    try {
      if (force || hydratedScope !== scope) {
        const stored = await sdk.storage.get(STORAGE_KEY, scope);
        if (stored?.value && typeof stored.value === 'object') {
          const synced = await sdk.worker.call('config.save', stripSecretsForStorage(stored.value));
          hydratedScope = scope;
          broadcastConfig(synced);
          return synced;
        }
        hydratedScope = scope;
      }
      const live = await sdk.worker.call('config.get', {});
      broadcastConfig(live);
      return live;
    } catch {
      return sharedConfig;
    }
  }

  const openConsoleSurface = () => {
    sdk.ui.openSurface({
      surfaceId: 'notify-console',
      resourceKey: 'notify-console',
      title: 'Notify Hub',
    });
  };

  /* ── 1. Compact Status Bar Bell Indicator ── */
  function NotifyStatusItem({ projectId }) {
    const [cfg, setCfg] = useState(sharedConfig);

    useEffect(() => {
      let alive = true;
      const onUpdate = (next) => {
        if (alive) setCfg(next);
      };
      listeners.add(onUpdate);
      void hydrateConfig(projectId);

      let unsubEvent = null;
      void sdk.worker
        .onEvent((evt) => {
          if (!alive || evt?.event !== 'notify.updated') return;
          void sdk.worker
            .call('config.get', {})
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

    return h(
      'button',
      {
        type: 'button',
        className: 'nh-status-btn',
        onClick: openConsoleSurface,
        title: 'Open Notify Hub — Configure Webhooks & Notifications',
      },
      h(Icon, {
        name: 'bell',
        size: 12,
        color: isOn ? 'var(--nh-primary)' : 'var(--nh-muted)',
      }),
      h(
        'span',
        {
          style: {
            width: '6px',
            height: '6px',
            borderRadius: '999px',
            background: isOn ? (activeCount > 0 ? '#16a34a' : '#d97706') : 'var(--nh-muted)',
          },
        },
      ),
      h(
        'span',
        { style: { fontWeight: 500, color: isOn ? 'inherit' : 'var(--nh-muted)' } },
        isOn ? `Notify: On (${activeCount})` : 'Notify: Off',
      ),
    );
  }

  /* ── 2. Notify Hub Console Surface ── */
  function NotifyConsoleSurface({ projectId }) {
    const [cfg, setCfg] = useState(sharedConfig);
    const [history, setHistory] = useState([]);
    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState(false);
    const [testingId, setTestingId] = useState('');
    const [error, setError] = useState('');

    // Add channel form state
    const [provider, setProvider] = useState('slack');
    const [label, setLabel] = useState('');
    const [webhookUrl, setWebhookUrl] = useState('');
    const [token, setToken] = useState('');

    const refreshHistory = useCallback(async () => {
      try {
        const res = await sdk.worker.call('history.list', { limit: 50 });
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
        setError(String(err?.message || err));
      } finally {
        setLoading(false);
      }
    }, [projectId, refreshHistory]);

    useEffect(() => {
      let alive = true;
      const onUpdate = (next) => {
        if (alive) setCfg(next);
      };
      listeners.add(onUpdate);
      void refreshAll();

      let unsubEvent = null;
      void sdk.worker
        .onEvent((evt) => {
          if (!alive || evt?.event !== 'notify.updated') return;
          void sdk.worker
            .call('config.get', {})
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

    const saveConfigPatch = async (patch) => {
      setBusy(true);
      setError('');
      try {
        const nextPayload = {
          enabled: patch.enabled ?? cfg.enabled,
          onlyOnError: patch.onlyOnError ?? cfg.onlyOnError,
          channels: patch.channels ?? cfg.channels,
        };
        const saved = await sdk.worker.call('config.save', nextPayload);
        broadcastConfig(saved);
        await persistMetadata(projectId, saved);
      } catch (err) {
        setError(String(err?.message || err));
      } finally {
        setBusy(false);
      }
    };

    const handleAddChannel = async (e) => {
      e.preventDefault();
      const trimmedUrl = webhookUrl.trim();
      if (!trimmedUrl) {
        setError('Please enter a webhook URL.');
        return;
      }
      setBusy(true);
      setError('');
      try {
        const res = await sdk.worker.call('credentials.setChannel', {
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
        setError(String(err?.message || err));
      } finally {
        setBusy(false);
      }
    };

    const handleToggleChannel = async (channelId) => {
      const nextChannels = cfg.channels.map((ch) =>
        ch.id === channelId ? { ...ch, enabled: !ch.enabled } : ch,
      );
      await saveConfigPatch({ channels: nextChannels });
    };

    const handleRemoveChannel = async (channel) => {
      setBusy(true);
      setError('');
      try {
        const res = await sdk.worker.call('credentials.removeChannel', { id: channel.id });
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
        setError(String(err?.message || err));
      } finally {
        setBusy(false);
      }
    };

    const handleTestChannel = async (channelId = '') => {
      setTestingId(channelId || '__all__');
      setError('');
      try {
        const res = await sdk.worker.call('notify.sendTest', channelId ? { channelId } : {});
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
        setError(String(err?.message || err));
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
        setError(String(err?.message || err));
      } finally {
        setBusy(false);
      }
    };

    const selectedProviderMeta = PROVIDERS.find((p) => p.id === provider) || PROVIDERS[0];

    return h(
      'div',
      {
        style: {
          height: '100%',
          overflow: 'auto',
          padding: '16px 20px',
          display: 'flex',
          flexDirection: 'column',
          gap: '16px',
          maxWidth: '920px',
          margin: '0 auto',
          boxSizing: 'border-box',
        },
      },
      /* Header */
      h(
        'div',
        {
          style: {
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
            flexWrap: 'wrap',
          },
        },
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: '10px' } },
          h(
            'div',
            {
              style: {
                width: '32px',
                height: '32px',
                borderRadius: '8px',
                background: 'var(--nh-active)',
                color: 'var(--nh-primary)',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              },
            },
            h(Icon, { name: 'bell', size: 16 }),
          ),
          h(
            'div',
            null,
            h('div', { style: { fontSize: '15px', fontWeight: 600, lineHeight: 1.25 } }, 'Notify Hub'),
            h(
              'div',
              { style: { fontSize: '12px', color: 'var(--nh-muted)' } },
              'Encrypted webhook delivery for Atelier run completions & slash commands',
            ),
          ),
        ),
        h(
          'span',
          {
            className: 'nh-pill',
            style: {
              background: 'var(--nh-surface)',
              color: 'var(--nh-muted)',
              border: '1px solid var(--nh-border)',
            },
          },
          h(Icon, { name: 'lock', size: 11 }),
          'AES-256-GCM Host Vault',
        ),
      ),

      error
        ? h(
            'div',
            {
              style: {
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                padding: '8px 12px',
                borderRadius: '8px',
                fontSize: '12px',
                color: 'var(--nh-danger)',
                background: 'color-mix(in srgb, var(--nh-danger) 10%, transparent)',
                border: '1px solid color-mix(in srgb, var(--nh-danger) 28%, transparent)',
              },
            },
            h(Icon, { name: 'alert', size: 14 }),
            h('span', null, error),
          )
        : null,

      /* Section 1: Channels & Triggers */
      h(
        'section',
        { className: 'nh-section' },
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' } },
          h('div', { style: { fontSize: '13px', fontWeight: 600 } }, 'Channels & Triggers'),
          h(
            'span',
            { style: { fontSize: '11px', color: 'var(--nh-muted)' } },
            `${cfg.channels.length} channel${cfg.channels.length === 1 ? '' : 's'} configured`,
          ),
        ),

        /* Trigger toggles */
        h(
          'div',
          {
            style: {
              display: 'flex',
              flexDirection: 'column',
              gap: '10px',
              padding: '10px 12px',
              borderRadius: '8px',
              background: 'var(--nh-surface)',
              border: '1px solid var(--nh-border)',
            },
          },
          h(Toggle, {
            checked: cfg.enabled,
            disabled: busy,
            label: 'Enable notifications',
            description: 'Dispatch webhook alerts when agent runs complete.',
            onChange: (val) => void saveConfigPatch({ enabled: val }),
          }),
          h(Toggle, {
            checked: cfg.onlyOnError,
            disabled: busy || !cfg.enabled,
            label: 'Only notify on failed runs',
            description: 'Skip notifications for successful completions and alert only on errors or timeouts.',
            onChange: (val) => void saveConfigPatch({ onlyOnError: val }),
          }),
        ),

        /* Add Channel Form */
        h(
          'form',
          {
            onSubmit: handleAddChannel,
            style: {
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
              gap: '8px',
              padding: '12px',
              borderRadius: '8px',
              border: '1px dashed var(--nh-border)',
              background: 'var(--background, transparent)',
            },
          },
          h(
            'label',
            { style: { display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '11px', color: 'var(--nh-muted)' } },
            'Provider',
            h(
              'select',
              {
                className: 'nh-select',
                value: provider,
                onChange: (e) => setProvider(e.target.value),
              },
              PROVIDERS.map((p) => h('option', { key: p.id, value: p.id }, p.label)),
            ),
          ),
          h(
            'label',
            { style: { display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '11px', color: 'var(--nh-muted)' } },
            'Label',
            h('input', {
              type: 'text',
              className: 'nh-input',
              value: label,
              onChange: (e) => setLabel(e.target.value),
              placeholder: '#dev-alerts',
              maxLength: 64,
            }),
          ),
          h(
            'label',
            {
              style: {
                display: 'flex',
                flexDirection: 'column',
                gap: '4px',
                fontSize: '11px',
                color: 'var(--nh-muted)',
                gridColumn: '1 / -1',
              },
            },
            'Webhook URL (stored encrypted in host vault)',
            h('input', {
              type: 'password',
              className: 'nh-input nh-mono',
              value: webhookUrl,
              onChange: (e) => setWebhookUrl(e.target.value),
              placeholder: selectedProviderMeta.placeholder,
              autoComplete: 'off',
              required: true,
            }),
          ),
          h(
            'label',
            {
              style: {
                display: 'flex',
                flexDirection: 'column',
                gap: '4px',
                fontSize: '11px',
                color: 'var(--nh-muted)',
                gridColumn: '1 / -1',
              },
            },
            `Signing / Bearer Token (${selectedProviderMeta.tokenHint})`,
            h('input', {
              type: 'password',
              className: 'nh-input nh-mono',
              value: token,
              onChange: (e) => setToken(e.target.value),
              placeholder: 'Leave blank if not required',
              autoComplete: 'off',
            }),
          ),
          h(
            'div',
            {
              style: {
                gridColumn: '1 / -1',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '8px',
                marginTop: '2px',
              },
            },
            h(
              'span',
              { style: { display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '11px', color: 'var(--nh-muted)' } },
              h(Icon, { name: 'lock', size: 11 }),
              'Raw secrets never leave the worker process.',
            ),
            h(
              'button',
              { type: 'submit', className: 'nh-btn nh-btn-primary', disabled: busy },
              h(Icon, { name: 'plus', size: 12 }),
              'Add Channel',
            ),
          ),
        ),

        /* Configured channels list */
        loading && cfg.channels.length === 0
          ? h('div', { style: { fontSize: '12px', color: 'var(--nh-muted)', padding: '6px 2px' } }, 'Loading channels...')
          : cfg.channels.length === 0
            ? h(
                'div',
                { style: { fontSize: '12px', color: 'var(--nh-muted)', padding: '8px 4px' } },
                'No webhook channels configured yet. Add a channel above or test with /notify-test.',
              )
            : h(
                'div',
                { style: { display: 'flex', flexDirection: 'column', gap: '8px' } },
                cfg.channels.map((ch) =>
                  h(
                    'div',
                    {
                      key: ch.id,
                      style: {
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '10px',
                        padding: '9px 12px',
                        borderRadius: '8px',
                        border: '1px solid var(--nh-border)',
                        background: 'var(--background, transparent)',
                        flexWrap: 'wrap',
                      },
                    },
                    h(
                      'div',
                      { style: { display: 'flex', flexDirection: 'column', gap: '4px', minWidth: 0, flex: '1 1 240px' } },
                      h(
                        'div',
                        { style: { display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' } },
                        h('span', { style: { fontSize: '12px', fontWeight: 600 } }, ch.label),
                        h(
                          'span',
                          {
                            className: 'nh-pill',
                            style: { background: 'var(--nh-surface)', color: 'var(--nh-muted)' },
                          },
                          PROVIDER_LABELS[ch.provider] || ch.provider,
                        ),
                        ch.configured !== false
                          ? h(
                              'span',
                              {
                                className: 'nh-pill',
                                style: { background: 'rgba(22, 163, 74, 0.14)', color: '#16a34a' },
                              },
                              h(Icon, { name: 'check', size: 10 }),
                              'Encrypted',
                            )
                          : h(
                              'span',
                              {
                                className: 'nh-pill',
                                style: { background: 'rgba(220, 38, 38, 0.14)', color: '#dc2626' },
                              },
                              'Missing Secret',
                            ),
                      ),
                      h(
                        'div',
                        {
                          className: 'nh-mono',
                          style: {
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '5px',
                            fontSize: '11px',
                            color: 'var(--nh-muted)',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          },
                        },
                        h(Icon, { name: 'lock', size: 11 }),
                        ch.maskedUrl || 'https://•••',
                        ch.hasToken ? ' · token set' : '',
                      ),
                    ),
                    h(
                      'div',
                      { style: { display: 'inline-flex', alignItems: 'center', gap: '6px', flexShrink: 0 } },
                      h(
                        'button',
                        {
                          type: 'button',
                          role: 'switch',
                          'aria-checked': ch.enabled,
                          className: 'nh-toggle',
                          'data-checked': ch.enabled,
                          title: ch.enabled ? 'Disable channel' : 'Enable channel',
                          onClick: () => void handleToggleChannel(ch.id),
                        },
                        h('span', { className: 'nh-toggle-thumb' }),
                      ),
                      h(
                        'button',
                        {
                          type: 'button',
                          className: 'nh-btn nh-btn-outline',
                          disabled: busy || Boolean(testingId) || ch.configured === false,
                          onClick: () => void handleTestChannel(ch.id),
                        },
                        h(Icon, { name: 'send', size: 12 }),
                        testingId === ch.id ? 'Sending...' : 'Test',
                      ),
                      h(
                        'button',
                        {
                          type: 'button',
                          className: 'nh-btn nh-btn-danger',
                          disabled: busy,
                          onClick: () => void handleRemoveChannel(ch),
                          title: 'Remove channel and delete encrypted secret',
                        },
                        h(Icon, { name: 'trash', size: 12 }),
                        'Remove',
                      ),
                    ),
                  ),
                ),
              ),
      ),

      /* Section 2: Delivery History */
      h(
        'section',
        { className: 'nh-section' },
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' } },
          h(
            'div',
            null,
            h('div', { style: { fontSize: '13px', fontWeight: 600 } }, 'Delivery History'),
            h(
              'div',
              { style: { fontSize: '11px', color: 'var(--nh-muted)' } },
              `${history.length} recent notification${history.length === 1 ? '' : 's'}`,
            ),
          ),
          h(
            'div',
            { style: { display: 'inline-flex', alignItems: 'center', gap: '6px' } },
            h(
              'button',
              {
                type: 'button',
                className: 'nh-btn nh-btn-outline',
                disabled: busy || Boolean(testingId) || cfg.channels.filter((c) => c.enabled).length === 0,
                onClick: () => void handleTestChannel(''),
              },
              h(Icon, { name: 'send', size: 12 }),
              testingId === '__all__' ? 'Sending...' : 'Test All',
            ),
            h(
              'button',
              {
                type: 'button',
                className: 'nh-btn nh-btn-outline',
                disabled: busy || history.length === 0,
                onClick: () => void handleClearHistory(),
              },
              h(Icon, { name: 'trash', size: 12 }),
              'Clear',
            ),
          ),
        ),

        history.length === 0
          ? h(
              'div',
              { style: { fontSize: '12px', color: 'var(--nh-muted)', padding: '8px 4px' } },
              'No notifications delivered yet in this worker session.',
            )
          : h(
              'div',
              { style: { overflowX: 'auto' } },
              h(
                'table',
                { className: 'nh-table' },
                h(
                  'thead',
                  null,
                  h(
                    'tr',
                    null,
                    h('th', null, 'Time'),
                    h('th', null, 'Channel'),
                    h('th', null, 'Trigger'),
                    h('th', null, 'Status'),
                    h('th', { style: { textAlign: 'right' } }, 'Latency'),
                  ),
                ),
                h(
                  'tbody',
                  null,
                  history.map((item) =>
                    h(
                      'tr',
                      { key: item.id },
                      h('td', { className: 'nh-mono', style: { fontSize: '11px', color: 'var(--nh-muted)', whiteSpace: 'nowrap' } }, formatTime(item.timestamp)),
                      h(
                        'td',
                        null,
                        h('div', { style: { fontWeight: 500 } }, item.channelLabel),
                        h('div', { style: { fontSize: '11px', color: 'var(--nh-muted)' } }, PROVIDER_LABELS[item.provider] || item.provider),
                      ),
                      h(
                        'td',
                        null,
                        h(
                          'span',
                          {
                            className: 'nh-pill',
                            style: {
                              background: item.trigger === 'run-completed' ? 'var(--nh-active)' : 'var(--nh-surface)',
                              color: item.trigger === 'run-completed' ? 'var(--nh-primary)' : 'var(--nh-muted)',
                            },
                          },
                          item.trigger,
                        ),
                      ),
                      h(
                        'td',
                        null,
                        h(
                          'span',
                          {
                            className: 'nh-pill nh-mono',
                            style: item.ok
                              ? { background: 'rgba(22, 163, 74, 0.14)', color: '#16a34a' }
                              : { background: 'rgba(220, 38, 38, 0.14)', color: '#dc2626' },
                            title: item.error || item.summary || '',
                          },
                          item.ok
                            ? `HTTP ${item.statusCode ?? 200}`
                            : item.statusCode
                              ? `HTTP ${item.statusCode}`
                              : 'ERROR',
                        ),
                        item.error
                          ? h(
                              'div',
                              {
                                style: {
                                  fontSize: '11px',
                                  color: 'var(--nh-danger)',
                                  marginTop: '2px',
                                  maxWidth: '280px',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  whiteSpace: 'nowrap',
                                },
                                title: item.error,
                              },
                              item.error,
                            )
                          : null,
                      ),
                      h(
                        'td',
                        { className: 'nh-mono', style: { textAlign: 'right', fontSize: '11px', color: 'var(--nh-muted)', whiteSpace: 'nowrap' } },
                        `${item.latencyMs} ms`,
                      ),
                    ),
                  ),
                ),
              ),
            ),
      ),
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

export function deactivate() {
  cleanupStyles?.();
  cleanupStyles = null;
}
