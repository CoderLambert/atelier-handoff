/**
 * @file examples/plugins/api-studio/src/client/components/response-viewer/ResponseCookiesTable.tsx
 * @implementation 渲染响应头 Set-Cookie 解析后的 Cookies 表格与属性徽章。
 * @updated 2026-12-27T05:25:00-06:00
 */

import React from 'react';
import type { ParsedCookie } from '../../../shared/exporters.js';
import type { StudioMessageKey } from '../../i18n.js';

interface ResponseCookiesTableProps {
  cookies: ParsedCookie[];
  t: (key: StudioMessageKey) => string;
}

export function ResponseCookiesTable({
  cookies,
  t,
}: ResponseCookiesTableProps): React.ReactElement {
  if (cookies.length === 0) {
    return (
      <div style={{ color: 'var(--ui-muted-foreground)', fontSize: 12 }}>{t('respNoCookies')}</div>
    );
  }

  return (
    <div className="as-cookie-table-wrap">
      <table className="as-cookie-table">
        <thead>
          <tr>
            <th>{t('cookieName')}</th>
            <th>{t('cookieValue')}</th>
            <th>{t('cookiePath')}</th>
            <th>{t('cookieFlags')}</th>
          </tr>
        </thead>
        <tbody>
          {cookies.map((c, idx) => (
            <tr key={`${c.name}-${idx}`}>
              <td>
                <code>{c.name}</code>
              </td>
              <td className="as-cookie-val">
                <code>{c.value}</code>
              </td>
              <td>{[c.domain, c.path].filter(Boolean).join('') || '/'}</td>
              <td>
                <div className="as-cookie-flags">
                  {c.httpOnly && <span className="as-doc-meta-chip">HttpOnly</span>}
                  {c.secure && <span className="as-doc-meta-chip">Secure</span>}
                  {c.sameSite && <span className="as-doc-meta-chip">SameSite={c.sameSite}</span>}
                  {c.maxAge && <span className="as-doc-meta-chip">Max-Age={c.maxAge}</span>}
                  {c.expires && <span className="as-doc-meta-chip">Expires={c.expires}</span>}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
