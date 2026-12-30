/**
 * @file 渲染 API Studio 底部状态栏（对标 Apifox 底部紧凑工作台控制条）。
 * @implementation 左侧提供侧栏折叠按钮与「文档模式 | 调试模式」快捷切换，右侧提供 Cookie 管理器入口与本地 Mock 服务状态指示。
 * @updated 2026-12-29T22:45:00-08:00
 */
import React from 'react';
import type { AtelierHostSDK } from '@atelier/plugin-sdk';
import { BookOpen, Cookie, PanelLeftClose, PanelLeftOpen, Play, Radio } from 'lucide-react';
import { parseSetCookieHeaders } from '../../shared/exporters.js';
import type { StudioMessageKey } from '../i18n.js';
import type { ApiStudioStoreController, ApiStudioStoreState, RequestTabState } from '../store.js';
import { HostTooltip } from '../host-tooltip.js';

interface BottomBarProps {
  store: ApiStudioStoreState;
  activeTab: RequestTabState | undefined;
  actions: ApiStudioStoreController['actions'];
  sdk: AtelierHostSDK;
  t: (key: StudioMessageKey) => string;
}

export function BottomBar({
  store,
  activeTab,
  actions,
  sdk: _sdk,
  t,
}: BottomBarProps): React.ReactElement {
  const jarCookieCount = store.cookies.length;
  const responseCookieCount = activeTab?.response
    ? parseSetCookieHeaders(activeTab.response.headers).length
    : 0;
  const badgeCookieCount = jarCookieCount || responseCookieCount;
  const activeSubView = activeTab?.subView ?? store.viewMode;

  return (
    <footer className="as-bottombar" aria-label="Workspace Status Bar">
      <div className="as-bottombar-group">
        <HostTooltip content={store.sidebarCollapsed ? 'Expand Sidebar' : 'Collapse Sidebar'}>
          <button
            type="button"
            className="as-bottom-btn"
            onClick={actions.toggleSidebar}
            aria-label="Toggle Sidebar"
          >
            {store.sidebarCollapsed ? (
              <PanelLeftOpen size={13} aria-hidden="true" />
            ) : (
              <PanelLeftClose size={13} aria-hidden="true" />
            )}
          </button>
        </HostTooltip>

        <div className="as-bottom-mode-switch" role="group" aria-label={t('workspaceModeLabel')}>
          <button
            type="button"
            className="as-bottom-mode-btn"
            data-active={activeSubView === 'doc'}
            aria-pressed={activeSubView === 'doc'}
            onClick={() => actions.setViewMode('doc')}
          >
            <BookOpen size={11} aria-hidden="true" />
            <span>{t('bottomModeDoc')}</span>
          </button>
          <button
            type="button"
            className="as-bottom-mode-btn"
            data-active={activeSubView === 'debug'}
            aria-pressed={activeSubView === 'debug'}
            onClick={() => actions.setViewMode('debug')}
          >
            <Play size={11} aria-hidden="true" />
            <span>{t('bottomModeDebug')}</span>
          </button>
        </div>
      </div>

      <div className="as-bottombar-group">
        <HostTooltip content={t('cookieManagerTitle')}>
          <button
            type="button"
            className="as-bottom-btn"
            onClick={() => actions.setActiveModal('cookies')}
          >
            <Cookie size={12} aria-hidden="true" />
            <span>
              {t('cookieManager')}
              {badgeCookieCount > 0 ? ` (${badgeCookieCount})` : ''}
            </span>
          </button>
        </HostTooltip>

        <HostTooltip content={store.mock.running ? `${store.mock.baseUrl}` : t('mockModalTitle')}>
          <button
            type="button"
            className="as-bottom-btn"
            data-mock={store.mock.running ? 'running' : 'idle'}
            onClick={() => actions.setActiveModal('mock')}
          >
            <Radio size={12} aria-hidden="true" />
            <span>{store.mock.running ? `${t('mockOn')} :${store.mock.port}` : t('mockOff')}</span>
          </button>
        </HostTooltip>
      </div>
    </footer>
  );
}
