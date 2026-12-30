/**
 * @file 提供自定义抽屉打开时记录焦点与关闭时还原焦点的纯逻辑工具。
 * @implementation 兼容非浏览器单测环境，聚焦目标容器时使用 preventScroll，关闭时仅在原触发元素仍挂载于文档中才还原焦点。
 * @updated 2026-12-29T22:08:00-08:00
 */

export interface FocusableElement {
  isConnected?: boolean;
  focus: (options?: { preventScroll?: boolean }) => void;
}

export function captureReturnFocus(
  activeElement: unknown = typeof document !== 'undefined' ? document.activeElement : null,
): FocusableElement | null {
  if (
    activeElement &&
    typeof activeElement === 'object' &&
    typeof (activeElement as FocusableElement).focus === 'function'
  ) {
    return activeElement as FocusableElement;
  }
  return null;
}

export function focusDrawerSurface(surface: FocusableElement | null): void {
  surface?.focus({ preventScroll: true });
}

export function restoreReturnFocus(target: FocusableElement | null): boolean {
  if (!target || target.isConnected === false) return false;
  target.focus({ preventScroll: true });
  return true;
}
