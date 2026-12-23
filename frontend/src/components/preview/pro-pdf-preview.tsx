/**
 * @file 专业 PDF 预览适配器，基于 pdfjs-dist 提供目录大纲、页缩略图、全文搜索与高清缩放渲染。
 * @implementation 替代 FileVista 基础 PDF 插件，支持 Cmd/Ctrl+F 跨页检索、可编辑页码跳转、目录与缩略图侧边栏、适宽缩放及严格的渲染任务与文档生命周期清理。
 * @updated 2026-12-22T18:58:00-08:00
 */
import { useUiTranslation } from '@/i18n';
import { Input } from '@components/ui/input';
import { PreviewError, type FileInfo } from '@lamberl-lee/file-preview';
import {
  ChevronLeft,
  ChevronRight,
  ListTree,
  PanelLeft,
  Search,
  X,
  ZoomIn,
  ZoomOut,
  Maximize2,
  LayoutGrid,
} from 'lucide-react';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import {
  clampPdfPage,
  clampPdfZoom,
  flattenPdfOutline,
  searchPdfPageTexts,
  type FlatPdfOutlineItem,
  type PdfOutlineTreeNode,
} from './pro-pdf-utils';

const PDF_WORKER_URL = '/vendor/pdfjs/pdf.worker.min.mjs';
const ZOOM_STEP = 0.25;
const MAX_THUMBNAIL_PAGES = 60;

type PdfJsModule = typeof import('pdfjs-dist');
type PdfDocumentProxy = Awaited<ReturnType<PdfJsModule['getDocument']>['promise']>;
type PdfRenderTask = ReturnType<Awaited<ReturnType<PdfDocumentProxy['getPage']>>['render']>;

interface RawOutlineNode {
  title?: string;
  dest?: string | readonly unknown[] | null;
  items?: readonly RawOutlineNode[];
}

function isObjectRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

async function resolveOutlineDestPage(
  doc: PdfDocumentProxy,
  dest: string | readonly unknown[] | null | undefined,
): Promise<number | null> {
  if (!dest) return null;
  try {
    const resolved = typeof dest === 'string' ? await doc.getDestination(dest) : dest;
    if (!Array.isArray(resolved) || resolved.length === 0) return null;
    const ref = resolved[0];
    if (typeof ref === 'number') {
      return clampPdfPage(ref + 1, doc.numPages);
    }
    if (isObjectRecord(ref) && typeof ref.num === 'number' && typeof ref.gen === 'number') {
      const pageIndex = await doc.getPageIndex({ num: ref.num, gen: ref.gen });
      return clampPdfPage(pageIndex + 1, doc.numPages);
    }
  } catch {
    return null;
  }
  return null;
}

async function resolveOutlineNodes(
  doc: PdfDocumentProxy,
  rawNodes: readonly RawOutlineNode[],
): Promise<readonly PdfOutlineTreeNode[]> {
  const result: PdfOutlineTreeNode[] = [];
  for (const node of rawNodes) {
    const title = typeof node.title === 'string' ? node.title : '';
    const pageNumber = await resolveOutlineDestPage(doc, node.dest);
    const items =
      Array.isArray(node.items) && node.items.length > 0
        ? await resolveOutlineNodes(doc, node.items)
        : [];
    result.push({ title, pageNumber, items });
  }
  return result;
}

function extractTextFromItems(items: readonly unknown[]): string {
  const parts: string[] = [];
  for (const item of items) {
    if (isObjectRecord(item) && typeof item.str === 'string') {
      parts.push(item.str);
    }
  }
  return parts.join(' ');
}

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

interface ProPdfPreviewProps {
  readonly file: FileInfo;
  readonly reportError?: (error: PreviewError) => void;
}

export default function ProPdfPreviewAdapter({
  file,
  reportError: reportPreviewError,
}: ProPdfPreviewProps) {
  const { t } = useUiTranslation('inspector');
  const rootRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const [doc, setDoc] = useState<PdfDocumentProxy | null>(null);
  const [totalPages, setTotalPages] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageInput, setPageInput] = useState('1');
  const [zoom, setZoom] = useState(1);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarTab, setSidebarTab] = useState<'outline' | 'thumbnails'>('outline');
  const [outline, setOutline] = useState<readonly FlatPdfOutlineItem[]>([]);

  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchIndexing, setSearchIndexing] = useState(false);
  const [pageTexts, setPageTexts] = useState<readonly string[] | null>(null);
  const [activeMatchIndex, setActiveMatchIndex] = useState(0);

  const reportErrorRef = useRef(reportPreviewError);
  reportErrorRef.current = reportPreviewError;
  const tRef = useRef(t);
  tRef.current = t;

  const reportError = useCallback((message: string, cause?: unknown) => {
    setLoadError(message);
    reportErrorRef.current?.(
      new PreviewError('RENDER_FAILED', message, cause instanceof Error ? cause : undefined),
    );
  }, []);

  const sourceKind = file.source.kind;
  const sourceUrl = file.source.kind === 'url' ? file.source.url : '';
  const sourceBuffer = file.source.kind === 'arrayBuffer' ? file.source.buffer : null;
  const sourceBlob = file.source.kind === 'blob' ? file.source.blob : null;
  const sourceFile = file.source.kind === 'file' ? file.source.file : null;

  useEffect(() => {
    let canceled = false;
    let loadedDoc: PdfDocumentProxy | null = null;
    let loadingTask: ReturnType<PdfJsModule['getDocument']> | null = null;
    setLoading(true);
    setLoadError(null);
    setDoc(null);
    setTotalPages(0);
    setCurrentPage(1);
    setPageInput('1');
    setOutline([]);
    setPageTexts(null);
    setSearchIndexing(false);
    setActiveMatchIndex(0);

    const loadDocument = async () => {
      try {
        const pdfjs = await import('pdfjs-dist');
        if (canceled) return;
        pdfjs.GlobalWorkerOptions.workerSrc = PDF_WORKER_URL;

        if (sourceKind === 'url') {
          loadingTask = pdfjs.getDocument({ url: sourceUrl, withCredentials: true });
        } else if (sourceKind === 'arrayBuffer' && sourceBuffer) {
          loadingTask = pdfjs.getDocument({ data: new Uint8Array(sourceBuffer.slice(0)) });
        } else if (sourceKind === 'blob' && sourceBlob) {
          const buffer = await sourceBlob.arrayBuffer();
          if (canceled) return;
          loadingTask = pdfjs.getDocument({ data: new Uint8Array(buffer) });
        } else if (sourceKind === 'file' && sourceFile) {
          const buffer = await sourceFile.arrayBuffer();
          if (canceled) return;
          loadingTask = pdfjs.getDocument({ data: new Uint8Array(buffer) });
        } else {
          setLoading(false);
          reportError(tRef.current('preview.pdfLoadFailed'));
          return;
        }

        const pdfDoc = await loadingTask.promise;
        if (canceled) {
          void pdfDoc.destroy();
          return;
        }
        loadedDoc = pdfDoc;
        setDoc(pdfDoc);
        setTotalPages(pdfDoc.numPages);
        setCurrentPage(1);
        setPageInput('1');
        setLoading(false);

        try {
          const rawOutline = await pdfDoc.getOutline();
          if (!canceled && Array.isArray(rawOutline) && rawOutline.length > 0) {
            const resolvedTree = await resolveOutlineNodes(
              pdfDoc,
              rawOutline as readonly RawOutlineNode[],
            );
            if (!canceled) {
              const flattened = flattenPdfOutline(resolvedTree);
              setOutline(flattened);
              if (flattened.length > 0) {
                setSidebarTab('outline');
              }
            }
          }
        } catch {
          // Outline is optional; ignore malformed bookmark trees.
        }
      } catch (err) {
        if (!canceled) {
          setLoading(false);
          reportError(tRef.current('preview.pdfLoadFailed'), err);
        }
      }
    };

    void loadDocument();
    return () => {
      canceled = true;
      if (loadedDoc) {
        void loadedDoc.destroy();
      } else if (loadingTask) {
        void loadingTask.destroy();
      }
    };
  }, [sourceKind, sourceUrl, sourceBuffer, sourceBlob, sourceFile, reportError]);

  useEffect(() => {
    setPageInput(String(currentPage));
  }, [currentPage]);

  // Render active page to HiDPI canvas with strict cancellation.
  useEffect(() => {
    if (!doc || totalPages <= 0) return;
    let canceled = false;
    let renderTask: PdfRenderTask | null = null;

    const renderPage = async () => {
      try {
        const page = await doc.getPage(currentPage);
        if (canceled) return;
        const canvas = canvasRef.current;
        if (!canvas) return;
        const dpr = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1;
        const viewport = page.getViewport({ scale: zoom });
        canvas.width = Math.max(1, Math.floor(viewport.width * dpr));
        canvas.height = Math.max(1, Math.floor(viewport.height * dpr));
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;

        const context = canvas.getContext('2d');
        if (!context) return;
        context.setTransform(dpr, 0, 0, dpr, 0, 0);
        renderTask = page.render({ canvasContext: context, viewport });
        await renderTask.promise;
      } catch (err) {
        const name = isObjectRecord(err) && typeof err.name === 'string' ? err.name : '';
        if (!canceled && name !== 'RenderingCancelledException') {
          reportError(t('preview.pdfLoadFailed'), err);
        }
      }
    };

    void renderPage();
    return () => {
      canceled = true;
      renderTask?.cancel();
    };
  }, [doc, totalPages, currentPage, zoom, reportError, t]);

  // Extract full-text index lazily when search is opened.
  useEffect(() => {
    if (!searchOpen || !doc || pageTexts !== null) return;
    let canceled = false;
    setSearchIndexing(true);

    const indexPages = async () => {
      try {
        const texts: string[] = [];
        for (let pageNum = 1; pageNum <= doc.numPages; pageNum += 1) {
          if (canceled) return;
          const page = await doc.getPage(pageNum);
          const content = await page.getTextContent();
          texts.push(extractTextFromItems(content.items));
        }
        if (!canceled) {
          setPageTexts(texts);
          setSearchIndexing(false);
        }
      } catch {
        if (!canceled) {
          setPageTexts([]);
          setSearchIndexing(false);
        }
      }
    };

    void indexPages();
    return () => {
      canceled = true;
    };
  }, [searchOpen, doc, pageTexts]);

  const searchMatches = useMemo(() => {
    if (!pageTexts || !searchQuery.trim()) return [];
    return searchPdfPageTexts(pageTexts, searchQuery);
  }, [pageTexts, searchQuery]);

  useEffect(() => {
    setActiveMatchIndex(0);
    const first = searchMatches[0];
    if (first) {
      setCurrentPage(clampPdfPage(first.pageNumber, totalPages));
    }
  }, [searchMatches, totalPages]);

  const goToPage = useCallback(
    (next: number) => {
      if (totalPages <= 0) return;
      setCurrentPage(clampPdfPage(next, totalPages));
    },
    [totalPages],
  );

  const handlePageSubmit = useCallback(
    (event: FormEvent) => {
      event.preventDefault();
      const parsed = Number.parseInt(pageInput, 10);
      if (Number.isFinite(parsed)) {
        goToPage(parsed);
      } else {
        setPageInput(String(currentPage));
      }
    },
    [pageInput, goToPage, currentPage],
  );

  const handleFitWidth = useCallback(async () => {
    if (!doc || !stageRef.current) return;
    try {
      const page = await doc.getPage(currentPage);
      const base = page.getViewport({ scale: 1 });
      const availableWidth = Math.max(240, stageRef.current.clientWidth - 48);
      if (base.width > 0) {
        setZoom(clampPdfZoom(availableWidth / base.width));
      }
    } catch {
      // Ignore transient fit-width measurement errors.
    }
  }, [doc, currentPage]);

  const openSearch = useCallback(() => {
    setSearchOpen(true);
    requestAnimationFrame(() => {
      searchInputRef.current?.focus();
      searchInputRef.current?.select();
    });
  }, []);

  const stepSearchMatch = useCallback(
    (delta: number) => {
      if (searchMatches.length === 0) return;
      const nextIndex = (activeMatchIndex + delta + searchMatches.length) % searchMatches.length;
      setActiveMatchIndex(nextIndex);
      const target = searchMatches[nextIndex];
      if (target) {
        goToPage(target.pageNumber);
      }
    },
    [searchMatches, activeMatchIndex, goToPage],
  );

  const handleRootKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'f') {
        event.preventDefault();
        openSearch();
        return;
      }
      if (event.key === 'Escape' && searchOpen) {
        event.preventDefault();
        setSearchOpen(false);
      }
    },
    [openSearch, searchOpen],
  );

  const thumbnailPages = useMemo(() => {
    if (totalPages <= 0) return [];
    const count = Math.min(totalPages, MAX_THUMBNAIL_PAGES);
    return Array.from({ length: count }, (_, idx) => idx + 1);
  }, [totalPages]);

  const activeMatch = searchMatches[activeMatchIndex] ?? null;

  return (
    <div ref={rootRef} className="atelier-pro-pdf" tabIndex={-1} onKeyDown={handleRootKeyDown}>
      <div className="atelier-pro-pdf__toolbar" role="toolbar" aria-label={file.name}>
        <div className="atelier-pro-pdf__group">
          <button
            type="button"
            className="atelier-pro-btn"
            data-active={sidebarOpen ? 'true' : 'false'}
            onClick={() => setSidebarOpen((prev) => !prev)}
            title={t('preview.pdfSidebar')}
            aria-label={t('preview.pdfSidebar')}
            aria-pressed={sidebarOpen}
          >
            <PanelLeft size={14} />
          </button>
          <span className="atelier-pro-divider" aria-hidden="true" />
          <button
            type="button"
            className="atelier-pro-btn"
            onClick={() => goToPage(currentPage - 1)}
            disabled={currentPage <= 1 || totalPages <= 0}
            title={t('common.previous')}
            aria-label={t('common.previous')}
          >
            <ChevronLeft size={14} />
          </button>
          <form className="atelier-pro-pdf__page-form" onSubmit={handlePageSubmit}>
            <Input
              type="text"
              inputMode="numeric"
              className="atelier-pro-pdf__page-input"
              value={pageInput}
              onChange={(event) => setPageInput(event.target.value)}
              onBlur={handlePageSubmit}
              aria-label={t('preview.pdfPageNumber')}
              disabled={totalPages <= 0}
            />
            <span className="atelier-pro-pdf__page-total">/ {totalPages || 0}</span>
          </form>
          <button
            type="button"
            className="atelier-pro-btn"
            onClick={() => goToPage(currentPage + 1)}
            disabled={currentPage >= totalPages || totalPages <= 0}
            title={t('common.next')}
            aria-label={t('common.next')}
          >
            <ChevronRight size={14} />
          </button>
        </div>

        <div className="atelier-pro-pdf__group">
          <button
            type="button"
            className="atelier-pro-btn"
            onClick={() => setZoom((z) => clampPdfZoom(z - ZOOM_STEP))}
            title={t('preview.zoomOut')}
            aria-label={t('preview.zoomOut')}
          >
            <ZoomOut size={14} />
          </button>
          <span className="atelier-pro-image__zoom-readout">{Math.round(zoom * 100)}%</span>
          <button
            type="button"
            className="atelier-pro-btn"
            onClick={() => setZoom((z) => clampPdfZoom(z + ZOOM_STEP))}
            title={t('preview.zoomIn')}
            aria-label={t('preview.zoomIn')}
          >
            <ZoomIn size={14} />
          </button>
          <button
            type="button"
            className="atelier-pro-btn"
            onClick={() => void handleFitWidth()}
            title={t('preview.pdfFitWidth')}
            aria-label={t('preview.pdfFitWidth')}
          >
            <Maximize2 size={14} />
          </button>
          <span className="atelier-pro-divider" aria-hidden="true" />
          <button
            type="button"
            className="atelier-pro-btn"
            data-active={searchOpen ? 'true' : 'false'}
            onClick={() => (searchOpen ? setSearchOpen(false) : openSearch())}
            title={t('preview.pdfSearch')}
            aria-label={t('preview.pdfSearch')}
            aria-pressed={searchOpen}
          >
            <Search size={14} />
          </button>
        </div>
      </div>

      {searchOpen && (
        <div className="atelier-pro-pdf__searchbar">
          <Search size={13} className="atelier-pro-pdf__search-icon" aria-hidden="true" />
          <Input
            ref={searchInputRef}
            type="search"
            className="atelier-pro-pdf__search-input"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                stepSearchMatch(event.shiftKey ? -1 : 1);
              }
            }}
            placeholder={t('preview.pdfSearchPlaceholder')}
            aria-label={t('preview.pdfSearch')}
          />
          <span className="atelier-pro-pdf__search-status">
            {searchIndexing
              ? t('common.loading')
              : searchQuery.trim()
                ? searchMatches.length > 0
                  ? `${activeMatchIndex + 1} / ${searchMatches.length}`
                  : t('preview.pdfNoMatches')
                : ''}
          </span>
          <button
            type="button"
            className="atelier-pro-btn"
            onClick={() => stepSearchMatch(-1)}
            disabled={searchMatches.length === 0}
            aria-label={t('common.previous')}
          >
            <ChevronLeft size={14} />
          </button>
          <button
            type="button"
            className="atelier-pro-btn"
            onClick={() => stepSearchMatch(1)}
            disabled={searchMatches.length === 0}
            aria-label={t('common.next')}
          >
            <ChevronRight size={14} />
          </button>
          <button
            type="button"
            className="atelier-pro-btn"
            onClick={() => setSearchOpen(false)}
            aria-label={t('artifact.closePreview')}
          >
            <X size={14} />
          </button>
          {activeMatch && (
            <div className="atelier-pro-pdf__search-snippet" title={activeMatch.snippet}>
              {`#${activeMatch.pageNumber}: ${activeMatch.snippet}`}
            </div>
          )}
        </div>
      )}

      <div className="atelier-pro-pdf__body">
        {sidebarOpen && (
          <aside className="atelier-pro-pdf__sidebar" aria-label={t('preview.pdfSidebar')}>
            <div className="atelier-pro-pdf__sidebar-tabs" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={sidebarTab === 'outline'}
                className="atelier-pro-pdf__sidebar-tab"
                data-active={sidebarTab === 'outline' ? 'true' : 'false'}
                onClick={() => setSidebarTab('outline')}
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
                onClick={() => setSidebarTab('thumbnails')}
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
                              goToPage(item.pageNumber);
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
                      onSelect={goToPage}
                      pageLabel={`${t('preview.pdfPageNumber')} ${pageNum}`}
                    />
                  ))}
                </div>
              ) : null}
            </div>
          </aside>
        )}

        <div ref={stageRef} className="atelier-pro-pdf__stage">
          {loadError ? (
            <div className="atelier-pro-error" role="alert">
              {loadError}
            </div>
          ) : loading ? (
            <div className="atelier-pro-loading">{t('common.loading')}</div>
          ) : (
            <div className="atelier-pro-pdf__page-frame">
              <canvas ref={canvasRef} className="atelier-pro-pdf__canvas" />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
