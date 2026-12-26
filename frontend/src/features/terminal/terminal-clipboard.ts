/**
 * @file 封装终端剪贴板热键判定与括号粘贴载荷格式化逻辑。
 * @implementation 统一处理 Linux/Windows/macOS 复制粘贴热键与单行/多行/备用屏下的 ?2004h 包装策略，清洗嵌入的 \x1b[200~ / \x1b[201~ 防止向普通 Shell 提示符泄露多余字符。
 * @updated 2026-12-26T02:18:00-06:00
 */
import { STORAGE_KEYS } from '@/app/storage-keys';

export interface TerminalClipboardKeyEvent {
  readonly type: string;
  readonly defaultPrevented: boolean;
  readonly isComposing: boolean;
  readonly ctrlKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
  readonly metaKey: boolean;
  readonly key: string;
}

export type TerminalClipboardAction = 'copy' | 'paste' | null;

const BRACKETED_PASTE_START = '\x1b[200~';
const BRACKETED_PASTE_END = '\x1b[201~';
const BRACKETED_PASTE_MARKER_PATTERN = /\x1b\[20[01]~/g;
const CONTROL_CHAR_PATTERN = /[\x00-\x1f\x7f]/;

export const TERMINAL_COPY_ON_SELECT_STORAGE_KEY = STORAGE_KEYS.terminalCopyOnSelect;

export function readTerminalCopyOnSelect(): boolean {
  try {
    return localStorage.getItem(TERMINAL_COPY_ON_SELECT_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function writeTerminalCopyOnSelect(enabled: boolean): void {
  try {
    localStorage.setItem(TERMINAL_COPY_ON_SELECT_STORAGE_KEY, enabled ? '1' : '0');
  } catch {
    /* ignore storage errors */
  }
}

export function resolveTerminalClipboardAction(
  event: TerminalClipboardKeyEvent,
  options: {
    readonly isMac: boolean;
    readonly hasSelection: boolean;
    readonly bufferType?: 'normal' | 'alternate';
  },
): TerminalClipboardAction {
  if (event.type !== 'keydown' || event.defaultPrevented || event.isComposing) {
    return null;
  }

  const key = event.key.toLowerCase();

  if (options.isMac) {
    if (!event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) {
      return null;
    }
    if (key === 'c') {
      return options.hasSelection ? 'copy' : null;
    }
    if (key === 'v') {
      return 'paste';
    }
    return null;
  }

  if (event.altKey || event.metaKey) {
    return null;
  }

  // Ctrl+Shift+C / Ctrl+Shift+V
  if (event.ctrlKey && event.shiftKey) {
    if (key === 'c') return 'copy';
    if (key === 'v') return 'paste';
    return null;
  }

  // Ctrl+Insert -> copy, Ctrl+C -> copy when selected (else SIGINT),
  // Ctrl+V -> paste in normal shell buffer (pass through in alternate buffer so Vim <C-v> works).
  if (event.ctrlKey && !event.shiftKey) {
    if (key === 'insert') return 'copy';
    if (key === 'c' && options.hasSelection) return 'copy';
    if (key === 'v' && options.bufferType === 'normal') return 'paste';
    return null;
  }

  // Shift+Insert -> paste
  if (!event.ctrlKey && event.shiftKey && key === 'insert') {
    return 'paste';
  }

  return null;
}

export function formatTerminalPastePayload(
  rawText: string,
  options: {
    readonly bracketedPasteMode: boolean;
    readonly bufferType: 'normal' | 'alternate';
  },
): string {
  const stripped = rawText.replace(BRACKETED_PASTE_MARKER_PATTERN, '');
  if (!stripped) return '';

  const normalized = stripped.replace(/\r?\n/g, '\r');
  if (!options.bracketedPasteMode) {
    return normalized;
  }

  // Always preserve bracketed paste inside alternate-screen TUIs (e.g. Neovim) and whenever
  // the pasted content includes newlines, tabs, or other control characters.
  // For clean single-line printable commands at a normal shell prompt, omit \x1b[200~...\x1b[201~
  // so stale ?2004h state or non-bracketed prompts never render literal ^[[200~ ... ~ characters.
  if (options.bufferType === 'alternate' || CONTROL_CHAR_PATTERN.test(normalized)) {
    return `${BRACKETED_PASTE_START}${normalized}${BRACKETED_PASTE_END}`;
  }

  return normalized;
}
