/**
 * @file 持有人工终端的有界 headless 屏幕。
 * @implementation 使用同代 xterm、Unicode11Addon 与 SerializeAddon 恢复屏幕，并从 active buffer 提取剥离 ANSI 控制码的纯文本快照（支持 tail 与 TUI viewport）。
 * @updated 2026-12-24T18:12:00+08:00
 */
import headless from '@xterm/headless';
import { SerializeAddon } from '@xterm/addon-serialize';
import { Unicode11Addon } from '@xterm/addon-unicode11';
import { terminalLimits } from '#shared/terminal.js';

export type TerminalScreenView = 'tail' | 'viewport';

export interface TerminalReadScreenOptions {
  readonly view?: TerminalScreenView;
  readonly maxLines?: number;
}

export interface TerminalScreenText {
  readonly bufferType: 'normal' | 'alternate';
  readonly cols: number;
  readonly rows: number;
  readonly totalLines: number;
  readonly returnedLines: number;
  readonly truncated: boolean;
  readonly text: string;
}

const DEFAULT_MAX_LINES = 120;
const HARD_MAX_LINES = 500;

export class TerminalScreen {
  private readonly terminal: InstanceType<typeof headless.Terminal>;
  private readonly serializer = new SerializeAddon();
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
  }
  write(data: string): Promise<void> {
    return new Promise((resolve) => this.terminal.write(data, resolve));
  }
  resize(cols: number, rows: number): void {
    this.terminal.resize(cols, rows);
  }
  serialize(): string {
    return this.serializer.serialize();
  }
  readText(options: TerminalReadScreenOptions = {}): TerminalScreenText {
    const buffer = this.terminal.buffer.active;
    const bufferType: 'normal' | 'alternate' =
      buffer.type === 'alternate' ? 'alternate' : 'normal';
    const cols = this.terminal.cols;
    const rows = this.terminal.rows;
    const maxLines = Math.max(1, Math.min(HARD_MAX_LINES, options.maxLines ?? DEFAULT_MAX_LINES));
    const view: TerminalScreenView =
      options.view ?? (bufferType === 'alternate' ? 'viewport' : 'tail');

    if (view === 'viewport') {
      const start = Math.max(0, buffer.baseY);
      const end = Math.min(buffer.length, start + rows);
      const lines: string[] = [];
      for (let i = start; i < end; i++) {
        lines.push(buffer.getLine(i)?.translateToString(true) ?? '');
      }
      while (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
      const sliced = lines.length > maxLines ? lines.slice(-maxLines) : lines;
      return {
        bufferType,
        cols,
        rows,
        totalLines: lines.length,
        returnedLines: sliced.length,
        truncated: lines.length > sliced.length,
        text: sliced.join('\n'),
      };
    }

    const lines: string[] = [];
    for (let i = 0; i < buffer.length; i++) {
      lines.push(buffer.getLine(i)?.translateToString(true) ?? '');
    }
    while (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
    const sliced = lines.length > maxLines ? lines.slice(-maxLines) : lines;
    return {
      bufferType,
      cols,
      rows,
      totalLines: lines.length,
      returnedLines: sliced.length,
      truncated: lines.length > sliced.length,
      text: sliced.join('\n'),
    };
  }
  dispose(): void {
    this.terminal.dispose();
  }
}
