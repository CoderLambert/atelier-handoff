/**
 * @file examples/plugins/api-studio/src/client/components/sse/SseAiPreviewPanel.tsx
 * @implementation 渲染 SSE AI/LLM 增量推理过程与聚合文本实时预览面板。
 * @updated 2026-12-27T05:25:00-06:00
 */

import React from 'react';
import { Check, ChevronDown, ChevronRight, Copy } from 'lucide-react';
import type { SseSessionState } from '../../../shared/types.js';
import type { StudioMessageKey } from '../../i18n.js';

interface SseAiPreviewPanelProps {
  sse: SseSessionState;
  hasAiText: boolean;
  showReasoning: boolean;
  copiedKey: string | null;
  t: (key: StudioMessageKey) => string;
  onToggleReasoning: () => void;
  onCopyText: (text: string, key: string) => void;
}

export function SseAiPreviewPanel({
  sse,
  hasAiText,
  showReasoning,
  copiedKey,
  t,
  onToggleReasoning,
  onCopyText,
}: SseAiPreviewPanelProps): React.ReactElement {
  return (
    <div
      id="as-sse-panel-ai-preview"
      className="as-sse-panel as-sse-ai-panel"
      role="tabpanel"
      aria-labelledby="as-sse-tab-ai-preview"
    >
      {!hasAiText ? (
        <div className="as-sse-empty">{t('sseAiPreviewEmpty')}</div>
      ) : (
        <>
          {sse.aggregatedReasoning && (
            <div className="as-sse-reasoning-box">
              <button
                type="button"
                className="as-sse-options-toggle"
                aria-expanded={showReasoning}
                onClick={onToggleReasoning}
              >
                {showReasoning ? (
                  <ChevronDown size={12} aria-hidden="true" />
                ) : (
                  <ChevronRight size={12} aria-hidden="true" />
                )}
                <span>{t('sseReasoningBlock')}</span>
              </button>
              {showReasoning && (
                <pre className="as-sse-reasoning-pre">{sse.aggregatedReasoning}</pre>
              )}
            </div>
          )}

          <div className="as-sse-ai-output-head">
            <strong>{t('sseAggregatedOutput')}</strong>
            <button
              type="button"
              className="as-icon-btn"
              onClick={() => onCopyText(sse.aggregatedText, 'ai-all')}
            >
              {copiedKey === 'ai-all' ? (
                <Check size={11} aria-hidden="true" />
              ) : (
                <Copy size={11} aria-hidden="true" />
              )}
              <span>{t('sseCopyEvent')}</span>
            </button>
          </div>
          <pre className="as-sse-ai-output-pre">
            {sse.aggregatedText || '(empty)'}
            {sse.aggregatedTruncated ? '\n\n… [aggregated preview truncated at 200K chars]' : ''}
          </pre>
        </>
      )}
    </div>
  );
}
