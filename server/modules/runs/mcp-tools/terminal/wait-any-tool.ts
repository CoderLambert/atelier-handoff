/**
 * @file 注册面向 Agent 的多终端并发等待 MCP 工具（terminal_wait_any）。
 * @implementation 并发监听共享终端的空闲、匹配和退出，核验各目标附着代次，取消只释放观测。
 * @updated 2027-01-01T02:43:47+08:00
 */
import { z } from 'zod';
import { AppError } from '#shared/errors.js';
import type { TerminalSnapshotResult } from '#shared/terminal/agent.js';
import type { TerminalReadToolsContext } from './read-tools.js';
import {
  DEFAULT_WAIT_ANY_TIMEOUT_MS,
  MAX_PATTERN_LENGTH,
  MAX_PATTERNS,
  MAX_TIMEOUT_MS,
  MAX_WAIT_ANY_TARGETS,
  READ_ONLY_TERMINAL_ANNOTATIONS,
  terminalWaitAnyTargetSchema,
  toCompactOtherTerminal,
} from './schemas.js';
import { assertPatternsValidBeforeApproval, sanitizeTerminalText } from './validation.js';

export function registerTerminalWaitAnyTool(ctx: TerminalReadToolsContext): void {
  const { terminals, sessionId, toolSignal, custom, mcpTools, assertTerminalPluginEnabled } = ctx;
  mcpTools.push(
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
      async (args, _id, _prompt, context) => {
        assertTerminalPluginEnabled();

        const seenIds = new Set<string>();
        const checks: (() => void)[] = [];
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
          const item = listedMap.get(target.terminalId);
          if (!item) {
            throw new AppError(
              'TERMINAL_NOT_FOUND',
              `当前会话未找到指定的终端：${target.terminalId}`,
              404,
            );
          }
          if (context) checks.push(ctx.access.pin(item, context).check);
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

          parentSignal.throwIfAborted();
          for (const check of checks) check();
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
}
