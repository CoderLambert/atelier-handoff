/**
 * @file 注册面向 Agent 的只读终端观测 MCP 工具（terminal_list / terminal_snapshot / terminal_wait_any）。
 * @implementation 复用 TerminalManager 的列表与快照能力，支持多终端 Promise.race 并发等待、sinceHash 去重与 AbortSignal 取消。
 * @updated 2026-12-26T07:52:00-06:00
 */
import { z } from 'zod';
import type { TerminalToolService, ToolRegistration } from '../types.js';
import {
  MAX_PATTERN_LENGTH,
  MAX_PATTERNS,
  MAX_TIMEOUT_MS,
  READ_ONLY_TERMINAL_ANNOTATIONS,
  type TerminalToolHost,
} from './schemas.js';
import { resolveTargetTerminal, sanitizeTerminalText } from './validation.js';

export interface TerminalReadToolsContext {
  readonly terminals: TerminalToolService;
  readonly sessionId: string;
  readonly toolSignal: TerminalToolHost['toolSignal'];
  readonly custom: ToolRegistration['custom'];
  readonly mcpTools: ToolRegistration['mcpTools'];
  readonly assertTerminalPluginEnabled: () => void;
}

export function registerTerminalReadTools(ctx: TerminalReadToolsContext): void {
  const { terminals, sessionId, toolSignal, custom, mcpTools, assertTerminalPluginEnabled } = ctx;
  mcpTools.push(
    custom(
      'terminal_list',
      'List all interactive terminals currently open in this session (read-only), including shell/multiplexer name, live cwd, remote SSH host, buffer type (normal/alternate), OSC command phase, last exit code, and password-prompt status.',
      {},
      async () => {
        assertTerminalPluginEnabled();
        return {
          terminals: terminals.listForAgent(sessionId),
        };
      },
      { annotations: READ_ONLY_TERMINAL_ANNOTATIONS },
    ),
    custom(
      'terminal_snapshot',
      'Observe an interactive terminal in this session (read-only) and return a structured snapshot with 1-based cursor coordinates, screenHash, OSC command phase/elapsed time, and redacted text. For long-running tasks (upgrades, builds, installs), avoid tight short polling: pass waitForIdle=true, patterns (e.g. ["[Y/n]", "error:"]), sinceHash (from the previous snapshot to skip unchanged screen text), maxSilenceMs (early wake if stalled), and a larger timeoutMs (e.g. 60000..180000); early wake triggers automatically on completion, exit, password prompts, or interactive prompts.',
      {
        terminalId: z
          .uuid()
          .optional()
          .describe('Target terminal ID. Optional when the session has exactly one open terminal.'),
        view: z
          .enum(['tail', 'viewport'])
          .optional()
          .describe(
            'Buffer view: "tail" for scrollback tail (default in normal buffer) or "viewport" for current physical screen grid (default in alternate TUI buffer).',
          ),
        maxLines: z
          .number()
          .int()
          .min(1)
          .max(500)
          .optional()
          .describe('Maximum lines to return (1..500, default 120).'),
        settleMs: z
          .number()
          .int()
          .min(0)
          .max(5_000)
          .optional()
          .describe(
            'Milliseconds of viewport-fingerprint silence to wait before returning (0 = immediate snapshot unless pattern, patterns, waitForIdle, or maxSilenceMs is set).',
          ),
        pattern: z
          .string()
          .min(1)
          .max(MAX_PATTERN_LENGTH)
          .optional()
          .describe('Optional substring or regex to wait for (matched against pre-fold text).'),
        patterns: z
          .array(z.string().min(1).max(MAX_PATTERN_LENGTH))
          .min(1)
          .max(MAX_PATTERNS)
          .optional()
          .describe(
            'Optional list of 1..8 substrings or regexes; returns immediately with matchedPattern when any matches.',
          ),
        isRegex: z
          .boolean()
          .optional()
          .describe('Treat pattern/patterns as JavaScript regular expressions (default false).'),
        waitForIdle: z
          .boolean()
          .optional()
          .describe(
            'Wait until OSC 133/633 reports command completion (prompt phase). Automatically falls back to settleMs (default 800ms) when OSC is inactive or in alternate TUI mode.',
          ),
        sinceHash: z
          .string()
          .min(6)
          .max(64)
          .optional()
          .describe(
            'Previous screenHash returned by terminal_snapshot/terminal_input; when unchanged, returns unchanged=true with empty text to save context tokens.',
          ),
        maxSilenceMs: z
          .number()
          .int()
          .min(1_000)
          .max(120_000)
          .optional()
          .describe(
            'Optional early-wake silence ceiling in ms (1000..120000); resets on every PTY output chunk and returns reason="stalled" if no output arrives for this duration.',
          ),
        timeoutMs: z
          .number()
          .int()
          .min(100)
          .max(MAX_TIMEOUT_MS)
          .optional()
          .describe('Maximum total wait duration in milliseconds (100..300000, default 5000).'),
      },
      async (args) => {
        assertTerminalPluginEnabled();
        const target = resolveTargetTerminal(terminals, sessionId, args.terminalId);
        const snap = await terminals.snapshot(sessionId, target.terminalId, {
          view: args.view,
          maxLines: args.maxLines,
          settleMs: args.settleMs,
          pattern: args.pattern,
          patterns: args.patterns,
          isRegex: args.isRegex,
          waitForIdle: args.waitForIdle,
          sinceHash: args.sinceHash,
          maxSilenceMs: args.maxSilenceMs,
          timeoutMs: args.timeoutMs,
          signal: toolSignal(),
        });
        const { text, charTruncated } = sanitizeTerminalText(snap.text);
        return {
          ...snap,
          truncated: snap.truncated || charTruncated,
          text,
        };
      },
      { annotations: READ_ONLY_TERMINAL_ANNOTATIONS },
    ),
  );
}
