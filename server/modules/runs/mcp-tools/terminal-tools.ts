/**
 * @file 注册面向 Agent 的只读人工终端观察 MCP 工具。
 * @implementation 暴露 terminal_list、terminal_read、terminal_wait 三个严格只读工具（readOnlyHint: true），强制限定在当前会话作用域，对输出执行敏感信息脱敏与长度上限裁剪，绝不暴露写入能力。
 * @updated 2026-12-24T18:12:00+08:00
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

export type TerminalToolHost = Pick<RunMcpToolHost, 'run' | 'verifyCurrent' | 'toolSignal'> & {
  readonly terminals?: TerminalToolService;
};

function sanitizeTerminalText(raw: string): { readonly text: string; readonly charTruncated: boolean } {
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
  const listed = terminals.list(sessionId).terminals;
  if (listed.length === 1 && listed[0]) return listed[0].terminalId;
  if (listed.length === 0) {
    throw new AppError('TERMINAL_NOT_FOUND', '当前会话没有打开的终端。', 404);
  }
  const summary = listed
    .map((item) => `${item.terminalId} (${item.title ?? item.shellName}, ${item.state})`)
    .join(', ');
  throw new AppError(
    'INVALID_INPUT',
    `当前会话存在多个终端，请指定 terminalId：${summary}`,
    400,
  );
}

export function registerTerminalTools(host: TerminalToolHost, registration: ToolRegistration): void {
  const { terminals, run, verifyCurrent, toolSignal } = host;
  if (!terminals) return;
  const { custom, mcpTools } = registration;
  const sessionId = run.sessionId;

  mcpTools.push(
    custom(
      'terminal_list',
      'List all interactive terminals currently open in this session (read-only). Use this to inspect available terminal IDs, shell/multiplexer names (e.g. zsh, herdr, tmux), titles, and running/exited status before calling terminal_read or terminal_wait.',
      {},
      async () => {
        verifyCurrent();
        const listed = terminals.list(sessionId);
        return {
          terminals: listed.terminals.map((item) => ({
            terminalId: item.terminalId,
            shellName: item.shellName,
            ...(item.title ? { title: item.title } : {}),
            state: item.state,
            cols: item.cols,
            rows: item.rows,
            initialCwd: item.initialCwd,
            exitCode: item.exitCode,
            createdAt: item.createdAt,
          })),
        };
      },
      { annotations: READ_ONLY_TERMINAL_ANNOTATIONS },
    ),
    custom(
      'terminal_read',
      'Read clean rendered plain text from an interactive terminal in this session (read-only). Works for both normal shell scrollback/logs and full-screen TUI apps like herdr, btop, or vim. Omit terminalId when only one terminal is open.',
      {
        terminalId: z
          .uuid()
          .optional()
          .describe('Target terminal ID from terminal_list. Optional if only one terminal is open.'),
        view: z
          .enum(['tail', 'viewport'])
          .optional()
          .describe(
            'Screen slice to read: "tail" (recent scrollback lines, default for normal shells) or "viewport" (currently visible grid, default for alternate-screen TUI apps).',
          ),
        maxLines: z
          .number()
          .int()
          .min(1)
          .max(500)
          .optional()
          .describe('Maximum number of lines to return (default 120, max 500).'),
      },
      async (args) => {
        verifyCurrent();
        const terminalId = resolveTargetTerminalId(terminals, sessionId, args.terminalId);
        const snapshot = await terminals.readScreen(sessionId, terminalId, {
          ...(args.view ? { view: args.view } : {}),
          ...(args.maxLines !== undefined ? { maxLines: args.maxLines } : {}),
        });
        const clean = sanitizeTerminalText(snapshot.text);
        return {
          terminalId: snapshot.terminal.terminalId,
          shellName: snapshot.terminal.shellName,
          ...(snapshot.terminal.title ? { title: snapshot.terminal.title } : {}),
          state: snapshot.terminal.state,
          exitCode: snapshot.terminal.exitCode,
          bufferType: snapshot.bufferType,
          cols: snapshot.cols,
          rows: snapshot.rows,
          totalLines: snapshot.totalLines,
          returnedLines: snapshot.returnedLines,
          truncated: snapshot.truncated || clean.charTruncated,
          text: clean.text,
        };
      },
      { annotations: READ_ONLY_TERMINAL_ANNOTATIONS },
    ),
    custom(
      'terminal_wait',
      'Wait (read-only) for new output in an interactive terminal in this session until a pattern appears, output settles quietly, the process exits, or timeout is reached. Returns the latest redacted plain-text screen snapshot.',
      {
        terminalId: z
          .uuid()
          .optional()
          .describe('Target terminal ID from terminal_list. Optional if only one terminal is open.'),
        pattern: z
          .string()
          .min(1)
          .max(200)
          .optional()
          .describe(
            'Optional substring (or regex if isRegex=true) to wait for in the rendered terminal output.',
          ),
        isRegex: z
          .boolean()
          .optional()
          .describe('Interpret pattern as a regular expression (default false, literal substring).'),
        quietMs: z
          .number()
          .int()
          .min(100)
          .max(5_000)
          .optional()
          .describe('When pattern is omitted, wait this many ms of output silence after new output before returning (default 800).'),
        timeoutMs: z
          .number()
          .int()
          .min(100)
          .max(30_000)
          .optional()
          .describe('Maximum wait time in ms (default 5000, max 30000).'),
        view: z.enum(['tail', 'viewport']).optional(),
        maxLines: z.number().int().min(1).max(500).optional(),
      },
      async (args) => {
        verifyCurrent();
        const signal = toolSignal();
        signal.throwIfAborted();
        const terminalId = resolveTargetTerminalId(terminals, sessionId, args.terminalId);
        const result = await terminals.waitForOutput(sessionId, terminalId, {
          ...(args.pattern ? { pattern: args.pattern } : {}),
          ...(args.isRegex !== undefined ? { isRegex: args.isRegex } : {}),
          ...(args.quietMs !== undefined ? { quietMs: args.quietMs } : {}),
          ...(args.timeoutMs !== undefined ? { timeoutMs: args.timeoutMs } : {}),
          ...(args.view ? { view: args.view } : {}),
          ...(args.maxLines !== undefined ? { maxLines: args.maxLines } : {}),
          signal,
        });
        const clean = sanitizeTerminalText(result.text);
        return {
          terminalId: result.terminal.terminalId,
          shellName: result.terminal.shellName,
          ...(result.terminal.title ? { title: result.terminal.title } : {}),
          state: result.terminal.state,
          exitCode: result.terminal.exitCode,
          reason: result.reason,
          matched: result.matched,
          bufferType: result.bufferType,
          totalLines: result.totalLines,
          returnedLines: result.returnedLines,
          truncated: result.truncated || clean.charTruncated,
          text: clean.text,
        };
      },
      { annotations: READ_ONLY_TERMINAL_ANNOTATIONS },
    ),
  );
}
