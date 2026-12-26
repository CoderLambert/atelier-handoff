/**
 * @file 定义共享人工终端 MCP 工具的常量、Zod 参数校验 Schema 与宿主接口类型。
 * @implementation 供 terminal/validation、terminal/read-tools 与 terminal/input-tool 共享，无运行时副作用。
 * @updated 2026-12-26T07:52:00-06:00
 */
import { z } from 'zod';
import { TERMINAL_NAMED_KEYS, type AgentTerminalListItem } from '#shared/terminal/agent.js';
import type { RunMcpToolHost, TerminalToolService } from '../types.js';

export const READ_ONLY_TERMINAL_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

export const WRITE_TERMINAL_ANNOTATIONS = {
  readOnlyHint: false,
  destructiveHint: true,
  idempotentHint: false,
  openWorldHint: true,
} as const;

export const MAX_OUTPUT_CHARS = 24_000;
export const MAX_INPUT_ACTIONS = 20;
export const MAX_INPUT_BYTES = 16 * 1024;
export const MAX_KEY_REPEAT = 50;
export const MAX_BATCH_TOTAL_KEYSTROKES = 100;
export const MAX_TEXT_CHAR_DELAY_MS = 200;
export const MAX_TEXT_TOTAL_TYPING_DELAY_MS = 10_000;
export const MAX_TIMEOUT_MS = 300_000;
export const DEFAULT_WAIT_ANY_TIMEOUT_MS = 30_000;
export const MAX_WAIT_ANY_TARGETS = 8;
export const MAX_PATTERNS = 8;
export const MAX_PATTERN_LENGTH = 200;
const NAMED_KEY_SET = new Set<string>(TERMINAL_NAMED_KEYS);
const CTRL_KEY_REGEX = /^Ctrl\+([A-Za-z[\]\\])$/;
const ALT_KEY_REGEX = /^Alt\+([\x20-\x7e])$/;

export function isValidKeyToken(key: string): boolean {
  if (NAMED_KEY_SET.has(key)) return true;
  if (CTRL_KEY_REGEX.test(key) || ALT_KEY_REGEX.test(key)) return true;
  const points = Array.from(key);
  if (points.length === 1) {
    const code = key.codePointAt(0) ?? 0;
    return code >= 0x20 && code !== 0x7f;
  }
  return false;
}

export const terminalInputActionSchema = z.discriminatedUnion('type', [
  z
    .object({
      type: z.literal('text'),
      value: z.string().min(1).max(MAX_INPUT_BYTES),
      delayMs: z
        .number()
        .int()
        .min(0)
        .max(MAX_TEXT_CHAR_DELAY_MS)
        .optional()
        .describe(
          'Optional per-character typing delay in ms (1..200) to type one character at a time (useful for modal TUI / vim command sequences).',
        ),
      appendEnter: z
        .boolean()
        .optional()
        .describe(
          'Append Enter (\r) atomically after typing value so shell commands execute in one action without risking a missed Enter.',
        ),
    })
    .describe(
      'Type raw unbracketed keystrokes (NOT bracketed paste). For shell commands, pass appendEnter=true to send text and Enter atomically.',
    ),
  z
    .object({
      type: z.literal('paste'),
      value: z.string().min(1).max(MAX_INPUT_BYTES),
    })
    .describe(
      'Paste literal text (wrapped in bracketed paste \x1b[200~...\x1b[201~ when bracketedPasteMode is enabled so TUI shortcuts and auto-indent are not triggered).',
    ),
  z
    .object({
      type: z.literal('key'),
      key: z
        .string()
        .min(1)
        .max(16)
        .describe(
          'Single keystroke: named keys (Enter, Escape, Tab, Shift+Tab, Backspace, Alt+Backspace, Delete, Up/Down/Left/Right, Ctrl/Alt+Arrows, Home/End, PageUp/PageDown, Space, F1..F12), Ctrl+A..Z / Ctrl+[ / Ctrl+\\ / Ctrl+] / Alt+<char> chords, or any single printable character (e.g. "G", "o", "j", "q", ":") for vim/TUI normal-mode commands.',
        ),
      repeat: z
        .number()
        .int()
        .min(1)
        .max(MAX_KEY_REPEAT)
        .optional()
        .describe(
          'Optional repeat count (1..50, default 1; total keystrokes across the batch capped at 100).',
        ),
    })
    .describe(
      'Send a single keystroke (or repeated keystrokes) with automatic inter-key spacing (15ms) and DECCKM encoding.',
    ),
  z
    .object({
      type: z.literal('wait'),
      ms: z.number().int().min(50).max(5_000),
    })
    .describe('Pause between actions in milliseconds (50..5000).'),
]);

export const terminalWaitAnyTargetSchema = z.object({
  terminalId: z.uuid().describe('Target terminal ID in the current session.'),
  waitForIdle: z
    .boolean()
    .optional()
    .describe(
      'Override top-level waitForIdle for this terminal (avoid setting true on non-OSC long-running dev servers or TUIs).',
    ),
  pattern: z
    .string()
    .min(1)
    .max(MAX_PATTERN_LENGTH)
    .optional()
    .describe('Override top-level pattern/patterns for this terminal.'),
  patterns: z
    .array(z.string().min(1).max(MAX_PATTERN_LENGTH))
    .min(1)
    .max(MAX_PATTERNS)
    .optional()
    .describe('Override top-level pattern/patterns with 1..8 patterns for this terminal.'),
  isRegex: z.boolean().optional().describe('Override top-level isRegex for this terminal.'),
  maxSilenceMs: z
    .number()
    .int()
    .min(1_000)
    .max(120_000)
    .optional()
    .describe('Override top-level maxSilenceMs (1000..120000) for this terminal.'),
  sinceHash: z
    .string()
    .min(6)
    .max(64)
    .optional()
    .describe(
      'Previous screenHash for this terminal; skips stale initial pattern matches on unchanged screens and suppresses duplicate text.',
    ),
});

export function toCompactOtherTerminal(item: AgentTerminalListItem) {
  return {
    terminalId: item.terminalId,
    ...(item.title ? { title: item.title } : {}),
    shellName: item.shellName,
    state: item.state,
    commandPhase: item.commandPhase,
    lastExitCode: item.lastExitCode,
    exitCode: item.exitCode,
    awaitingPasswordPrompt: item.awaitingPasswordPrompt,
    ...(item.awaitingInputPrompt ? { awaitingInputPrompt: true } : {}),
  };
}

export type TerminalToolHost = Pick<
  RunMcpToolHost,
  'run' | 'projectId' | 'allowed' | 'isPluginEnabled' | 'verifyCurrent' | 'toolSignal'
> & {
  readonly native?: boolean;
  readonly getCurrentRun?: RunMcpToolHost['getCurrentRun'];
  readonly verifyDispatch?: RunMcpToolHost['verifyDispatch'];
  readonly approve?: RunMcpToolHost['approve'];
  readonly getTool?: RunMcpToolHost['getTool'];
  readonly terminals?: TerminalToolService;
};
