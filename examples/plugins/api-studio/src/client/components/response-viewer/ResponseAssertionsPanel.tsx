/**
 * @file examples/plugins/api-studio/src/client/components/response-viewer/ResponseAssertionsPanel.tsx
 * @implementation 渲染断言结果列表及后置变量提取结果摘要。
 * @updated 2026-12-27T05:25:00-06:00
 */

import React from 'react';
import { CheckCircle2, XCircle } from 'lucide-react';
import type { HttpResponseRecord } from '../../../shared/types.js';

interface ResponseAssertionsPanelProps {
  resp: HttpResponseRecord;
}

export function ResponseAssertionsPanel({
  resp,
}: ResponseAssertionsPanelProps): React.ReactElement {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {resp.assertions.length === 0 ? (
        <div style={{ color: 'var(--ui-muted-foreground)' }}>No assertions configured.</div>
      ) : (
        resp.assertions.map((a) => (
          <div
            key={a.ruleId}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              padding: '5px 8px',
              borderRadius: 6,
              border: '1px solid var(--ui-border)',
            }}
          >
            {a.passed ? (
              <CheckCircle2 size={13} className="as-assert-icon-pass" aria-hidden="true" />
            ) : (
              <XCircle size={13} className="as-assert-icon-fail" aria-hidden="true" />
            )}
            <span>{a.message}</span>
          </div>
        ))
      )}

      {resp.extractions.length > 0 && (
        <div>
          <div style={{ fontWeight: 600, marginBottom: 4 }}>Post-Response Extractions</div>
          {resp.extractions.map((ex) => (
            <div key={ex.ruleId} style={{ fontSize: 11.5, padding: '2px 0' }}>
              {ex.ok ? '✓' : '✗'} <code>{`{{${ex.targetVar}}}`}</code> ={' '}
              <code>{ex.ok ? ex.valuePreview : ex.error}</code>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
