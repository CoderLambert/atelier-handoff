/**
 * @file 单个终端客户端会话类（视图租约、尺寸适配、输入写入与销毁生命周期）。
 * @implementation 组合 xterm-mount、clipboard-controller 与 frame-transport 子模块提供稳定公共 API。
 * @updated 2026-12-26T06:35:00-08:00
 */
import { terminalLimits, type TerminalRecord } from '@shared/terminal';
import {
  connectTerminalSession,
  sendTerminalBinary,
  sendTerminalFrame,
  sendTerminalInput,
} from './frame-transport';
import type {
  TerminalClientCallbacks,
  TerminalClientSnapshot,
  TerminalSessionLifecycleHooks,
  TerminalSessionState,
} from './session-types';
import { mountXtermInstance } from './xterm-mount';

export class TerminalClientSession {
  private readonly state: TerminalSessionState;
  private readonly hooks: TerminalSessionLifecycleHooks;

  constructor(
    record: TerminalRecord,
    callbacks: TerminalClientCallbacks,
    private readonly onForget: (record: Pick<TerminalRecord, 'runtimeId' | 'terminalId'>) => void,
  ) {
    const container = document.createElement('div');
    container.className = 'terminal-client';
    this.state = {
      snapshot: { phase: 'idle', record, inputUnconfirmed: false },
      listeners: new Set(),
      container,
      callbacks,
      lease: 0,
      epoch: 0,
      sequence: 0,
      inputSequence: 0,
      commandSequence: 0,
      pendingInput: new Map(),
      inputBytes: 0,
      pendingCommands: new Set(),
      tail: Promise.resolve(),
      queuedBytes: 0,
      writable: false,
      receivedSnapshot: false,
      retryCount: 0,
      fitFrame: 0,
      focusPending: false,
    };
    this.hooks = {
      publish: (update) => this.publish(update),
      closed: () => {
        this.state.callbacks.closed?.(this.state.snapshot.record);
        this.onForget(this.state.snapshot.record);
      },
      forget: (target) => this.onForget(target),
      scheduleFit: (immediate) => this.scheduleFit(immediate),
      focus: () => this.focus(),
    };
  }

  getSnapshot = (): TerminalClientSnapshot => this.state.snapshot;

  subscribe = (listener: () => void): (() => void) => {
    this.state.listeners.add(listener);
    return () => this.state.listeners.delete(listener);
  };

  canRetireDisconnected(): boolean {
    return (
      !this.state.view?.isConnected &&
      ['disconnected', 'failed', 'replaced', 'disposed'].includes(this.state.snapshot.phase) &&
      (!this.state.socket || this.state.socket.readyState >= 2)
    );
  }

  private publish(update: Partial<TerminalClientSnapshot>): void {
    this.state.snapshot = { ...this.state.snapshot, ...update };
    for (const listener of this.state.listeners) listener();
  }

  attachView(view: HTMLElement): { release(): void; fit(): void; focus(): void } {
    if (this.state.snapshot.phase === 'disposed') throw new Error('TERMINAL_CLOSED');
    const lease = ++this.state.lease;
    this.state.view = view;
    view.append(this.state.container);

    const measure = (immediate = false) => {
      if (lease !== this.state.lease || !view.isConnected) return;
      const bounds = view.getBoundingClientRect();
      if (bounds.width <= 0 || bounds.height <= 0) return;
      if (!this.state.terminal) {
        mountXtermInstance({
          state: this.state,
          sendInput: (data) => sendTerminalInput(this.state, this.hooks, data),
          sendBinary: (data) => sendTerminalBinary(this.state, this.hooks, data),
          scheduleFit: (flag) => this.scheduleFit(flag),
          connect: () => void connectTerminalSession(this.state, this.hooks),
        });
      }
      this.scheduleFit(immediate);
    };

    measure(true);
    return {
      fit: () => measure(false),
      focus: () => {
        if (lease === this.state.lease) this.focus();
      },
      release: () => {
        if (lease !== this.state.lease) return;
        ++this.state.lease;
        this.state.terminal?.blur();
        this.state.focusPending = false;
        this.state.view = undefined;
        clearTimeout(this.state.fitTimer);
        this.state.fitTimer = undefined;
        cancelAnimationFrame(this.state.fitFrame);
        this.state.container.remove();
      },
    };
  }

  clear(): void {
    this.state.terminal?.clear();
  }

  focus(): void {
    const view = this.state.view;
    if (!view?.isConnected || view.getBoundingClientRect().width <= 0) return;
    if (this.state.snapshot.phase === 'connected') this.state.terminal?.focus();
    else {
      this.state.focusPending = true;
      view.focus({ preventScroll: true });
    }
  }

  acknowledgeInputWarning(): void {
    this.publish({ inputUnconfirmed: false });
  }

  reconnect(): void {
    if (!this.state.terminal || this.state.snapshot.phase === 'disposed') return;
    this.state.retryCount = 0;
    void connectTerminalSession(this.state, this.hooks);
  }

  isWritable(): boolean {
    return (
      this.state.writable &&
      this.state.snapshot.phase === 'connected' &&
      Boolean(this.state.attachmentId)
    );
  }

  writeInput(data: string): boolean {
    if (!data || !this.isWritable()) return false;
    sendTerminalInput(this.state, this.hooks, data);
    return true;
  }

  waitUntilWritable(
    signal?: AbortSignal,
    timeoutMs = 15_000,
  ): Promise<'writable' | 'aborted' | 'timeout' | 'failed'> {
    if (this.isWritable()) return Promise.resolve('writable');
    if (signal?.aborted) return Promise.resolve('aborted');
    const isTerminalDead = () =>
      ['failed', 'disposed', 'replaced'].includes(this.state.snapshot.phase) ||
      ['exited', 'closed', 'closing', 'failed', 'cleanup-failed'].includes(
        this.state.snapshot.record.state,
      );
    if (isTerminalDead()) return Promise.resolve('failed');

    return new Promise((resolve) => {
      let settled = false;
      const done = (result: 'writable' | 'aborted' | 'timeout' | 'failed') => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        unsubscribe();
        signal?.removeEventListener('abort', onAbort);
        resolve(result);
      };
      const onAbort = () => done('aborted');
      const timer = setTimeout(() => done('timeout'), timeoutMs);
      const unsubscribe = this.subscribe(() => {
        if (this.isWritable()) done('writable');
        else if (isTerminalDead()) done('failed');
      });
      signal?.addEventListener('abort', onAbort, { once: true });
    });
  }

  private runFit(): void {
    if (
      !this.state.view?.isConnected ||
      this.state.snapshot.phase !== 'connected' ||
      !this.state.attachmentId ||
      !this.state.writable
    ) {
      return;
    }
    const bounds = this.state.view.getBoundingClientRect();
    if (bounds.width <= 0 || bounds.height <= 0 || document.hidden) return;
    const proposed = this.state.fitAddon?.proposeDimensions();
    if (!proposed || !Number.isFinite(proposed.cols) || !Number.isFinite(proposed.rows)) return;
    const cols = Math.max(terminalLimits.minCols, Math.min(terminalLimits.maxCols, proposed.cols));
    const rows = Math.max(terminalLimits.minRows, Math.min(terminalLimits.maxRows, proposed.rows));
    if (this.state.lastResize?.cols === cols && this.state.lastResize.rows === rows) return;
    if (this.state.terminal?.cols === cols && this.state.terminal.rows === rows) return;
    const commandSeq = ++this.state.commandSequence;
    this.state.pendingCommands.add(commandSeq);
    if (
      sendTerminalFrame(this.state, this.hooks, {
        type: 'resize',
        attachmentId: this.state.attachmentId,
        commandSeq,
        cols,
        rows,
      })
    ) {
      this.state.lastResize = { cols, rows };
    }
  }

  private scheduleFit(immediate = false): void {
    clearTimeout(this.state.fitTimer);
    this.state.fitTimer = undefined;
    cancelAnimationFrame(this.state.fitFrame);
    if (immediate || !this.state.lastResize) {
      this.state.fitFrame = requestAnimationFrame(() => this.runFit());
      return;
    }
    this.state.fitTimer = setTimeout(() => {
      this.state.fitTimer = undefined;
      this.state.fitFrame = requestAnimationFrame(() => this.runFit());
    }, 50);
  }

  dispose(): void {
    if (this.state.snapshot.phase === 'disposed') return;
    ++this.state.epoch;
    clearTimeout(this.state.timer);
    clearTimeout(this.state.reconnectTimer);
    clearTimeout(this.state.fitTimer);
    this.state.fitTimer = undefined;
    cancelAnimationFrame(this.state.fitFrame);
    this.state.request?.abort();
    this.state.socket?.close();
    this.state.clipboardListeners?.abort();
    this.state.clipboardListeners = undefined;
    this.state.webglAddon?.dispose();
    this.state.webglAddon = undefined;
    this.state.terminal?.dispose();
    this.state.container.remove();
    this.state.view = undefined;
    this.state.pendingInput.clear();
    this.state.pendingCommands.clear();
    this.publish({ phase: 'disposed' });
    this.state.listeners.clear();
  }
}
