/**
 * @file 定义共享人工终端面向 Agent 观测与交互的跨模块纯类型契约。
 * @implementation 跨模块共用快照与输入类型，宿主通过 Symbol 携带不可序列化的附着信息，并在实际输入前复核。
 * @updated 2027-01-01T02:43:47+08:00
 */
import type { TerminalState } from '../terminal.js';

export type TerminalBufferType = 'normal' | 'alternate';
export type TerminalScreenView = 'tail' | 'viewport';
export type TerminalCommandPhase = 'prompt' | 'executing' | 'unknown';

export type TerminalSnapshotReason =
  | 'immediate'
  | 'matched'
  | 'idle'
  | 'quiet'
  | 'exited'
  | 'awaiting_password'
  | 'awaiting_input'
  | 'busy'
  | 'stalled'
  | 'stalled_loop'
  | 'timeout';

export const TERMINAL_NAMED_KEYS = [
  'Enter',
  'Tab',
  'Shift+Tab',
  'Escape',
  'Backspace',
  'Alt+Backspace',
  'Delete',
  'Up',
  'Down',
  'Left',
  'Right',
  'Ctrl+Up',
  'Ctrl+Down',
  'Ctrl+Left',
  'Ctrl+Right',
  'Alt+Up',
  'Alt+Down',
  'Alt+Left',
  'Alt+Right',
  'Home',
  'End',
  'PageUp',
  'PageDown',
  'Space',
  'F1',
  'F2',
  'F3',
  'F4',
  'F5',
  'F6',
  'F7',
  'F8',
  'F9',
  'F10',
  'F11',
  'F12',
  'Ctrl+C',
  'Ctrl+D',
  'Ctrl+Z',
  'Ctrl+L',
] as const;

export type TerminalNamedKey = (typeof TERMINAL_NAMED_KEYS)[number];

/**
 * Accepts named special keys, F1..F12, Ctrl/Alt modified arrows, Ctrl+A..Z / Alt+<char> chords,
 * or a single printable character (e.g. 'G', 'o', 'j', ':') for modal TUI / vim keystrokes.
 */
export type TerminalInputKey = TerminalNamedKey | (string & {});

export const MAX_TERMINAL_INPUT_ACTIONS = 20;
export const MAX_TERMINAL_INPUT_BYTES = 16 * 1024;
export const MAX_KEY_REPEAT = 50;
export const MAX_BATCH_TOTAL_KEYSTROKES = 100;
export const DEFAULT_TERMINAL_INPUT_SETTLE_MS = 500;
export const MIN_TERMINAL_WAIT_ACTION_MS = 50;
export const MAX_TERMINAL_WAIT_ACTION_MS = 5_000;
export const MAX_TEXT_CHAR_DELAY_MS = 200;
export const MAX_TEXT_TOTAL_TYPING_DELAY_MS = 10_000;

export type TerminalInputAction =
  | {
      readonly type: 'text';
      readonly value: string;
      readonly delayMs?: number;
      readonly appendEnter?: boolean;
    }
  | { readonly type: 'paste'; readonly value: string }
  | { readonly type: 'key'; readonly key: TerminalInputKey; readonly repeat?: number }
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
  readonly commandStartedAtMs: number | null;
}

// Host-only proof. Never encode attachment IDs or human input sequence numbers into MCP results.
export const terminalAttachment = Symbol('terminalAttachment');

export interface AgentTerminalListItem {
  readonly [terminalAttachment]?: {
    readonly sessionId: string;
    readonly projectId: string;
    readonly worktreeId: string | null;
    readonly attachmentId: string | null;
    readonly inputSeq: number;
    isCurrent(): boolean;
  };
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
  readonly awaitingInputPrompt?: boolean;
  readonly createdAt: string;
}

export interface TerminalSnapshotOptions {
  readonly view?: TerminalScreenView;
  readonly maxLines?: number;
  readonly settleMs?: number;
  readonly pattern?: string;
  readonly patterns?: readonly string[];
  readonly isRegex?: boolean;
  readonly waitForIdle?: boolean;
  readonly sinceHash?: string;
  readonly maxSilenceMs?: number;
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
  readonly matchedPattern?: string;
  readonly screenHash: string;
  readonly unchanged?: boolean;
  readonly bufferType: TerminalBufferType;
  readonly cols: number;
  readonly rows: number;
  readonly cursor: TerminalCursorPosition;
  readonly liveCwd: string | null;
  readonly remoteHost: string | null;
  readonly commandPhase: TerminalCommandPhase;
  readonly commandElapsedMs?: number;
  readonly sinceLastOutputMs?: number;
  readonly lastExitCode: number | null;
  readonly exitCode: number | null;
  readonly awaitingPasswordPrompt: boolean;
  readonly awaitingInputPrompt?: boolean;
  readonly totalLines: number;
  readonly returnedLines: number;
  readonly collapsedBlankLines: number;
  readonly truncated: boolean;
  readonly text: string;
}

export interface TerminalInputOptions {
  /** Host-only guard called synchronously before each PTY write, including delayed keys. */
  readonly verifyWrite?: () => void;
  readonly actions: readonly TerminalInputAction[];
  readonly allowWhileBusy?: boolean;
  readonly settleMs?: number;
  readonly waitForIdle?: boolean;
  readonly pattern?: string;
  readonly patterns?: readonly string[];
  readonly isRegex?: boolean;
  readonly maxSilenceMs?: number;
  readonly timeoutMs?: number;
  readonly view?: TerminalScreenView;
  readonly maxLines?: number;
  readonly signal?: AbortSignal;
}

export interface TerminalInputResult extends TerminalSnapshotResult {
  readonly executedActions: number;
  readonly blockedByPasswordPrompt: boolean;
  readonly blockedByBusyCommand?: boolean;
  readonly busyHint?: string;
  readonly blockedByLoopGuard?: boolean;
  readonly loopHint?: string;
}

export const TERMINAL_LOOP_GUARD_HINT =
  '连续多次发送相同输入但终端屏幕未发生任何变化，说明当前终端可能假死、断连或被未识别的浮窗/模式拦截。请停止重复发送，改用 terminal_snapshot(view="viewport") 核对全屏状态、尝试发送 Ctrl+C/Escape 中断，或向用户确认。';

export const TERMINAL_BUSY_HINT =
  '当前终端正在执行前台命令（normal buffer）。如需中断请发送 Ctrl+C；如需向运行中的进程或 REPL 写入输入请显式传 allowWhileBusy=true；执行新命令请改用原生 Bash 或另选空闲终端。';

export function isBusyInterruptAction(action: TerminalInputAction | undefined): boolean {
  if (action?.type === 'wait') return true;
  return (
    action?.type === 'key' &&
    (action.key === 'Ctrl+C' ||
      action.key === 'Escape' ||
      action.key === 'Ctrl+D' ||
      action.key === 'Ctrl+Z' ||
      action.key === 'Ctrl+\\' ||
      action.key === 'Enter') &&
    (action.repeat ?? 1) === 1
  );
}

export function isTerminalBusyForInput(state: {
  readonly commandPhase: TerminalCommandPhase;
  readonly bufferType: TerminalBufferType;
  readonly awaitingPasswordPrompt: boolean;
  readonly awaitingInputPrompt?: boolean;
}): boolean {
  return (
    state.commandPhase === 'executing' &&
    state.bufferType === 'normal' &&
    !state.awaitingPasswordPrompt &&
    !state.awaitingInputPrompt
  );
}
