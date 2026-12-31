/**
 * @file 高优先级专业图片与 SVG 预览适配器，替代 FileVista 基础图片预览。
 * @implementation 创建并回收图片 URL，支持缩放和平移。紧凑模式在容器尺寸变化时自动适应，手动缩放后保留用户倍率。
 * @updated 2026-12-31T22:35:00+08:00
 */
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent,
  type SyntheticEvent,
} from 'react';
import {
  FlipHorizontal2,
  FlipVertical2,
  Maximize2,
  RotateCcw,
  RotateCw,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { PreviewError, type FileInfo } from '@lamberl-lee/file-preview';
import { useUiTranslation } from '@/i18n';
import {
  clampImageZoom,
  computeCursorAnchoredScroll,
  computeFitZoom,
  normalizeRotation,
  shouldUsePixelatedRendering,
} from './pro-image-math';
import { AppTooltip } from '@components/ui/tooltip';

interface ProImagePreviewProps {
  readonly file: FileInfo;
  readonly compact?: boolean;
  readonly reportError?: (error: PreviewError) => void;
}

type BackdropMode = 'checker' | 'dark' | 'light';

interface PendingAnchor {
  readonly prevZoom: number;
  readonly nextZoom: number;
  readonly pointerOffsetX: number;
  readonly pointerOffsetY: number;
  readonly scrollLeft: number;
  readonly scrollTop: number;
}

export default function ProImagePreview({ file, reportError, compact }: ProImagePreviewProps) {
  const { t } = useUiTranslation('inspector');
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const pendingAnchorRef = useRef<PendingAnchor | null>(null);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    scrollLeft: number;
    scrollTop: number;
  } | null>(null);

  const [src, setSrc] = useState<string>('');
  const [failed, setFailed] = useState(false);
  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number } | null>(null);
  const [zoom, setZoom] = useState(1);
  const minimumZoom = compact ? 0.001 : undefined;
  const [fitting, setFitting] = useState(Boolean(compact));
  const [rotation, setRotation] = useState<0 | 90 | 180 | 270>(0);
  const [flipH, setFlipH] = useState(false);
  const [flipV, setFlipV] = useState(false);
  const [backdrop, setBackdrop] = useState<BackdropMode>('checker');
  const [dragging, setDragging] = useState(false);

  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;

  const sourceKind = file.source.kind;
  const sourceUrl = file.source.kind === 'url' ? file.source.url : '';
  const sourceBuffer = file.source.kind === 'arrayBuffer' ? file.source.buffer : null;
  const sourceBufferMime =
    file.source.kind === 'arrayBuffer'
      ? file.source.mimeType || file.type || 'application/octet-stream'
      : '';
  const sourceBlob = file.source.kind === 'blob' ? file.source.blob : null;
  const sourceFile = file.source.kind === 'file' ? file.source.file : null;

  useEffect(() => {
    setFailed(false);
    setNaturalSize(null);
    setZoom(1);
    setFitting(Boolean(compact));
    setRotation(0);
    setFlipH(false);
    setFlipV(false);

    if (sourceKind === 'url') {
      setSrc(sourceUrl);
      return;
    }
    if (sourceKind === 'arrayBuffer' && sourceBuffer) {
      const blob = new Blob([sourceBuffer], { type: sourceBufferMime });
      const objectUrl = URL.createObjectURL(blob);
      setSrc(objectUrl);
      return () => URL.revokeObjectURL(objectUrl);
    }
    if (sourceKind === 'blob' && sourceBlob) {
      const objectUrl = URL.createObjectURL(sourceBlob);
      setSrc(objectUrl);
      return () => URL.revokeObjectURL(objectUrl);
    }
    if (sourceKind === 'file' && sourceFile) {
      const objectUrl = URL.createObjectURL(sourceFile);
      setSrc(objectUrl);
      return () => URL.revokeObjectURL(objectUrl);
    }
    setSrc('');
  }, [
    file.id,
    sourceKind,
    sourceUrl,
    sourceBuffer,
    sourceBufferMime,
    sourceBlob,
    sourceFile,
    compact,
  ]);

  useLayoutEffect(() => {
    const anchor = pendingAnchorRef.current;
    const canvas = canvasRef.current;
    if (!anchor || !canvas) return;
    pendingAnchorRef.current = null;
    const next = computeCursorAnchoredScroll(anchor);
    canvas.scrollLeft = next.scrollLeft;
    canvas.scrollTop = next.scrollTop;
  }, [zoom]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const handleNativeWheel = (event: globalThis.WheelEvent) => {
      event.preventDefault();
      const currentZoom = zoomRef.current;
      const factor = event.deltaY < 0 ? 1.15 : 1 / 1.15;
      const nextZoom = clampImageZoom(currentZoom * factor, minimumZoom);
      if (Math.abs(nextZoom - currentZoom) < 0.001) return;
      const rect = canvas.getBoundingClientRect();
      pendingAnchorRef.current = {
        prevZoom: currentZoom,
        nextZoom,
        pointerOffsetX: event.clientX - rect.left,
        pointerOffsetY: event.clientY - rect.top,
        scrollLeft: canvas.scrollLeft,
        scrollTop: canvas.scrollTop,
      };
      setFitting(false);
      setZoom(nextZoom);
    };
    canvas.addEventListener('wheel', handleNativeWheel, { passive: false });
    return () => {
      canvas.removeEventListener('wheel', handleNativeWheel);
    };
  }, [failed, minimumZoom]);

  const handleImageLoad = useCallback(
    (event: SyntheticEvent<HTMLImageElement>) => {
      const img = event.currentTarget;
      const w = img.naturalWidth || img.width;
      const h = img.naturalHeight || img.height;
      setNaturalSize(w > 0 && h > 0 ? { w, h } : null);
      const canvas = canvasRef.current;
      if (!compact && canvas && w > 0 && h > 0) {
        const fit = computeFitZoom({
          naturalWidth: w,
          naturalHeight: h,
          viewportWidth: canvas.clientWidth,
          viewportHeight: canvas.clientHeight,
          rotation: 0,
        });
        setZoom(fit);
      }
    },
    [compact],
  );

  const handleImageError = useCallback(() => {
    setFailed(true);
    reportError?.(
      new PreviewError('RENDER_FAILED', `Failed to load image: ${file.name}`, {
        fileName: file.name,
        details: { fileType: file.fileType },
      }),
    );
  }, [file.fileType, file.name, reportError]);

  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    if (!compact || !fitting || !naturalSize || !canvas || failed) return;
    const fit = () =>
      setZoom(
        computeFitZoom({
          naturalWidth: naturalSize.w,
          naturalHeight: naturalSize.h,
          viewportWidth: canvas.clientWidth,
          viewportHeight: canvas.clientHeight,
          rotation: 0,
          padding: 48,
          minimumZoom: 0,
        }),
      );
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [compact, fitting, naturalSize, failed]);

  const applyFit = useCallback(() => {
    if (compact) {
      setFitting(true);
      return;
    }
    const canvas = canvasRef.current;
    if (!canvas || !naturalSize) {
      setZoom(1);
      return;
    }
    setZoom(
      computeFitZoom({
        naturalWidth: naturalSize.w,
        naturalHeight: naturalSize.h,
        viewportWidth: canvas.clientWidth,
        viewportHeight: canvas.clientHeight,
        rotation,
      }),
    );
  }, [compact, naturalSize, rotation]);

  const handleReset = useCallback(() => {
    setRotation(0);
    setFlipH(false);
    setFlipV(false);
    const canvas = canvasRef.current;
    if (canvas && naturalSize) {
      setZoom(
        computeFitZoom({
          naturalWidth: naturalSize.w,
          naturalHeight: naturalSize.h,
          viewportWidth: canvas.clientWidth,
          viewportHeight: canvas.clientHeight,
          rotation: 0,
        }),
      );
    } else {
      setZoom(1);
    }
  }, [naturalSize]);

  const handlePointerDown = useCallback((event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (canvas.scrollWidth <= canvas.clientWidth && canvas.scrollHeight <= canvas.clientHeight) {
      return;
    }
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      scrollLeft: canvas.scrollLeft,
      scrollTop: canvas.scrollTop,
    };
    setDragging(true);
    canvas.setPointerCapture?.(event.pointerId);
    event.preventDefault();
  }, []);

  const handlePointerMove = useCallback((event: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    const canvas = canvasRef.current;
    if (!drag || !canvas || drag.pointerId !== event.pointerId) return;
    canvas.scrollLeft = drag.scrollLeft - (event.clientX - drag.startX);
    canvas.scrollTop = drag.scrollTop - (event.clientY - drag.startY);
  }, []);

  const handlePointerEnd = useCallback((event: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    const canvas = canvasRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (canvas?.hasPointerCapture?.(event.pointerId)) {
      canvas.releasePointerCapture(event.pointerId);
    }
    dragRef.current = null;
    setDragging(false);
  }, []);

  const cycleBackdrop = useCallback(() => {
    setBackdrop((prev) => (prev === 'checker' ? 'dark' : prev === 'dark' ? 'light' : 'checker'));
  }, []);

  if (failed) {
    return (
      <div className="atelier-pro-image">
        <div className="atelier-pro-error" role="alert">
          <p>{t('preview.mediaLoadFailed')}</p>
          <p>{file.name}</p>
        </div>
      </div>
    );
  }

  const isRotatedOdd = rotation === 90 || rotation === 270;
  const scaledW = naturalSize ? Math.round(naturalSize.w * zoom) : undefined;
  const scaledH = naturalSize ? Math.round(naturalSize.h * zoom) : undefined;
  const boxW = isRotatedOdd ? scaledH : scaledW;
  const boxH = isRotatedOdd ? scaledW : scaledH;
  const transform = `rotate(${rotation}deg) scaleX(${flipH ? -1 : 1}) scaleY(${flipV ? -1 : 1})`;
  const pixelated = shouldUsePixelatedRendering(zoom);

  return (
    <div className="atelier-pro-image fv-image">
      <div className="atelier-pro-image__toolbar">
        <div className="atelier-pro-image__group">
          <AppTooltip content={t('preview.zoomOut')}>
            <button
              type="button"
              className="atelier-pro-btn"
              aria-label={t('preview.zoomOut')}
              onClick={() => {
                setFitting(false);
                setZoom((z) => clampImageZoom(z / 1.25, minimumZoom));
              }}
            >
              <ZoomOut size={14} aria-hidden="true" />
            </button>
          </AppTooltip>
          <span className="atelier-pro-image__zoom-readout">{Math.round(zoom * 100)}%</span>
          <AppTooltip content={t('preview.zoomIn')}>
            <button
              type="button"
              className="atelier-pro-btn"
              aria-label={t('preview.zoomIn')}
              onClick={() => {
                setFitting(false);
                setZoom((z) => clampImageZoom(z * 1.25, minimumZoom));
              }}
            >
              <ZoomIn size={14} aria-hidden="true" />
            </button>
          </AppTooltip>
          <AppTooltip content={t('preview.actualSize')}>
            <button
              type="button"
              className="atelier-pro-btn atelier-pro-btn--text"
              onClick={() => {
                setFitting(false);
                setZoom(1);
              }}
            >
              1:1
            </button>
          </AppTooltip>
          <AppTooltip content={t('preview.fitViewport')}>
            <button
              type="button"
              className="atelier-pro-btn"
              aria-label={t('preview.fitViewport')}
              onClick={applyFit}
            >
              <Maximize2 size={13} aria-hidden="true" />
            </button>
          </AppTooltip>

          {!compact && (
            <>
              <span className="atelier-pro-divider" aria-hidden="true" />

              <AppTooltip content={t('preview.rotateLeft')}>
                <button
                  type="button"
                  className="atelier-pro-btn"
                  aria-label={t('preview.rotateLeft')}
                  onClick={() => setRotation((r) => normalizeRotation(r - 90))}
                >
                  <RotateCcw size={14} aria-hidden="true" />
                </button>
              </AppTooltip>
              <AppTooltip content={t('preview.rotateRight')}>
                <button
                  type="button"
                  className="atelier-pro-btn"
                  aria-label={t('preview.rotateRight')}
                  onClick={() => setRotation((r) => normalizeRotation(r + 90))}
                >
                  <RotateCw size={14} aria-hidden="true" />
                </button>
              </AppTooltip>
              <AppTooltip content={t('preview.flipHorizontal')}>
                <button
                  type="button"
                  className="atelier-pro-btn"
                  data-active={flipH ? 'true' : undefined}
                  aria-pressed={flipH}
                  aria-label={t('preview.flipHorizontal')}
                  onClick={() => setFlipH((v) => !v)}
                >
                  <FlipHorizontal2 size={14} aria-hidden="true" />
                </button>
              </AppTooltip>
              <AppTooltip content={t('preview.flipVertical')}>
                <button
                  type="button"
                  className="atelier-pro-btn"
                  data-active={flipV ? 'true' : undefined}
                  aria-pressed={flipV}
                  aria-label={t('preview.flipVertical')}
                  onClick={() => setFlipV((v) => !v)}
                >
                  <FlipVertical2 size={14} aria-hidden="true" />
                </button>
              </AppTooltip>

              <span className="atelier-pro-divider" aria-hidden="true" />

              <AppTooltip content={t('preview.cycleBackdrop')}>
                <button
                  type="button"
                  className="atelier-pro-btn atelier-pro-btn--text"
                  onClick={cycleBackdrop}
                >
                  {backdrop === 'checker'
                    ? t('preview.backdropChecker')
                    : backdrop === 'dark'
                      ? t('preview.backdropDark')
                      : t('preview.backdropLight')}
                </button>
              </AppTooltip>
              <button
                type="button"
                className="atelier-pro-btn atelier-pro-btn--text"
                onClick={handleReset}
              >
                {t('preview.resetView')}
              </button>
            </>
          )}
        </div>

        {naturalSize ? (
          <span className="atelier-pro-image__dims">
            {t('preview.dimensions', { w: naturalSize.w, h: naturalSize.h })}
          </span>
        ) : null}
      </div>

      <div
        ref={canvasRef}
        className="fv-image__canvas atelier-pro-image__stage"
        data-backdrop={backdrop}
        data-dragging={dragging ? 'true' : undefined}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
      >
        <div
          className="atelier-pro-image__canvas-box"
          style={boxW && boxH ? { width: `${boxW}px`, height: `${boxH}px` } : undefined}
        >
          {src ? (
            <img
              src={src}
              alt={file.name}
              draggable={false}
              className="fv-image__img atelier-pro-image__img"
              style={{
                width: scaledW ? `${scaledW}px` : undefined,
                height: scaledH ? `${scaledH}px` : undefined,
                transform,
                imageRendering: pixelated ? 'pixelated' : 'auto',
              }}
              onLoad={handleImageLoad}
              onError={handleImageError}
            />
          ) : null}
        </div>
      </div>
    </div>
  );
}
