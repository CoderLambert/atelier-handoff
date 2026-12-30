/**
 * @file examples/plugins/api-studio/src/client/components/websocket/WsTimelinePanel.tsx
 * @implementation 渲染 WebSocket 实时双向消息时间线（方向筛选、关键词搜索、复制/导出/清空与帧列表）。
 * @updated 2026-12-29T22:45:00-08:00
 */

import React from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Check,
  Copy,
  Download,
  Info,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { WsFrameRecord } from '../../../shared/types.js';
import type { StudioMessageKey } from '../../i18n.js';
import { formatBytes, formatTimeMs, tryPrettyJson } from '../websocket-modal/ws-format.js';
import { HostTooltip } from '../../host-tooltip.js';

export type WsDirectionFilter = 'all' | 'sent' | 'received' | 'system';

const DIRECTION_FILTERS: readonly WsDirectionFilter[] = ['all', 'sent', 'received', 'system'];

interface WsTimelinePanelProps {
  totalCount: number;
  filteredMessages: WsFrameRecord[];
  counts: { all: number; sent: number; received: number; system: number };
  filter: WsDirectionFilter;
  searchQuery: string;
  copiedId: string | null;
  copiedAll: boolean;
  listEndRef: React.RefObject<HTMLDivElement | null>;
  t: (key: StudioMessageKey) => string;
  filterLabel: (dir: WsDirectionFilter) => string;
  onSelectFilter: (dir: WsDirectionFilter) => void;
  onFilterKeyDown: (e: React.KeyboardEvent<HTMLButtonElement>, idx: number) => void;
  onChangeSearch: (q: string) => void;
  onClearFilters: () => void;
  onCopyTranscript: () => void;
  onExportTranscript: (format: 'markdown' | 'json') => void;
  onClearLog: () => void;
  onCopyFrame: (payload: string, id: string) => void;
}

export function WsTimelinePanel({
  totalCount,
  filteredMessages,
  counts,
  filter,
  searchQuery,
  copiedId,
  copiedAll,
  listEndRef,
  t,
  filterLabel,
  onSelectFilter,
  onFilterKeyDown,
  onChangeSearch,
  onClearFilters,
  onCopyTranscript,
  onExportTranscript,
  onClearLog,
  onCopyFrame,
}: WsTimelinePanelProps): React.ReactElement {
  return (
    <div className="as-ws-timeline-wrap">
      <div className="as-ws-timeline-head">
        <div className="as-ws-filter-tabs" role="tablist" aria-label={t('wsTimelineFilterLabel')}>
          {DIRECTION_FILTERS.map((dir, idx) => (
            <button
              key={dir}
              id={`as-ws-filter-tab-${dir}`}
              type="button"
              role="tab"
              aria-selected={filter === dir}
              aria-controls="as-ws-timeline-panel"
              tabIndex={filter === dir ? 0 : -1}
              className="as-doc-mini-seg-btn"
              data-active={filter === dir}
              onKeyDown={(e) => onFilterKeyDown(e, idx)}
              onClick={() => onSelectFilter(dir)}
            >
              <span>{filterLabel(dir)}</span>
              <span className="as-ws-tab-count">{counts[dir]}</span>
            </button>
          ))}
        </div>

        <div className="as-ws-timeline-actions">
          <HostTooltip content={t('wsCopyTranscript')}>
            <button
              type="button"
              className="as-icon-btn"
              disabled={filteredMessages.length === 0}
              onClick={onCopyTranscript}
            >
              {copiedAll ? (
                <Check size={11} aria-hidden="true" />
              ) : (
                <Copy size={11} aria-hidden="true" />
              )}
              <span>{t('wsCopyTranscript')}</span>
            </button>
          </HostTooltip>
          <HostTooltip content={t('wsExportMd')}>
            <button
              type="button"
              className="as-icon-btn"
              disabled={filteredMessages.length === 0}
              onClick={() => onExportTranscript('markdown')}
            >
              <Download size={11} aria-hidden="true" />
              <span>{t('wsExportMd')}</span>
            </button>
          </HostTooltip>
          <HostTooltip content={t('wsExportJson')}>
            <button
              type="button"
              className="as-icon-btn"
              disabled={filteredMessages.length === 0}
              onClick={() => onExportTranscript('json')}
            >
              <Download size={11} aria-hidden="true" />
              <span>{t('wsExportJson')}</span>
            </button>
          </HostTooltip>
          <HostTooltip content={t('wsClearLog')}>
            <button
              type="button"
              className="as-icon-btn"
              disabled={totalCount === 0}
              onClick={onClearLog}
            >
              <Trash2 size={11} aria-hidden="true" />
              <span>{t('wsClearLog')}</span>
            </button>
          </HostTooltip>
        </div>
      </div>

      {/* Keyword Search Bar */}
      <div className="as-ws-search-row">
        <Search size={12} className="as-ws-search-icon" aria-hidden="true" />
        <input
          type="text"
          className="as-ws-search-input"
          value={searchQuery}
          onChange={(e) => onChangeSearch(e.target.value)}
          placeholder={t('wsSearchPlaceholder')}
          aria-label={t('wsSearchPlaceholder')}
          spellCheck={false}
        />
        {searchQuery && (
          <button
            type="button"
            className="as-ws-search-clear"
            aria-label={t('clearSearch')}
            onClick={() => onChangeSearch('')}
          >
            <X size={11} aria-hidden="true" />
          </button>
        )}
      </div>

      <div
        id="as-ws-timeline-panel"
        role="tabpanel"
        aria-labelledby={`as-ws-filter-tab-${filter}`}
        className="as-ws-timeline-list"
      >
        {totalCount === 0 ? (
          <div className="as-ws-empty">{t('wsEmptyMessages')}</div>
        ) : filteredMessages.length === 0 ? (
          <div className="as-ws-empty">
            <span>{t('wsEmptyFiltered')}</span>
            <button type="button" className="as-icon-btn" onClick={onClearFilters}>
              {t('clearSearch')}
            </button>
          </div>
        ) : (
          filteredMessages.map((frame: WsFrameRecord) => (
            <div key={frame.id} className="as-ws-frame-row" data-direction={frame.direction}>
              <div className="as-ws-frame-meta">
                <span className="as-ws-dir-badge" data-direction={frame.direction}>
                  {frame.direction === 'sent' ? (
                    <ArrowUpRight size={11} aria-hidden="true" />
                  ) : frame.direction === 'received' ? (
                    <ArrowDownLeft size={11} aria-hidden="true" />
                  ) : (
                    <Info size={11} aria-hidden="true" />
                  )}
                  <span>{filterLabel(frame.direction)}</span>
                </span>
                <span className="as-ws-meta-num">{formatTimeMs(frame.timestamp)}</span>
                <span className="as-ws-meta-num">{formatBytes(frame.sizeBytes)}</span>
                <button
                  type="button"
                  className="as-ws-frame-copy"
                  aria-label={t('wsCopyFrame')}
                  onClick={() => onCopyFrame(frame.payload, frame.id)}
                >
                  {copiedId === frame.id ? (
                    <Check size={11} aria-hidden="true" />
                  ) : (
                    <Copy size={11} aria-hidden="true" />
                  )}
                </button>
              </div>
              <pre className="as-ws-frame-body">{tryPrettyJson(frame.payload)}</pre>
            </div>
          ))
        )}
        <div ref={listEndRef} />
      </div>
    </div>
  );
}
