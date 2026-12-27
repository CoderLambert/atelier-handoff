/**
 * @file examples/plugins/api-studio/src/client/components/sse/SseRequestConfigPanel.tsx
 * @implementation 渲染 SSE 调试弹窗可折叠的请求 Headers 与 Body 配置面板。
 * @updated 2026-12-27T05:25:00-06:00
 */

import React from 'react';
import { ChevronDown, ChevronRight, Plus, Trash2 } from 'lucide-react';
import type { KeyValueRow } from '../../../shared/types.js';
import type { StudioMessageKey } from '../../i18n.js';
import type { HostUiKit } from '../ui-types.js';

export type SseConfigTab = 'headers' | 'body';

interface SseRequestConfigPanelProps {
  showConfig: boolean;
  configTab: SseConfigTab;
  headers: KeyValueRow[];
  bodyContent: string;
  isActive: boolean;
  ui: HostUiKit;
  t: (key: StudioMessageKey) => string;
  onToggleShowConfig: () => void;
  onSelectConfigTab: (tab: SseConfigTab) => void;
  onConfigTabKeyDown: (e: React.KeyboardEvent, idx: number) => void;
  onChangeHeaders: React.Dispatch<React.SetStateAction<KeyValueRow[]>>;
  onChangeBodyContent: (val: string) => void;
}

export function SseRequestConfigPanel({
  showConfig,
  configTab,
  headers,
  bodyContent,
  isActive,
  ui,
  t,
  onToggleShowConfig,
  onSelectConfigTab,
  onConfigTabKeyDown,
  onChangeHeaders,
  onChangeBodyContent,
}: SseRequestConfigPanelProps): React.ReactElement {
  const { Input } = ui;

  return (
    <div className="as-sse-options">
      <button
        type="button"
        className="as-sse-options-toggle"
        aria-expanded={showConfig}
        onClick={onToggleShowConfig}
      >
        {showConfig ? (
          <ChevronDown size={13} aria-hidden="true" />
        ) : (
          <ChevronRight size={13} aria-hidden="true" />
        )}
        <span>{t('sseRequestConfig')}</span>
        {(headers.some((h) => h.enabled && h.key.trim()) || bodyContent.trim()) && (
          <span className="as-sse-options-badge">
            {headers.filter((h) => h.enabled && h.key.trim()).length}H
            {bodyContent.trim() ? ' + Body' : ''}
          </span>
        )}
      </button>

      {showConfig && (
        <div className="as-sse-options-body">
          <div className="as-sse-subtabs" role="tablist" aria-label={t('sseRequestConfig')}>
            {(['headers', 'body'] as const).map((tab, idx) => (
              <button
                key={tab}
                type="button"
                role="tab"
                aria-selected={configTab === tab}
                tabIndex={configTab === tab ? 0 : -1}
                className="as-sse-subtab"
                data-active={configTab === tab}
                onClick={() => onSelectConfigTab(tab)}
                onKeyDown={(e) => onConfigTabKeyDown(e, idx)}
              >
                {tab === 'headers' ? t('tabHeaders') : t('tabBody')}
              </button>
            ))}
          </div>

          {configTab === 'headers' ? (
            <div className="as-sse-headers-list">
              {headers.map((h) => (
                <div key={h.id} className="as-sse-header-row">
                  <input
                    type="checkbox"
                    checked={h.enabled}
                    disabled={isActive}
                    aria-label={`Enable header ${h.key || 'row'}`}
                    onChange={(e) =>
                      onChangeHeaders((prev) =>
                        prev.map((row) =>
                          row.id === h.id ? { ...row, enabled: e.target.checked } : row,
                        ),
                      )
                    }
                  />
                  <Input
                    value={h.key}
                    disabled={isActive}
                    spellCheck={false}
                    placeholder="Authorization"
                    aria-label={t('tabHeaders')}
                    className="h-7 flex-1 font-mono text-xs"
                    onChange={(e) =>
                      onChangeHeaders((prev) =>
                        prev.map((row) =>
                          row.id === h.id ? { ...row, key: e.target.value } : row,
                        ),
                      )
                    }
                  />
                  <Input
                    value={h.value}
                    disabled={isActive}
                    spellCheck={false}
                    placeholder="Bearer {{apiKey}}"
                    aria-label={t('sseAddHeader')}
                    className="h-7 flex-1 font-mono text-xs"
                    onChange={(e) =>
                      onChangeHeaders((prev) =>
                        prev.map((row) =>
                          row.id === h.id ? { ...row, value: e.target.value } : row,
                        ),
                      )
                    }
                  />
                  <button
                    type="button"
                    className="as-icon-btn"
                    disabled={isActive}
                    aria-label={t('tryItRemoveRow')}
                    onClick={() => onChangeHeaders((prev) => prev.filter((row) => row.id !== h.id))}
                  >
                    <Trash2 size={11} aria-hidden="true" />
                  </button>
                </div>
              ))}
              <div>
                <button
                  type="button"
                  className="as-icon-btn"
                  disabled={isActive}
                  onClick={() =>
                    onChangeHeaders((prev) => [
                      ...prev,
                      {
                        id: `sse-h-${Date.now().toString(36)}-${prev.length}`,
                        key: '',
                        value: '',
                        enabled: true,
                      },
                    ])
                  }
                >
                  <Plus size={11} aria-hidden="true" />
                  <span>{t('sseAddHeader')}</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="as-sse-body-editor">
              <textarea
                className="as-code-textarea as-sse-body-textarea"
                value={bodyContent}
                disabled={isActive}
                spellCheck={false}
                aria-label={t('tabBody')}
                placeholder={t('sseBodyPlaceholder')}
                onChange={(e) => onChangeBodyContent(e.target.value)}
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
