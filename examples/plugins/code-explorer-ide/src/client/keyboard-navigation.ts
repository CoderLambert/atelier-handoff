/**
 * @file 提供 Code Explorer IDE 全局快捷键匹配（搜索/大纲/导航历史/标签管理/AI 引用）与列表键盘导航（↑/↓/Home/End/Enter/Escape）纯逻辑。
 * @implementation 隔离键盘事件匹配、环形列表索引计算、可编辑目标判断及工作台可见性与编辑器焦点恢复辅助函数，便于无 DOM 单元测试与多视图复用。
 * @updated 2026-12-23T03:15:00-08:00
 */

export type IdeShortcutAction =
  | 'focus-search'
  | 'focus-replace'
  | 'focus-outline'
  | 'focus-explorer'
  | 'focus-problems'
  | 'focus-extensions';

export type HistoryNavigationDirection = 'back' | 'forward';

export type EditorTabShortcutAction =
  | { readonly type: 'close-active-tab' }
  | { readonly type: 'reopen-closed-tab' }
  | { readonly type: 'cycle-tab'; readonly direction: 'next' | 'prev' }
  | { readonly type: 'activate-tab-index'; readonly index: number }
  | { readonly type: 'save-all-tabs' }
  | { readonly type: 'quote-to-chat' }
  | { readonly type: 'toggle-word-wrap' }
  | { readonly type: 'reveal-in-explorer' }
  | { readonly type: 'copy-relative-path' };

export interface IdeShortcutEventLike {
  readonly metaKey: boolean;
  readonly ctrlKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
  readonly key: string;
  readonly code?: string;
  readonly defaultPrevented?: boolean;
  readonly isComposing?: boolean;
  readonly repeat?: boolean;
}

export function matchIdeShortcut(event: IdeShortcutEventLike): IdeShortcutAction | null {
  if (event.defaultPrevented || event.isComposing || event.repeat) return null;
  if (!(event.metaKey || event.ctrlKey) || !event.shiftKey || event.altKey) return null;
  const key = event.key.toLowerCase();
  if (key === 'f') return 'focus-search';
  if (key === 'h') return 'focus-replace';
  if (key === 'o') return 'focus-outline';
  if (key === 'e') return 'focus-explorer';
  if (key === 'm') return 'focus-problems';
  if (key === 'x') return 'focus-extensions';
  return null;
}

export function isGoToLineShortcut(event: IdeShortcutEventLike): boolean {
  if (event.defaultPrevented || event.isComposing || event.repeat) return false;
  return (
    event.ctrlKey &&
    !event.metaKey &&
    !event.altKey &&
    !event.shiftKey &&
    event.key.toLowerCase() === 'g'
  );
}

export interface ListNavigationResult {
  readonly action: 'move' | 'select' | 'escape' | 'none';
  readonly nextIndex: number;
}

export function resolveListNavigationKey(
  key: string,
  currentIndex: number,
  itemCount: number,
): ListNavigationResult {
  if (key === 'Escape') {
    return { action: 'escape', nextIndex: itemCount > 0 ? currentIndex : -1 };
  }
  if (itemCount <= 0) {
    return { action: 'none', nextIndex: -1 };
  }
  if (key === 'ArrowDown') {
    const next = currentIndex < 0 ? 0 : (currentIndex + 1) % itemCount;
    return { action: 'move', nextIndex: next };
  }
  if (key === 'ArrowUp') {
    const next = currentIndex <= 0 ? itemCount - 1 : currentIndex - 1;
    return { action: 'move', nextIndex: next };
  }
  if (key === 'Home') {
    return { action: 'move', nextIndex: 0 };
  }
  if (key === 'End') {
    return { action: 'move', nextIndex: itemCount - 1 };
  }
  if (key === 'Enter') {
    if (currentIndex >= 0 && currentIndex < itemCount) {
      return { action: 'select', nextIndex: currentIndex };
    }
    return { action: 'none', nextIndex: currentIndex };
  }
  return { action: 'none', nextIndex: currentIndex };
}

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
  querySelectorAll(selector: string): Iterable<ModalDialogElementLike> | ArrayLike<ModalDialogElementLike>;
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
    params.tabCount > 0 ||
    params.hasBack ||
    params.hasForward ||
    params.recentlyClosedCount > 0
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

export function matchHistoryNavigationShortcut(
  event: IdeShortcutEventLike,
  isMac = detectMacPlatform(),
): HistoryNavigationDirection | null {
  if (event.defaultPrevented || event.isComposing || event.repeat) return null;
  if (isMac) {
    if (!event.ctrlKey || event.metaKey || event.altKey) return null;
    const isMinusKey = event.code === 'Minus' || event.key === '-' || event.key === '_';
    if (!isMinusKey) return null;
    return event.shiftKey ? 'forward' : 'back';
  }
  if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return null;
  if (event.key === 'ArrowLeft') return 'back';
  if (event.key === 'ArrowRight') return 'forward';
  return null;
}

export function matchHistoryNavigationMouseButton(button: number): HistoryNavigationDirection | null {
  if (button === 3) return 'back';
  if (button === 4) return 'forward';
  return null;
}

function matchesKeyOrCode(event: IdeShortcutEventLike, code: string, lowerKey: string): boolean {
  if (event.code) return event.code === code;
  return event.key.toLowerCase() === lowerKey;
}

function resolveDigit1To9(event: IdeShortcutEventLike): number | null {
  if (event.code && /^Digit[1-9]$/u.test(event.code)) {
    return Number(event.code.slice(5));
  }
  if (/^[1-9]$/u.test(event.key)) {
    return Number(event.key);
  }
  return null;
}

export function matchEditorTabShortcut(
  event: IdeShortcutEventLike,
  isMac = detectMacPlatform(),
): EditorTabShortcutAction | null {
  if (event.defaultPrevented || event.isComposing || event.repeat) return null;

  const primaryMod = isMac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;

  // Cycle active tab: Ctrl+Tab / Ctrl+Shift+Tab (all platforms)
  if (
    event.ctrlKey &&
    !event.metaKey &&
    !event.altKey &&
    (event.code === 'Tab' || event.key === 'Tab')
  ) {
    return { type: 'cycle-tab', direction: event.shiftKey ? 'prev' : 'next' };
  }

  // Save All dirty tabs: Cmd+Alt+S (mac) / Ctrl+Alt+S (Linux/Windows)
  if (primaryMod && event.altKey && !event.shiftKey && matchesKeyOrCode(event, 'KeyS', 's')) {
    return { type: 'save-all-tabs' };
  }

  // Add selection/line to AI Chat: Cmd+L (mac) / Ctrl+L (Linux/Windows)
  if (primaryMod && !event.altKey && !event.shiftKey && matchesKeyOrCode(event, 'KeyL', 'l')) {
    return { type: 'quote-to-chat' };
  }

  // Close active tab: Cmd/Ctrl+W (desktop) or Alt+W (Web fallback)
  if (
    ((primaryMod && !event.altKey) || (event.altKey && !event.ctrlKey && !event.metaKey)) &&
    !event.shiftKey &&
    matchesKeyOrCode(event, 'KeyW', 'w')
  ) {
    return { type: 'close-active-tab' };
  }

  // Reopen last closed tab: Cmd/Ctrl+Shift+T (desktop) or Alt+Shift+T (Web fallback)
  if (
    ((primaryMod && !event.altKey) || (event.altKey && !event.ctrlKey && !event.metaKey)) &&
    event.shiftKey &&
    matchesKeyOrCode(event, 'KeyT', 't')
  ) {
    return { type: 'reopen-closed-tab' };
  }

  // Copy relative path: Cmd/Ctrl+Shift+Alt+C
  if (primaryMod && event.altKey && event.shiftKey && matchesKeyOrCode(event, 'KeyC', 'c')) {
    return { type: 'copy-relative-path' };
  }

  // Toggle Word Wrap: Alt+Z
  if (
    event.altKey &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.shiftKey &&
    matchesKeyOrCode(event, 'KeyZ', 'z')
  ) {
    return { type: 'toggle-word-wrap' };
  }

  // Reveal active file in Explorer: Alt+Shift+R
  if (
    event.altKey &&
    !event.ctrlKey &&
    !event.metaKey &&
    event.shiftKey &&
    matchesKeyOrCode(event, 'KeyR', 'r')
  ) {
    return { type: 'reveal-in-explorer' };
  }

  // Activate tab by 1-based index: Alt+1..9
  if (event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
    const digit = resolveDigit1To9(event);
    if (digit !== null) {
      return { type: 'activate-tab-index', index: digit };
    }
  }

  return null;
}
