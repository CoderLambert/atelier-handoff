/**
 * @file 提供 Code Explorer IDE 全局快捷键匹配（Cmd/Ctrl+Shift+F/O）与列表键盘导航（↑/↓/Home/End/Enter/Escape）纯逻辑。
 * @implementation 隔离键盘事件匹配、环形列表索引计算及工作台可见性与编辑器焦点恢复辅助函数，便于无 DOM 单元测试与多视图复用。
 * @updated 2026-12-22T15:50:00-08:00
 */

export type IdeShortcutAction = 'focus-search' | 'focus-replace' | 'focus-outline';

export interface IdeShortcutEventLike {
  readonly metaKey: boolean;
  readonly ctrlKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
  readonly key: string;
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

export function focusMonacoEditorInput(): boolean {
  if (typeof document === 'undefined') return false;
  const textarea = document.querySelector<HTMLElement>('.monaco-editor textarea.inputarea');
  if (!textarea) return false;
  textarea.focus();
  return true;
}
