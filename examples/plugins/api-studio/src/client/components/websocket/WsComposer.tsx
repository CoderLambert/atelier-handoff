/**
 * @file examples/plugins/api-studio/src/client/components/websocket/WsComposer.tsx
 * @implementation 渲染 WebSocket 报文编辑区（Text/JSON 切换、JSON 格式化、Ctrl/Cmd+Enter 发送与错误提示）。
 * @updated 2026-12-29T22:45:00-08:00
 */

import React from 'react';
import { Send, Sparkles } from 'lucide-react';
import type { StudioMessageKey } from '../../i18n.js';
import type { HostUiKit } from '../ui-types.js';
import { HostTooltip } from '../../host-tooltip.js';

export type WsPayloadMode = 'text' | 'json';

const PAYLOAD_MODES: readonly WsPayloadMode[] = ['text', 'json'];

interface WsComposerProps {
  payloadMode: WsPayloadMode;
  messageInput: string;
  jsonError: string | null;
  isConnected: boolean;
  ui: HostUiKit;
  t: (key: StudioMessageKey) => string;
  onChangePayloadMode: (mode: WsPayloadMode) => void;
  onPayloadModeKeyDown: (e: React.KeyboardEvent<HTMLButtonElement>, idx: number) => void;
  onFormatJson: () => void;
  onChangeMessageInput: (val: string) => void;
  onSend: () => void;
}

export function WsComposer({
  payloadMode,
  messageInput,
  jsonError,
  isConnected,
  ui,
  t,
  onChangePayloadMode,
  onPayloadModeKeyDown,
  onFormatJson,
  onChangeMessageInput,
  onSend,
}: WsComposerProps): React.ReactElement {
  const { Button } = ui;

  return (
    <div className="as-ws-composer">
      <div className="as-ws-composer-head">
        <div className="as-ws-mode-tabs" role="tablist" aria-label={t('wsPayloadFormat')}>
          {PAYLOAD_MODES.map((mode, idx) => (
            <button
              key={mode}
              type="button"
              role="tab"
              aria-selected={payloadMode === mode}
              tabIndex={payloadMode === mode ? 0 : -1}
              className="as-doc-mini-seg-btn"
              data-active={payloadMode === mode}
              onKeyDown={(e) => onPayloadModeKeyDown(e, idx)}
              onClick={() => onChangePayloadMode(mode)}
            >
              {mode.toUpperCase()}
            </button>
          ))}
        </div>

        <div className="as-ws-composer-actions">
          {payloadMode === 'json' && (
            <HostTooltip content={t('wsFormatJson')}>
              <button type="button" className="as-icon-btn" onClick={onFormatJson}>
                <Sparkles size={11} aria-hidden="true" />
                <span>{t('wsFormatJson')}</span>
              </button>
            </HostTooltip>
          )}
          <Button
            type="button"
            variant="default"
            size="xs"
            disabled={!isConnected || !messageInput.trim()}
            onClick={onSend}
          >
            <Send size={11} aria-hidden="true" />
            <span>{t('wsSend')}</span>
          </Button>
        </div>
      </div>

      <ui.Textarea
        className="as-textarea as-ws-textarea"
        spellCheck={false}
        aria-label={t('wsMessageInputLabel')}
        placeholder={payloadMode === 'json' ? '{\n  "type": "ping"\n}' : t('wsMessagePlaceholder')}
        value={messageInput}
        onChange={(e) => onChangeMessageInput(e.target.value)}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && isConnected && messageInput.trim()) {
            e.preventDefault();
            onSend();
          }
        }}
      />
      {jsonError && (
        <div className="as-ws-inline-error" role="alert">
          {jsonError}
        </div>
      )}
    </div>
  );
}
