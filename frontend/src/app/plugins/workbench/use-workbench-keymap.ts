/**
 * @file 提供会话页与全屏工作台之间的全局对称快捷键（Alt+\）及工作台面板快捷键（Cmd/Ctrl+B、Ctrl+`）。
 * @implementation 抽离纯事件匹配函数 matchWorkbenchShortcut 便于无 DOM 单测，内置 IME 合成态与长按重复拦截，确保在对话输入框与代码编辑器中均可稳定对称快切。
 * @updated 2026-12-27T03:25:00-06:00
 */
import { useEffect } from 'react';
import { isShortcutRecordingActive } from '@features/shortcuts';
import type { WorkbenchViewMode } from './workbench-navigation-store';

export type WorkbenchShortcutAction =
  | 'toggle-workbench'
  | 'toggle-sidebar'
  | 'toggle-bottom-panel'
  | 'toggle-agent-sidebar';

export interface WorkbenchKeyEventLike {
  readonly code: string;
  readonly key: string;
  readonly altKey: boolean;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly shiftKey: boolean;
  readonly repeat?: boolean;
  readonly isComposing?: boolean;
  readonly defaultPrevented?: boolean;
  readonly inTerminal?: boolean;
  readonly inTerminalFullscreen?: boolean;
  readonly inMarkdownEditor?: boolean;
}

export function isTerminalKeyEventTarget(target: EventTarget | null | undefined): boolean {
  return (
    typeof Element !== 'undefined' &&
    target instanceof Element &&
    target.closest('.terminal-viewport, [data-terminal-id]') !== null
  );
}

function isMarkdownEditorKeyEventTarget(target: EventTarget | null | undefined): boolean {
  return (
    typeof Element !== 'undefined' &&
    target instanceof Element &&
    target.closest(
      '[data-atelier-markdown-editing="true"]:not([data-atelier-vim-blocking="true"])',
    ) !== null
  );
}

export function isTerminalFullscreenActive(): boolean {
  return (
    typeof document !== 'undefined' &&
    document.querySelector('[data-terminal-fullscreen="true"]') !== null
  );
}

export function matchWorkbenchShortcut(
  event: WorkbenchKeyEventLike,
  mode: WorkbenchViewMode,
): WorkbenchShortcutAction | null {
  if (event.defaultPrevented || event.isComposing || event.repeat || event.inTerminalFullscreen) {
    return null;
  }

  // Alt+\ (symmetric toggle between chat and fullscreen workbench)
  if (
    event.altKey &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.shiftKey &&
    (event.code === 'Backslash' || event.key === '\\')
  ) {
    return 'toggle-workbench';
  }

  // Ctrl+` toggles terminal symmetrically in both Agent chat mode and Workbench mode
  if (
    event.ctrlKey &&
    !event.metaKey &&
    !event.altKey &&
    !event.shiftKey &&
    event.code === 'Backquote'
  ) {
    return 'toggle-bottom-panel';
  }

  if (mode !== 'workbench') {
    return null;
  }

  // Cmd/Ctrl+Alt+B toggles right-side Agent chat sidebar (VS Code Secondary Side Bar parity)
  if (
    (event.metaKey || event.ctrlKey) &&
    event.altKey &&
    !event.shiftKey &&
    event.code === 'KeyB'
  ) {
    return 'toggle-agent-sidebar';
  }

  // Cmd/Ctrl+B toggles workbench sidebar; inside a terminal, let Ctrl+B pass through to tmux/herdr/vim/readline
  if (
    (event.metaKey || event.ctrlKey) &&
    !event.altKey &&
    !event.shiftKey &&
    event.code === 'KeyB'
  ) {
    if (event.inTerminal && event.ctrlKey && !event.metaKey) {
      return null;
    }
    if (event.inMarkdownEditor) {
      return null;
    }
    return 'toggle-sidebar';
  }

  return null;
}

export interface UseWorkbenchKeymapOptions {
  readonly mode: WorkbenchViewMode;
  readonly onToggleWorkbench: () => void;
  readonly onToggleSidebar: () => void;
  readonly onToggleBottomPanel: () => void;
  readonly onToggleAgentSidebar?: () => void;
}

export function useWorkbenchKeymap({
  mode,
  onToggleWorkbench,
  onToggleSidebar,
  onToggleBottomPanel,
  onToggleAgentSidebar,
}: UseWorkbenchKeymapOptions): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (isShortcutRecordingActive()) return;
      const inTerminal =
        isTerminalKeyEventTarget(event.target) ||
        isTerminalKeyEventTarget(typeof document !== 'undefined' ? document.activeElement : null);
      const inMarkdownEditor =
        isMarkdownEditorKeyEventTarget(event.target) ||
        isMarkdownEditorKeyEventTarget(
          typeof document !== 'undefined' ? document.activeElement : null,
        );
      const action = matchWorkbenchShortcut(
        {
          code: event.code,
          key: event.key,
          altKey: event.altKey,
          ctrlKey: event.ctrlKey,
          metaKey: event.metaKey,
          shiftKey: event.shiftKey,
          repeat: event.repeat,
          isComposing: event.isComposing,
          defaultPrevented: event.defaultPrevented,
          inTerminal,
          inTerminalFullscreen: isTerminalFullscreenActive(),
          inMarkdownEditor,
        },
        mode,
      );
      if (!action) return;
      event.preventDefault();
      event.stopPropagation();
      if (action === 'toggle-workbench') {
        onToggleWorkbench();
      } else if (action === 'toggle-sidebar') {
        onToggleSidebar();
      } else if (action === 'toggle-bottom-panel') {
        onToggleBottomPanel();
      } else if (action === 'toggle-agent-sidebar') {
        onToggleAgentSidebar?.();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [mode, onToggleWorkbench, onToggleSidebar, onToggleBottomPanel, onToggleAgentSidebar]);
}
