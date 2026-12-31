/**
 * @file 注册面向 Agent 的只读终端观测 MCP 工具（terminal_list / terminal_snapshot）。
 * @implementation 按会话与工作树列出终端，读屏完成时复核附着代次，给同一运行主代理记录可写目标。
 * @updated 2027-01-01T02:43:47+08:00
 */
import { z } from 'zod';
import { terminalAttachment } from '#shared/terminal/agent.js';
import type { TerminalAccess } from './access.js';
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
  readonly access: TerminalAccess;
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
      async (_args, _id, _prompt, context) => {
        assertTerminalPluginEnabled();
        if (context) ctx.access.verify(context);
        const listed = terminals.listForAgent(sessionId);
        return {
          terminals: listed
            .filter((item) => !context || ctx.access.inScope(item, context))
            .map((item) => {
              const { [terminalAttachment]: binding, ...data } = item;
              return context ? { ...data, attached: !!binding?.attachmentId } : data;
            }),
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
      async (args, _id, _prompt, context) => {
        assertTerminalPluginEnabled();
        const target = resolveTargetTerminal(terminals, sessionId, args.terminalId);
        const pin = context && ctx.access.pin(target, context);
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
        pin?.finish(snap.terminalId);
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
