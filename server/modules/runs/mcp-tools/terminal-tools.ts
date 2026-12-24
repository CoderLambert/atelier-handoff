/**
 * @file 注册面向 Agent 的只读人工终端观测 MCP 工具（terminal_list / terminal_snapshot）。
 * @implementation 强制 atelier.terminal 插件注册期与执行期双重门禁、read/command 能力检查、会话隔离、凭据脱敏与 24K 字符上限裁剪。
 * @updated 2026-12-24T21:55:00+08:00
 */
import { z } from 'zod';
import { AppError } from '#shared/errors.js';
import { redactSecrets } from '#server/infra/tools/secret-redaction.js';
import type { RunMcpToolHost, TerminalToolService, ToolRegistration } from './types.js';

const READ_ONLY_TERMINAL_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

const MAX_OUTPUT_CHARS = 24_000;

export type TerminalToolHost = Pick<
  RunMcpToolHost,
  'run' | 'projectId' | 'allowed' | 'isPluginEnabled' | 'verifyCurrent' | 'toolSignal'
> & {
  readonly terminals?: TerminalToolService;
};

function sanitizeTerminalText(raw: string): {
  readonly text: string;
  readonly charTruncated: boolean;
} {
  const redacted = redactSecrets(raw, 'diagnostic');
  if (redacted.length <= MAX_OUTPUT_CHARS) {
    return { text: redacted, charTruncated: false };
  }
  return {
    text: redacted.slice(-MAX_OUTPUT_CHARS),
    charTruncated: true,
  };
}

function resolveTargetTerminalId(
  terminals: TerminalToolService,
  sessionId: string,
  requestedId: string | undefined,
): string {
  if (requestedId) return requestedId;
  const listed = terminals.listForAgent(sessionId);
  if (listed.length === 1 && listed[0]) return listed[0].terminalId;
  if (listed.length === 0) {
    throw new AppError('TERMINAL_NOT_FOUND', '当前会话没有打开的终端。', 404);
  }
  const summary = listed
    .map((item) => `${item.terminalId} (${item.title ?? item.shellName}, ${item.state})`)
    .join(', ');
  throw new AppError('INVALID_INPUT', `当前会话存在多个终端，请指定 terminalId：${summary}`, 400);
}

export function registerTerminalTools(
  host: TerminalToolHost,
  registration: ToolRegistration,
): void {
  const { terminals, run, projectId, allowed, isPluginEnabled, verifyCurrent, toolSignal } = host;
  if (!terminals || !projectId) return;
  if (!allowed('read') && !allowed('command')) return;
  if (isPluginEnabled && !isPluginEnabled('atelier.terminal', projectId)) return;

  const { custom, mcpTools } = registration;
  const sessionId = run.sessionId;

  const assertTerminalPluginEnabled = () => {
    verifyCurrent();
    if (isPluginEnabled && !isPluginEnabled('atelier.terminal', projectId)) {
      throw new AppError('PLUGIN_DISABLED', '内置终端插件已停用。', 403);
    }
  };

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
      'Observe an interactive terminal in this session (read-only) and return a structured snapshot with 1-based cursor coordinates, folded blank lines, OSC command phase, and redacted text. Pass settleMs=0 (default) for an immediate snapshot, settleMs>0 to wait for output to settle, pattern to wait for text/regex, or waitForIdle=true to wait for command completion (auto-falls back to settleMs in TUI/alternate mode).',
      {
        terminalId: z
          .uuid()
          .optional()
          .describe(
            'Target terminal ID from terminal_list. Optional if only one terminal is open.',
          ),
        view: z
          .enum(['tail', 'viewport'])
          .optional()
          .describe(
            'Screen slice: "tail" (scrollback lines, default for normal shells) or "viewport" (1-based physical visible grid, default for alternate-screen TUI apps like nvim/herdr/btop).',
          ),
        maxLines: z
          .number()
          .int()
          .min(1)
          .max(500)
          .optional()
          .describe('Maximum number of lines to return (default 120, max 500).'),
        settleMs: z
          .number()
          .int()
          .min(0)
          .max(5_000)
          .optional()
          .describe(
            'Quiet settle window in ms (default 0 for immediate snapshot; >0 waits until visible viewport settles).',
          ),
        pattern: z
          .string()
          .min(1)
          .max(200)
          .optional()
          .describe(
            'Optional substring (or regex when isRegex=true) to wait for before returning.',
          ),
        isRegex: z
          .boolean()
          .optional()
          .describe('Interpret pattern as a regular expression (default false).'),
        waitForIdle: z
          .boolean()
          .optional()
          .describe(
            'Wait until OSC 133/633 reports command completion (prompt); automatically falls back to settleMs in TUI/alternate mode or shells without OSC integration.',
          ),
        timeoutMs: z
          .number()
          .int()
          .min(100)
          .max(30_000)
          .optional()
          .describe('Maximum wait time in ms (default 5000, max 30000).'),
      },
      async (args) => {
        assertTerminalPluginEnabled();
        const signal = toolSignal();
        signal.throwIfAborted();
        const terminalId = resolveTargetTerminalId(terminals, sessionId, args.terminalId);
        const snapshot = await terminals.snapshot(sessionId, terminalId, {
          ...(args.view ? { view: args.view } : {}),
          ...(args.maxLines !== undefined ? { maxLines: args.maxLines } : {}),
          ...(args.settleMs !== undefined ? { settleMs: args.settleMs } : {}),
          ...(args.pattern ? { pattern: args.pattern } : {}),
          ...(args.isRegex !== undefined ? { isRegex: args.isRegex } : {}),
          ...(args.waitForIdle !== undefined ? { waitForIdle: args.waitForIdle } : {}),
          ...(args.timeoutMs !== undefined ? { timeoutMs: args.timeoutMs } : {}),
          signal,
        });
        const clean = sanitizeTerminalText(snapshot.text);
        return {
          ...snapshot,
          truncated: snapshot.truncated || clean.charTruncated,
          text: clean.text,
        };
      },
      { annotations: READ_ONLY_TERMINAL_ANNOTATIONS },
    ),
  );
}
