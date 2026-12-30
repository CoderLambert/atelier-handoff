/**
 * @file examples/plugins/api-studio/src/client/components/try-it/TryItSendBar.tsx
 * @implementation 渲染 Try-It-Out 抽屉顶部标题栏及紧凑的方法/URL/发送栏。
 * @updated 2026-12-29T22:45:00-08:00
 */

import React from 'react';
import { Loader2, Send, X } from 'lucide-react';
import type { ApiEndpoint } from '../../../shared/types.js';
import type { StudioMessageKey } from '../../i18n.js';
import type { ApiStudioStoreController } from '../../store.js';
import type { HostUiKit } from '../ui-types.js';
import { HostTooltip } from '../../host-tooltip.js';

interface TryItSendBarProps {
  ep: ApiEndpoint;
  sending: boolean;
  actions: ApiStudioStoreController['actions'];
  ui: HostUiKit;
  t: (key: StudioMessageKey) => string;
}

export function TryItSendBar({
  ep,
  sending,
  actions,
  ui,
  t,
}: TryItSendBarProps): React.ReactElement {
  const { Button, Input } = ui;

  return (
    <>
      <div className="as-tryit-header">
        <span className="as-tryit-title">{t('tryItOut')}</span>
        <HostTooltip content={t('close')}>
          <button
            type="button"
            className="as-icon-btn"
            style={{ height: 22, padding: '0 5px' }}
            onClick={() => actions.toggleTryItDrawer(false)}
            aria-label={t('close')}
          >
            <X size={12} aria-hidden="true" />
          </button>
        </HostTooltip>
      </div>

      <div className="as-tryit-sendbar">
        <span className="as-method" data-method={ep.method}>
          {ep.method}
        </span>
        <Input
          value={ep.url}
          spellCheck={false}
          aria-label={t('tryItUrlLabel')}
          placeholder="https://api.example.com/..."
          className="h-7 flex-1 font-mono text-xs"
          onChange={(e) => actions.updateActiveEndpoint((cur) => ({ ...cur, url: e.target.value }))}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !sending && ep.url.trim()) {
              e.preventDefault();
              void actions.sendActiveRequest();
            }
          }}
        />
        <Button
          size="sm"
          className="h-7 px-2.5 text-xs"
          disabled={sending || !ep.url.trim()}
          onClick={() => void actions.sendActiveRequest()}
        >
          {sending ? (
            <Loader2 size={12} className="as-spin" aria-hidden="true" />
          ) : (
            <Send size={12} aria-hidden="true" />
          )}
          <span style={{ marginLeft: 4 }}>{sending ? t('sending') : t('send')}</span>
        </Button>
      </div>
    </>
  );
}
