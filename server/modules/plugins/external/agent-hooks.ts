/**
 * @file 协调双引擎（Controlled SDK / native-v1）的 Tier 2 插件 Agent 运行时钩子。
 * @implementation 按本轮任务复核标准偏好、按整条分配预算并单独返回所选项目指令，显式排除 compact、plan-proposal、workspaceFree、sideChat.discussion 与 subagent，按共享墙钟总预算调度 beforePromptAssemble、beforeToolCall、afterToolCall 与 onRunCompleted，严守 allow 永不绕过宿主审批门禁与 fail-open / fail-closed 隔离语义。
 * @updated 2027-01-01T02:40:00+08:00
 */
import { projectMemoryPluginId, type MemoryTrace } from '#shared/run/memory.js';
import { callWorkerWithinBudget, PluginHookBudgetTimeoutError } from './hook-budget.js';
import { emptyTrace, fitProjectMemory } from './memory-context.js';
import { AppError } from '#shared/errors.js';
import type { PluginAgentHookName } from '#shared/plugins/index.js';
import type { Run } from '#shared/types.js';
import type { PluginLifecycleService } from '../types.js';
import type { ExternalPluginWorkerHost } from './worker-host.js';

export const PLUGIN_HOOK_PROMPT_TIMEOUT_MS = 1_500;
export const PLUGIN_HOOK_PROMPT_MAX_CHARS = 4_000;
export const PLUGIN_HOOK_PRE_TOOL_TIMEOUT_MS = 2_000;
export const PLUGIN_HOOK_POST_TOOL_TIMEOUT_MS = 1_000;
export const PLUGIN_HOOK_RUN_COMPLETED_TIMEOUT_MS = 1_500;
const MAX_HOOK_REASON_CHARS = 400;
const MAX_AFTER_TOOL_PREVIEW_CHARS = 512;

interface PromptHookInput {
  readonly inputText: string;
  readonly resumeExisting: boolean;
  readonly taskText?: string;
  readonly learn?: boolean;
  readonly projectInstructions?: string;
  readonly onMemory?: (trace: MemoryTrace, included?: string) => void;
}

export interface PluginAgentHookRunContext {
  readonly memoryDisabled?: true;
  readonly runId: string;
  readonly sessionId: string;
  readonly projectId?: string | null;
  readonly workspacePath?: string | null;
  readonly purpose?: Run['purpose'];
  readonly workspaceFree?: boolean;
  readonly sideChatMode?: NonNullable<Run['sideChat']>['mode'];
  readonly mode?: Run['mode'];
}

export type PluginBeforeToolCallDecision =
  | { readonly action: 'allow' }
  | { readonly action: 'deny'; readonly pluginId: string; readonly reason: string };

export interface PluginAgentHooksDispatcher {
  isEligibleRun(ctx: PluginAgentHookRunContext): boolean;
  runBeforePromptAssemble(
    ctx: PluginAgentHookRunContext,
    input: PromptHookInput,
    signal?: AbortSignal,
  ): Promise<string>;
  runBeforeToolCall(
    ctx: PluginAgentHookRunContext,
    input: {
      readonly toolName: string;
      readonly toolInput: Record<string, unknown>;
      readonly toolCallId?: string;
      readonly agentId?: string;
    },
    signal?: AbortSignal,
  ): Promise<PluginBeforeToolCallDecision>;
  dispatchAfterToolCall(
    ctx: PluginAgentHookRunContext,
    input: {
      readonly toolName: string;
      readonly ok: boolean | 'stopped' | 'unknown';
      readonly outputPreview: string;
      readonly toolCallId?: string;
      readonly agentId?: string;
    },
  ): void;
  dispatchOnRunCompleted(
    ctx: PluginAgentHookRunContext,
    input: {
      readonly status: string;
      readonly reason?: string | null;
      readonly error?: string | null;
    },
  ): void;
}

export interface CreatePluginAgentHooksOptions {
  lifecycle: PluginLifecycleService;
  workerHost: Pick<ExternalPluginWorkerHost, 'call'>;
  promptTimeoutMs?: number;
  promptMaxChars?: number;
  preToolTimeoutMs?: number;
  postToolTimeoutMs?: number;
  runCompletedTimeoutMs?: number;
  onWarning?: (message: string, details?: Record<string, unknown>) => void;
}

interface ResolvedHookRegistration {
  readonly pluginId: string;
  readonly method: string;
  readonly policy: 'fail-open' | 'fail-closed';
}

function compareCodePoint(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function cleanHookText(value: unknown, maxChars: number): string {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (!trimmed) return '';
  return trimmed.length > maxChars ? trimmed.slice(0, maxChars) : trimmed;
}

function extractPromptContext(raw: unknown): string {
  if (typeof raw === 'string') return raw.trim();
  if (raw && typeof raw === 'object' && 'context' in raw) {
    const candidate = (raw as { context?: unknown }).context;
    if (typeof candidate === 'string') return candidate.trim();
  }
  return '';
}

export function createPluginAgentHooksDispatcher(
  options: CreatePluginAgentHooksOptions,
): PluginAgentHooksDispatcher {
  const {
    lifecycle,
    workerHost,
    promptTimeoutMs = PLUGIN_HOOK_PROMPT_TIMEOUT_MS,
    promptMaxChars = PLUGIN_HOOK_PROMPT_MAX_CHARS,
    preToolTimeoutMs = PLUGIN_HOOK_PRE_TOOL_TIMEOUT_MS,
    postToolTimeoutMs = PLUGIN_HOOK_POST_TOOL_TIMEOUT_MS,
    runCompletedTimeoutMs = PLUGIN_HOOK_RUN_COMPLETED_TIMEOUT_MS,
    onWarning = (message, details) => {
      console.warn(`[atelier-plugin-hooks] ${message}`, details ?? '');
    },
  } = options;

  const isEligibleRun = (ctx: PluginAgentHookRunContext): boolean => {
    if (!ctx.projectId) return false;
    if (ctx.workspaceFree) return false;
    if (ctx.purpose === 'compact' || ctx.purpose === 'plan-proposal') return false;
    if (ctx.sideChatMode === 'discussion') return false;
    return true;
  };

  const collectHooks = (
    hookName: PluginAgentHookName,
    projectId: string,
  ): ResolvedHookRegistration[] => {
    if (!lifecycle.readPreferences().allowTrustedHostPlugins) return [];
    const registrations: ResolvedHookRegistration[] = [];
    for (const plugin of lifecycle.listInstalled()) {
      if (plugin.trustLevel !== 'trusted-host') continue;
      if (!plugin.packageDigest || plugin.trustedApprovedDigest !== plugin.packageDigest) continue;
      if (!plugin.manifest.serverEntry) continue;
      if (!plugin.grantedPermissions.includes('backend-worker')) continue;
      if (!lifecycle.isEnabled(plugin.id, projectId)) continue;
      const declared = plugin.manifest.contributes.agentHooks;
      if (!declared?.length) continue;
      for (const entry of declared) {
        if (entry.hook === hookName) {
          registrations.push({
            pluginId: plugin.id,
            method: entry.method,
            policy: entry.policy ?? 'fail-open',
          });
        }
      }
    }
    registrations.sort((a, b) => compareCodePoint(a.pluginId, b.pluginId));
    return registrations;
  };

  return {
    isEligibleRun,

    async runBeforePromptAssemble(ctx, input, signal) {
      if (signal?.aborted) return '';
      if (!isEligibleRun(ctx) || !ctx.projectId) {
        if (ctx.projectId) input.onMemory?.(emptyTrace('excluded'));
        return '';
      }
      const projectId = ctx.projectId;
      if (ctx.memoryDisabled) input.onMemory?.(emptyTrace('disabled'));
      const hooks = collectHooks('beforePromptAssemble', projectId).filter(
        (hook) => !ctx.memoryDisabled || hook.pluginId !== projectMemoryPluginId,
      );
      if (!hooks.length) return '';

      const deadline = Date.now() + promptTimeoutMs;
      const settled = await Promise.allSettled(
        hooks.map((hook) => {
          const remainingMs = deadline - Date.now();
          if (remainingMs <= 0) {
            return Promise.reject(
              new Error(`Shared prompt hook budget (${promptTimeoutMs}ms) exhausted`),
            );
          }
          return callWorkerWithinBudget(
            workerHost,
            hook.pluginId,
            hook.method,
            {
              hook: 'beforePromptAssemble',
              runId: ctx.runId,
              sessionId: ctx.sessionId,
              projectId,
              mode: ctx.mode,
              resumeExisting: input.resumeExisting,
              inputText:
                hook.pluginId === projectMemoryPluginId
                  ? (input.taskText ?? input.inputText)
                  : input.inputText,
              ...(hook.pluginId === projectMemoryPluginId && input.learn === false
                ? { learn: false }
                : {}),
            },
            projectId,
            remainingMs,
            signal,
          );
        }),
      );

      if (signal?.aborted) return '';

      const perPluginQuota = Math.max(1, Math.floor(promptMaxChars / hooks.length));
      const parts: string[] = [];
      let totalChars = 0;
      let pending: { raw: unknown; index: number } | undefined;

      for (let i = 0; i < hooks.length; i += 1) {
        const hook = hooks[i];
        const outcome = settled[i];
        if (!hook || !outcome) continue;
        if (outcome.status === 'rejected') {
          if (hook.pluginId === projectMemoryPluginId) input.onMemory?.(emptyTrace('unavailable'));
          onWarning(`beforePromptAssemble skipped for ${hook.pluginId} (fail-open)`, {
            pluginId: hook.pluginId,
            method: hook.method,
            error:
              outcome.reason instanceof Error ? outcome.reason.message : String(outcome.reason),
          });
          continue;
        }
        if (hook.pluginId === projectMemoryPluginId) {
          pending ??= { raw: outcome.value, index: parts.length };
          continue;
        }
        const extracted = extractPromptContext(outcome.value);
        const header = `[${hook.pluginId}]\n`;
        const separatorLen = parts.length > 0 ? 2 : 0;
        const remainingChars = promptMaxChars - totalChars - separatorLen;
        const limit = Math.max(0, Math.min(perPluginQuota, remainingChars) - header.length);
        const body = extracted.slice(0, limit);
        if (!body) continue;
        parts.push(header + body);
        totalChars += separatorLen + header.length + body.length;
      }

      // Keep other hooks' quotas and order, then spend only the actual remainder on whole rules.
      if (pending) {
        const header = `[${projectMemoryPluginId}]\n`;
        const limit = promptMaxChars - totalChars - (parts.length ? 2 : 0) - header.length;
        const { body, trace } = fitProjectMemory(
          pending.raw,
          extractPromptContext(pending.raw),
          Math.max(0, limit),
          input.projectInstructions ?? '',
          input.taskText ?? input.inputText,
        );
        if (trace) input.onMemory?.(trace, body);
        if (body) parts.splice(pending.index, 0, header + body);
      }
      return parts.join('\n\n');
    },

    async runBeforeToolCall(ctx, input, signal) {
      if (!isEligibleRun(ctx) || !ctx.projectId || input.agentId || signal?.aborted) {
        return { action: 'allow' };
      }
      const projectId = ctx.projectId;
      const hooks = collectHooks('beforeToolCall', projectId);
      if (!hooks.length) return { action: 'allow' };

      const deadline = Date.now() + preToolTimeoutMs;
      let budgetExhausted = false;
      for (const hook of hooks) {
        if (signal?.aborted) return { action: 'allow' };
        const remainingMs = deadline - Date.now();
        if (budgetExhausted || remainingMs <= 0) {
          if (hook.policy === 'fail-closed') {
            return {
              action: 'deny',
              pluginId: hook.pluginId,
              reason: `插件 ${hook.pluginId} 安全审计钩子因阶段总预算（${preToolTimeoutMs}ms）耗尽触发 fail-closed 阻断（可在插件设置中停用该插件）。`,
            };
          }
          onWarning(
            `beforeToolCall skipped for ${hook.pluginId}: shared budget exhausted (fail-open)`,
            {
              pluginId: hook.pluginId,
              method: hook.method,
              toolName: input.toolName,
            },
          );
          continue;
        }

        try {
          const result = await callWorkerWithinBudget(
            workerHost,
            hook.pluginId,
            hook.method,
            {
              hook: 'beforeToolCall',
              runId: ctx.runId,
              sessionId: ctx.sessionId,
              projectId,
              ...(ctx.workspacePath ? { workspacePath: ctx.workspacePath } : {}),
              mode: ctx.mode,
              ...(input.toolCallId ? { toolCallId: input.toolCallId } : {}),
              toolName: input.toolName,
              toolInput: input.toolInput,
            },
            projectId,
            remainingMs,
            signal,
          );
          const action =
            result && typeof result === 'object' && 'action' in result
              ? (result as { action?: unknown }).action
              : undefined;
          if (action === 'deny') {
            const customReason = cleanHookText(
              (result as { reason?: unknown }).reason,
              MAX_HOOK_REASON_CHARS,
            );
            return {
              action: 'deny',
              pluginId: hook.pluginId,
              reason: customReason
                ? `插件 ${hook.pluginId} 阻断了工具 ${input.toolName}：${customReason}`
                : `插件 ${hook.pluginId} 阻断了工具 ${input.toolName}。`,
            };
          }
          if (action === 'allow') continue;
          if (hook.policy === 'fail-closed') {
            return {
              action: 'deny',
              pluginId: hook.pluginId,
              reason: `插件 ${hook.pluginId} 返回了无效或缺失 action 的审计决策（fail-closed，可在插件设置中停用该插件）。`,
            };
          }
          onWarning(`beforeToolCall returned invalid action for ${hook.pluginId} (fail-open)`, {
            pluginId: hook.pluginId,
            method: hook.method,
            toolName: input.toolName,
            action: String(action),
          });
        } catch (error) {
          if (signal?.aborted) return { action: 'allow' };
          if (
            error instanceof PluginHookBudgetTimeoutError ||
            (error instanceof AppError && error.code === 'PLUGIN_WORKER_TIMEOUT') ||
            Date.now() >= deadline
          ) {
            budgetExhausted = true;
          }
          const detail = cleanHookText(
            error instanceof Error ? error.message : String(error),
            MAX_HOOK_REASON_CHARS,
          );
          if (hook.policy === 'fail-closed') {
            return {
              action: 'deny',
              pluginId: hook.pluginId,
              reason: `插件 ${hook.pluginId} 安全审计钩子超时或异常（fail-closed）：${detail || '未知错误'}（可在插件设置中停用该插件）。`,
            };
          }
          onWarning(`beforeToolCall failed for ${hook.pluginId} (fail-open)`, {
            pluginId: hook.pluginId,
            method: hook.method,
            toolName: input.toolName,
            error: detail,
          });
        }
      }

      return { action: 'allow' };
    },

    dispatchAfterToolCall(ctx, input) {
      if (!isEligibleRun(ctx) || !ctx.projectId || input.agentId) return;
      const projectId = ctx.projectId;
      const hooks = collectHooks('afterToolCall', projectId);
      if (!hooks.length) return;

      const deadline = Date.now() + postToolTimeoutMs;
      const preview = cleanHookText(input.outputPreview, MAX_AFTER_TOOL_PREVIEW_CHARS);
      void Promise.allSettled(
        hooks.map((hook) => {
          const remainingMs = deadline - Date.now();
          if (remainingMs <= 0) return Promise.resolve();
          return callWorkerWithinBudget(
            workerHost,
            hook.pluginId,
            hook.method,
            {
              hook: 'afterToolCall',
              runId: ctx.runId,
              sessionId: ctx.sessionId,
              projectId,
              ...(ctx.workspacePath ? { workspacePath: ctx.workspacePath } : {}),
              mode: ctx.mode,
              ...(input.toolCallId ? { toolCallId: input.toolCallId } : {}),
              toolName: input.toolName,
              ok: input.ok,
              outputPreview: preview,
            },
            projectId,
            remainingMs,
          ).catch((error: unknown) => {
            onWarning(`afterToolCall failed for ${hook.pluginId}`, {
              pluginId: hook.pluginId,
              method: hook.method,
              toolName: input.toolName,
              error: error instanceof Error ? error.message : String(error),
            });
          });
        }),
      );
    },

    dispatchOnRunCompleted(ctx, input) {
      if (!isEligibleRun(ctx) || !ctx.projectId) return;
      const projectId = ctx.projectId;
      const hooks = collectHooks('onRunCompleted', projectId);
      if (!hooks.length) return;

      const deadline = Date.now() + runCompletedTimeoutMs;
      void Promise.allSettled(
        hooks.map((hook) => {
          const remainingMs = deadline - Date.now();
          if (remainingMs <= 0) return Promise.resolve();
          return callWorkerWithinBudget(
            workerHost,
            hook.pluginId,
            hook.method,
            {
              hook: 'onRunCompleted',
              runId: ctx.runId,
              sessionId: ctx.sessionId,
              projectId,
              mode: ctx.mode,
              status: input.status,
              reason: input.reason,
              error: input.error,
            },
            projectId,
            remainingMs,
          ).catch((error: unknown) => {
            onWarning(`onRunCompleted failed for ${hook.pluginId}`, {
              pluginId: hook.pluginId,
              method: hook.method,
              error: error instanceof Error ? error.message : String(error),
            });
          });
        }),
      );
    },
  };
}

export interface PluginRunHooksBinding {
  readonly dispatcher: PluginAgentHooksDispatcher;
  readonly context: PluginAgentHookRunContext;
  beforePromptAssemble(input: PromptHookInput, signal?: AbortSignal): Promise<string>;
  onRunCompleted(input: {
    readonly status: string;
    readonly reason?: string | null;
    readonly error?: string | null;
  }): void;
}

export function createPluginRunHooks(
  host: {
    pluginLifecycle?: PluginLifecycleService;
    pluginWorkerHost?: Pick<ExternalPluginWorkerHost, 'call'>;
  },
  run: Pick<Run, 'id' | 'purpose' | 'sideChat' | 'mode' | 'memoryDisabled'> & {
    readonly workspacePath?: string | null;
  },
  sessionId: string,
  projectId: string | null | undefined,
  workspaceFree: boolean,
  workspacePath?: string | null,
): PluginRunHooksBinding | undefined {
  if (!host.pluginLifecycle || !host.pluginWorkerHost) return undefined;
  const dispatcher = createPluginAgentHooksDispatcher({
    lifecycle: host.pluginLifecycle,
    workerHost: host.pluginWorkerHost,
  });
  const context: PluginAgentHookRunContext = {
    runId: run.id,
    memoryDisabled: run.memoryDisabled,
    sessionId,
    projectId: projectId ?? null,
    workspacePath: workspacePath ?? run.workspacePath ?? null,
    purpose: run.purpose,
    workspaceFree,
    sideChatMode: run.sideChat?.mode,
    mode: run.mode,
  };
  return {
    dispatcher,
    context,
    beforePromptAssemble: (input, signal) =>
      dispatcher.runBeforePromptAssemble(context, input, signal),
    onRunCompleted: (input) => dispatcher.dispatchOnRunCompleted(context, input),
  };
}
