/**
 * @file 为 xterm 解析工作台主题及 ANSI 色板。
 * @implementation 提供经典亮色与 TokyoNight 暗色 ANSI 色板及 Nerd Font 字体栈，并将工作台的表面、文字和选区颜色动态映射到 xterm。
 * @updated 2026-12-23T22:05:00-08:00
 */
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
const lightAnsi = {
  black: '#24292f',
  red: '#cf222e',
  green: '#116329',
  yellow: '#4d2d00',
  blue: '#0969da',
  magenta: '#8250df',
  cyan: '#1b7c83',
  white: '#6e7781',
  brightBlack: '#57606a',
  brightRed: '#a40e26',
  brightGreen: '#1a7f37',
  brightYellow: '#633c01',
  brightBlue: '#218bff',
  brightMagenta: '#bf3989',
  brightCyan: '#3192aa',
  brightWhite: '#afb8c1',
} satisfies ITheme;

export const TERMINAL_FONT_FAMILY =
  '"JetBrainsMono Nerd Font", "MesloLGS NF", "FiraCode Nerd Font", "JetBrains Mono", "Cascadia Code", "SF Mono", Menlo, Consolas, monospace';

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

export function resolveTerminalContrastRatio(container: HTMLElement): number {
  return getComputedStyle(container).colorScheme === 'dark' ? 1 : 4.5;
}

export function resolveTerminalTheme(container: HTMLElement): ITheme {
  const style = getComputedStyle(container);
  return {
    ...(style.colorScheme === 'dark' ? darkAnsi : lightAnsi),
    background: style.backgroundColor,
    foreground: style.color,
    cursor: style.color,
    cursorAccent: style.backgroundColor,
    selectionBackground: style.getPropertyValue('--ui-selected').trim() || undefined,
    selectionForeground: style.getPropertyValue('--ui-selected-foreground').trim() || undefined,
  };
}
