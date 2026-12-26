/**
 * @file 终端 xterm 剪贴板键盘快捷键与鼠标粘贴/选中复制事件控制器。
 * @implementation 处理原生 paste、桌面端中键主选区粘贴、选中即复制、右键复制/粘贴及快捷键剪贴板动作。
 * @updated 2026-12-26T06:35:00-08:00
 */
import type { Terminal } from '@xterm/xterm';
import type { DesktopClipboardSelection } from '@shared/desktop/clipboard';
import { isDesktopClipboardAvailable } from '@/desktop-rpc/clipboard';
import { readClipboardText, writeClipboardText } from '@/utils/clipboard';
import {
  formatTerminalPastePayload,
  readTerminalCopyOnSelect,
  resolveTerminalClipboardAction,
} from '../terminal-clipboard';
import type { TerminalSessionState } from './session-types';

export interface TerminalClipboardHost {
  state: TerminalSessionState;
  sendInput(data: string): void;
}

export function copyTerminalText(text: string): void {
  void writeClipboardText(text).catch((error) => {
    console.warn('[terminal] Clipboard copy failed:', error);
  });
}

export function pasteTerminalText(
  host: TerminalClipboardHost,
  terminal: Terminal,
  rawText: string,
): void {
  if (!rawText || !host.state.writable) return;
  const payload = formatTerminalPastePayload(rawText, {
    bracketedPasteMode: terminal.modes.bracketedPasteMode,
    bufferType: terminal.buffer.active.type,
  });
  if (!payload) return;
  terminal.scrollToBottom();
  host.sendInput(payload);
}

export function pasteFromTerminalClipboard(
  host: TerminalClipboardHost,
  terminal: Terminal,
  selection: DesktopClipboardSelection,
): void {
  if (!host.state.writable) return;
  const { epoch, lease } = host.state;
  void readClipboardText(selection)
    .then(({ text }) => {
      if (
        text &&
        epoch === host.state.epoch &&
        lease === host.state.lease &&
        host.state.writable &&
        (document.activeElement === terminal.textarea ||
          host.state.container.contains(document.activeElement))
      ) {
        pasteTerminalText(host, terminal, text);
      }
    })
    .catch((error) => {
      console.warn('[terminal] Clipboard paste failed:', error);
    });
}

export function handleTerminalClipboardKey(
  host: TerminalClipboardHost,
  terminal: Terminal,
  event: KeyboardEvent,
  isMacPlatform: boolean,
): boolean {
  const action = resolveTerminalClipboardAction(event, {
    isMac: isMacPlatform,
    hasSelection: terminal.hasSelection(),
    bufferType: terminal.buffer.active.type,
  });
  if (!action) return true;

  event.preventDefault();
  if (event.repeat) return false;
  if (action === 'copy') {
    const text = terminal.getSelection();
    if (text) copyTerminalText(text);
    if (!isMacPlatform && event.ctrlKey && !event.shiftKey && event.key.toLowerCase() === 'c') {
      terminal.clearSelection();
    }
  } else if (host.state.writable) {
    pasteFromTerminalClipboard(host, terminal, 'clipboard');
  }
  return false;
}

export function bindTerminalClipboardDomListeners(
  host: TerminalClipboardHost,
  terminal: Terminal,
): void {
  host.state.clipboardListeners?.abort();
  const controller = new AbortController();
  host.state.clipboardListeners = controller;
  const { signal } = controller;

  host.state.container.addEventListener(
    'paste',
    (event) => {
      const text = event.clipboardData?.getData('text/plain');
      event.preventDefault();
      event.stopPropagation();
      if (text) pasteTerminalText(host, terminal, text);
    },
    { capture: true, signal },
  );

  host.state.container.addEventListener(
    'mousedown',
    (event) => {
      if (event.button !== 1 || event.defaultPrevented) return;
      if (!isDesktopClipboardAvailable()) return;
      event.preventDefault();
      terminal.focus();
      if (host.state.writable) pasteFromTerminalClipboard(host, terminal, 'selection');
    },
    { capture: true, signal },
  );

  host.state.container.addEventListener(
    'mouseup',
    (event) => {
      if (event.button !== 0 || !readTerminalCopyOnSelect()) return;
      if (!terminal.hasSelection()) return;
      const text = terminal.getSelection();
      if (text) copyTerminalText(text);
    },
    { signal },
  );

  host.state.container.addEventListener(
    'contextmenu',
    (event) => {
      if (event.defaultPrevented || event.shiftKey) return;
      event.preventDefault();
      if (terminal.hasSelection()) {
        const text = terminal.getSelection();
        if (text) copyTerminalText(text);
        terminal.clearSelection();
        return;
      }
      terminal.focus();
      if (host.state.writable) pasteFromTerminalClipboard(host, terminal, 'clipboard');
    },
    { signal },
  );
}
