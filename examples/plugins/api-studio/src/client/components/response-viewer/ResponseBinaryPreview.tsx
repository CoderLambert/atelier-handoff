/**
 * @file examples/plugins/api-studio/src/client/components/response-viewer/ResponseBinaryPreview.tsx
 * @implementation 渲染响应体二进制内容（图片、PDF、音频及通用文件）的预览与下载卡片。
 * @updated 2026-12-27T05:25:00-06:00
 */

import React from 'react';
import { Download } from 'lucide-react';
import type { HttpResponseRecord } from '../../../shared/types.js';
import type { StudioMessageKey } from '../../i18n.js';
import type { HostUiKit } from '../ui-types.js';

interface ResponseBinaryPreviewProps {
  resp: HttpResponseRecord;
  ui: HostUiKit;
  t: (key: StudioMessageKey) => string;
  formatBytes: (bytes: number) => string;
  onDownloadBody: () => void;
}

export function ResponseBinaryPreview({
  resp,
  ui,
  t,
  formatBytes,
  onDownloadBody,
}: ResponseBinaryPreviewProps): React.ReactElement {
  const { Button } = ui;
  const mime =
    (resp.contentType || 'application/octet-stream').split(';')[0]?.trim().toLowerCase() ||
    'application/octet-stream';
  const dataUrl = `data:${mime};base64,${resp.bodyBase64 ?? ''}`;
  const isImg = [
    'image/png',
    'image/jpeg',
    'image/gif',
    'image/webp',
    'image/bmp',
    'image/avif',
  ].includes(mime);
  const isPdf = mime === 'application/pdf';
  const isAudio = mime.startsWith('audio/');

  return (
    <div className="as-binary-preview">
      <div className="as-binary-preview-bar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <strong>{resp.fileName || t('binaryPreviewTitle')}</strong>
          <span className="as-doc-meta-chip">{mime}</span>
          <span className="as-muted-text as-tabular" style={{ fontSize: 11 }}>
            {formatBytes(resp.sizeBytes)}
          </span>
        </div>
        <Button type="button" variant="outline" size="xs" onClick={onDownloadBody}>
          <Download size={11} aria-hidden="true" />
          <span>{t('binaryDownloadFile')}</span>
        </Button>
      </div>
      {resp.truncated && (
        <div className="as-muted-text" style={{ fontSize: 11.5 }}>
          {t('binaryTruncatedNotice')}
        </div>
      )}
      {isImg ? (
        <div className="as-binary-img-stage">
          <img src={dataUrl} alt={resp.fileName || 'Response preview'} className="as-binary-img" />
        </div>
      ) : isPdf ? (
        <iframe
          src={dataUrl}
          sandbox=""
          title={resp.fileName || 'PDF Preview'}
          className="as-binary-pdf-frame"
        />
      ) : isAudio ? (
        <div className="as-binary-audio-stage">
          <audio controls src={dataUrl} />
        </div>
      ) : (
        <div className="as-binary-file-card">
          <div style={{ fontWeight: 600 }}>{resp.fileName || 'download.bin'}</div>
          <div className="as-muted-text as-tabular" style={{ fontSize: 12 }}>
            {mime} · {formatBytes(resp.sizeBytes)}
          </div>
        </div>
      )}
    </div>
  );
}
