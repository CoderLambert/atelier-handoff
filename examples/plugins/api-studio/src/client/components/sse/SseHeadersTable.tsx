/**
 * @file examples/plugins/api-studio/src/client/components/sse/SseHeadersTable.tsx
 * @implementation 渲染 SSE 响应头键值对表格。
 * @updated 2026-12-27T05:25:00-06:00
 */

import React from 'react';
import type { StudioMessageKey } from '../../i18n.js';

interface SseHeadersTableProps {
  entries: Array<[string, string]>;
  t: (key: StudioMessageKey) => string;
}

export function SseHeadersTable({ entries, t }: SseHeadersTableProps): React.ReactElement {
  return (
    <div
      id="as-sse-panel-headers"
      className="as-sse-panel"
      role="tabpanel"
      aria-labelledby="as-sse-tab-headers"
    >
      {entries.length === 0 ? (
        <div className="as-sse-empty">{t('sseEmptyHeaders')}</div>
      ) : (
        <table className="as-sse-headers-table">
          <thead>
            <tr>
              <th>Header</th>
              <th>Value</th>
            </tr>
          </thead>
          <tbody>
            {entries.map(([k, v]) => (
              <tr key={k}>
                <td className="font-mono">{k}</td>
                <td className="font-mono">{v}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
