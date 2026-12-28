/**
 * @file 持有人工终端的有界 headless 屏幕、OSC 语义监听与双坐标系结构化读屏原语。
 * @implementation 使用 @xterm/headless 内置 parser.registerOscHandler 消费 OSC 133/633/7，提供钳制后的 1-based 光标、modes 状态、轻量视口指纹、密码/交互提示检测及 viewport/tail 双坐标系空行折叠。
 * @updated 2026-12-28T12:52:00-08:00
 */
import headless from '@xterm/headless';
import { SerializeAddon } from '@xterm/addon-serialize';
import { Unicode11Addon } from '@xterm/addon-unicode11';
import { terminalLimits } from '#shared/terminal.js';
import type {
  TerminalBufferType,
  TerminalCursorPosition,
  TerminalModesSnapshot,
  TerminalOscState,
  TerminalScreenView,
} from '#shared/terminal/agent.js';
import { TerminalOscTracker } from './agent/osc-tracker.js';
import { isInteractiveInputPrompt, isSensitivePasswordPrompt } from './agent/prompt-detector.js';

export interface TerminalReadScreenOptions {
  readonly view?: TerminalScreenView;
  readonly maxLines?: number;
}

export interface TerminalScreenSnapshotData {
  readonly bufferType: TerminalBufferType;
  readonly cols: number;
  readonly rows: number;
  readonly cursor: TerminalCursorPosition;
  readonly osc: TerminalOscState;
  readonly awaitingPasswordPrompt: boolean;
  readonly awaitingInputPrompt: boolean;
  readonly totalLines: number;
  readonly returnedLines: number;
  readonly collapsedBlankLines: number;
  readonly truncated: boolean;
  readonly rawText: string;
  readonly text: string;
}

const DEFAULT_MAX_LINES = 120;
const HARD_MAX_LINES = 500;
const MIN_COLLAPSE_RUN = 3;

function foldBlankRuns(
  lines: readonly string[],
  mode: TerminalScreenView,
  rowOffset = 0,
): { readonly text: string; readonly collapsedBlankLines: number } {
  const out: string[] = [];
  let collapsedBlankLines = 0;
  let index = 0;

  while (index < lines.length) {
    if (lines[index] !== '') {
      out.push(lines[index] ?? '');
      index++;
      continue;
    }

    let runEnd = index;
    while (runEnd < lines.length && lines[runEnd] === '') {
      runEnd++;
    }
    const runLength = runEnd - index;
    if (runLength >= MIN_COLLAPSE_RUN) {
      collapsedBlankLines += runLength;
      if (mode === 'viewport') {
        out.push(`... [rows ${rowOffset + index + 1}..${rowOffset + runEnd} blank] ...`);
      } else {
        out.push(`... (${runLength} blank lines) ...`);
      }
    } else {
      for (let i = index; i < runEnd; i++) out.push('');
    }
    index = runEnd;
  }

  return { text: out.join('\n'), collapsedBlankLines };
}

export class TerminalScreen {
  private readonly terminal: InstanceType<typeof headless.Terminal>;
  private readonly serializer = new SerializeAddon();
  private readonly oscTracker = new TerminalOscTracker();

  constructor(cols: number, rows: number) {
    this.terminal = new headless.Terminal({
      cols,
      rows,
      scrollback: terminalLimits.scrollback,
      allowProposedApi: true,
    });
    this.terminal.loadAddon(this.serializer);
    const unicode11 = new Unicode11Addon();
    this.terminal.loadAddon(unicode11);
    this.terminal.unicode.activeVersion = '11';

    for (const ident of [7, 133, 633] as const) {
      this.terminal.parser.registerOscHandler(ident, (data) => {
        this.oscTracker.handleOsc(ident, data);
        return false;
      });
    }
  }

  write(data: string): Promise<void> {
    return new Promise<void>((resolve) => {
      this.terminal.write(data, resolve);
    });
  }

  resize(cols: number, rows: number): void {
    this.terminal.resize(cols, rows);
  }

  serialize(): string {
    return this.serializer.serialize();
  }

  bufferType(): TerminalBufferType {
    return this.terminal.buffer.active.type === 'alternate' ? 'alternate' : 'normal';
  }

  oscState(): TerminalOscState {
    return this.oscTracker.snapshot();
  }

  readModes(): TerminalModesSnapshot {
    return {
      bracketedPasteMode: this.terminal.modes.bracketedPasteMode,
      applicationCursorKeysMode: this.terminal.modes.applicationCursorKeysMode,
    };
  }

  cursorPosition(): TerminalCursorPosition {
    const buffer = this.terminal.buffer.active;
    const cols = Math.max(1, this.terminal.cols);
    const rows = Math.max(1, this.terminal.rows);
    return {
      row: Math.min(rows, Math.max(1, buffer.cursorY + 1)),
      col: Math.min(cols, Math.max(1, buffer.cursorX + 1)),
    };
  }

  cursorLinePrefix(): string {
    const buffer = this.terminal.buffer.active;
    const lineIndex = buffer.baseY + buffer.cursorY;
    const line = buffer.getLine(lineIndex);
    if (!line) return '';
    const endCol = Math.min(this.terminal.cols, Math.max(0, buffer.cursorX));
    return line.translateToString(false, 0, endCol);
  }

  isAwaitingPasswordPrompt(): boolean {
    return isSensitivePasswordPrompt({
      cursorLinePrefix: this.cursorLinePrefix(),
      bufferType: this.bufferType(),
      commandPhase: this.oscTracker.snapshot().phase,
    });
  }

  isAwaitingInputPrompt(): boolean {
    return isInteractiveInputPrompt({
      cursorLinePrefix: this.cursorLinePrefix(),
      bufferType: this.bufferType(),
      commandPhase: this.oscTracker.snapshot().phase,
    });
  }

  viewportFingerprint(): string {
    const buffer = this.terminal.buffer.active;
    const start = Math.max(0, buffer.baseY);
    const end = Math.min(buffer.length, start + this.terminal.rows);
    const lines: string[] = [];
    for (let i = start; i < end; i++) {
      lines.push((buffer.getLine(i)?.translateToString(true) ?? '').trimEnd());
    }
    const cursor = this.cursorPosition();
    return `${buffer.type}|${buffer.baseY}|${cursor.row}:${cursor.col}|${lines.join('\n')}`;
  }

  readSnapshot(options: TerminalReadScreenOptions = {}): TerminalScreenSnapshotData {
    const buffer = this.terminal.buffer.active;
    const bufferType = this.bufferType();
    const cols = this.terminal.cols;
    const rows = this.terminal.rows;
    const cursor = this.cursorPosition();
    const osc = this.oscTracker.snapshot();
    const promptInput = {
      cursorLinePrefix: this.cursorLinePrefix(),
      bufferType,
      commandPhase: osc.phase,
    };
    const awaitingPasswordPrompt = isSensitivePasswordPrompt(promptInput);
    const awaitingInputPrompt = !awaitingPasswordPrompt && isInteractiveInputPrompt(promptInput);
    const maxLines = Math.max(1, Math.min(HARD_MAX_LINES, options.maxLines ?? DEFAULT_MAX_LINES));
    const view: TerminalScreenView =
      options.view ?? (bufferType === 'alternate' ? 'viewport' : 'tail');

    if (view === 'viewport') {
      const start = Math.max(0, buffer.baseY);
      const end = Math.min(buffer.length, start + rows);
      const lines: string[] = [];
      for (let i = start; i < end; i++) {
        lines.push((buffer.getLine(i)?.translateToString(true) ?? '').trimEnd());
      }
      const sliced = lines.length > maxLines ? lines.slice(-maxLines) : lines;
      const rowOffset = lines.length - sliced.length;
      const folded = foldBlankRuns(sliced, 'viewport', rowOffset);
      return {
        bufferType,
        cols,
        rows,
        cursor,
        osc,
        awaitingPasswordPrompt,
        awaitingInputPrompt,
        totalLines: lines.length,
        returnedLines: sliced.length,
        collapsedBlankLines: folded.collapsedBlankLines,
        truncated: lines.length > sliced.length,
        rawText: sliced.join('\n'),
        text: folded.text,
      };
    }

    const lines: string[] = [];
    for (let i = 0; i < buffer.length; i++) {
      lines.push((buffer.getLine(i)?.translateToString(true) ?? '').trimEnd());
    }
    while (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
    const sliced = lines.length > maxLines ? lines.slice(-maxLines) : lines;
    const folded = foldBlankRuns(sliced, 'tail');
    return {
      bufferType,
      cols,
      rows,
      cursor,
      osc,
      awaitingPasswordPrompt,
      awaitingInputPrompt,
      totalLines: lines.length,
      returnedLines: sliced.length,
      collapsedBlankLines: folded.collapsedBlankLines,
      truncated: lines.length > sliced.length,
      rawText: sliced.join('\n'),
      text: folded.text,
    };
  }

  dispose(): void {
    this.terminal.dispose();
  }
}
