/**
 * @file examples/plugins/api-studio/src/client/components/response-viewer/ResponseMetaBar.tsx
 * @implementation 渲染响应异常诊断横幅与状态码/耗时/断言/Schema 校验摘要栏。
 * @updated 2026-12-27T05:25:00-06:00
 */

import React from 'react';
import { AlertTriangle, Copy, Download, ShieldAlert, ShieldCheck, Sparkles } from 'lucide-react';
import type { AssertionResult, HttpResponseRecord } from '../../../shared/types.js';
import type { StudioMessageKey } from '../../i18n.js';
import type { HostUiKit } from '../ui-types.js';

interface ResponseMetaBarProps {
  resp: HttpResponseRecord;
  isAnomaly: boolean;
  failedAssertions: AssertionResult[];
  ui: HostUiKit;
  t: (key: StudioMessageKey) => string;
  formatBytes: (bytes: number) => string;
  onAskAi: () => void;
  onDownloadBody: () => void;
  onCopyCurl: () => void;
}

export function ResponseMetaBar({
  resp,
  isAnomaly,
  failedAssertions,
  ui,
  t,
  formatBytes,
  onAskAi,
  onDownloadBody,
  onCopyCurl,
}: ResponseMetaBarProps): React.ReactElement {
  const { Button, Badge } = ui;

  return (
    <>
      {isAnomaly && (
        <div className="as-diag-banner" role="alert">
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
            <AlertTriangle size={14} style={{ flexShrink: 0 }} />
            <span className="as-tree-label">
              {resp.error
                ? resp.error
                : resp.status !== null && resp.status >= 400
                  ? `HTTP ${resp.status} ${resp.statusText}`
                  : failedAssertions.length > 0
                    ? `${failedAssertions.length} assertion(s) failed`
                    : `${resp.schemaValidation?.violations.length ?? 0} schema violation(s)`}
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexShrink: 0 }}>
            <Button type="button" variant="default" size="xs" onClick={onAskAi}>
              <Sparkles size={11} />
              <span>{t('askAi')}</span>
            </Button>
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={onDownloadBody}
              title={t('respDownload')}
            >
              <Download size={11} aria-hidden="true" />
              <span>{t('respDownload')}</span>
            </Button>
            <Button type="button" variant="outline" size="xs" onClick={onCopyCurl}>
              <Copy size={11} aria-hidden="true" />
              <span>{t('copyCurl')}</span>
            </Button>
          </div>
        </div>
      )}

      <div className="as-resp-meta">
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <Badge variant={resp.ok ? 'default' : 'destructive'}>
            {resp.status !== null
              ? `${resp.status} ${resp.statusText}`
              : resp.statusText || 'Error'}
          </Badge>
          <span style={{ fontSize: 11, color: 'var(--ui-muted-foreground)' }}>
            {resp.durationMs}ms · {formatBytes(resp.sizeBytes)}
            {resp.truncated ? ' (truncated 512KB)' : ''}
          </span>
          {resp.assertions.length > 0 && (
            <Badge variant={failedAssertions.length === 0 ? 'secondary' : 'destructive'}>
              {resp.assertions.length - failedAssertions.length}/{resp.assertions.length} Assertions
            </Badge>
          )}
          {resp.schemaValidation?.checked && (
            <Badge variant={resp.schemaValidation.valid ? 'secondary' : 'destructive'}>
              {resp.schemaValidation.valid ? (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                  <ShieldCheck size={11} /> {t('schemaOk')}
                  {resp.schemaValidation.statusCode ? ` (${resp.schemaValidation.statusCode})` : ''}
                </span>
              ) : (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                  <ShieldAlert size={11} /> {t('schemaFail')} (
                  {resp.schemaValidation.violations.length})
                </span>
              )}
            </Badge>
          )}
        </div>

        {!isAnomaly && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={onDownloadBody}
              title={t('respDownload')}
            >
              <Download size={11} aria-hidden="true" />
              <span>{t('respDownload')}</span>
            </Button>
            <Button type="button" variant="outline" size="xs" onClick={onCopyCurl}>
              <Copy size={11} aria-hidden="true" />
              <span>{t('copyCurl')}</span>
            </Button>
            <Button type="button" variant="ghost" size="xs" onClick={onAskAi}>
              <Sparkles size={11} aria-hidden="true" />
              <span>{t('askAi')}</span>
            </Button>
          </div>
        )}
      </div>
    </>
  );
}
