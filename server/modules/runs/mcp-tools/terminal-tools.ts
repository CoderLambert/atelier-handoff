/**
 * @file 注册面向 Agent 的共享人工终端 MCP 工具（terminal_list / terminal_snapshot / terminal_input）。
 * @implementation 强制 atelier.terminal 插件注册期与执行期双重门禁、read/command 能力检查、会话隔离、凭据脱敏与 24K 字符上限；terminal_input 额外限制主 Agent + edit 模式 + !host.native 局部审批与三段式密码提示阻断。
 * @updated 2026-12-24T22:55:00+08:00
 */
import { z } from 'zod';
import { AppError } from '#shared/errors.js';
import {
  TERMINAL_NAMED_KEYS,
  type AgentTerminalListItem,
  type TerminalInputAction,
} from '#shared/terminal/agent.js';
import { redactSecrets } from '#server/infra/tools/secret-redaction.js';
import type { RunMcpToolHost, TerminalToolService, ToolRegistration } from './types.js';

const READ_ONLY_TERMINAL_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

const WRITE_TERMINAL_ANNOTATIONS = {
  readOnlyHint: false,
  destructiveHint: true,
  idempotentHint: false,
  openWorldHint: true,
} as const;

const MAX_OUTPUT_CHARS = 24_000;
const MAX_INPUT_ACTIONS = 20;
const MAX_INPUT_BYTES = 16 * 1024;
const MAX_TEXT_CHAR_DELAY_MS = 200;
const MAX_TEXT_TOTAL_TYPING_DELAY_MS = 10_000;
const NAMED_KEY_SET = new Set<string>(TERMINAL_NAMED_KEYS);
const CTRL_KEY_REGEX = /^Ctrl\+([A-Za-z[\]])$/;
const ALT_KEY_REGEX = /^Alt\+([\x20-\x7e])$/;

function isValidKeyToken(key: string): boolean {
  if (NAMED_KEY_SET.has(key)) return true;
  if (CTRL_KEY_REGEX.test(key) || ALT_KEY_REGEX.test(key)) return true;
  const points = Array.from(key);
  if (points.length === 1) {
    const code = key.codePointAt(0) ?? 0;
    return code >= 0x20 && code !== 0x7f;
  }
  return false;
}

const terminalInputActionSchema = z.discriminatedUnion('type', [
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
    })
    .describe(
      'Type raw unbracketed keystrokes (NOT bracketed paste). Use for shell commands, vim insert-mode text, or Ex commands like ":w".',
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
          'Single keystroke: named keys (Enter, Escape, Tab, Shift+Tab, Backspace, Delete, Up/Down/Left/Right, Home/End, PageUp/PageDown, Space), Ctrl+A..Z / Alt+<char> chords, or any single printable character (e.g. "G", "o", "j", "q", ":") for vim/TUI normal-mode commands.',
        ),
    })
    .describe(
      'Send a single keystroke with automatic inter-key spacing (15ms) and DECCKM encoding.',
    ),
  z
    .object({
      type: z.literal('wait'),
      ms: z.number().int().min(50).max(5_000),
    })
    .describe('Pause between actions in milliseconds (50..5000).'),
]);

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

function isEscapeInterrupt(action: TerminalInputAction | undefined): boolean {
  return action?.type === 'key' && (action.key === 'Ctrl+C' || action.key === 'Escape');
}

function formatActionItem(action: TerminalInputAction): string {
  if (action.type === 'key') return `[key: ${action.key}]`;
  if (action.type === 'wait') return `[wait: ${action.ms}ms]`;
  const compact = action.value.replace(/\r/g, '\\r').replace(/\n/g, '\\n');
  const points = Array.from(compact);
  const delaySuffix = action.type === 'text' && action.delayMs ? `, ${action.delayMs}ms/char` : '';
  if (points.length <= 240) {
    return `${action.type}(${JSON.stringify(compact)}${delaySuffix})`;
  }
  const head = points.slice(0, 120).join('');
  const tail = points.slice(-80).join('');
  const totalBytes = Buffer.byteLength(action.value, 'utf8');
  return `${action.type}(${JSON.stringify(head)} …[${totalBytes}B total]… ${JSON.stringify(tail)}${delaySuffix})`;
}

function assertActionsValidBeforeApproval(actions: readonly TerminalInputAction[]): void {
  let totalBytes = 0;
  for (const action of actions) {
    if (action.type === 'text' || action.type === 'paste') {
      totalBytes += Buffer.byteLength(action.value, 'utf8');
      if (totalBytes > MAX_INPUT_BYTES) {
        throw new AppError(
          'INVALID_INPUT',
          `单批终端输入文本总字节数不能超过 ${MAX_INPUT_BYTES} 字节。`,
          400,
        );
      }
      if (action.type === 'text' && action.delayMs && action.delayMs > 0) {
        const charCount = Array.from(action.value).length;
        if (charCount * action.delayMs > MAX_TEXT_TOTAL_TYPING_DELAY_MS) {
          throw new AppError(
            'INVALID_INPUT',
            `逐字符输入总延迟不能超过 ${MAX_TEXT_TOTAL_TYPING_DELAY_MS}ms。`,
            400,
          );
        }
      }
    } else if (action.type === 'key' && !isValidKeyToken(action.key)) {
      throw new AppError(
        'INVALID_INPUT',
        `不支持的按键名称 ${JSON.stringify(action.key)}。请使用特殊键名、Ctrl+A..Z、Alt+<字符> 或单个可打印字符。`,
        400,
      );
    }
  }
}

function formatActionsPreview(
  target: AgentTerminalListItem,
  actions: readonly TerminalInputAction[],
): string {
  const label = target.title ? `${target.title} (${target.shellName})` : target.shellName;
  const cwd = target.liveCwd ?? target.initialCwd;
  const steps = actions.map(formatActionItem).join(' -> ');
  return `[terminal ${label} @ ${cwd}] ${steps}`;
}

function resolveTargetTerminal(
  terminals: TerminalToolService,
  sessionId: string,
  requestedId: string | undefined,
): AgentTerminalListItem {
  const listed = terminals.listForAgent(sessionId);
  if (requestedId) {
    const found = listed.find((item) => item.terminalId === requestedId);
    if (!found) {
      throw new AppError('TERMINAL_NOT_FOUND', '当前会话未找到指定的终端。', 404);
    }
    return found;
  }
  if (listed.length === 1 && listed[0]) return listed[0];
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
            'Milliseconds of viewport-fingerprint silence to wait before returning (0 = immediate snapshot unless pattern or waitForIdle is set).',
          ),
        pattern: z
          .string()
          .min(1)
          .max(200)
          .optional()
          .describe('Optional substring or regex to wait for (matched against pre-fold text).'),
        isRegex: z
          .boolean()
          .optional()
          .describe('Treat pattern as a JavaScript regular expression (default false).'),
        waitForIdle: z
          .boolean()
          .optional()
          .describe(
            'Wait until OSC 133/633 reports command completion (prompt phase). Automatically falls back to settleMs (default 800ms) when OSC is inactive or in alternate TUI mode.',
          ),
        timeoutMs: z
          .number()
          .int()
          .min(100)
          .max(30_000)
          .optional()
          .describe('Maximum total wait duration in milliseconds (100..30000, default 5000).'),
      },
      async (args) => {
        assertTerminalPluginEnabled();
        const target = resolveTargetTerminal(terminals, sessionId, args.terminalId);
        const snap = await terminals.snapshot(sessionId, target.terminalId, {
          view: args.view,
          maxLines: args.maxLines,
          settleMs: args.settleMs,
          pattern: args.pattern,
          isRegex: args.isRegex,
          waitForIdle: args.waitForIdle,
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

  if (run.mode !== 'edit' || !allowed('command') || run.retryOf) {
    return;
  }

  mcpTools.push(
    custom(
      'terminal_input',
      'Send controlled interactive input actions to a running shared terminal in this session and return a settled snapshot. Choose action types carefully: use "key" for single keystrokes, vim/TUI normal-mode commands (e.g. key:"G", key:"o", key:"Escape", Ctrl+A..Z, Alt+<char>, arrows with automatic DECCKM); use "text" for raw unbracketed typing (optional delayMs for char-by-char typing); use "paste" for literal bracketed paste. Main agent in edit mode only; automatically stops on password prompts (Ctrl+C and Escape remain allowed).',
      {
        terminalId: z
          .uuid()
          .optional()
          .describe('Target terminal ID. Optional when the session has exactly one open terminal.'),
        actions: z
          .array(terminalInputActionSchema)
          .min(1)
          .max(MAX_INPUT_ACTIONS)
          .describe('Ordered batch of 1..20 input actions (text, paste, key, wait).'),
        settleMs: z
          .number()
          .int()
          .min(0)
          .max(5_000)
          .optional()
          .describe('Milliseconds of quiet settle after sending input (default 500).'),
        timeoutMs: z
          .number()
          .int()
          .min(100)
          .max(30_000)
          .optional()
          .describe('Maximum post-input wait duration in milliseconds (100..30000, default 5000).'),
        view: z
          .enum(['tail', 'viewport'])
          .optional()
          .describe('Buffer view for the returned post-input snapshot.'),
        maxLines: z
          .number()
          .int()
          .min(1)
          .max(500)
          .optional()
          .describe('Maximum lines in the returned post-input snapshot (1..500, default 120).'),
        reason: z
          .string()
          .trim()
          .min(1)
          .max(300)
          .optional()
          .describe('Short human-readable explanation shown on the approval card when required.'),
      },
      async (args, toolCallId) => {
        assertTerminalPluginEnabled();
        const assertEditMode = () => {
          const current = host.getCurrentRun ? host.getCurrentRun() : run;
          if (current.mode !== 'edit') {
            throw new AppError('FORBIDDEN', '只读模式下禁止向终端写入输入。', 403);
          }
        };
        assertEditMode();

        const toolCall = host.getTool?.(toolCallId);
        if (toolCall?.subagentId) {
          throw new AppError('FORBIDDEN', '子代理禁止向人工终端写入输入。', 403);
        }

        assertActionsValidBeforeApproval(args.actions);

        const signal = toolSignal();
        const target = resolveTargetTerminal(terminals, sessionId, args.terminalId);
        if (target.state !== 'running') {
          throw new AppError('TERMINAL_NOT_RUNNING', '终端未处于运行状态，无法写入输入。', 409);
        }

        // Stage 1: Pre-approval password prompt check (only pure interrupt batches bypass).
        if (target.awaitingPasswordPrompt && !args.actions.every(isEscapeInterrupt)) {
          const snap = await terminals.snapshot(sessionId, target.terminalId, {
            view: args.view,
            maxLines: args.maxLines,
            settleMs: 0,
            signal,
          });
          const { text, charTruncated } = sanitizeTerminalText(snap.text);
          return {
            ...snap,
            reason: 'awaiting_password' as const,
            truncated: snap.truncated || charTruncated,
            text,
            executedActions: 0,
            blockedByPasswordPrompt: true,
          };
        }

        // Local approval gate: non-native runs fail closed if approve channel is absent.
        if (!host.native) {
          if (!host.approve) {
            throw new AppError('FORBIDDEN', '当前运行环境缺少审批通道，禁止向终端写入输入。', 403);
          }
          await host.approve(
            {
              toolCallId,
              kind: 'command',
              command: formatActionsPreview(target, args.actions),
              reason: args.reason ?? '向共享终端发送交互输入',
            },
            signal,
          );
        }

        // Stage 2: Post-approval TOCTOU re-checks (approval may have waited up to 120s).
        if (host.verifyDispatch) {
          await host.verifyDispatch();
        }
        assertTerminalPluginEnabled();
        assertEditMode();

        const result = await terminals.sendInput(sessionId, target.terminalId, {
          actions: args.actions,
          settleMs: args.settleMs,
          timeoutMs: args.timeoutMs,
          view: args.view,
          maxLines: args.maxLines,
          signal,
        });
        const { text, charTruncated } = sanitizeTerminalText(result.text);
        return {
          ...result,
          truncated: result.truncated || charTruncated,
          text,
        };
      },
      { annotations: WRITE_TERMINAL_ANNOTATIONS },
    ),
  );
}
