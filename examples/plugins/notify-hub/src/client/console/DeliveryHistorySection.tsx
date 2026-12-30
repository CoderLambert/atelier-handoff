/**
 * @file examples/plugins/notify-hub/src/client/console/DeliveryHistorySection.tsx
 * @implementation Notify Hub Webhook 投递历史表格与清空操作组件。
 * @updated 2026-12-29T22:45:00-08:00
 */

import type { ComponentType } from 'react';
import type { AtelierHostBadgeProps, AtelierHostButtonProps } from '@atelier/plugin-sdk';
import { CheckCircle2, RefreshCw, Send, Trash2, XCircle } from 'lucide-react';
import { formatTime } from '../config-client';
import { PROVIDER_LABELS, type DeliveryRecord } from '../types';
import { HostTooltip } from '../host-tooltip';

export interface DeliveryHistorySectionProps {
  readonly HostBadge: ComponentType<AtelierHostBadgeProps>;
  readonly HostButton: ComponentType<AtelierHostButtonProps>;
  readonly history: readonly DeliveryRecord[];
  readonly loading: boolean;
  readonly busy: boolean;
  readonly testingId: string;
  readonly hasEnabledChannels: boolean;
  readonly refreshAll: () => Promise<void>;
  readonly handleTestChannel: (channelId?: string) => Promise<void>;
  readonly handleClearHistory: () => Promise<void>;
}

export function DeliveryHistorySection({
  HostBadge,
  HostButton,
  history,
  loading,
  busy,
  testingId,
  hasEnabledChannels,
  refreshAll,
  handleTestChannel,
  handleClearHistory,
}: DeliveryHistorySectionProps) {
  return (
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
            <RefreshCw size={12} className={loading ? 'nh-spin' : undefined} aria-hidden="true" />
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
                    <HostTooltip content={item.error || item.summary || ''}>
                      <span>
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
                    </HostTooltip>
                    {item.error && (
                      <HostTooltip content={item.error}>
                        <div className="nh-cell-error">{item.error}</div>
                      </HostTooltip>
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
  );
}
