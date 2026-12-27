/**
 * @file examples/plugins/api-studio/src/client/components/websocket/WsConnectBar.tsx
 * @implementation 渲染 WebSocket 调试工作台连接状态指示、URL 输入框及连接/断开按钮。
 * @updated 2026-12-27T05:25:00-06:00
 */

import React from 'react';
import { Plug, PlugZap } from 'lucide-react';
import type { StudioMessageKey } from '../../i18n.js';
import type { HostUiKit } from '../ui-types.js';

interface WsConnectBarProps {
  statusTone: 'ok' | 'err' | 'warn' | 'idle';
  statusLabel: string;
  urlInput: string;
  isActiveSocket: boolean;
  isReconnecting: boolean;
  busy: boolean;
  ui: HostUiKit;
  t: (key: StudioMessageKey) => string;
  onChangeUrl: (val: string) => void;
  onConnect: () => void;
  onDisconnect: () => void;
}

export function WsConnectBar({
  statusTone,
  statusLabel,
  urlInput,
  isActiveSocket,
  isReconnecting,
  busy,
  ui,
  t,
  onChangeUrl,
  onConnect,
  onDisconnect,
}: WsConnectBarProps): React.ReactElement {
  const { Button, Input } = ui;

  return (
    <div className="as-ws-connect-row">
      <span className="as-ws-status-pill" data-tone={statusTone} role="status" aria-live="polite">
        <span className="as-ws-status-dot" aria-hidden="true" />
        <span className="as-tabular">{statusLabel}</span>
      </span>
      <Input
        value={urlInput}
        onChange={(e) => onChangeUrl(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !isActiveSocket && urlInput.trim()) {
            e.preventDefault();
            onConnect();
          }
        }}
        placeholder={t('wsUrlPlaceholder')}
        aria-label={t('wsUrlLabel')}
        spellCheck={false}
        disabled={isActiveSocket}
        className="h-8 flex-1 font-mono text-xs"
      />
      {isActiveSocket ? (
        <Button
          type="button"
          variant="destructive"
          size="xs"
          disabled={busy}
          onClick={onDisconnect}
        >
          <Plug size={12} aria-hidden="true" />
          <span>{isReconnecting ? t('wsCancelReconnect') : t('wsDisconnect')}</span>
        </Button>
      ) : (
        <Button
          type="button"
          variant="default"
          size="xs"
          disabled={busy || !urlInput.trim()}
          onClick={onConnect}
        >
          <PlugZap size={12} aria-hidden="true" />
          <span>{t('wsConnect')}</span>
        </Button>
      )}
    </div>
  );
}
