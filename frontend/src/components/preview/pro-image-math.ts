/**
 * @file 专业图片查看器的缩放、旋转、光标锚点定位与视口自适应计算。
 * @implementation 提供纯函数几何计算，供 ProImagePreview 在滚轮缩放、拖拽平移和适应窗口时复用。
 * @updated 2026-12-22T18:45:00-08:00
 */

export const MIN_IMAGE_ZOOM = 0.1;
export const MAX_IMAGE_ZOOM = 16;
export const PIXELATED_ZOOM_THRESHOLD = 3;

export function clampImageZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return 1;
  return Math.min(MAX_IMAGE_ZOOM, Math.max(MIN_IMAGE_ZOOM, zoom));
}

export function normalizeRotation(degrees: number): 0 | 90 | 180 | 270 {
  if (!Number.isFinite(degrees)) return 0;
  const snapped = Math.round(degrees / 90) * 90;
  const wrapped = ((snapped % 360) + 360) % 360;
  if (wrapped === 90 || wrapped === 180 || wrapped === 270) return wrapped;
  return 0;
}

export function computeFitZoom(params: {
  readonly naturalWidth: number;
  readonly naturalHeight: number;
  readonly viewportWidth: number;
  readonly viewportHeight: number;
  readonly rotation: number;
  readonly padding?: number;
}): number {
  const { naturalWidth, naturalHeight, viewportWidth, viewportHeight } = params;
  const padding = params.padding ?? 32;
  if (
    naturalWidth <= 0 ||
    naturalHeight <= 0 ||
    viewportWidth <= padding ||
    viewportHeight <= padding
  ) {
    return 1;
  }
  const rot = normalizeRotation(params.rotation);
  const rotated = rot === 90 || rot === 270;
  const contentW = rotated ? naturalHeight : naturalWidth;
  const contentH = rotated ? naturalWidth : naturalHeight;
  const availW = Math.max(1, viewportWidth - padding);
  const availH = Math.max(1, viewportHeight - padding);
  const fit = Math.min(availW / contentW, availH / contentH, 1);
  return clampImageZoom(fit);
}

export function computeCursorAnchoredScroll(params: {
  readonly scrollLeft: number;
  readonly scrollTop: number;
  readonly pointerOffsetX: number;
  readonly pointerOffsetY: number;
  readonly prevZoom: number;
  readonly nextZoom: number;
}): { readonly scrollLeft: number; readonly scrollTop: number } {
  const { scrollLeft, scrollTop, pointerOffsetX, pointerOffsetY, prevZoom, nextZoom } = params;
  if (prevZoom <= 0 || nextZoom <= 0) {
    return { scrollLeft, scrollTop };
  }
  const ratio = nextZoom / prevZoom;
  const contentX = scrollLeft + pointerOffsetX;
  const contentY = scrollTop + pointerOffsetY;
  return {
    scrollLeft: Math.max(0, contentX * ratio - pointerOffsetX),
    scrollTop: Math.max(0, contentY * ratio - pointerOffsetY),
  };
}

export function shouldUsePixelatedRendering(zoom: number): boolean {
  return Number.isFinite(zoom) && zoom >= PIXELATED_ZOOM_THRESHOLD;
}
