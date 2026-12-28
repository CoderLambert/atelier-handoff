/**
 * @file 专业 PDF 预览适配器，基于 pdfjs-dist 提供目录大纲、页缩略图、全文搜索与高清缩放渲染。
 * @implementation 替代 FileVista 基础 PDF 插件，支持 Cmd/Ctrl+F 跨页检索、可编辑页码跳转、目录与缩略图侧边栏、适宽缩放及严格的渲染任务与文档生命周期清理。
 * @updated 2026-12-28T12:40:00-08:00
 */
import { useUiTranslation } from '@/i18n';
import { PreviewError, type FileInfo } from '@lamberl-lee/file-preview';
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
import { ProPdfSidebar, type PdfDocumentProxy } from './pro-pdf-sidebar';
import { ProPdfSearchBar, ProPdfToolbar } from './pro-pdf-toolbar';

const PDF_WORKER_URL = '/vendor/pdfjs/pdf.worker.min.mjs';
const ZOOM_STEP = 0.25;
const MAX_THUMBNAIL_PAGES = 60;

type PdfJsModule = typeof import('pdfjs-dist');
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
  const [pageInputDraft, setPageInputDraft] = useState<{ page: number; value: string } | null>(
    null,
  );
  const pageInput =
    pageInputDraft?.page === currentPage ? pageInputDraft.value : String(currentPage);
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
    setPageInputDraft(null);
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
        setPageInputDraft(null);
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
        setPageInputDraft(null);
      }
    },
    [pageInput, goToPage],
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
    <div
      ref={rootRef}
      role="group"
      className="atelier-pro-pdf"
      tabIndex={-1}
      onKeyDown={handleRootKeyDown}
    >
      <ProPdfToolbar
        fileName={file.name}
        sidebarOpen={sidebarOpen}
        onToggleSidebar={() => setSidebarOpen((prev) => !prev)}
        currentPage={currentPage}
        totalPages={totalPages}
        pageInput={pageInput}
        onPageInputChange={(value) => setPageInputDraft({ page: currentPage, value })}
        onPageSubmit={handlePageSubmit}
        onGoToPage={goToPage}
        zoom={zoom}
        onZoomOut={() => setZoom((z) => clampPdfZoom(z - ZOOM_STEP))}
        onZoomIn={() => setZoom((z) => clampPdfZoom(z + ZOOM_STEP))}
        onFitWidth={() => void handleFitWidth()}
        searchOpen={searchOpen}
        onToggleSearch={() => (searchOpen ? setSearchOpen(false) : openSearch())}
      />

      {searchOpen && (
        <ProPdfSearchBar
          searchInputRef={searchInputRef}
          searchQuery={searchQuery}
          onSearchQueryChange={setSearchQuery}
          searchIndexing={searchIndexing}
          matchCount={searchMatches.length}
          activeMatchIndex={activeMatchIndex}
          activeMatch={activeMatch}
          onStepMatch={stepSearchMatch}
          onClose={() => setSearchOpen(false)}
        />
      )}

      <div className="atelier-pro-pdf__body">
        {sidebarOpen && (
          <ProPdfSidebar
            doc={doc}
            sidebarTab={sidebarTab}
            onSidebarTabChange={setSidebarTab}
            outline={outline}
            thumbnailPages={thumbnailPages}
            currentPage={currentPage}
            onGoToPage={goToPage}
          />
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
