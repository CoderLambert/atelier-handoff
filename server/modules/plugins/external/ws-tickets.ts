/**
 * @file 管理 Tier 2 受信宿主插件 WebSocket 连接的短时单次 64-hex 票据签发与原子消费。
 * @implementation 签发与升级消费双阶段均强制执行四重运行期门禁（allowTrustedHostPlugins 总开关、trusted-host 与 64-hex 摘要匹配、backend-worker 权限、项目启用态），并在总开关关闭时立即清空全部未消费票据。
 * @updated 2026-12-17T23:12:00+08:00
 */
import { randomBytes } from 'node:crypto';
import { AppError } from '#shared/errors.js';
import {
  PLUGIN_WS_SUBPROTOCOL,
  PLUGIN_WS_TICKET_TTL_MS,
  type PluginWsTicketResponse,
} from '#shared/plugins/index.js';
import type { PluginLifecycleService } from '../types.js';

const DIGEST_64_HEX = /^[a-f0-9]{64}$/u;
const TICKET_64_HEX = /^[a-f0-9]{64}$/u;

interface StoredPluginWsTicket {
  readonly pluginId: string;
  readonly projectId: string | null;
  readonly origin: string;
  readonly approvedDigest: string;
  readonly expiresAt: number;
}

export interface ConsumedPluginWsTicket {
  readonly pluginId: string;
  readonly projectId: string | null;
}

export interface PluginWsTicketManager {
  issue(
    pluginId: string,
    input: { projectId?: string | null; origin: string },
  ): PluginWsTicketResponse;
  consume(token: string, expectedPluginId: string, origin: string): ConsumedPluginWsTicket;
  clear(): void;
  dispose(): void;
}

export function createPluginWsTicketManager(options: {
  lifecycle: PluginLifecycleService;
  ttlMs?: number;
  maxPendingTickets?: number;
  now?: () => number;
}): PluginWsTicketManager {
  const {
    lifecycle,
    ttlMs = PLUGIN_WS_TICKET_TTL_MS,
    maxPendingTickets = 256,
    now = () => Date.now(),
  } = options;
  const tickets = new Map<string, StoredPluginWsTicket>();

  const unregisterKillSwitch = lifecycle.registerTrustedHostKillSwitch(() => {
    tickets.clear();
  });

  function pruneExpired(currentTime: number): void {
    for (const [key, entry] of tickets.entries()) {
      if (entry.expiresAt <= currentTime) {
        tickets.delete(key);
      }
    }
  }

  function assertEligibleTrustedWorkerPlugin(
    pluginId: string,
    projectId: string | null,
  ): { approvedDigest: string } {
    const prefs = lifecycle.readPreferences();
    if (!prefs.allowTrustedHostPlugins) {
      throw new AppError(
        'PLUGIN_TRUST_REQUIRED',
        '当前未开启「允许受信宿主扩展（Trusted Host）」总开关，禁止建立插件流式连接。',
        403,
      );
    }
    const record = lifecycle.getInstalledRecord(pluginId);
    if (!record) {
      throw new AppError('PLUGIN_NOT_FOUND', `未找到外部插件「${pluginId}」。`, 404);
    }
    if (
      record.trustLevel !== 'trusted-host' ||
      !DIGEST_64_HEX.test(record.packageDigest) ||
      record.trustedApprovedDigest !== record.packageDigest
    ) {
      throw new AppError(
        'PLUGIN_TRUST_REQUIRED',
        `插件「${pluginId}」未完成受信宿主摘要审批，禁止建立流式连接。`,
        403,
      );
    }
    if (!record.grantedPermissions.includes('backend-worker') || !record.manifest.serverEntry) {
      throw new AppError(
        'PLUGIN_PERMISSION_DENIED',
        `插件「${pluginId}」未声明或未获得 backend-worker 权限。`,
        403,
      );
    }
    if (!lifecycle.isEnabled(pluginId, projectId)) {
      throw new AppError('PLUGIN_DISABLED', `插件「${pluginId}」当前未启用。`, 403);
    }
    return { approvedDigest: record.packageDigest };
  }

  return {
    issue(pluginId, input) {
      let normalizedOrigin: string;
      try {
        normalizedOrigin = new URL(input.origin).origin;
      } catch {
        throw new AppError('ORIGIN_DENIED', '插件流式票据缺少有效的同源 Origin。', 403);
      }
      if (normalizedOrigin !== input.origin) {
        throw new AppError('ORIGIN_DENIED', '插件流式票据 Origin 格式无效。', 403);
      }

      const projectId = input.projectId?.trim() ? input.projectId.trim() : null;
      const { approvedDigest } = assertEligibleTrustedWorkerPlugin(pluginId, projectId);

      const currentTime = now();
      pruneExpired(currentTime);
      if (tickets.size >= maxPendingTickets) {
        const oldestKey = tickets.keys().next().value;
        if (oldestKey !== undefined) {
          tickets.delete(oldestKey);
        }
      }

      const token = randomBytes(32).toString('hex');
      const expiresAt = currentTime + ttlMs;
      tickets.set(token, {
        pluginId,
        projectId,
        origin: normalizedOrigin,
        approvedDigest,
        expiresAt,
      });

      return {
        ticket: token,
        expiresAt,
        protocol: PLUGIN_WS_SUBPROTOCOL,
        wsPath: `/api/plugins/${encodeURIComponent(pluginId)}/ws`,
      };
    },

    consume(token, expectedPluginId, origin) {
      // Single-use invariant: always delete before checking validity.
      const stored = tickets.get(token);
      tickets.delete(token);

      if (!TICKET_64_HEX.test(token) || !stored) {
        throw new AppError(
          'PLUGIN_WS_TICKET_INVALID',
          '插件 WebSocket 单次票据无效或已消费。',
          403,
        );
      }
      if (stored.expiresAt <= now()) {
        throw new AppError('PLUGIN_WS_TICKET_EXPIRED', '插件 WebSocket 单次票据已过期。', 403);
      }
      if (stored.pluginId !== expectedPluginId || stored.origin !== origin) {
        throw new AppError('PLUGIN_WS_TICKET_MISMATCH', '插件 WebSocket 票据作用域不匹配。', 403);
      }

      const { approvedDigest } = assertEligibleTrustedWorkerPlugin(
        stored.pluginId,
        stored.projectId,
      );
      if (approvedDigest !== stored.approvedDigest) {
        throw new AppError(
          'PLUGIN_TRUST_REQUIRED',
          '插件版本摘要已变更，请重新获取连接票据。',
          403,
        );
      }

      return {
        pluginId: stored.pluginId,
        projectId: stored.projectId,
      };
    },

    clear() {
      tickets.clear();
    },

    dispose() {
      unregisterKillSwitch();
      tickets.clear();
    },
  };
}
