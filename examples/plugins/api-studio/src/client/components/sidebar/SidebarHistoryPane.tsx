/**
 * @file 渲染 API Studio 侧边栏请求历史记录列表与过滤视图。
 * @implementation 支持按 HTTP 方法与关键词筛选历史请求、一键清空历史及点击回放至临时标签页。
 * @updated 2026-12-29T22:45:00-08:00
 */
import React from 'react';
import { Trash2 } from 'lucide-react';
import type { HttpMethod } from '../../../shared/types.js';
import type { StudioMessageKey } from '../../i18n.js';
import type { ApiStudioStoreController, ApiStudioStoreState } from '../../store.js';
import type { HostUiKit } from '../ui-types.js';
import { HostTooltip } from '../../host-tooltip.js';

export interface SidebarHistoryPaneProps {
  store: ApiStudioStoreState;
  actions: ApiStudioStoreController['actions'];
  ui: HostUiKit;
  t: (key: StudioMessageKey) => string;
  methodFilter: 'ALL' | HttpMethod;
  keyword: string;
  formatShortMethod: (method: HttpMethod) => string;
  onResetFilters: () => void;
}

export function SidebarHistoryPane({
  store,
  actions,
  ui,
  t,
  methodFilter,
  keyword,
  formatShortMethod,
  onResetFilters,
}: SidebarHistoryPaneProps): React.ReactElement {
  const { Button } = ui;
  if (store.history.length === 0) {
    return (
      <div style={{ padding: '16px 8px', color: 'var(--ui-muted-foreground)', fontSize: 11.5 }}>
        {t('emptyHistory')}
      </div>
    );
  }
  const filteredHistory = store.history.filter(
    (h) =>
      (methodFilter === 'ALL' || h.method === methodFilter) &&
      (!keyword ||
        h.url.toLowerCase().includes(keyword) ||
        (h.endpointName ?? '').toLowerCase().includes(keyword)),
  );
  if ((keyword || methodFilter !== 'ALL') && filteredHistory.length === 0) {
    return (
      <div className="as-sidebar-empty">
        <p className="as-sidebar-empty-text">{t('noMatchingEndpoints')}</p>
        <Button
          type="button"
          variant="outline"
          size="xs"
          onClick={() => {
            onResetFilters();
          }}
        >
          <span>{t('sidebarFilterReset')}</span>
        </Button>
      </div>
    );
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      <div style={{ display: 'flex', justifyContent: 'flex-end', paddingBottom: 2 }}>
        <HostTooltip content={t('clearHistory')}>
          <button type="button" className="as-icon-btn" onClick={() => void actions.clearHistory()}>
            <Trash2 size={11} aria-hidden="true" />
            <span>{t('clearHistory')}</span>
          </button>
        </HostTooltip>
      </div>
      {filteredHistory.map((item) => (
        <button
          key={item.id}
          type="button"
          className="as-tree-row as-tree-item-btn"
          onClick={() =>
            actions.openScratchTab({
              name: item.endpointName || `${item.method} ${item.url}`,
              method: item.requestSnapshot.method,
              url: item.requestSnapshot.url,
              headers: item.requestSnapshot.headers,
              ...(item.requestSnapshot.pathParams
                ? { pathParams: item.requestSnapshot.pathParams }
                : {}),
              params: item.requestSnapshot.params,
              body: item.requestSnapshot.body,
            })
          }
        >
          <span className="as-tree-main">
            <span className="as-method-text" data-method={item.method}>
              {formatShortMethod(item.method)}
            </span>
            <HostTooltip content={item.url}>
              <span className="as-tree-label">{item.endpointName || item.url}</span>
            </HostTooltip>
          </span>
          <span
            style={{
              fontSize: 10.5,
              fontFamily: 'var(--font-mono, monospace)',
              fontVariantNumeric: 'tabular-nums',
              color: item.ok ? 'var(--ui-success)' : 'var(--ui-destructive)',
              flexShrink: 0,
            }}
          >
            {item.status ?? 'ERR'}
          </span>
        </button>
      ))}
    </div>
  );
}
