/**
 * @file 专业 PDF 预览侧边栏组件，承载书签目录大纲与页面缩略图网格。
 * @implementation 支持目录节点层级跳转与带取消保护的 pdfjs 页面缩略图渲染。
 * @updated 2026-12-27T04:02:00-06:00
 */
import { useUiTranslation } from '@/i18n';
import { LayoutGrid, ListTree } from 'lucide-react';
import { useEffect, useRef } from 'react';
import type { FlatPdfOutlineItem } from './pro-pdf-utils';

type PdfJsModule = typeof import('pdfjs-dist');
export type PdfDocumentProxy = Awaited<ReturnType<PdfJsModule['getDocument']>['promise']>;
type PdfRenderTask = ReturnType<Awaited<ReturnType<PdfDocumentProxy['getPage']>>['render']>;

function PdfThumbnailItem({
  doc,
  pageNumber,
  active,
  onSelect,
  pageLabel,
}: {
  doc: PdfDocumentProxy;
  pageNumber: number;
  active: boolean;
  onSelect: (page: number) => void;
  pageLabel: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    let canceled = false;
    let renderTask: PdfRenderTask | null = null;

    const renderThumb = async () => {
      try {
        const page = await doc.getPage(pageNumber);
        if (canceled) return;
        const canvas = canvasRef.current;
        if (!canvas) return;
        const baseViewport = page.getViewport({ scale: 1 });
        const targetWidth = 128;
        const scale = baseViewport.width > 0 ? targetWidth / baseViewport.width : 0.25;
        const viewport = page.getViewport({ scale });
        canvas.width = Math.max(1, Math.floor(viewport.width));
        canvas.height = Math.max(1, Math.floor(viewport.height));
        const context = canvas.getContext('2d');
        if (!context) return;
        renderTask = page.render({ canvasContext: context, viewport });
        await renderTask.promise;
      } catch {
        // Ignore cancellation or transient thumbnail render failures.
      }
    };

    void renderThumb();
    return () => {
      canceled = true;
      renderTask?.cancel();
    };
  }, [doc, pageNumber]);

  return (
    <button
      type="button"
      className="atelier-pro-pdf__thumb"
      data-active={active ? 'true' : 'false'}
      onClick={() => onSelect(pageNumber)}
      aria-current={active ? 'page' : undefined}
      aria-label={pageLabel}
    >
      <canvas ref={canvasRef} className="atelier-pro-pdf__thumb-canvas" />
      <span className="atelier-pro-pdf__thumb-num">{pageNumber}</span>
    </button>
  );
}

export interface ProPdfSidebarProps {
  readonly doc: PdfDocumentProxy | null;
  readonly sidebarTab: 'outline' | 'thumbnails';
  readonly onSidebarTabChange: (tab: 'outline' | 'thumbnails') => void;
  readonly outline: readonly FlatPdfOutlineItem[];
  readonly thumbnailPages: readonly number[];
  readonly currentPage: number;
  readonly onGoToPage: (page: number) => void;
}

export function ProPdfSidebar({
  doc,
  sidebarTab,
  onSidebarTabChange,
  outline,
  thumbnailPages,
  currentPage,
  onGoToPage,
}: ProPdfSidebarProps) {
  const { t } = useUiTranslation('inspector');

  return (
    <aside className="atelier-pro-pdf__sidebar" aria-label={t('preview.pdfSidebar')}>
      <div className="atelier-pro-pdf__sidebar-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={sidebarTab === 'outline'}
          className="atelier-pro-pdf__sidebar-tab"
          data-active={sidebarTab === 'outline' ? 'true' : 'false'}
          onClick={() => onSidebarTabChange('outline')}
        >
          <ListTree size={13} />
          <span>{t('preview.pdfOutline')}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={sidebarTab === 'thumbnails'}
          className="atelier-pro-pdf__sidebar-tab"
          data-active={sidebarTab === 'thumbnails' ? 'true' : 'false'}
          onClick={() => onSidebarTabChange('thumbnails')}
        >
          <LayoutGrid size={13} />
          <span>{t('preview.pdfThumbnails')}</span>
        </button>
      </div>
      <div className="atelier-pro-pdf__sidebar-content">
        {sidebarTab === 'outline' ? (
          outline.length > 0 ? (
            <ul className="atelier-pro-pdf__outline-list">
              {outline.map((item, idx) => (
                <li key={`${item.title}-${idx}`}>
                  <button
                    type="button"
                    className="atelier-pro-pdf__outline-item"
                    style={{ paddingInlineStart: `${10 + Math.min(item.depth, 4) * 14}px` }}
                    disabled={item.pageNumber === null}
                    data-active={item.pageNumber === currentPage ? 'true' : 'false'}
                    onClick={() => {
                      if (item.pageNumber !== null) {
                        onGoToPage(item.pageNumber);
                      }
                    }}
                  >
                    <span className="atelier-pro-pdf__outline-title">{item.title}</span>
                    {item.pageNumber !== null && (
                      <span className="atelier-pro-pdf__outline-page">{item.pageNumber}</span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <div className="atelier-pro-pdf__sidebar-empty">{t('preview.pdfNoOutline')}</div>
          )
        ) : doc ? (
          <div className="atelier-pro-pdf__thumbs">
            {thumbnailPages.map((pageNum) => (
              <PdfThumbnailItem
                key={pageNum}
                doc={doc}
                pageNumber={pageNum}
                active={pageNum === currentPage}
                onSelect={onGoToPage}
                pageLabel={`${t('preview.pdfPageNumber')} ${pageNum}`}
              />
            ))}
          </div>
        ) : null}
      </div>
    </aside>
  );
}
