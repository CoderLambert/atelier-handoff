/**
 * @file 持有人工终端的解析器、连接与可移动视图。
 * @implementation 有界注册表按 runtime/terminal 唯一建实例，视图租约管理 DOM，输出分批解析并即时处理输入回执。剪贴板复制读取当前选区，粘贴前核对连接、视图租约和输入焦点。
 * @updated 2026-12-25T19:00:00+08:00
 */
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { Unicode11Addon } from '@xterm/addon-unicode11';
import { WebLinksAddon } from '@xterm/addon-web-links';
import { WebglAddon } from '@xterm/addon-webgl';
import {
  splitTerminalInput,
  terminalLimits,
  terminalServerFrameSchema,
  type TerminalClientFrame,
  type TerminalRecord,
  type TerminalServerFrame,
} from '@shared/terminal';
import { requestTerminalAttachment } from '@/use-query/terminal/use-attach-terminal';
import {
  subscribeTerminalDispose,
  subscribeTerminalRuntime,
  type TerminalDisposeScope,
} from '@/use-query/terminal/runtime-lifecycle';
import type { DesktopClipboardSelection } from '@shared/desktop/clipboard';
import {
  getShortcutBinding,
  matchShortcut,
  shortcutInputFromKeyboardEvent,
} from '@shared/shortcuts';
import { getRuntimeShortcutPreferences } from '@features/shortcuts';
import { isDesktopClipboardAvailable } from '@/desktop-rpc/clipboard';
import { readClipboardText, writeClipboardText } from '@/utils/clipboard';
import {
  formatTerminalPastePayload,
  readTerminalCopyOnSelect,
  resolveTerminalClipboardAction,
} from './terminal-clipboard';
import {
  resolveTerminalContrastRatio,
  resolveTerminalTheme,
  TERMINAL_FONT_FAMILY,
} from './terminal-theme';

type OrderedTerminalFrame = Exclude<TerminalServerFrame, { type: 'inputAccepted' }>;

interface QueuedTerminalFrame {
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
const encoder = new TextEncoder();
const clients = new Map<string, TerminalClientSession>();
let currentRuntime: string | undefined;
const clientKey = (record: Pick<TerminalRecord, 'runtimeId' | 'terminalId'>) =>
  `${record.runtimeId}:${record.terminalId}`;

export function activateTerminalRuntime(runtimeId: string): void {
  if (currentRuntime && currentRuntime !== runtimeId) disposeTerminalClients();
  currentRuntime = runtimeId;
}
subscribeTerminalRuntime(activateTerminalRuntime);
export function disposeTerminalClients(scope?: TerminalDisposeScope): void {
  if (!scope || (!scope.projectId && !scope.excludeProjectIds?.length)) {
    for (const client of clients.values()) client.dispose();
    clients.clear();
    return;
  }
  const excluded = scope.excludeProjectIds ? new Set(scope.excludeProjectIds) : undefined;
  for (const [key, client] of [...clients.entries()]) {
    const projectId = client.getSnapshot().record.projectId;
    const matches = scope.projectId
      ? projectId === scope.projectId
      : excluded
        ? !excluded.has(projectId)
        : true;
    if (!matches) continue;
    client.dispose();
    clients.delete(key);
  }
}
subscribeTerminalDispose(disposeTerminalClients);
export function forgetTerminalClient(
  record: Pick<TerminalRecord, 'runtimeId' | 'terminalId'>,
): void {
  const key = clientKey(record);
  clients.get(key)?.dispose();
  clients.delete(key);
}
export function reconcileTerminalClients(
  runtimeId: string,
  sessionId: string,
  terminals: readonly TerminalRecord[],
): void {
  for (const client of clients.values()) {
    const record = client.getSnapshot().record;
    if (record.runtimeId !== runtimeId || record.sessionId !== sessionId) continue;
    const next = terminals.find((item) => item.terminalId === record.terminalId);
    if (!next || next.state === 'closed') forgetTerminalClient(record);
  }
}
export function getTerminalClient(
  record: TerminalRecord,
  callbacks: TerminalClientCallbacks,
): TerminalClientSession {
  if (currentRuntime && currentRuntime !== record.runtimeId)
    throw new Error('TERMINAL_RUNTIME_CHANGED');
  const key = clientKey(record);
  const existing = clients.get(key);
  if (existing) return existing;
  if (clients.size >= terminalLimits.perRuntime) {
    for (const client of clients.values()) {
      // A replaced/disconnected hidden parser cannot answer the PTY any longer.
      // Free only its local resources; live hidden connections are never evicted.
      if (!client.canRetireDisconnected()) continue;
      forgetTerminalClient(client.getSnapshot().record);
      break;
    }
  }
  if (clients.size >= terminalLimits.perRuntime) throw new Error('TERMINAL_LIMIT');
  const client = new TerminalClientSession(record, callbacks);
  // Register synchronously, before opening xterm, requesting a ticket, or connecting.
  clients.set(key, client);
  return client;
}
if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => disposeTerminalClients());
}

export class TerminalClientSession {
  private snapshot: TerminalClientSnapshot;
  private readonly listeners = new Set<() => void>();
  private readonly container = document.createElement('div');
  private terminal?: Terminal;
  private fitAddon?: FitAddon;
  private webglAddon?: WebglAddon;
  private themeObserver?: MutationObserver;
  private clipboardListeners?: AbortController;
  private appliedTheme?: string;
  private socket?: WebSocket;
  private request?: AbortController;
  private view?: HTMLElement;
  private lease = 0;
  private epoch = 0;
  private attachmentId?: string;
  private sequence = 0;
  private inputSequence = 0;
  private commandSequence = 0;
  private readonly pendingInput = new Map<number, number>();
  private inputBytes = 0;
  private readonly pendingCommands = new Set<number>();
  private tail: Promise<void> = Promise.resolve();
  private queuedBytes = 0;
  private writable = false;
  private receivedSnapshot = false;
  private retryCount = 0;
  private timer?: ReturnType<typeof setTimeout>;
  private reconnectTimer?: ReturnType<typeof setTimeout>;
  private fitFrame = 0;
  private fitTimer?: ReturnType<typeof setTimeout>;
  private lastResize?: { cols: number; rows: number };
  private focusPending = false;

  constructor(
    record: TerminalRecord,
    private readonly callbacks: TerminalClientCallbacks,
  ) {
    this.snapshot = { phase: 'idle', record, inputUnconfirmed: false };
    this.container.className = 'terminal-client';
  }
  getSnapshot = (): TerminalClientSnapshot => this.snapshot;
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  canRetireDisconnected(): boolean {
    return (
      !this.view?.isConnected &&
      ['disconnected', 'failed', 'replaced', 'disposed'].includes(this.snapshot.phase) &&
      (!this.socket || this.socket.readyState >= 2)
    );
  }
  private closed(): void {
    this.callbacks.closed?.(this.snapshot.record);
    forgetTerminalClient(this.snapshot.record);
  }
  private publish(update: Partial<TerminalClientSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...update };
    for (const listener of this.listeners) listener();
  }
  attachView(view: HTMLElement): { release(): void; fit(): void; focus(): void } {
    if (this.snapshot.phase === 'disposed') throw new Error('TERMINAL_CLOSED');
    const lease = ++this.lease;
    this.view = view;
    view.append(this.container);
    this.syncTheme();
    const measure = (immediate = false) => {
      if (lease !== this.lease || !view.isConnected) return;
      const bounds = view.getBoundingClientRect();
      if (bounds.width <= 0 || bounds.height <= 0) return;
      if (!this.terminal) {
        this.terminal = new Terminal({
          allowProposedApi: true,
          cols: this.snapshot.record.cols,
          rows: this.snapshot.record.rows,
          scrollback: terminalLimits.scrollback,
          fontFamily: TERMINAL_FONT_FAMILY,
          fontSize: 13,
          lineHeight: 1.0,
          letterSpacing: 0,
          fontWeight: 'normal',
          fontWeightBold: 'bold',
          cursorStyle: 'block',
          cursorBlink: false,
          disableStdin: true,
          // Preserve authentic 24-bit truecolor in dark themes while keeping WCAG contrast in light theme.
          minimumContrastRatio: resolveTerminalContrastRatio(this.container),
          theme: resolveTerminalTheme(this.container),
        });
        this.fitAddon = new FitAddon();
        this.terminal.loadAddon(this.fitAddon);
        const unicode11Addon = new Unicode11Addon();
        this.terminal.loadAddon(unicode11Addon);
        this.terminal.unicode.activeVersion = '11';
        const isMacPlatform = /Mac|iPhone|iPad/.test(navigator.platform);
        this.terminal.loadAddon(
          new WebLinksAddon((event, uri) => {
            if (!(isMacPlatform ? event.metaKey : event.ctrlKey)) return;
            if (!/^https?:\/\//i.test(uri)) return;
            event.preventDefault();
            window.open(uri, '_blank', 'noopener,noreferrer');
          }),
        );
        this.terminal.open(this.container);
        try {
          const webglAddon = new WebglAddon();
          webglAddon.onContextLoss(() => {
            webglAddon.dispose();
            if (this.webglAddon === webglAddon) this.webglAddon = undefined;
            this.container.dataset.renderer = 'dom';
          });
          this.terminal.loadAddon(webglAddon);
          this.webglAddon = webglAddon;
          this.container.dataset.renderer = 'webgl';
        } catch (error) {
          this.container.dataset.renderer = 'dom';
          console.warn(
            '[terminal] WebGL renderer unavailable, falling back to DOM renderer:',
            error,
          );
        }
        if (typeof document !== 'undefined' && document.fonts?.ready) {
          void document.fonts.ready.then(() => {
            if (this.snapshot.phase !== 'disposed' && this.view?.isConnected && this.terminal) {
              this.scheduleFit(true);
            }
          });
        }
        const terminal = this.terminal;
        terminal.attachCustomKeyEventHandler((event) => {
          // Allow whitelisted framework shortcuts (Ctrl+`, Alt+\, and configured terminal.fullscreen)
          // to bypass xterm so they never emit raw escape bytes into the PTY.
          if (
            event.ctrlKey &&
            !event.metaKey &&
            !event.altKey &&
            !event.shiftKey &&
            event.code === 'Backquote'
          ) {
            return false;
          }
          if (
            event.altKey &&
            !event.ctrlKey &&
            !event.metaKey &&
            !event.shiftKey &&
            (event.code === 'Backslash' || event.key === '\\')
          ) {
            return false;
          }
          const prefs = getRuntimeShortcutPreferences();
          const fsBinding = getShortcutBinding(prefs, 'terminal.fullscreen');
          if (
            prefs.enabled &&
            fsBinding &&
            matchShortcut(
              shortcutInputFromKeyboardEvent(event),
              fsBinding,
              isMacPlatform ? 'mac' : 'other',
            )
          ) {
            return false;
          }
          return this.handleClipboardKey(terminal, event, isMacPlatform);
        });
        this.bindClipboardDomListeners(terminal);
        this.appliedTheme = document.documentElement.dataset.theme;
        this.themeObserver = new MutationObserver(() => this.syncTheme());
        this.themeObserver.observe(document.documentElement, {
          attributes: true,
          attributeFilter: ['data-theme'],
        });
        this.terminal.onData((data) => this.sendInput(data));
        this.terminal.onBinary((data) => this.sendBinary(data));
        void this.connect();
      }
      this.scheduleFit(immediate);
    };
    measure(true);
    return {
      fit: () => measure(false),
      focus: () => {
        if (lease === this.lease) this.focus();
      },
      release: () => {
        if (lease !== this.lease) return;
        ++this.lease;
        this.terminal?.blur();
        this.focusPending = false;
        this.view = undefined;
        clearTimeout(this.fitTimer);
        this.fitTimer = undefined;
        cancelAnimationFrame(this.fitFrame);
        this.container.remove();
        // Keep parser/WS active: disableStdin would also suppress DSR/DA responses.
      },
    };
  }
  private bindClipboardDomListeners(terminal: Terminal): void {
    this.clipboardListeners?.abort();
    const controller = new AbortController();
    this.clipboardListeners = controller;
    const { signal } = controller;

    // Intercept native paste events (including browser menu paste and non-Electron Linux
    // middle-click) before xterm.js wraps them unconditionally in \x1b[200~...\x1b[201~.
    this.container.addEventListener(
      'paste',
      (event) => {
        const text = event.clipboardData?.getData('text/plain');
        event.preventDefault();
        event.stopPropagation();
        if (text) this.pasteText(terminal, text);
      },
      { capture: true, signal },
    );

    // On Electron desktop, handle middle-click via main-process primary selection so Wayland
    // and X11 middle-click paste reliably without raw browser autoscroll or ^[[200~ leaks.
    this.container.addEventListener(
      'mousedown',
      (event) => {
        if (event.button !== 1 || event.defaultPrevented) return;
        if (!isDesktopClipboardAvailable()) return;
        event.preventDefault();
        terminal.focus();
        if (this.writable) this.pasteFromClipboard(terminal, 'selection');
      },
      { capture: true, signal },
    );

    // Copy-on-select: when enabled, releasing a mouse drag selection copies immediately.
    this.container.addEventListener(
      'mouseup',
      (event) => {
        if (event.button !== 0 || !readTerminalCopyOnSelect()) return;
        if (!terminal.hasSelection()) return;
        const text = terminal.getSelection();
        if (text) this.copyText(text);
      },
      { signal },
    );

    // Right-click copies active selection or pastes when nothing is selected (Shift+Right-Click
    // keeps the native context menu available for inspection).
    this.container.addEventListener(
      'contextmenu',
      (event) => {
        if (event.defaultPrevented || event.shiftKey) return;
        event.preventDefault();
        if (terminal.hasSelection()) {
          const text = terminal.getSelection();
          if (text) this.copyText(text);
          terminal.clearSelection();
          return;
        }
        terminal.focus();
        if (this.writable) this.pasteFromClipboard(terminal, 'clipboard');
      },
      { signal },
    );
  }
  private copyText(text: string): void {
    void writeClipboardText(text).catch((error) => {
      console.warn('[terminal] Clipboard copy failed:', error);
    });
  }
  private pasteText(terminal: Terminal, rawText: string): void {
    if (!rawText || !this.writable) return;
    const payload = formatTerminalPastePayload(rawText, {
      bracketedPasteMode: terminal.modes.bracketedPasteMode,
      bufferType: terminal.buffer.active.type,
    });
    if (!payload) return;
    terminal.scrollToBottom();
    this.sendInput(payload);
  }
  private pasteFromClipboard(terminal: Terminal, selection: DesktopClipboardSelection): void {
    if (!this.writable) return;
    const { epoch, lease } = this;
    void readClipboardText(selection)
      .then(({ text }) => {
        if (
          text &&
          epoch === this.epoch &&
          lease === this.lease &&
          this.writable &&
          (document.activeElement === terminal.textarea ||
            this.container.contains(document.activeElement))
        ) {
          this.pasteText(terminal, text);
        }
      })
      .catch((error) => {
        console.warn('[terminal] Clipboard paste failed:', error);
      });
  }
  private handleClipboardKey(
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
      if (text) this.copyText(text);
      if (!isMacPlatform && event.ctrlKey && !event.shiftKey && event.key.toLowerCase() === 'c') {
        terminal.clearSelection();
      }
    } else if (this.writable) {
      this.pasteFromClipboard(terminal, 'clipboard');
    }
    return false;
  }
  private syncTheme(): void {
    const theme = document.documentElement.dataset.theme;
    if (!this.terminal || !this.container.isConnected || this.appliedTheme === theme) return;
    this.terminal.options.theme = resolveTerminalTheme(this.container);
    this.terminal.options.minimumContrastRatio = resolveTerminalContrastRatio(this.container);
    this.appliedTheme = theme;
  }
  clear(): void {
    this.terminal?.clear();
  }
  focus(): void {
    const view = this.view;
    if (!view?.isConnected || view.getBoundingClientRect().width <= 0) return;
    if (this.snapshot.phase === 'connected') this.terminal?.focus();
    else {
      this.focusPending = true;
      view.focus({ preventScroll: true });
    }
  }
  acknowledgeInputWarning(): void {
    this.publish({ inputUnconfirmed: false });
  }
  reconnect(): void {
    if (!this.terminal || this.snapshot.phase === 'disposed') return;
    this.retryCount = 0;
    void this.connect();
  }
  private updateRecord(record: TerminalRecord): void {
    const own = this.snapshot.record;
    if (
      record.runtimeId !== own.runtimeId ||
      record.terminalId !== own.terminalId ||
      record.sessionId !== own.sessionId ||
      record.projectId !== own.projectId
    )
      throw new Error('TERMINAL_PROTOCOL');
    this.publish({ record });
    this.callbacks.receive(record);
  }
  private async connect(): Promise<void> {
    const epoch = ++this.epoch;
    clearTimeout(this.timer);
    clearTimeout(this.reconnectTimer);
    clearTimeout(this.fitTimer);
    this.fitTimer = undefined;
    cancelAnimationFrame(this.fitFrame);
    this.request?.abort();
    this.socket?.close();
    this.socket = undefined;
    this.writable = false;
    if (this.terminal) this.terminal.options.disableStdin = true;
    this.publish({
      phase: 'connecting',
      errorCode: undefined,
      inputUnconfirmed: this.abandonPendingInput(),
    });
    this.pendingCommands.clear();
    this.inputSequence = 0;
    this.commandSequence = 0;
    this.receivedSnapshot = false;
    this.attachmentId = undefined;
    this.lastResize = undefined;
    const request = new AbortController();
    this.request = request;
    this.timer = setTimeout(
      () => this.fail('TERMINAL_TIMEOUT', epoch),
      terminalLimits.snapshotTimeoutMs,
    );
    try {
      // Drain old xterm writes before resetting its parser for a new attachment.
      await this.tail;
      if (epoch !== this.epoch) return;
      const ticket = await requestTerminalAttachment(this.snapshot.record, request.signal);
      if (epoch !== this.epoch) return;
      const url = new URL(ticket.streamPath, window.location.href);
      url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
      const socket = new WebSocket(url, [ticket.protocol, `ticket.${ticket.ticket}`]);
      this.socket = socket;
      let pendingOutput: QueuedTerminalFrame | undefined;
      socket.onmessage = (event: MessageEvent<unknown>) => {
        if (epoch !== this.epoch) return;
        if (typeof event.data !== 'string') return this.fail('TERMINAL_PROTOCOL', epoch);
        const bytes = encoder.encode(event.data).byteLength;
        if (bytes > terminalLimits.snapshotBytes) return this.fail('TERMINAL_PROTOCOL', epoch);
        let frame: TerminalServerFrame;
        try {
          frame = terminalServerFrameSchema.parse(JSON.parse(event.data));
          if (frame.type !== 'snapshot' && bytes > terminalLimits.frameBytes)
            throw new Error('TERMINAL_PROTOCOL');
          if (frame.type === 'inputAccepted') {
            // An ordered socket can deliver the receipt before a pending xterm write completes.
            const pendingBytes = this.pendingInput.get(frame.inputSeq);
            if (
              this.snapshot.phase !== 'connected' ||
              !this.attachmentId ||
              frame.attachmentId !== this.attachmentId ||
              pendingBytes === undefined
            )
              throw new Error('TERMINAL_PROTOCOL');
            this.pendingInput.delete(frame.inputSeq);
            this.inputBytes -= pendingBytes;
            return;
          }
        } catch {
          return this.fail('TERMINAL_PROTOCOL', epoch);
        }
        if (
          this.queuedBytes + bytes >
          terminalLimits.snapshotBufferBytes + terminalLimits.liveBufferBytes
        )
          return this.fail('TERMINAL_SLOW_CONSUMER', epoch);
        this.queuedBytes += bytes;
        if (
          frame.type === 'output' &&
          pendingOutput?.frame.type === 'output' &&
          frame.attachmentId === pendingOutput.frame.attachmentId &&
          frame.seq === (pendingOutput.lastOutputSeq ?? pendingOutput.frame.seq) + 1 &&
          pendingOutput.bytes + bytes <= terminalLimits.frameBytes
        ) {
          pendingOutput.frame.data += frame.data;
          pendingOutput.lastOutputSeq = frame.seq;
          pendingOutput.bytes += bytes;
          return;
        }
        // A control frame or noncontiguous data ends the batch. ACK only after xterm parses it.
        const queued: QueuedTerminalFrame = { frame, bytes };
        pendingOutput = frame.type === 'output' ? queued : undefined;
        this.tail = this.tail
          .then(async () => {
            if (pendingOutput === queued) pendingOutput = undefined;
            if (epoch === this.epoch) await this.consume(queued.frame, epoch, queued.lastOutputSeq);
          })
          .catch(() => this.fail('TERMINAL_PROTOCOL', epoch))
          .finally(() => {
            this.queuedBytes -= queued.bytes;
          });
      };
      socket.onerror = () => {
        /* onclose owns recovery; no input is retried. */
      };
      socket.onclose = (event) => {
        if (epoch !== this.epoch || this.snapshot.phase === 'disposed') return;
        if (event.reason === 'TERMINAL_CLOSED') {
          this.closed();
          return;
        }
        const disconnectedEpoch = ++this.epoch;
        clearTimeout(this.timer);
        this.writable = false;
        if (this.terminal) this.terminal.options.disableStdin = true;
        const replaced = event.reason === 'TERMINAL_REPLACED' || this.snapshot.phase === 'replaced';
        const stopped =
          event.reason.startsWith('TERMINAL_') && event.reason !== 'TERMINAL_CONNECTION_LOST';
        this.publish({
          phase: replaced
            ? 'replaced'
            : stopped || this.snapshot.phase === 'failed'
              ? 'failed'
              : 'disconnected',
          errorCode: stopped ? event.reason : this.snapshot.errorCode,
          inputUnconfirmed: this.abandonPendingInput(),
        });
        if (
          !replaced &&
          this.snapshot.phase !== 'failed' &&
          this.retryCount < 3 &&
          this.snapshot.record.state !== 'closed'
        ) {
          const delay = 500 * 2 ** this.retryCount++;
          this.reconnectTimer = setTimeout(() => {
            if (disconnectedEpoch === this.epoch) void this.connect();
          }, delay);
        }
      };
    } catch (error) {
      if (epoch !== this.epoch) return;
      const code =
        error && typeof error === 'object' && 'code' in error && typeof error.code === 'string'
          ? error.code
          : 'TERMINAL_CONNECTION_FAILED';
      if (code === 'TERMINAL_CLOSED' || code === 'TERMINAL_NOT_FOUND') {
        this.closed();
        return;
      }
      this.fail(code, epoch);
      if (code === 'TERMINAL_RUNTIME_CHANGED') void this.callbacks.refreshRuntime();
    }
  }
  private async write(data: string): Promise<void> {
    const terminal = this.terminal;
    if (!terminal) throw new Error('TERMINAL_PROTOCOL');
    await new Promise<void>((resolve) => terminal.write(data, resolve));
  }
  private async consume(
    frame: OrderedTerminalFrame,
    epoch: number,
    lastOutputSeq?: number,
  ): Promise<void> {
    if (frame.type === 'error') {
      if (frame.code === 'TERMINAL_CLOSED') this.closed();
      else if (frame.code === 'TERMINAL_REPLACED') {
        this.publish({ phase: 'replaced', errorCode: frame.code });
        this.writable = false;
        if (this.terminal) this.terminal.options.disableStdin = true;
        this.socket?.close(1000, 'TERMINAL_REPLACED');
      } else this.fail(frame.code, epoch);
      return;
    }
    if (frame.type === 'snapshot') {
      if (this.receivedSnapshot || !this.terminal) throw new Error('TERMINAL_PROTOCOL');
      this.receivedSnapshot = true;
      this.attachmentId = frame.attachmentId;
      this.sequence = frame.seq;
      this.updateRecord(frame.terminal);
      this.publish({ phase: 'restoring' });
      this.terminal.options.disableStdin = true;
      this.terminal.reset();
      this.terminal.resize(frame.terminal.cols, frame.terminal.rows);
      await this.write(frame.screen);
      if (epoch !== this.epoch) return;
      this.terminal.options.disableStdin = false;
      this.send({ type: 'ready', attachmentId: frame.attachmentId, seq: frame.seq });
      return;
    }
    if (!this.attachmentId || frame.attachmentId !== this.attachmentId)
      throw new Error('TERMINAL_PROTOCOL');
    if (frame.type === 'readyAccepted') {
      if (this.snapshot.phase !== 'restoring') throw new Error('TERMINAL_PROTOCOL');
      clearTimeout(this.timer);
      this.updateRecord(frame.terminal);
      this.retryCount = 0;
      this.writable = frame.writable;
      if (this.terminal) this.terminal.options.disableStdin = !this.writable;
      this.publish({ phase: 'connected', errorCode: undefined });
      this.scheduleFit(true);
      if (
        this.focusPending &&
        this.view &&
        (document.activeElement === this.view || this.view.contains(document.activeElement))
      )
        this.focus();
      this.focusPending = false;
      return;
    }
    if (frame.type === 'commandResult') {
      if (!this.pendingCommands.delete(frame.commandSeq)) throw new Error('TERMINAL_PROTOCOL');
      if (!frame.ok) this.lastResize = undefined;
      return;
    }
    if (this.snapshot.phase !== 'connected' || frame.seq !== this.sequence + 1)
      throw new Error('TERMINAL_PROTOCOL');
    if (frame.type === 'output') await this.write(frame.data);
    else if (frame.type === 'resized') this.terminal?.resize(frame.cols, frame.rows);
    else if (frame.type === 'state') {
      this.updateRecord(frame.terminal);
      if (!['running', 'starting'].includes(frame.terminal.state)) {
        this.writable = false;
        if (this.terminal) this.terminal.options.disableStdin = true;
      }
    }
    if (epoch !== this.epoch) return;
    this.sequence = lastOutputSeq ?? frame.seq;
    this.send({ type: 'outputAck', attachmentId: this.attachmentId, seq: this.sequence });
    if (frame.type === 'state' && frame.terminal.state === 'closed')
      forgetTerminalClient(frame.terminal);
  }
  private send(frame: TerminalClientFrame): boolean {
    const socket = this.socket;
    if (!socket || socket.readyState !== WebSocket.OPEN) return false;
    const data = JSON.stringify(frame);
    if (
      encoder.encode(data).byteLength > terminalLimits.frameBytes ||
      socket.bufferedAmount > terminalLimits.liveBufferBytes
    ) {
      this.fail('TERMINAL_SLOW_CONSUMER', this.epoch);
      return false;
    }
    try {
      socket.send(data);
      return true;
    } catch {
      this.fail('TERMINAL_CONNECTION_LOST', this.epoch);
      return false;
    }
  }
  isWritable(): boolean {
    return this.writable && this.snapshot.phase === 'connected' && Boolean(this.attachmentId);
  }
  writeInput(data: string): boolean {
    if (!data || !this.isWritable()) return false;
    this.sendInput(data);
    return true;
  }
  waitUntilWritable(
    signal?: AbortSignal,
    timeoutMs = 15_000,
  ): Promise<'writable' | 'aborted' | 'timeout' | 'failed'> {
    if (this.isWritable()) return Promise.resolve('writable');
    if (signal?.aborted) return Promise.resolve('aborted');
    const isTerminalDead = () =>
      ['failed', 'disposed', 'replaced'].includes(this.snapshot.phase) ||
      ['exited', 'closed', 'closing', 'failed', 'cleanup-failed'].includes(
        this.snapshot.record.state,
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
  private sendInput(data: string): void {
    if (!data || !this.writable || this.snapshot.phase !== 'connected' || !this.attachmentId)
      return;
    for (const frame of splitTerminalInput(data, this.attachmentId, this.inputSequence + 1)) {
      const bytes = encoder.encode(frame.payload.data).byteLength;
      if (!this.reserveInput(frame.inputSeq, bytes) || !this.send(frame)) return;
      this.inputSequence = frame.inputSeq;
    }
  }
  private sendBinary(data: string): void {
    if (!this.writable || this.snapshot.phase !== 'connected' || !this.attachmentId) return;
    for (let offset = 0; offset < data.length; offset += terminalLimits.inputBytes) {
      const chunk = data.slice(offset, offset + terminalLimits.inputBytes);
      const inputSeq = this.inputSequence + 1;
      if (
        !this.reserveInput(inputSeq, chunk.length) ||
        !this.send({
          type: 'input',
          attachmentId: this.attachmentId,
          inputSeq,
          payload: { encoding: 'binary', base64: btoa(chunk) },
        })
      )
        return;
      this.inputSequence = inputSeq;
    }
  }
  private abandonPendingInput(): boolean {
    const unconfirmed = this.snapshot.inputUnconfirmed || this.pendingInput.size > 0;
    this.pendingInput.clear();
    this.inputBytes = 0;
    return unconfirmed;
  }
  private reserveInput(sequence: number, bytes: number): boolean {
    if (this.inputBytes + bytes > terminalLimits.liveBufferBytes) {
      this.fail('TERMINAL_SLOW_CONSUMER', this.epoch);
      return false;
    }
    this.pendingInput.set(sequence, bytes);
    this.inputBytes += bytes;
    return true;
  }
  private runFit(): void {
    if (
      !this.view?.isConnected ||
      this.snapshot.phase !== 'connected' ||
      !this.attachmentId ||
      !this.writable
    )
      return;
    const bounds = this.view.getBoundingClientRect();
    if (bounds.width <= 0 || bounds.height <= 0 || document.hidden) return;
    const proposed = this.fitAddon?.proposeDimensions();
    if (!proposed || !Number.isFinite(proposed.cols) || !Number.isFinite(proposed.rows)) return;
    const cols = Math.max(terminalLimits.minCols, Math.min(terminalLimits.maxCols, proposed.cols));
    const rows = Math.max(terminalLimits.minRows, Math.min(terminalLimits.maxRows, proposed.rows));
    if (this.lastResize?.cols === cols && this.lastResize.rows === rows) return;
    if (this.terminal?.cols === cols && this.terminal.rows === rows) return;
    const commandSeq = ++this.commandSequence;
    this.pendingCommands.add(commandSeq);
    if (this.send({ type: 'resize', attachmentId: this.attachmentId, commandSeq, cols, rows }))
      this.lastResize = { cols, rows };
  }
  private scheduleFit(immediate = false): void {
    clearTimeout(this.fitTimer);
    this.fitTimer = undefined;
    cancelAnimationFrame(this.fitFrame);
    if (immediate || !this.lastResize) {
      this.fitFrame = requestAnimationFrame(() => this.runFit());
      return;
    }
    this.fitTimer = setTimeout(() => {
      this.fitTimer = undefined;
      this.fitFrame = requestAnimationFrame(() => this.runFit());
    }, 50);
  }
  private fail(code: string, epoch: number): void {
    if (epoch !== this.epoch || this.snapshot.phase === 'disposed') return;
    ++this.epoch;
    clearTimeout(this.timer);
    clearTimeout(this.reconnectTimer);
    this.request?.abort();
    this.writable = false;
    if (this.terminal) this.terminal.options.disableStdin = true;
    this.publish({
      phase: 'failed',
      errorCode: code,
      inputUnconfirmed: this.abandonPendingInput(),
    });
    this.socket?.close(1000, code.slice(0, 80));
  }
  dispose(): void {
    if (this.snapshot.phase === 'disposed') return;
    ++this.epoch;
    clearTimeout(this.timer);
    clearTimeout(this.reconnectTimer);
    clearTimeout(this.fitTimer);
    this.fitTimer = undefined;
    cancelAnimationFrame(this.fitFrame);
    this.request?.abort();
    this.socket?.close();
    this.clipboardListeners?.abort();
    this.clipboardListeners = undefined;
    this.themeObserver?.disconnect();
    this.webglAddon?.dispose();
    this.webglAddon = undefined;
    this.terminal?.dispose();
    this.container.remove();
    this.view = undefined;
    this.pendingInput.clear();
    this.pendingCommands.clear();
    this.publish({ phase: 'disposed' });
    this.listeners.clear();
  }
}
