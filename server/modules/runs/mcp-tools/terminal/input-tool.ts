/**
 * @file 注册面向 Agent 的受控交互式终端输入 MCP 工具（terminal_input）。
 * @implementation 沿用 Claude 的审批路径，外部引擎要求主代理先观察、由宿主审批、逐次核验输入与附着代次。
 * @updated 2027-01-01T02:43:47+08:00
 */
import { z } from 'zod';
import { AppError } from '#shared/errors.js';
import {
  type TerminalInputAction,
  isBusyInterruptAction,
  isTerminalBusyForInput,
  TERMINAL_BUSY_HINT,
} from '#shared/terminal/agent.js';
import type { TerminalAccess } from './access.js';
import type { TerminalToolService, ToolRegistration } from '../types.js';
import {
  MAX_INPUT_ACTIONS,
  MAX_PATTERN_LENGTH,
  MAX_PATTERNS,
  MAX_TIMEOUT_MS,
  terminalInputActionSchema,
  WRITE_TERMINAL_ANNOTATIONS,
  type TerminalToolHost,
} from './schemas.js';
import {
  assertActionsValidBeforeApproval,
  assertPatternsValidBeforeApproval,
  formatActionsPreview,
  isEscapeInterrupt,
  resolveTargetTerminal,
  sanitizeTerminalText,
} from './validation.js';

const externalBusyHint = '目标终端正忙，请等待当前命令结束或请用户接管。';

function isInterrupt(action: TerminalInputAction) {
  if (action.type === 'key') return /^(?:Ctrl\+[cdz\\]|Escape)$/i.test(action.key);
  return action.type !== 'wait' && /[\x03\x04\x1a-\x1c]/.test(action.value);
}

export interface TerminalInputToolContext {
  readonly access: TerminalAccess;
  readonly host: TerminalToolHost;
  readonly terminals: TerminalToolService;
  readonly sessionId: string;
  readonly custom: ToolRegistration['custom'];
  readonly mcpTools: ToolRegistration['mcpTools'];
  readonly assertTerminalPluginEnabled: () => void;
}

export function registerTerminalInputTool(ctx: TerminalInputToolContext): void {
  const { host, terminals, sessionId, custom, mcpTools, assertTerminalPluginEnabled } = ctx;
  const { run, toolSignal } = host;
  mcpTools.push(
    custom(
      'terminal_input',
      'Send controlled interactive input actions to a running shared terminal in this session and return a post-input snapshot. For shell commands, prefer { type: "text", value: "...", appendEnter: true } with waitForIdle/patterns/maxSilenceMs to send and wait atomically without forgetting Enter. Use "key" for single/repeated keystrokes and "paste" for literal bracketed paste. Automatically blocks with reason="busy" if a foreground command is already executing in the normal buffer (Ctrl+C/Escape/Ctrl+D/Ctrl+Z/Ctrl+\\/Enter remain allowed; pass allowWhileBusy=true only when intentionally feeding a running REPL/process) and stops on password prompts.',
      {
        terminalId: z
          .uuid()
          .optional()
          .describe(
            'Target terminal ID. External callers must specify the exact ID observed with terminal_snapshot.',
          ),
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
      async (args, toolCallId, _prompt, context) => {
        assertTerminalPluginEnabled();
        const assertEditMode = () => {
          const current = host.getCurrentRun ? host.getCurrentRun() : run;
          if (current.mode !== 'edit') {
            throw new AppError('FORBIDDEN', '只读模式下禁止向终端写入输入。', 403);
          }
        };
        assertEditMode();

        if (context && (!args.terminalId || context.actor.kind !== 'main' || !host.verifyDispatch))
          throw new AppError('FORBIDDEN', '外部输入需要已确认的主代理和明确的终端 ID。', 403);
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

        const pin = context && ctx.access.pin(target, context, true);
        // Only the existing Claude path accepts escape interrupts at password prompts.
        if (target.awaitingPasswordPrompt && (context || !args.actions.every(isEscapeInterrupt))) {
          const snap = await terminals.snapshot(sessionId, target.terminalId, {
            view: args.view,
            maxLines: args.maxLines,
            settleMs: 0,
            signal,
          });
          pin?.finish(snap.terminalId);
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

        if ((context || !host.native) && !host.approve) {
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
          pin?.finish(snap.terminalId);
          const { text, charTruncated } = sanitizeTerminalText(snap.text);
          return {
            ...snap,
            reason: 'busy' as const,
            truncated: snap.truncated || charTruncated,
            text,
            executedActions: 0,
            blockedByPasswordPrompt: false,
            blockedByBusyCommand: true,
            busyHint: context ? externalBusyHint : TERMINAL_BUSY_HINT,
          };
        }

        // The external engine's native approval cannot authorize Atelier's PTY.
        if ((context || !host.native) && host.approve) {
          const approval = await host.approve(
            {
              toolCallId,
              kind: 'command',
              command: context
                ? JSON.stringify({
                    terminalId: target.terminalId,
                    title: target.title ?? target.shellName,
                    cwd: target.liveCwd ?? target.initialCwd,
                    allowWhileBusy: args.allowWhileBusy,
                    actions: args.actions,
                  })
                : formatActionsPreview(target, args.actions),
              ...(context && args.actions.some(isInterrupt) && { requireManual: true }),
              reason: args.reason ?? '向共享终端发送交互输入',
            },
            signal,
          );
          if (
            context &&
            !z
              .object({
                status: z.literal('allowed'),
                toolCallId: z.literal(toolCallId),
                sessionId: z.literal(sessionId),
                runId: z.literal(context.runId),
                subagentId: z.undefined().optional(),
              })
              .safeParse(approval).success
          )
            throw new AppError('FORBIDDEN', '终端输入缺少有效的审批回执。', 403);
        }

        // Stage 2: Post-approval TOCTOU re-checks (approval may have waited up to 120s).
        if (host.verifyDispatch) {
          await host.verifyDispatch();
        }
        assertTerminalPluginEnabled();
        assertEditMode();

        signal.throwIfAborted();
        pin?.check();
        const result = await terminals.sendInput(sessionId, target.terminalId, {
          verifyWrite: pin?.verifyWrite,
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
        pin?.finish(result.terminalId);
        const { text, charTruncated } = sanitizeTerminalText(result.text);
        return {
          ...result,
          ...(context && result.blockedByBusyCommand && { busyHint: externalBusyHint }),
          truncated: result.truncated || charTruncated,
          text,
        };
      },
      { annotations: WRITE_TERMINAL_ANNOTATIONS },
      {
        source: { sourceKind: 'builtin', ownerId: 'atelier.terminal', localName: 'terminal_input' },
        access: 'approval',
        revision: '1',
        publicDescription:
          'Read terminal_snapshot first, then send approved input to that exact attached terminalId. Never retry a refusal via another terminal or shell. Stop on busy or password prompts. For a shell command use a text action with appendEnter=true and a wait condition.',
      },
    ),
  );
}
