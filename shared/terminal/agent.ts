/**
 * @file 定义共享人工终端面向 Agent 观测与交互的跨模块纯类型契约。
 * @implementation 零运行时依赖，供 server/modules/terminal/agent 与 server/modules/runs/mcp-tools 解耦共享，避免任何服务端模块循环依赖。
 * @updated 2026-12-24T23:35:00+08:00
 */
import type { TerminalState } from '../terminal.js';

export type TerminalBufferType = 'normal' | 'alternate';
export type TerminalScreenView = 'tail' | 'viewport';
export type TerminalCommandPhase = 'prompt' | 'executing' | 'unknown';

export type TerminalSnapshotReason =
  'immediate' | 'matched' | 'idle' | 'quiet' | 'exited' | 'awaiting_password' | 'timeout';

export const TERMINAL_NAMED_KEYS = [
  'Enter',
  'Tab',
  'Shift+Tab',
  'Escape',
  'Backspace',
  'Delete',
  'Up',
  'Down',
  'Left',
  'Right',
  'Home',
  'End',
  'PageUp',
  'PageDown',
  'Space',
  'Ctrl+C',
  'Ctrl+D',
  'Ctrl+Z',
  'Ctrl+L',
] as const;

export type TerminalNamedKey = (typeof TERMINAL_NAMED_KEYS)[number];

/**
 * Accepts named special keys, Ctrl+A..Z / Alt+<char> chords, or a single printable character
 * (e.g. 'G', 'o', 'j', ':') for modal TUI / vim keystrokes.
 */
export type TerminalInputKey = TerminalNamedKey | (string & {});

export type TerminalInputAction =
  | { readonly type: 'text'; readonly value: string; readonly delayMs?: number }
  | { readonly type: 'paste'; readonly value: string }
  | { readonly type: 'key'; readonly key: TerminalInputKey }
  | { readonly type: 'wait'; readonly ms: number };

export interface TerminalCursorPosition {
  readonly row: number;
  readonly col: number;
}

export interface TerminalModesSnapshot {
  readonly bracketedPasteMode: boolean;
  readonly applicationCursorKeysMode: boolean;
}

export interface TerminalOscState {
  readonly integrationActive: boolean;
  readonly phase: TerminalCommandPhase;
  readonly lastExitCode: number | null;
  readonly liveCwd: string | null;
  readonly remoteHost: string | null;
}

export interface AgentTerminalListItem {
  readonly terminalId: string;
  readonly shellName: string;
  readonly title?: string;
  readonly state: TerminalState;
  readonly cols: number;
  readonly rows: number;
  readonly initialCwd: string;
  readonly liveCwd: string | null;
  readonly remoteHost: string | null;
  readonly bufferType: TerminalBufferType;
  readonly commandPhase: TerminalCommandPhase;
  readonly lastExitCode: number | null;
  readonly exitCode: number | null;
  readonly awaitingPasswordPrompt: boolean;
  readonly createdAt: string;
}

export interface TerminalSnapshotOptions {
  readonly view?: TerminalScreenView;
  readonly maxLines?: number;
  readonly settleMs?: number;
  readonly pattern?: string;
  readonly isRegex?: boolean;
  readonly waitForIdle?: boolean;
  readonly timeoutMs?: number;
  readonly signal?: AbortSignal;
}

export interface TerminalSnapshotResult {
  readonly terminalId: string;
  readonly shellName: string;
  readonly title?: string;
  readonly state: TerminalState;
  readonly reason: TerminalSnapshotReason;
  readonly matched: boolean;
  readonly bufferType: TerminalBufferType;
  readonly cols: number;
  readonly rows: number;
  readonly cursor: TerminalCursorPosition;
  readonly liveCwd: string | null;
  readonly remoteHost: string | null;
  readonly commandPhase: TerminalCommandPhase;
  readonly lastExitCode: number | null;
  readonly exitCode: number | null;
  readonly awaitingPasswordPrompt: boolean;
  readonly totalLines: number;
  readonly returnedLines: number;
  readonly collapsedBlankLines: number;
  readonly truncated: boolean;
  readonly text: string;
}

export interface TerminalInputOptions {
  readonly actions: readonly TerminalInputAction[];
  readonly settleMs?: number;
  readonly timeoutMs?: number;
  readonly view?: TerminalScreenView;
  readonly maxLines?: number;
  readonly signal?: AbortSignal;
}

export interface TerminalInputResult extends TerminalSnapshotResult {
  readonly executedActions: number;
  readonly blockedByPasswordPrompt: boolean;
}
