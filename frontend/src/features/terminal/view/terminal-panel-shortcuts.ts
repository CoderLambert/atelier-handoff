/**
 * @file 终端面板快捷键与全屏切换辅助逻辑。
 * @implementation 封装平台探测、全屏切换状态协调以及分屏/邻近窗格聚焦键盘事件处理。
 * @updated 2026-12-26T06:44:00-08:00
 */
import type { KeyboardEvent } from 'react';
import type { TerminalSplitOrientation } from '../terminal-ui-state';

export function isMacPlatform(): boolean {
  return typeof navigator !== 'undefined' && /Mac|iPhone|iPad/i.test(navigator.platform);
}

export function applyTerminalFullscreenToggle(options: {
  readonly expanded: boolean;
  readonly fullscreen: boolean;
  readonly onRequestExpand: () => void;
  readonly setFullscreen: (updater: (prev: boolean) => boolean) => void;
  readonly focus?: () => void;
}): void {
  if (options.expanded && !options.fullscreen) {
    options.onRequestExpand();
  }
  options.setFullscreen((prev) => !prev);
  options.focus?.();
}

export function handleTerminalPanelKeyDown(
  event: KeyboardEvent<HTMLElement>,
  options: {
    readonly canSplitNow: boolean;
    readonly activeRecordCount: number;
    readonly splitTerminal: (orientation: TerminalSplitOrientation) => void;
    readonly focusAdjacentPane: (direction: 'prev' | 'next') => void;
  },
): void {
  if (event.defaultPrevented || event.nativeEvent.isComposing) return;
  const mac = isMacPlatform();
  const key = event.key.toLowerCase();

  // Split terminal:
  // - macOS: Cmd+D (right), Cmd+Shift+D (down)
  // - Win/Linux: Ctrl+Shift+D (right), Ctrl+Alt+D (down) — never intercept bare Ctrl+D (shell EOF).
  if (key === 'd') {
    if (mac && event.metaKey && !event.ctrlKey && !event.altKey) {
      if (options.canSplitNow) {
        event.preventDefault();
        options.splitTerminal(event.shiftKey ? 'vertical' : 'horizontal');
      }
      return;
    }
    if (!mac && event.ctrlKey && event.shiftKey && !event.metaKey && !event.altKey) {
      if (options.canSplitNow) {
        event.preventDefault();
        options.splitTerminal('horizontal');
      }
      return;
    }
    if (!mac && event.ctrlKey && event.altKey && !event.metaKey && !event.shiftKey) {
      if (options.canSplitNow) {
        event.preventDefault();
        options.splitTerminal('vertical');
      }
      return;
    }
  }

  // Alt+Shift+Arrow cycles focus between split panes without colliding with shell Alt+Arrow word navigation.
  if (event.altKey && event.shiftKey && !event.ctrlKey && !event.metaKey) {
    if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      if (options.activeRecordCount > 1) {
        event.preventDefault();
        options.focusAdjacentPane('prev');
      }
    } else if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      if (options.activeRecordCount > 1) {
        event.preventDefault();
        options.focusAdjacentPane('next');
      }
    }
  }
}
