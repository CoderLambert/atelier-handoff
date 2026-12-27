/**
 * @file 渲染集合导出弹窗（OpenAPI 3.0 / Postman v2.1 / 独立 HTML 文档 / TypeScript SDK）。
 * @implementation 实时生成脱敏导出预览，提供一键复制与文件下载。
 * @updated 2026-12-26T19:52:00-08:00
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, Download, ShieldCheck } from 'lucide-react';
import {
  buildCollectionDownloadFilename,
  exportCollectionAsHtmlDoc,
  exportCollectionAsOpenApiJson,
  exportCollectionAsPostmanJson,
  exportCollectionAsTsSdk,
} from '../../../shared/exporters.js';
import type { StudioModalSharedProps } from './types.js';

export function ExportCollectionModal({
  store,
  sdk,
  ui,
  t,
  renderModalShell,
}: StudioModalSharedProps): React.ReactElement {
  const { Button, Badge } = ui;
  const [exportFormat, setExportFormat] = useState<'openapi' | 'postman' | 'html' | 'ts-sdk'>(
    'openapi',
  );
  const [exportCopied, setExportCopied] = useState(false);
  const exportCopyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (exportCopyTimerRef.current) {
      clearTimeout(exportCopyTimerRef.current);
      exportCopyTimerRef.current = null;
    }
    setExportFormat('openapi');
    setExportCopied(false);
  }, [store.projectId, store.exportCollectionId]);

  useEffect(() => {
    return () => {
      if (exportCopyTimerRef.current) {
        clearTimeout(exportCopyTimerRef.current);
      }
    };
  }, []);

  const exportCollectionTarget = useMemo(
    () =>
      store.exportCollectionId
        ? (store.collections.find((c) => c.id === store.exportCollectionId) ?? null)
        : null,
    [store.exportCollectionId, store.collections],
  );

  const exportedCollectionJson = useMemo(() => {
    if (!exportCollectionTarget) return '';
    if (exportFormat === 'html') return exportCollectionAsHtmlDoc(exportCollectionTarget);
    if (exportFormat === 'ts-sdk') return exportCollectionAsTsSdk(exportCollectionTarget);
    return exportFormat === 'openapi'
      ? exportCollectionAsOpenApiJson(exportCollectionTarget)
      : exportCollectionAsPostmanJson(exportCollectionTarget);
  }, [exportCollectionTarget, exportFormat]);

  const exportFormats: ReadonlyArray<{
    id: 'openapi' | 'postman' | 'html' | 'ts-sdk';
    label: string;
  }> = [
    { id: 'openapi', label: t('exportFormatOpenApi') },
    { id: 'postman', label: t('exportFormatPostman') },
    { id: 'html', label: t('exportFormatHtmlDoc') },
    { id: 'ts-sdk', label: t('exportFormatTsSdk') },
  ];

  const handleFormatKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, idx: number) => {
    let nextIdx = -1;
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % exportFormats.length;
    else if (e.key === 'ArrowLeft')
      nextIdx = (idx - 1 + exportFormats.length) % exportFormats.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = exportFormats.length - 1;
    if (nextIdx >= 0) {
      e.preventDefault();
      const nextFmt = exportFormats[nextIdx];
      if (nextFmt) {
        setExportFormat(nextFmt.id);
        setExportCopied(false);
        const tablist = e.currentTarget.parentElement;
        const btns = tablist?.querySelectorAll<HTMLButtonElement>('[role="tab"]');
        btns?.[nextIdx]?.focus();
      }
    }
  };

  const handleCopyExport = async () => {
    if (!exportedCollectionJson) return;
    try {
      await navigator.clipboard.writeText(exportedCollectionJson);
      setExportCopied(true);
      if (exportCopyTimerRef.current) clearTimeout(exportCopyTimerRef.current);
      exportCopyTimerRef.current = setTimeout(() => setExportCopied(false), 1800);
    } catch {
      sdk.ui.toast({ message: t('docCopyFailed'), tone: 'error' });
    }
  };

  const handleDownloadExport = () => {
    if (!exportCollectionTarget || !exportedCollectionJson) return;
    const filename = buildCollectionDownloadFilename(exportCollectionTarget.name, exportFormat);
    const blob = new Blob([exportedCollectionJson], {
      type:
        exportFormat === 'html'
          ? 'text/html;charset=utf-8'
          : exportFormat === 'ts-sdk'
            ? 'text/typescript;charset=utf-8'
            : 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return renderModalShell(
    t('exportModalTitle'),
    !exportCollectionTarget ? (
      <div className="as-empty">
        <p>{t('exportCollectionEmpty')}</p>
        <Button type="button" variant="outline" size="sm" onClick={close}>
          {t('close')}
        </Button>
      </div>
    ) : (
      <>
        <div className="as-export-head">
          <div className="as-export-meta">
            <strong>{exportCollectionTarget.name}</strong>
            <span>
              {exportCollectionTarget.endpoints.length} {t('hubEndpointsUnit')}
            </span>
          </div>
          <div className="as-export-tabs" role="tablist" aria-label={t('exportFormatLabel')}>
            {exportFormats.map((fmt, idx) => {
              const selected = exportFormat === fmt.id;
              return (
                <button
                  key={fmt.id}
                  id={`as-export-tab-${fmt.id}`}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  aria-controls="as-export-tabpanel"
                  tabIndex={selected ? 0 : -1}
                  className="as-export-fmt-btn"
                  data-active={selected}
                  onKeyDown={(e) => handleFormatKeyDown(e, idx)}
                  onClick={() => {
                    setExportFormat(fmt.id);
                    setExportCopied(false);
                  }}
                >
                  {fmt.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="as-export-note">
          <ShieldCheck size={13} aria-hidden="true" />
          <span>{t('exportRedactedNotice')}</span>
        </div>

        <div
          id="as-export-tabpanel"
          role="tabpanel"
          aria-labelledby={`as-export-tab-${exportFormat}`}
        >
          <pre className="as-export-preview">
            <code>{exportedCollectionJson}</code>
          </pre>
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
          <Button type="button" variant="outline" size="sm" onClick={close}>
            {t('close')}
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={() => void handleCopyExport()}>
            {exportCopied ? (
              <Check size={12} aria-hidden="true" />
            ) : (
              <Copy size={12} aria-hidden="true" />
            )}
            <span>{exportCopied ? t('copied') : t('exportCopyJson')}</span>
          </Button>
          <Button type="button" variant="default" size="sm" onClick={handleDownloadExport}>
            <Download size={12} aria-hidden="true" />
            <span>{t('exportDownloadJson')}</span>
          </Button>
        </div>
      </>
    ),
    true,
  );
}
