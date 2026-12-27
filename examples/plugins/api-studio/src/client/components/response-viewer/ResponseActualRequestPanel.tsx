/**
 * @file examples/plugins/api-studio/src/client/components/response-viewer/ResponseActualRequestPanel.tsx
 * @implementation 渲染实际发出的 HTTP 请求快照（前置处理器日志、URL、请求头、Cookies、Body）。
 * @updated 2026-12-27T05:25:00-06:00
 */

import React from 'react';
import type { HttpResponseRecord } from '../../../shared/types.js';
import type { StudioMessageKey } from '../../i18n.js';
import type { HostUiKit } from '../ui-types.js';

interface ResponseActualRequestPanelProps {
  resp: HttpResponseRecord;
  ui: HostUiKit;
  t: (key: StudioMessageKey) => string;
  actualReqHeadersText: string;
  formattedActualBody: { code: string; language: string } | null;
}

export function ResponseActualRequestPanel({
  resp,
  ui,
  t,
  actualReqHeadersText,
  formattedActualBody,
}: ResponseActualRequestPanelProps): React.ReactElement {
  const { CodeViewer } = ui;
  const actualReq = resp.actualRequest;

  if (!actualReq) {
    return (
      <div style={{ color: 'var(--ui-muted-foreground)', fontSize: 12 }}>{t('actualReqEmpty')}</div>
    );
  }

  return (
    <div className="as-actual-req">
      {resp.preProcessorResults && resp.preProcessorResults.length > 0 && (
        <div className="as-actual-section">
          <div className="as-actual-section-title">
            {t('preReqResultsTitle')} ({resp.preProcessorResults.length})
          </div>
          <div className="as-prereq-log-list">
            {resp.preProcessorResults.map((pr, idx) => (
              <div key={`${pr.stepId}-${idx}`} className="as-prereq-log-row" data-ok={pr.ok}>
                <span className="as-prereq-log-status">{pr.ok ? '✓' : '✕'}</span>
                <span className="as-prereq-log-summary">{pr.summary}</span>
                <span className="as-prereq-log-ms as-tabular">{pr.durationMs}ms</span>
              </div>
            ))}
          </div>
        </div>
      )}
      <div className="as-actual-section">
        <div className="as-actual-section-title">{t('actualReqUrl')}</div>
        <div className="as-actual-url-line">
          <span className="as-method-text" data-method={actualReq.method}>
            {actualReq.method}
          </span>
          <code className="as-actual-url-code">{actualReq.url}</code>
        </div>
      </div>

      <div className="as-actual-section">
        <div className="as-actual-section-title">
          {t('actualReqHeaders')} ({Object.keys(actualReq.headers).length})
        </div>
        <CodeViewer
          code={actualReqHeadersText || '(no outbound headers)'}
          language="http-headers"
          showLineNumbers={false}
          wrapLines
          maxHeightClassName="max-h-60"
        />
      </div>

      {actualReq.cookies.length > 0 && (
        <div className="as-actual-section">
          <div className="as-actual-section-title">
            {t('actualReqCookies')} ({actualReq.cookies.length})
          </div>
          <div className="as-cookie-table-wrap">
            <table className="as-cookie-table">
              <thead>
                <tr>
                  <th>{t('cookieName')}</th>
                  <th>{t('cookieValue')}</th>
                </tr>
              </thead>
              <tbody>
                {actualReq.cookies.map((c, idx) => (
                  <tr key={`${c.name}-${idx}`}>
                    <td>
                      <code>{c.name}</code>
                    </td>
                    <td className="as-cookie-val">
                      <code>{c.value}</code>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {formattedActualBody && (
        <div className="as-actual-section">
          <div className="as-actual-section-title">
            {t('actualReqBody')}
            {actualReq.bodyTruncated && (
              <span className="as-actual-truncated-badge"> · {t('actualReqTruncated')}</span>
            )}
          </div>
          <CodeViewer
            code={formattedActualBody.code || '(empty body)'}
            language={formattedActualBody.language}
            showLineNumbers
            wrapLines
            maxHeightClassName="max-h-72"
          />
        </div>
      )}
    </div>
  );
}
