/**
 * @file examples/plugins/notify-hub/src/worker/rpc.ts
 * @implementation Notify Hub Worker RPC、凭据管理、测试推送与运行完成钩子分发器。
 * @updated 2026-12-26
 */

import {
  buildSafeConfigSnapshot,
  listCredentialKeySet,
  maskWebhookUrl,
  normalizeChannelId,
  normalizeChannelMetadata,
  normalizeProvider,
  tokenCredentialKey,
  urlCredentialKey,
  validateWebhookUrl,
} from './credentials';
import { deliverToChannel, deliverToChannels } from './delivery';
import { buildRunSummary, isFailedStatus } from './providers';
import {
  bridge,
  configState,
  getDeliveryHistory,
  MAX_HISTORY,
  PLUGIN_ID,
  setDeliveryHistory,
  type ChannelConfig,
  type NotifyEvent,
} from './types';

export async function handleRpc(method: string, params: unknown): Promise<unknown> {
  const input: Record<string, unknown> =
    params && typeof params === 'object' && !Array.isArray(params)
      ? (params as Record<string, unknown>)
      : {};

  switch (method) {
    case 'ping':
      return {
        ok: true,
        pluginId: PLUGIN_ID,
        enabled: configState.enabled,
        channelCount: configState.channels.length,
        historyCount: getDeliveryHistory().length,
      };

    case 'config.get':
      return await buildSafeConfigSnapshot();

    case 'config.save': {
      if (typeof input.enabled === 'boolean') {
        configState.enabled = input.enabled;
      }
      if (typeof input.onlyOnError === 'boolean') {
        configState.onlyOnError = input.onlyOnError;
      }
      if (Array.isArray(input.channels)) {
        const deduped: ChannelConfig[] = [];
        const seen = new Set<string>();
        for (const item of input.channels) {
          const normalized = normalizeChannelMetadata(item);
          if (!normalized || seen.has(normalized.id)) continue;
          seen.add(normalized.id);
          deduped.push(normalized);
        }
        configState.channels = deduped.slice(0, 32);
      }
      const snapshot = await buildSafeConfigSnapshot();
      bridge.emitEvent('notify.updated', {
        reason: 'config.save',
        enabled: snapshot.enabled,
        onlyOnError: snapshot.onlyOnError,
        channelCount: snapshot.channels.filter((c) => c.enabled && c.configured).length,
        historyCount: getDeliveryHistory().length,
      });
      return snapshot;
    }

    case 'credentials.setChannel': {
      const id = normalizeChannelId(input.id);
      const provider = normalizeProvider(input.provider);
      const label =
        String(input.label || '')
          .trim()
          .slice(0, 64) || `${provider.toUpperCase()} Webhook`;
      const enabled = input.enabled !== false;
      const validUrl = validateWebhookUrl(input.webhookUrl);
      const maskedUrl = maskWebhookUrl(validUrl);

      await bridge.hostCall('credentials', 'set', {
        key: urlCredentialKey(id),
        value: validUrl,
      });

      const hasExplicitToken = typeof input.token === 'string';
      let hasToken = false;
      if (hasExplicitToken) {
        const trimmedToken = (input.token as string).trim();
        if (trimmedToken) {
          await bridge.hostCall('credentials', 'set', {
            key: tokenCredentialKey(id),
            value: trimmedToken,
          });
          hasToken = true;
        } else {
          await bridge.hostCall('credentials', 'delete', { key: tokenCredentialKey(id) });
          hasToken = false;
        }
      } else {
        const existingKeys = await listCredentialKeySet();
        hasToken = existingKeys.has(tokenCredentialKey(id));
      }

      const nextChannel: ChannelConfig = { id, provider, label, enabled, maskedUrl, hasToken };
      const existingIdx = configState.channels.findIndex((c) => c.id === id);
      if (existingIdx >= 0) {
        configState.channels[existingIdx] = nextChannel;
      } else {
        configState.channels.push(nextChannel);
      }

      const snapshot = await buildSafeConfigSnapshot();
      const savedChannel = snapshot.channels.find((c) => c.id === id) || {
        ...nextChannel,
        configured: true,
      };
      bridge.emitEvent('notify.updated', {
        reason: 'credentials.setChannel',
        channelId: id,
        enabled: snapshot.enabled,
        channelCount: snapshot.channels.filter((c) => c.enabled && c.configured).length,
        historyCount: getDeliveryHistory().length,
      });
      return { channel: savedChannel, config: snapshot };
    }

    case 'credentials.removeChannel': {
      const id = typeof input.id === 'string' ? input.id.trim() : '';
      if (!id) {
        throw new Error('Channel id is required.');
      }
      await bridge.hostCall('credentials', 'delete', { key: urlCredentialKey(id) });
      await bridge
        .hostCall('credentials', 'delete', { key: tokenCredentialKey(id) })
        .catch(() => false);
      configState.channels = configState.channels.filter((c) => c.id !== id);

      const snapshot = await buildSafeConfigSnapshot();
      bridge.emitEvent('notify.updated', {
        reason: 'credentials.removeChannel',
        channelId: id,
        enabled: snapshot.enabled,
        channelCount: snapshot.channels.filter((c) => c.enabled && c.configured).length,
        historyCount: getDeliveryHistory().length,
      });
      return { removed: true, id, config: snapshot };
    }

    case 'notify.sendTest': {
      const targetId = typeof input.channelId === 'string' ? input.channelId.trim() : '';
      const customMsg = typeof input.message === 'string' ? input.message.trim() : '';
      const targets = targetId
        ? configState.channels.filter((c) => c.id === targetId)
        : configState.channels.filter((c) => c.enabled);

      if (targets.length === 0) {
        throw new Error(
          targetId ? `Channel "${targetId}" not found.` : 'No enabled webhook channels configured.',
        );
      }

      const event: NotifyEvent = {
        trigger: 'test',
        status: 'ok',
        runId: null,
        sessionId: null,
        projectId: null,
        reason: customMsg || 'Manual test notification from Notify Hub',
        error: null,
        summary: customMsg || 'Test notification from Atelier Notify Hub.',
        timestamp: new Date().toISOString(),
      };

      const outcome = await deliverToChannels(targets, event);
      bridge.emitEvent('notify.updated', {
        reason: 'test',
        delivered: outcome.delivered,
        failed: outcome.failed,
        historyCount: getDeliveryHistory().length,
      });
      return outcome;
    }

    case 'history.list': {
      const limit = Math.max(1, Math.min(MAX_HISTORY, Number(input.limit) || 50));
      return {
        items: getDeliveryHistory().slice(0, limit),
        total: getDeliveryHistory().length,
      };
    }

    case 'history.clear': {
      setDeliveryHistory([]);
      bridge.emitEvent('notify.updated', {
        reason: 'history.clear',
        historyCount: 0,
      });
      return { cleared: true };
    }

    case 'commands.testNotify': {
      const customMsg = typeof input.args === 'string' ? input.args.trim() : '';
      const snapshot = await buildSafeConfigSnapshot();
      const targets = snapshot.channels.filter((c) => c.enabled && c.configured);

      if (targets.length === 0) {
        return {
          message: 'Notify Hub: no configured channels',
          detail:
            'Open Notify Hub from the status bar or command palette to add an encrypted webhook channel first.',
        };
      }

      const event: NotifyEvent = {
        trigger: 'test',
        status: 'ok',
        runId: null,
        sessionId: null,
        projectId: null,
        reason: customMsg || 'Slash command /notify-test',
        error: null,
        summary: customMsg || 'Test notification triggered via /notify-test.',
        timestamp: new Date().toISOString(),
      };

      const outcome = await deliverToChannels(targets, event);
      bridge.emitEvent('notify.updated', {
        reason: 'command.testNotify',
        delivered: outcome.delivered,
        failed: outcome.failed,
        historyCount: getDeliveryHistory().length,
      });

      const detailLines = outcome.results.map((r) => {
        const code = r.statusCode !== null ? `HTTP ${r.statusCode}` : 'ERR';
        const suffix = r.error ? ` — ${r.error}` : '';
        return `[${r.ok ? 'OK' : 'FAIL'}] ${r.channelLabel} (${r.provider}) · ${code} · ${r.latencyMs}ms${suffix}`;
      });

      return {
        message: `Notify Hub test · ${outcome.delivered}/${outcome.results.length} delivered`,
        detail: detailLines.join('\n'),
      };
    }

    case 'hooks.onRunCompleted': {
      if (!configState.enabled) {
        return { delivered: 0, failed: 0, skipped: 'disabled' };
      }

      const status = String(input.status || 'completed');
      const reason =
        typeof input.reason === 'string' && input.reason.trim() ? input.reason.trim() : null;
      const error =
        typeof input.error === 'string' && input.error.trim() ? input.error.trim() : null;
      const failedRun = isFailedStatus(status, error);

      if (configState.onlyOnError && !failedRun) {
        return { delivered: 0, failed: 0, skipped: 'only-on-error' };
      }

      const activeChannels = configState.channels.filter((c) => c.enabled);
      if (activeChannels.length === 0) {
        return { delivered: 0, failed: 0, skipped: 'no-channels' };
      }

      const event: NotifyEvent = {
        trigger: 'run-completed',
        status,
        runId: input.runId ?? null,
        sessionId: input.sessionId ?? null,
        projectId: input.projectId ?? null,
        reason,
        error,
        summary: '',
        timestamp: new Date().toISOString(),
      };
      event.summary = buildRunSummary(event);

      const outcome = await deliverToChannels(activeChannels, event);
      bridge.emitEvent('notify.updated', {
        reason: 'run-completed',
        runId: event.runId,
        status: event.status,
        delivered: outcome.delivered,
        failed: outcome.failed,
        historyCount: getDeliveryHistory().length,
      });
      return outcome;
    }

    default:
      throw new Error(`Unknown worker method: ${method}`);
  }
}
