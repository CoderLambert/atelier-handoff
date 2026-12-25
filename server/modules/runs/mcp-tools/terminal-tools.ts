/**
 * @file 注册面向 Agent 的共享人工终端 MCP 工具（terminal_list / terminal_snapshot / terminal_wait_any / terminal_input）。
 * @implementation 强制 atelier.terminal 插件注册期与执行期双重门禁、read/command 能力检查、会话隔离、凭据脱敏与 24K 字符上限；支持 300s 长任务监控、多模式与 sinceHash 去重、key.repeat 与审批前参数校验。
 * @updated 2026-12-25T12:45:00+08:00
 */
import { z } from 'zod';
import { AppError } from '#shared/errors.js';
import {
  isBusyInterruptAction,
  isTerminalBusyForInput,
  TERMINAL_BUSY_HINT,
  TERMINAL_NAMED_KEYS,
  type AgentTerminalListItem,
  type TerminalInputAction,
  type TerminalSnapshotResult,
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
const MAX_KEY_REPEAT = 50;
const MAX_BATCH_TOTAL_KEYSTROKES = 100;
const MAX_TEXT_CHAR_DELAY_MS = 200;
const MAX_TEXT_TOTAL_TYPING_DELAY_MS = 10_000;
const MAX_TIMEOUT_MS = 300_000;
const DEFAULT_WAIT_ANY_TIMEOUT_MS = 30_000;
const MAX_WAIT_ANY_TARGETS = 8;
const MAX_PATTERNS = 8;
const MAX_PATTERN_LENGTH = 200;
const NAMED_KEY_SET = new Set<string>(TERMINAL_NAMED_KEYS);
const CTRL_KEY_REGEX = /^Ctrl\+([A-Za-z[\]\\])$/;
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

const terminalWaitAnyTargetSchema = z.object({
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

function toCompactOtherTerminal(item: AgentTerminalListItem) {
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
  return (
    action?.type === 'key' &&
    (action.key === 'Ctrl+C' || action.key === 'Escape') &&
    (action.repeat ?? 1) === 1
  );
}

function formatActionItem(action: TerminalInputAction): string {
  if (action.type === 'key') {
    const suffix = action.repeat && action.repeat > 1 ? ` x${action.repeat}` : '';
    return `[key: ${action.key}${suffix}]`;
  }
  if (action.type === 'wait') return `[wait: ${action.ms}ms]`;
  const compact = action.value.replace(/\r/g, '\\r').replace(/\n/g, '\\n');
  const points = Array.from(compact);
  const delaySuffix = action.type === 'text' && action.delayMs ? `, ${action.delayMs}ms/char` : '';
  const enterSuffix = action.type === 'text' && action.appendEnter ? ' + Enter' : '';
  if (points.length <= 240) {
    return `${action.type}(${JSON.stringify(compact)}${delaySuffix}${enterSuffix})`;
  }
  const head = points.slice(0, 120).join('');
  const tail = points.slice(-80).join('');
  const totalBytes = Buffer.byteLength(action.value, 'utf8');
  return `${action.type}(${JSON.stringify(head)} …[${totalBytes}B total]… ${JSON.stringify(tail)}${delaySuffix}${enterSuffix})`;
}

function assertPatternsValidBeforeApproval(
  pattern: string | undefined,
  patterns: readonly string[] | undefined,
  isRegex: boolean | undefined,
): void {
  const combined = new Set<string>();
  if (pattern !== undefined) combined.add(pattern);
  if (patterns) {
    for (const item of patterns) combined.add(item);
  }
  if (combined.size > MAX_PATTERNS) {
    throw new AppError('INVALID_INPUT', `终端等待模式最多支持 ${MAX_PATTERNS} 条。`, 400);
  }
  if (!isRegex) return;
  for (const item of combined) {
    try {
      new RegExp(item, 'u');
    } catch {
      throw new AppError('INVALID_INPUT', '终端等待模式不是有效的正则表达式。', 400);
    }
  }
}

function assertActionsValidBeforeApproval(actions: readonly TerminalInputAction[]): void {
  let totalBytes = 0;
  let totalKeystrokes = 0;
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
    } else if (action.type === 'key') {
      if (!isValidKeyToken(action.key)) {
        throw new AppError(
          'INVALID_INPUT',
          `不支持的按键名称 ${JSON.stringify(action.key)}。请使用特殊键名、F1..F12、Ctrl/Alt+方向键、Ctrl+A..Z、Alt+<字符> 或单个可打印字符。`,
          400,
        );
      }
      const repeat = action.repeat ?? 1;
      totalKeystrokes += repeat;
      if (totalKeystrokes > MAX_BATCH_TOTAL_KEYSTROKES) {
        throw new AppError(
          'INVALID_INPUT',
          `单批累计按键次数不能超过 ${MAX_BATCH_TOTAL_KEYSTROKES} 次。`,
          400,
        );
      }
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
    custom(
      'terminal_wait_any',
      'Concurrently wait across 1..8 explicit terminals in this session (read-only Promise.race) and return as soon as ANY target completes, matches a pattern, exits, prompts for password/input, or stalls. Each merged target must specify at least one wait condition (waitForIdle, pattern/patterns, or maxSilenceMs). For non-OSC dev servers or TUIs, use patterns or maxSilenceMs rather than waitForIdle to avoid 800ms quiet wakes. Remove already-exited, idle, or password-blocked terminals from targets on subsequent calls; pass sinceHash to ignore stale matches on unchanged screens.',
      {
        targets: z
          .array(terminalWaitAnyTargetSchema)
          .min(1)
          .max(MAX_WAIT_ANY_TARGETS)
          .describe('Explicit list of 1..8 distinct terminals to watch concurrently.'),
        waitForIdle: z
          .boolean()
          .optional()
          .describe('Default waitForIdle for targets that do not override it.'),
        pattern: z
          .string()
          .min(1)
          .max(MAX_PATTERN_LENGTH)
          .optional()
          .describe(
            'Default substring or regex for targets that do not override pattern/patterns.',
          ),
        patterns: z
          .array(z.string().min(1).max(MAX_PATTERN_LENGTH))
          .min(1)
          .max(MAX_PATTERNS)
          .optional()
          .describe('Default list of 1..8 substrings/regexes for targets without overrides.'),
        isRegex: z
          .boolean()
          .optional()
          .describe('Default isRegex flag for targets that do not override it (default false).'),
        maxSilenceMs: z
          .number()
          .int()
          .min(1_000)
          .max(120_000)
          .optional()
          .describe('Default silence early-wake ceiling in ms (1000..120000).'),
        timeoutMs: z
          .number()
          .int()
          .min(100)
          .max(MAX_TIMEOUT_MS)
          .optional()
          .describe('Maximum wait duration in milliseconds (100..300000, default 30000).'),
        view: z
          .enum(['tail', 'viewport'])
          .optional()
          .describe('Buffer view for the triggered terminal snapshot.'),
        maxLines: z
          .number()
          .int()
          .min(1)
          .max(500)
          .optional()
          .describe('Maximum lines for the triggered terminal snapshot (1..500, default 120).'),
      },
      async (args) => {
        assertTerminalPluginEnabled();

        const seenIds = new Set<string>();
        const listedBefore = terminals.listForAgent(sessionId);
        const listedMap = new Map(listedBefore.map((item) => [item.terminalId, item]));
        const resolvedTargets: Array<{
          readonly terminalId: string;
          readonly waitForIdle?: boolean;
          readonly pattern?: string;
          readonly patterns?: readonly string[];
          readonly isRegex?: boolean;
          readonly maxSilenceMs?: number;
          readonly sinceHash?: string;
        }> = [];

        for (const target of args.targets) {
          if (seenIds.has(target.terminalId)) {
            throw new AppError(
              'INVALID_INPUT',
              `terminal_wait_any 不允许重复指定同一个终端：${target.terminalId}`,
              400,
            );
          }
          seenIds.add(target.terminalId);
          if (!listedMap.has(target.terminalId)) {
            throw new AppError(
              'TERMINAL_NOT_FOUND',
              `当前会话未找到指定的终端：${target.terminalId}`,
              404,
            );
          }
          const hasPatternOverride = target.pattern !== undefined || target.patterns !== undefined;
          const pattern = hasPatternOverride ? target.pattern : args.pattern;
          const patterns = hasPatternOverride ? target.patterns : args.patterns;
          const isRegex = target.isRegex ?? args.isRegex;
          const waitForIdle = target.waitForIdle ?? args.waitForIdle;
          const maxSilenceMs = target.maxSilenceMs ?? args.maxSilenceMs;

          assertPatternsValidBeforeApproval(pattern, patterns, isRegex);

          const hasCondition =
            waitForIdle === true ||
            pattern !== undefined ||
            (patterns !== undefined && patterns.length > 0) ||
            maxSilenceMs !== undefined;
          if (!hasCondition) {
            throw new AppError(
              'INVALID_INPUT',
              `终端 ${target.terminalId} 必须至少指定一种等待条件（waitForIdle、pattern/patterns 或 maxSilenceMs）。`,
              400,
            );
          }

          resolvedTargets.push({
            terminalId: target.terminalId,
            waitForIdle,
            pattern,
            patterns,
            isRegex,
            maxSilenceMs,
            sinceHash: target.sinceHash,
          });
        }

        const parentSignal = toolSignal();
        parentSignal.throwIfAborted();
        const raceController = new AbortController();
        const onParentAbort = () => {
          raceController.abort(parentSignal.reason ?? new Error('Aborted'));
        };
        parentSignal.addEventListener('abort', onParentAbort, { once: true });

        const effectiveTimeoutMs = args.timeoutMs ?? DEFAULT_WAIT_ANY_TIMEOUT_MS;

        try {
          const outcome = await new Promise<
            | { readonly kind: 'winner'; readonly snap: TerminalSnapshotResult }
            | { readonly kind: 'timeout' }
          >((resolve, reject) => {
            let done = false;
            let remaining = resolvedTargets.length;

            for (const target of resolvedTargets) {
              const p = terminals.snapshot(sessionId, target.terminalId, {
                view: args.view,
                maxLines: args.maxLines,
                waitForIdle: target.waitForIdle,
                pattern: target.pattern,
                patterns: target.patterns,
                isRegex: target.isRegex,
                maxSilenceMs: target.maxSilenceMs,
                sinceHash: target.sinceHash,
                timeoutMs: effectiveTimeoutMs,
                signal: raceController.signal,
              });

              p.then(
                (snap) => {
                  if (done) return;
                  if (snap.reason === 'timeout') {
                    remaining--;
                    if (remaining <= 0) {
                      done = true;
                      raceController.abort();
                      resolve({ kind: 'timeout' });
                    }
                    return;
                  }
                  done = true;
                  raceController.abort();
                  resolve({ kind: 'winner', snap });
                },
                (err: unknown) => {
                  if (done) return;
                  done = true;
                  raceController.abort();
                  reject(err);
                },
              );
            }
          });

          const latestListed = terminals.listForAgent(sessionId);
          const triggeredId = outcome.kind === 'winner' ? outcome.snap.terminalId : null;
          const others = latestListed
            .filter((item) => seenIds.has(item.terminalId) && item.terminalId !== triggeredId)
            .map(toCompactOtherTerminal);

          if (outcome.kind === 'timeout') {
            return {
              triggeredTerminalId: null,
              reason: 'timeout' as const,
              triggered: null,
              others,
            };
          }

          const { text, charTruncated } = sanitizeTerminalText(outcome.snap.text);
          return {
            triggeredTerminalId: outcome.snap.terminalId,
            reason: outcome.snap.reason,
            triggered: {
              ...outcome.snap,
              truncated: outcome.snap.truncated || charTruncated,
              text,
            },
            others,
          };
        } finally {
          parentSignal.removeEventListener('abort', onParentAbort);
          raceController.abort();
        }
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
      'Send controlled interactive input actions to a running shared terminal in this session and return a post-input snapshot. For shell commands, prefer { type: "text", value: "...", appendEnter: true } with waitForIdle/patterns/maxSilenceMs to send and wait atomically without forgetting Enter. Use "key" for single/repeated keystrokes and "paste" for literal bracketed paste. Automatically blocks with reason="busy" if a foreground command is already executing in the normal buffer (Ctrl+C/Escape/Ctrl+D/Ctrl+Z/Ctrl+\\/Enter remain allowed; pass allowWhileBusy=true only when intentionally feeding a running REPL/process) and stops on password prompts.',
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
        allowWhileBusy: z
          .boolean()
          .optional()
          .describe(
            'Allow non-interrupt input while OSC reports a foreground command executing in the normal buffer (e.g. a running REPL). Defaults to false to prevent accidentally typing into running dev servers.',
          ),
        settleMs: z
          .number()
          .int()
          .min(0)
          .max(5_000)
          .optional()
          .describe(
            'Milliseconds of quiet settle after sending input (default 500 when waitForIdle/pattern/patterns/maxSilenceMs are not set).',
          ),
        waitForIdle: z
          .boolean()
          .optional()
          .describe(
            'Wait for OSC 133/633 command completion after sending input instead of stopping at short settleMs.',
          ),
        pattern: z
          .string()
          .min(1)
          .max(MAX_PATTERN_LENGTH)
          .optional()
          .describe('Optional substring or regex to wait for after sending input.'),
        patterns: z
          .array(z.string().min(1).max(MAX_PATTERN_LENGTH))
          .min(1)
          .max(MAX_PATTERNS)
          .optional()
          .describe('Optional list of 1..8 substrings or regexes to wait for after sending input.'),
        isRegex: z
          .boolean()
          .optional()
          .describe('Treat pattern/patterns as JavaScript regular expressions (default false).'),
        maxSilenceMs: z
          .number()
          .int()
          .min(1_000)
          .max(120_000)
          .optional()
          .describe(
            'Optional early-wake silence ceiling in ms (1000..120000) after sending input.',
          ),
        timeoutMs: z
          .number()
          .int()
          .min(100)
          .max(MAX_TIMEOUT_MS)
          .optional()
          .describe(
            'Maximum post-input wait duration in milliseconds (100..300000, default 5000).',
          ),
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
        assertPatternsValidBeforeApproval(args.pattern, args.patterns, args.isRegex);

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

        if (!host.native && !host.approve) {
          throw new AppError('FORBIDDEN', '当前运行环境缺少审批通道，禁止向终端写入输入。', 403);
        }

        // Stage 1b: Pre-approval foreground busy guard (only interrupts/Enter/wait or allowWhileBusy bypass).
        if (
          !args.allowWhileBusy &&
          !args.actions.every(isBusyInterruptAction) &&
          isTerminalBusyForInput(target)
        ) {
          const snap = await terminals.snapshot(sessionId, target.terminalId, {
            view: args.view,
            maxLines: args.maxLines,
            settleMs: 0,
            signal,
          });
          const { text, charTruncated } = sanitizeTerminalText(snap.text);
          return {
            ...snap,
            reason: 'busy' as const,
            truncated: snap.truncated || charTruncated,
            text,
            executedActions: 0,
            blockedByPasswordPrompt: false,
            blockedByBusyCommand: true,
            busyHint: TERMINAL_BUSY_HINT,
          };
        }

        // Local approval gate: non-native runs require explicit user approval.
        if (!host.native && host.approve) {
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
          allowWhileBusy: args.allowWhileBusy,
          settleMs: args.settleMs,
          waitForIdle: args.waitForIdle,
          pattern: args.pattern,
          patterns: args.patterns,
          isRegex: args.isRegex,
          maxSilenceMs: args.maxSilenceMs,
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
