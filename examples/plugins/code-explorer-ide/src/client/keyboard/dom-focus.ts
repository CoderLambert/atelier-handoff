/**
 * @file 提供 Code Explorer IDE 工作台可见性、可编辑目标检测、模态弹窗判断、编辑器焦点恢复与标签栏显示条件辅助函数。
 * @implementation 隔离浏览器 DOM 与平台检测逻辑，在无 DOM 测试环境中安全返回默认值。
 * @updated 2026-12-29T23:25:00-08:00
 */

export function isWorkbenchVisibleInDom(): boolean {
  if (typeof document === 'undefined') return false;
  return Boolean(
    document.querySelector('[data-workbench-shell="true"][data-workbench-visible="true"]'),
  );
}

interface EditableElementLike {
  readonly tagName?: string;
  readonly isContentEditable?: boolean;
  readonly matches?: (selector: string) => boolean;
}

export function isNonEditorEditableTarget(targetOrEvent: Event | EventTarget | null): boolean {
  if (!targetOrEvent || typeof targetOrEvent !== 'object') {
    return false;
  }
  let rawTarget: unknown = targetOrEvent;
  if (
    'composedPath' in targetOrEvent &&
    typeof (targetOrEvent as Event).composedPath === 'function'
  ) {
    const path = (targetOrEvent as Event).composedPath();
    rawTarget = path[0] ?? (targetOrEvent as Event).target;
  } else if ('target' in targetOrEvent) {
    rawTarget = (targetOrEvent as Event).target;
  }
  if (!rawTarget || typeof rawTarget !== 'object') {
    return false;
  }
  const el = rawTarget as EditableElementLike;
  if (typeof el.matches === 'function' && el.matches('.monaco-editor textarea.inputarea')) {
    return false;
  }
  const tag = typeof el.tagName === 'string' ? el.tagName.toUpperCase() : '';
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
    return true;
  }
  return Boolean(el.isContentEditable);
}

export interface ModalDialogElementLike {
  readonly hidden?: boolean;
  getAttribute?(name: string): string | null;
  getClientRects?(): { readonly length: number };
}

export interface DialogQueryRootLike {
  querySelectorAll(
    selector: string,
  ): Iterable<ModalDialogElementLike> | ArrayLike<ModalDialogElementLike>;
}

export function isModalDialogOpenInDom(root?: DialogQueryRootLike): boolean {
  const queryRoot = root ?? (typeof document !== 'undefined' ? document : null);
  if (!queryRoot) return false;
  const dialogs = Array.from(queryRoot.querySelectorAll('[role="dialog"], [role="alertdialog"]'));
  return dialogs.some((el) => {
    if (el.hidden) return false;
    if (el.getAttribute?.('aria-hidden') === 'true') return false;
    if (el.getAttribute?.('data-state') === 'closed') return false;
    if (typeof el.getClientRects === 'function' && el.getClientRects().length === 0) return false;
    return true;
  });
}

export async function copyPathWithToast(
  copyFn: () => Promise<boolean>,
  onCopied: () => void,
): Promise<boolean> {
  try {
    const copied = await copyFn();
    if (copied) {
      onCopied();
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function shouldRenderTabBar(params: {
  readonly tabCount: number;
  readonly hasBack: boolean;
  readonly hasForward: boolean;
  readonly recentlyClosedCount: number;
}): boolean {
  return (
    params.tabCount > 0 || params.hasBack || params.hasForward || params.recentlyClosedCount > 0
  );
}

export function shouldShowTabBarOverflow(params: {
  readonly tabCount: number;
  readonly recentlyClosedCount: number;
  readonly dirtyCount: number;
}): boolean {
  return params.tabCount > 1 || params.recentlyClosedCount > 0 || params.dirtyCount > 0;
}

export function focusMonacoEditorInput(): boolean {
  if (typeof document === 'undefined') return false;
  const textarea = document.querySelector<HTMLElement>('.monaco-editor textarea.inputarea');
  if (!textarea) return false;
  textarea.focus();
  return true;
}

export function detectMacPlatform(): boolean {
  if (typeof navigator === 'undefined') return false;
  const uaPlatform = (navigator as Navigator & { userAgentData?: { platform?: string } })
    .userAgentData?.platform;
  const platform = uaPlatform || navigator.platform || navigator.userAgent || '';
  return /mac|iphone|ipad|ipod/iu.test(platform);
}
