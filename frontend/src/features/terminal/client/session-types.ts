/**
 * @file 人工终端客户端会话共享快照类型、回调接口与内部状态结构定义。
 * @implementation 供 terminal/client/* 子模块共享，避免传输层与会话层产生循环依赖。
 * @updated 2026-12-26T06:35:00-08:00
 */
import type { Terminal } from '@xterm/xterm';
import type { FitAddon } from '@xterm/addon-fit';
import type { WebglAddon } from '@xterm/addon-webgl';
import type { TerminalRecord, TerminalServerFrame } from '@shared/terminal';

export type OrderedTerminalFrame = Exclude<TerminalServerFrame, { type: 'inputAccepted' }>;

export interface QueuedTerminalFrame {
  frame: OrderedTerminalFrame;
  bytes: number;
  lastOutputSeq?: number;
}

export type TerminalConnectionPhase =
  | 'idle'
  | 'connecting'
  | 'restoring'
  | 'connected'
  | 'disconnected'
  | 'replaced'
  | 'failed'
  | 'disposed';

export interface TerminalClientSnapshot {
  phase: TerminalConnectionPhase;
  record: TerminalRecord;
  inputUnconfirmed: boolean;
  errorCode?: string;
}

export interface TerminalClientCallbacks {
  receive(record: TerminalRecord): void;
  closed?(record: TerminalRecord): void;
  refreshRuntime(): unknown;
}

export interface TerminalSessionState {
  snapshot: TerminalClientSnapshot;
  readonly listeners: Set<() => void>;
  readonly container: HTMLDivElement;
  readonly callbacks: TerminalClientCallbacks;
  terminal?: Terminal;
  fitAddon?: FitAddon;
  webglAddon?: WebglAddon;
  clipboardListeners?: AbortController;
  socket?: WebSocket;
  request?: AbortController;
  view?: HTMLElement;
  lease: number;
  epoch: number;
  attachmentId?: string;
  sequence: number;
  inputSequence: number;
  commandSequence: number;
  readonly pendingInput: Map<number, number>;
  inputBytes: number;
  readonly pendingCommands: Set<number>;
  tail: Promise<void>;
  queuedBytes: number;
  writable: boolean;
  receivedSnapshot: boolean;
  retryCount: number;
  timer?: ReturnType<typeof setTimeout>;
  reconnectTimer?: ReturnType<typeof setTimeout>;
  fitFrame: number;
  fitTimer?: ReturnType<typeof setTimeout>;
  lastResize?: { cols: number; rows: number };
  focusPending: boolean;
}

export interface TerminalSessionLifecycleHooks {
  publish(update: Partial<TerminalClientSnapshot>): void;
  closed(): void;
  forget(record: TerminalRecord): void;
  scheduleFit(immediate?: boolean): void;
  focus(): void;
}
