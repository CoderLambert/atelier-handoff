/**
 * @file examples/plugins/api-studio/src/client/components/response-viewer/ResponseDiffPanel.tsx
 * @implementation 渲染当前响应与历史请求响应的行级 Diff 对比面板及耗时/增删统计。
 * @updated 2026-12-27T05:25:00-06:00
 */

import React from 'react';
import type { HistoryEntry, HttpResponseRecord } from '../../../shared/types.js';
import type { LineDiffResult } from '../../../shared/response-diff.js';
import type { StudioMessageKey } from '../../i18n.js';
import { StudioSelect } from '../StudioSelect.js';

interface ResponseDiffPanelProps {
  resp: HttpResponseRecord;
  diffCandidates: HistoryEntry[];
  selectedDiffHistory: HistoryEntry | null;
  computedDiff: LineDiffResult | null;
  onSelectDiffHistory: (id: string) => void;
  t: (key: StudioMessageKey) => string;
}

export function ResponseDiffPanel({
  resp,
  diffCandidates,
  selectedDiffHistory,
  computedDiff,
  onSelectDiffHistory,
  t,
}: ResponseDiffPanelProps): React.ReactElement {
  if (!selectedDiffHistory || !computedDiff) {
    return (
      <div className="as-empty">
        <p>{t('respDiffEmpty')}</p>
      </div>
    );
  }

  return (
    <div className="as-diff-panel">
      <div className="as-resp-diff-toolbar">
        <div className="as-mock-inline-field" style={{ flex: 1, minWidth: 220 }}>
          <span>{t('respDiffSelectHistory')}</span>
          <StudioSelect
            size="sm"
            ariaLabel={t('respDiffSelectHistory')}
            value={selectedDiffHistory.id}
            options={diffCandidates.map((h) => ({
              value: h.id,
              label: `${new Date(h.timestamp).toLocaleTimeString()} · ${h.method}`,
              description: `${h.durationMs}ms`,
              badge: `HTTP ${h.status ?? 'ERR'}`,
            }))}
            onChange={(val) => onSelectDiffHistory(val)}
          />
        </div>
        <div className="as-diff-stats">
          <span className="as-diff-stat">
            HTTP {selectedDiffHistory.status ?? 'ERR'} → {resp.status ?? 'ERR'}
          </span>
          <span
            className={`as-diff-stat ${
              resp.durationMs - selectedDiffHistory.durationMs < 0
                ? 'as-diff-stat--fast'
                : resp.durationMs - selectedDiffHistory.durationMs > 0
                  ? 'as-diff-stat--slow'
                  : ''
            }`}
          >
            {resp.durationMs - selectedDiffHistory.durationMs >= 0
              ? `+${resp.durationMs - selectedDiffHistory.durationMs}ms`
              : `${resp.durationMs - selectedDiffHistory.durationMs}ms`}
          </span>
          <span className="as-diff-stat as-diff-stat--add">+{computedDiff.addedCount}</span>
          <span className="as-diff-stat as-diff-stat--remove">-{computedDiff.removedCount}</span>
        </div>
      </div>
      {computedDiff.truncated && <div className="as-diag-banner">{t('respDiffTruncated')}</div>}
      {computedDiff.addedCount === 0 && computedDiff.removedCount === 0 ? (
        <div className="as-empty">
          <p>{t('respDiffIdentical')}</p>
        </div>
      ) : (
        <div className="as-diff-lines font-mono">
          {computedDiff.lines.map((line, i) => (
            <div key={i} className="as-diff-line" data-type={line.type}>
              <span className="as-diff-ln">{line.leftLine ?? ''}</span>
              <span className="as-diff-ln">{line.rightLine ?? ''}</span>
              <span className="as-diff-sig">
                {line.type === 'add' ? '+' : line.type === 'remove' ? '-' : ' '}
              </span>
              <span className="as-diff-text">{line.text}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
