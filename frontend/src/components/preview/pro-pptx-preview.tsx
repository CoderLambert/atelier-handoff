/**
 * @file 高优先级专业 PPTX 演示文稿预览适配器。
 * @implementation 通过服务端 `/api/projects/:projectId/files/pptx` 按需解析幻灯片结构（标题、正文、表格、演讲者备注与内嵌图片索引），并在右侧按 16:9 幻灯片卡片与左侧大纲缩略栏渲染，支持键盘翻页、缩放与延迟加载内嵌图片，兼容 100+ MiB 大型演示文稿。
 * @updated 2026-12-22T23:42:00-08:00
 */
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Image as ImageIcon,
  Presentation,
  RotateCcw,
  StickyNote,
  Table2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { PreviewError, type FileInfo } from '@lamberl-lee/file-preview';
import { useUiTranslation } from '@/i18n';
import { Button } from '../ui/button';
import './pro-archive-pptx.css';
import {
  clampPptxZoom,
  deriveProjectArchiveEntryUrl,
  deriveProjectPptxPdfUrl,
  deriveProjectPptxUrl,
  extractHttpErrorMessage,
  formatArchiveSize,
  PPTX_MAX_ZOOM,
  PPTX_MIN_ZOOM,
  type PptxDeckResponse,
} from './pro-archive-utils';

const LazyProPdfPreview = lazy(() => import('./pro-pdf-preview'));

interface ProPptxPreviewProps {
  readonly file: FileInfo;
  readonly reportError?: (error: PreviewError) => void;
}

type PptxLoadState =
  | { readonly status: 'loading' }
  | { readonly status: 'unsupported' }
  | { readonly status: 'error'; readonly detail?: string }
  | { readonly status: 'ready'; readonly deck: PptxDeckResponse };

export default function ProPptxPreview({
  file,
  reportError: reportPreviewError,
}: ProPptxPreviewProps) {
  const { t } = useUiTranslation('inspector');
  const reportErrorRef = useRef(reportPreviewError);
  reportErrorRef.current = reportPreviewError;
  const tRef = useRef(t);
  tRef.current = t;

  const rawUrl = file.source.kind === 'url' ? file.source.url : '';
  const pptxUrl = useMemo(() => deriveProjectPptxUrl(rawUrl), [rawUrl]);
  const pptxPdfUrl = useMemo(() => deriveProjectPptxPdfUrl(rawUrl), [rawUrl]);

  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<PptxLoadState>({ status: 'loading' });
  const [activeIndex, setActiveIndex] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [showNotes, setShowNotes] = useState(true);
  const [viewMode, setViewMode] = useState<'pdf' | 'canvas' | 'outline'>('canvas');

  useEffect(() => {
    if (!pptxUrl) {
      setState({ status: 'unsupported' });
      return;
    }
    const controller = new AbortController();
    let canceled = false;
    setState({ status: 'loading' });
    setActiveIndex(0);

    const loadDeck = async () => {
      try {
        const response = await fetch(pptxUrl, { signal: controller.signal });
        if (!response.ok) {
          throw new Error(await extractHttpErrorMessage(response));
        }
        const deck = (await response.json()) as PptxDeckResponse;
        if (canceled || controller.signal.aborted) return;
        setViewMode(deck.pdfAvailable && pptxPdfUrl ? 'pdf' : 'canvas');
        setState({ status: 'ready', deck });
      } catch (err) {
        if (canceled || controller.signal.aborted) return;
        const detail = err instanceof Error ? err.message : undefined;
        setState({ status: 'error', ...(detail ? { detail } : {}) });
        reportErrorRef.current?.(
          new PreviewError('PARSE_FAILED', tRef.current('preview.pptxLoadFailed'), {
            fileName: file.name,
            cause: err,
          }),
        );
      }
    };

    void loadDeck();
    return () => {
      canceled = true;
      controller.abort();
    };
  }, [pptxUrl, file.name, attempt]);

  const slides = state.status === 'ready' ? state.deck.slides : [];
  const totalSlides = slides.length;
  const currentSlide = slides[activeIndex] ?? null;

  const goPrev = useCallback(() => {
    setActiveIndex((idx) => Math.max(0, idx - 1));
  }, []);

  const goNext = useCallback(() => {
    setActiveIndex((idx) => Math.min(Math.max(0, totalSlides - 1), idx + 1));
  }, [totalSlides]);

  const handleKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
        event.preventDefault();
        goPrev();
      } else if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
        event.preventDefault();
        goNext();
      }
    },
    [goPrev, goNext],
  );

  if (state.status === 'loading') {
    return (
      <div className="atelier-pro-pptx">
        <div className="atelier-pro-pptx__empty">{t('preview.pptxLoading')}</div>
      </div>
    );
  }

  if (state.status === 'unsupported') {
    return (
      <div className="atelier-pro-pptx">
        <div className="atelier-pro-pptx__empty">
          <Presentation className="size-8 opacity-60" />
          <p>{t('preview.pptxUnsupportedSource')}</p>
          {rawUrl ? (
            <a href={rawUrl} download={file.name} className="atelier-pro-archive__download-link">
              <Download className="size-3.5" />
              <span>{t('preview.pptxDownload')}</span>
            </a>
          ) : null}
        </div>
      </div>
    );
  }

  if (state.status === 'error') {
    return (
      <div className="atelier-pro-pptx">
        <div className="atelier-pro-pptx__empty">
          <p>{t('preview.pptxLoadFailed')}</p>
          {state.detail ? <p className="text-xs opacity-70">{state.detail}</p> : null}
          <Button type="button" variant="outline" size="sm" onClick={() => setAttempt((n) => n + 1)}>
            <RotateCcw className="size-3.5" />
            <span>{t('common.retry')}</span>
          </Button>
        </div>
      </div>
    );
  }

  if (totalSlides === 0 || !currentSlide) {
    return (
      <div className="atelier-pro-pptx">
        <div className="atelier-pro-pptx__empty">{t('preview.pptxEmpty')}</div>
      </div>
    );
  }

  const { deck } = state;

  return (
    <div
      className="atelier-pro-pptx"
      tabIndex={0}
      onKeyDown={handleKeyDown}
      aria-label={t('preview.pptxViewerLabel')}
    >
      <div className="atelier-pro-pptx__toolbar">
        <div className="atelier-pro-pptx__toolbar-group">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={activeIndex <= 0}
            onClick={goPrev}
            aria-label={t('preview.pptxPrevSlide')}
          >
            <ChevronLeft className="size-4" />
          </Button>
          <span className="atelier-pro-pptx__counter">
            {t('preview.pptxSlideCounter', { current: activeIndex + 1, total: totalSlides })}
          </span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={activeIndex >= totalSlides - 1}
            onClick={goNext}
            aria-label={t('preview.pptxNextSlide')}
          >
            <ChevronRight className="size-4" />
          </Button>
          <span className="text-xs opacity-70">{formatArchiveSize(deck.totalSize)}</span>
          {deck.truncated ? (
            <span className="atelier-pro-archive__badge">{t('preview.pptxTruncated')}</span>
          ) : null}
        </div>

        <div className="atelier-pro-pptx__toolbar-group">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={zoom <= PPTX_MIN_ZOOM}
            onClick={() => setZoom((z) => clampPptxZoom(z - 0.15))}
            aria-label={t('preview.zoomOut')}
          >
            <ZoomOut className="size-3.5" />
          </Button>
          <span className="atelier-pro-pptx__zoom-label">{Math.round(zoom * 100)}%</span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={zoom >= PPTX_MAX_ZOOM}
            onClick={() => setZoom((z) => clampPptxZoom(z + 0.15))}
            aria-label={t('preview.zoomIn')}
          >
            <ZoomIn className="size-3.5" />
          </Button>
          {state.deck.pdfAvailable || (currentSlide.elements && currentSlide.elements.length > 0) ? (
            <div className="atelier-pro-pptx__view-toggle">
              {state.deck.pdfAvailable && pptxPdfUrl ? (
                <Button
                  type="button"
                  variant={viewMode === 'pdf' ? 'secondary' : 'ghost'}
                  size="sm"
                  onClick={() => setViewMode('pdf')}
                >
                  <span>{t('preview.pptxPdfView')}</span>
                </Button>
              ) : null}
              <Button
                type="button"
                variant={viewMode === 'canvas' ? 'secondary' : 'ghost'}
                size="sm"
                onClick={() => setViewMode('canvas')}
              >
                <span>{t('preview.pptxSlideView')}</span>
              </Button>
              <Button
                type="button"
                variant={viewMode === 'outline' ? 'secondary' : 'ghost'}
                size="sm"
                onClick={() => setViewMode('outline')}
              >
                <span>{t('preview.pptxOutlineView')}</span>
              </Button>
            </div>
          ) : null}
          <Button
            type="button"
            variant={showNotes ? 'secondary' : 'ghost'}
            size="sm"
            onClick={() => setShowNotes((v) => !v)}
          >
            <StickyNote className="size-3.5" />
            <span>{t('preview.pptxNotesToggle')}</span>
          </Button>
          {rawUrl ? (
            <a href={rawUrl} download={file.name} className="atelier-pro-archive__download-link">
              <Download className="size-3.5" />
              <span>{t('preview.pptxDownload')}</span>
            </a>
          ) : null}
        </div>
      </div>

      {viewMode === 'pdf' && state.deck.pdfAvailable && pptxPdfUrl ? (
        <div className="atelier-pro-pptx__pdf-stage">
          <Suspense
            fallback={<div className="atelier-pro-archive__empty">{t('preview.pptxLoading')}</div>}
          >
            <LazyProPdfPreview
              file={{
                id: pptxPdfUrl,
                name: file.name.replace(/\.pptx$/iu, '.pdf'),
                size: 0,
                type: 'application/pdf',
                fileType: 'pdf',
                source: { kind: 'url', url: pptxPdfUrl, name: file.name.replace(/\.pptx$/iu, '.pdf') },
              }}
            />
          </Suspense>
        </div>
      ) : (
      <div className="atelier-pro-pptx__body">
        <aside className="atelier-pro-pptx__rail" aria-label={t('preview.pptxOutlineLabel')}>
          {slides.map((slide, idx) => {
            const isActive = idx === activeIndex;
            return (
              <button
                key={slide.index}
                type="button"
                className={
                  isActive
                    ? 'atelier-pro-pptx__thumb atelier-pro-pptx__thumb--active'
                    : 'atelier-pro-pptx__thumb'
                }
                onClick={() => setActiveIndex(idx)}
              >
                <div className="atelier-pro-pptx__thumb-num">{slide.index}</div>
                <div className="atelier-pro-pptx__thumb-body">
                  <div className="atelier-pro-pptx__thumb-title">
                    {slide.title || t('preview.pptxUntitledSlide', { index: slide.index })}
                  </div>
                  <div className="atelier-pro-pptx__thumb-badges">
                    {slide.images.length > 0 ? (
                      <span className="atelier-pro-pptx__thumb-pill">
                        <ImageIcon className="size-3" />
                        {slide.images.length}
                      </span>
                    ) : null}
                    {slide.tables.length > 0 ? (
                      <span className="atelier-pro-pptx__thumb-pill">
                        <Table2 className="size-3" />
                        {slide.tables.length}
                      </span>
                    ) : null}
                    {slide.notes ? (
                      <span className="atelier-pro-pptx__thumb-pill">
                        <StickyNote className="size-3" />
                      </span>
                    ) : null}
                  </div>
                </div>
              </button>
            );
          })}
        </aside>

        <section className="atelier-pro-pptx__stage">
          {viewMode === 'canvas' && currentSlide.elements && currentSlide.elements.length > 0 ? (() => {
            const canvasWidth = Math.round(920 * zoom);
            const aspectRatio =
              state.deck.slideWidth && state.deck.slideHeight
                ? state.deck.slideWidth / state.deck.slideHeight
                : 16 / 9;
            const fontScale = canvasWidth / 960;
              const placedPaths = new Set<string>();
              if (currentSlide.bgImage) placedPaths.add(currentSlide.bgImage.entryPath);
              for (const el of currentSlide.elements) {
                if (el.kind === 'image') placedPaths.add(el.entryPath);
                if (el.kind === 'shape' && el.imageEntryPath) placedPaths.add(el.imageEntryPath);
              }
              const unplacedImages = currentSlide.images.filter((img) => !placedPaths.has(img.entryPath));
              const bgImgUrl =
                currentSlide.bgImage && rawUrl
                  ? deriveProjectArchiveEntryUrl(rawUrl, currentSlide.bgImage.entryPath)
                  : null;
              return (
              <>
              <div
                className="atelier-pro-pptx__canvas"
                style={{
                  width: `${canvasWidth}px`,
                  aspectRatio: String(aspectRatio),
                  ...(currentSlide.bgColor ? { backgroundColor: currentSlide.bgColor } : {}),
                }}
              >
                {bgImgUrl ? (
                  <img
                    src={bgImgUrl}
                    alt={currentSlide.bgImage?.name ?? ''}
                    loading="lazy"
                    className="atelier-pro-pptx__canvas-bg"
                  />
                ) : null}
                {currentSlide.elements.map((el, elIdx) => {
                  const posStyle = {
                    left: `${el.x}%`,
                    top: `${el.y}%`,
                    width: `${el.w}%`,
                    height: `${el.h}%`,
                  };
                  if (el.kind === 'image') {
                    const imgUrl = rawUrl ? deriveProjectArchiveEntryUrl(rawUrl, el.entryPath) : null;
                    if (!imgUrl) return null;
                    return (
                      <img
                        key={`${currentSlide.index}-el-${elIdx}`}
                        src={imgUrl}
                        alt={el.name}
                        loading="lazy"
                        className="atelier-pro-pptx__canvas-img"
                        style={posStyle}
                      />
                    );
                  }
                  if (el.kind === 'table') {
                    return (
                      <div
                        key={`${currentSlide.index}-el-${elIdx}`}
                        className="atelier-pro-pptx__canvas-table-wrap"
                        style={posStyle}
                      >
                        <table className="atelier-pro-pptx__canvas-table">
                          <tbody>
                            {el.rows.map((row, rIdx) => (
                              <tr key={`${elIdx}-r-${rIdx}`}>
                                {row.map((cell, cIdx) =>
                                  rIdx === 0 ? (
                                    <th key={`${elIdx}-r-${rIdx}-c-${cIdx}`}>{cell}</th>
                                  ) : (
                                    <td key={`${elIdx}-r-${rIdx}-c-${cIdx}`}>{cell}</td>
                                  ),
                                )}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    );
                  }
                  return (
                    <div
                      key={`${currentSlide.index}-el-${elIdx}`}
                      className="atelier-pro-pptx__canvas-shape"
                      style={{
                        ...posStyle,
                        ...(el.fillColor ? { backgroundColor: el.fillColor } : {}),
                        ...(el.borderColor ? { border: `1px solid ${el.borderColor}` } : {}),
                      }}
                    >
                      {el.imageEntryPath && rawUrl ? (
                        <img
                          src={deriveProjectArchiveEntryUrl(rawUrl, el.imageEntryPath) ?? undefined}
                          alt=""
                          loading="lazy"
                          className="atelier-pro-pptx__canvas-shape-img"
                        />
                      ) : null}
                      {el.paragraphs.map((para, pIdx) => (
                        <p
                          key={`${elIdx}-p-${pIdx}`}
                          className="atelier-pro-pptx__canvas-para atelier-pro-pptx__canvas-para-layer"
                          style={{
                            textAlign: para.align,
                            fontSize: `${Math.max(10, Math.round((para.fontSizePt ?? 15) * fontScale))}px`,
                            ...(para.bold ? { fontWeight: 600 } : {}),
                            ...(para.color ? { color: para.color } : {}),
                          }}
                        >
                          {para.text}
                        </p>
                      ))}
                    </div>
                  );
                })}
              </div>
              {unplacedImages.length > 0 ? (
                <div className="atelier-pro-pptx__media-grid" style={{ width: `${canvasWidth}px` }}>
                  {unplacedImages.map((img) => {
                    const imgUrl = rawUrl ? deriveProjectArchiveEntryUrl(rawUrl, img.entryPath) : null;
                    if (!imgUrl) return null;
                    return (
                      <figure key={img.entryPath} className="atelier-pro-pptx__media-card">
                        <img
                          src={imgUrl}
                          alt={img.name}
                          loading="lazy"
                          className="atelier-pro-pptx__media-img"
                        />
                        <figcaption className="atelier-pro-pptx__media-caption">{img.name}</figcaption>
                      </figure>
                    );
                  })}
                </div>
              ) : null}
              </>
            );
          })() : (
          <article
            className="atelier-pro-pptx__slide-card"
            style={{ width: `${Math.round(780 * zoom)}px` }}
          >
            <header className="atelier-pro-pptx__slide-header">
              <span className="atelier-pro-pptx__slide-index">
                {t('preview.pptxSlideLabel', { index: currentSlide.index })}
              </span>
              <h2 className="atelier-pro-pptx__slide-title">
                {currentSlide.title || t('preview.pptxUntitledSlide', { index: currentSlide.index })}
              </h2>
            </header>

            {currentSlide.paragraphs.length > 0 ? (
              <ul className="atelier-pro-pptx__bullets">
                {currentSlide.paragraphs.map((paragraph, pIdx) => (
                  <li key={`${currentSlide.index}-p-${pIdx}`}>{paragraph}</li>
                ))}
              </ul>
            ) : null}

            {currentSlide.tables.map((table, tIdx) => (
              <div key={`${currentSlide.index}-t-${tIdx}`} className="atelier-pro-pptx__table-wrap">
                <table className="atelier-pro-pptx__table">
                  <tbody>
                    {table.map((row, rIdx) => (
                      <tr key={`${currentSlide.index}-t-${tIdx}-r-${rIdx}`}>
                        {row.map((cell, cIdx) =>
                          rIdx === 0 ? (
                            <th key={`${currentSlide.index}-t-${tIdx}-r-${rIdx}-c-${cIdx}`}>
                              {cell}
                            </th>
                          ) : (
                            <td key={`${currentSlide.index}-t-${tIdx}-r-${rIdx}-c-${cIdx}`}>
                              {cell}
                            </td>
                          ),
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}

            {currentSlide.images.length > 0 ? (
              <div className="atelier-pro-pptx__images">
                {currentSlide.images.map((img) => {
                  const imgUrl = deriveProjectArchiveEntryUrl(rawUrl, img.entryPath);
                  if (!imgUrl) return null;
                  return (
                    <figure key={img.entryPath} className="atelier-pro-pptx__figure">
                      <img src={imgUrl} alt={img.name} loading="lazy" />
                      <figcaption>{img.name}</figcaption>
                    </figure>
                  );
                })}
              </div>
            ) : null}

            {currentSlide.paragraphs.length === 0 &&
            currentSlide.tables.length === 0 &&
            currentSlide.images.length === 0 ? (
              <div className="atelier-pro-pptx__slide-empty">{t('preview.pptxNoSlideText')}</div>
            ) : null}
          </article>
          )}

          {showNotes && currentSlide.notes ? (
            <div
              className="atelier-pro-pptx__notes"
              style={{ width: `${Math.round(780 * zoom)}px` }}
            >
              <div className="atelier-pro-pptx__notes-title">
                <StickyNote className="size-3.5" />
                <span>{t('preview.pptxSpeakerNotes')}</span>
              </div>
              <p className="atelier-pro-pptx__notes-body">{currentSlide.notes}</p>
            </div>
          ) : null}
        </section>
      </div>
      )}
    </div>
  );
}
