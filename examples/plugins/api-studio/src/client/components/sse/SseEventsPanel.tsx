/**
 * @file examples/plugins/api-studio/src/client/components/sse/SseEventsPanel.tsx
 * @implementation 渲染 SSE 事件流过滤栏与实时事件卡片列表。
 * @updated 2026-12-27T05:25:00-06:00
 */

import React from 'react';
import { Check, Copy, Search, X } from 'lucide-react';
import type { SseEventRecord } from '../../../shared/types.js';
import type { StudioMessageKey } from '../../i18n.js';

interface SseEventsPanelProps {
  totalCount: number;
  filteredEvents: SseEventRecord[];
  searchQuery: string;
  prettyJson: boolean;
  copiedKey: string | null;
  listEndRef: React.RefObject<HTMLDivElement | null>;
  t: (key: StudioMessageKey) => string;
  formatBytes: (bytes: number) => string;
  formatEventPayload: (data: string, pretty: boolean) => string;
  onChangeSearch: (q: string) => void;
  onCopyEvent: (text: string, key: string) => void;
}

export function SseEventsPanel({
  totalCount,
  filteredEvents,
  searchQuery,
  prettyJson,
  copiedKey,
  listEndRef,
  t,
  formatBytes,
  formatEventPayload,
  onChangeSearch,
  onCopyEvent,
}: SseEventsPanelProps): React.ReactElement {
  return (
    <div
      id="as-sse-panel-events"
      className="as-sse-panel"
      role="tabpanel"
      aria-labelledby="as-sse-tab-events"
    >
      <div className="as-sse-filter-bar">
        <Search size={12} aria-hidden="true" className="as-sse-filter-icon" />
        <input
          type="text"
          className="as-sse-filter-input"
          value={searchQuery}
          spellCheck={false}
          placeholder={t('sseFilterPlaceholder')}
          aria-label={t('sseFilterPlaceholder')}
          onChange={(e) => onChangeSearch(e.target.value)}
        />
        {searchQuery && (
          <button
            type="button"
            className="as-icon-btn"
            aria-label={t('sseClearFilter')}
            onClick={() => onChangeSearch('')}
          >
            <X size={11} aria-hidden="true" />
          </button>
        )}
      </div>

      <div className="as-sse-event-list" role="log" aria-live="polite">
        {filteredEvents.length === 0 ? (
          <div className="as-sse-empty">
            {totalCount === 0 ? (
              <span>{t('sseEmptyEvents')}</span>
            ) : (
              <>
                <span>{t('sseEmptyFiltered')}</span>
                <button type="button" className="as-icon-btn" onClick={() => onChangeSearch('')}>
                  {t('sseClearFilter')}
                </button>
              </>
            )}
          </div>
        ) : (
          filteredEvents.map((ev: SseEventRecord) => (
            <div key={ev.id} className="as-sse-event-card">
              <div className="as-sse-event-head">
                <span className="as-sse-event-seq">#{ev.seq}</span>
                <span className="as-sse-event-type">{ev.event}</span>
                {ev.eventId && <span className="as-sse-event-meta">id: {ev.eventId}</span>}
                <span className="as-sse-event-meta">+{ev.elapsedMs} ms</span>
                <span className="as-sse-event-meta">{formatBytes(ev.sizeBytes)}</span>
                <button
                  type="button"
                  className="as-icon-btn as-sse-event-copy"
                  aria-label={t('sseCopyEvent')}
                  onClick={() => onCopyEvent(ev.data, ev.id)}
                >
                  {copiedKey === ev.id ? (
                    <Check size={11} aria-hidden="true" />
                  ) : (
                    <Copy size={11} aria-hidden="true" />
                  )}
                </button>
              </div>
              <pre className="as-sse-event-data">{formatEventPayload(ev.data, prettyJson)}</pre>
            </div>
          ))
        )}
        <div ref={listEndRef} />
      </div>
    </div>
  );
}
