/**
 * @file 为 xterm 解析工作台主题及 ANSI 色板。
 * @implementation 提供 TokyoNight 暗色终端画布与完整 ANSI 色板及严格等宽 Nerd Font Mono 字体栈，避免浅色工作台下暗色 TUI 透明背景割裂。
 * @updated 2027-01-01T03:07:32+08:00
 */
import { activeTerminalColors } from '@/theme/plugin-themes';
import type { ITheme } from '@xterm/xterm';

/*!
 * ANSI palette from Oh-DSH, plugins/panel-controls/src/terminal/terminal-theme.ts.
 *
 * MIT License
 *
 * Copyright (c) 2026 Oh-DSH contributors
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */
export const TERMINAL_FONT_FAMILY =
  '"JetBrainsMono Nerd Font Mono", "JetBrainsMono Nerd Font", "MesloLGS NF", "FiraCode Nerd Font Mono", "FiraCode Nerd Font", "JetBrains Mono", "Cascadia Code", "SF Mono", Menlo, Consolas, monospace';

const darkAnsi = {
  black: '#15161e',
  red: '#f7768e',
  green: '#9ece6a',
  yellow: '#e0af68',
  blue: '#7aa2f7',
  magenta: '#bb9af7',
  cyan: '#7dcfff',
  white: '#a9b1d6',
  brightBlack: '#414868',
  brightRed: '#f7768e',
  brightGreen: '#9ece6a',
  brightYellow: '#e0af68',
  brightBlue: '#7aa2f7',
  brightMagenta: '#bb9af7',
  brightCyan: '#7dcfff',
  brightWhite: '#c0caf5',
} satisfies ITheme;

export const TOKYO_NIGHT_SURFACE = {
  background: '#1a1b26',
  foreground: '#c0caf5',
  cursor: '#c0caf5',
  cursorAccent: '#1a1b26',
  selectionBackground: '#33467c',
  selectionForeground: '#c0caf5',
} as const;

/** Terminal surface uses a fixed dark TokyoNight palette independent of host data-theme. */
export const TERMINAL_THEME_IS_DYNAMIC = false;

export function resolveTerminalContrastRatio(_container?: HTMLElement): number {
  return 1;
}

export function resolveTerminalTheme(_container?: HTMLElement): ITheme {
  return {
    ...darkAnsi,
    ...TOKYO_NIGHT_SURFACE,
    ...activeTerminalColors(),
  };
}
