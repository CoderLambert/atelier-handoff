/**
 * @file 注册主会话按需挂载的并行分支编排极简 MCP 工具（branch_wave_status / branch_wave_act）。
 * @implementation 仅在存在活跃波次或用户意图涉及分支编排且内置浏览器启用、非定时运行时挂载；branch_wave_status 以只读标注返回 ~30–50 tokens/任务的紧凑摘要并受冷却保护；branch_wave_act 仅在 edit 模式注册，schema 层严格限定 follow_up/verify/close/reopen 并剔除 approve_low_risk/merge/rollback，verify 强制走 host.approve，follow_up 复核 browserAccess.verify。
 * @updated 2026-12-23T05:41:00-08:00
 */
import { z } from 'zod';
import type { ActiveWaveTaskSummary } from '#shared/branch-orchestration/index.js';
import { AppError } from '#shared/errors.js';
import type { RunMcpToolHost, ToolRegistration } from './types.js';

const READ_ONLY_LOCAL_ANNOTATIONS = {
  annotations: {
    readOnlyHint: true,
    idempotentHint: true,
    openWorldHint: false,
  },
} as const;

const BRANCH_ORCHESTRATION_INTENT_RE =
  /波次|并行分支|分支编排|云端任务|branch[\s_-]?wave|parallel\s+branch|cloud[\s_-]?session|branch_wave/i;

function combineAbortSignals(primary: AbortSignal, secondary: AbortSignal): AbortSignal {
  if (typeof AbortSignal.any === 'function') {
    return AbortSignal.any([primary, secondary]);
  }
  const controller = new AbortController();
  const onAbort = (source: AbortSignal) => {
    controller.abort(source.reason);
  };
  if (primary.aborted) {
    onAbort(primary);
  } else if (secondary.aborted) {
    onAbort(secondary);
  } else {
    primary.addEventListener('abort', () => onAbort(primary), { once: true });
    secondary.addEventListener('abort', () => onAbort(secondary), { once: true });
  }
  return controller.signal;
}

function summarizeTaskCompact(task: ActiveWaveTaskSummary): Record<string, unknown> {
  const compact: Record<string, unknown> = {
    taskId: task.taskId,
    branchName: task.branchName,
    status: task.status,
    turn: `${task.turnCount}/${task.maxTurns}`,
  };
  if (task.commitSha) compact.commitSha = task.commitSha.slice(0, 8);
  if (task.pendingApproval) compact.pendingApproval = task.pendingApproval.summary;
  if (task.stalled) compact.stalled = true;
  if (task.pausedByHuman) compact.pausedByHuman = true;
  if (task.tabDetached) compact.tabDetached = true;
  if (task.lastError) compact.lastError = task.lastError;
  return compact;
}

export function shouldRegisterBranchOrchestrationTools(host: RunMcpToolHost): boolean {
  const { branchOrchestration, projectId, run } = host;
  if (!branchOrchestration || !projectId) return false;
  if (run.scheduleMeta) return false;
  if (host.isPluginEnabled && !host.isPluginEnabled('atelier.browser', projectId)) return false;
  if (branchOrchestration.hasActiveWaves(projectId)) return true;
  const promptText = typeof run.prompt === 'string' ? run.prompt : '';
  return BRANCH_ORCHESTRATION_INTENT_RE.test(promptText);
}

export function registerBranchOrchestrationTools(
  host: RunMcpToolHost,
  registration: ToolRegistration,
) {
  if (!shouldRegisterBranchOrchestrationTools(host)) return;
  const { branchOrchestration, projectId, run, verifyCurrent, toolSignal, approve, browserAccess } =
    host;
  if (!branchOrchestration || !projectId) return;
  const { custom, mcpTools } = registration;

  const assertBrowserPluginEnabled = () => {
    if (host.isPluginEnabled && !host.isPluginEnabled('atelier.browser', projectId)) {
      throw new AppError('PLUGIN_DISABLED', '内置浏览器插件已停用。', 403);
    }
  };

  mcpTools.push(
    custom(
      'branch_wave_status',
      'Read compact status of active parallel branch orchestration waves and tasks in the current project (~30-50 tokens per task). Background scheduling automatically tracks cloud tasks; do not loop-poll this tool. Pass refresh=true only when an immediate on-demand refresh is needed (subject to cooldown).',
      {
        waveId: z
          .string()
          .trim()
          .min(1)
          .max(120)
          .optional()
          .describe('Optional wave ID to filter results to a single orchestration wave.'),
        refresh: z
          .boolean()
          .optional()
          .describe(
            'When true, request an immediate background poll before reading summary (subject to 6s cooldown).',
          ),
      },
      async (args) => {
        verifyCurrent();
        assertBrowserPluginEnabled();
        let refreshed = false;
        let cooldownRemainingSec = 0;
        if (args.refresh) {
          const poll = await branchOrchestration.refreshStatus(projectId, args.waveId);
          refreshed = poll.refreshed;
          cooldownRemainingSec = poll.cooldownRemainingSec;
        }
        const summary = branchOrchestration.getActiveSummary(projectId);
        const filteredWaves = args.waveId
          ? summary.waves.filter((w) => w.waveId === args.waveId)
          : summary.waves;
        return {
          autoScheduled: summary.autoScheduled,
          nextPollInSec: summary.nextPollInSec,
          unacknowledgedEventCount: summary.unacknowledgedEventCount,
          refreshed,
          cooldownRemainingSec,
          ...(summary.autoScheduled
            ? {
                note: 'Background scheduler is actively polling cloud tasks; avoid repeated status polling loops.',
              }
            : {}),
          waves: filteredWaves.map((wave) => ({
            waveId: wave.waveId,
            title: wave.title,
            parentBranch: wave.parentBranch,
            status: wave.status,
            tasks: wave.tasks.map(summarizeTaskCompact),
          })),
        };
      },
      READ_ONLY_LOCAL_ANNOTATIONS,
    ),
  );

  if (run.mode !== 'edit') return;

  mcpTools.push(
    custom(
      'branch_wave_act',
      'Perform a restricted lifecycle action on a branch orchestration task: follow_up (send a follow-up prompt to a bound cloud tab), verify (run local verification in an isolated worktree after user approval), close, or reopen. High-risk actions (approve_low_risk, merge, rollback) are intentionally excluded and must be performed manually in the workbench UI.',
      {
        action: z
          .enum(['follow_up', 'verify', 'close', 'reopen'])
          .describe('Allowed task action: follow_up | verify | close | reopen.'),
        waveId: z.string().trim().min(1).max(120).describe('Target orchestration wave ID.'),
        taskId: z.string().trim().min(1).max(120).describe('Target branch task ID.'),
        prompt: z
          .string()
          .trim()
          .min(1)
          .max(10_000)
          .optional()
          .describe('Follow-up instruction text (required when action is follow_up).'),
        fetchRemote: z
          .boolean()
          .optional()
          .describe(
            'Optional flag to fetch latest remote branch before verification (default true).',
          ),
        reason: z
          .string()
          .trim()
          .min(1)
          .max(500)
          .optional()
          .describe('Optional reason note when closing a task.'),
      },
      async (args, toolCallId) => {
        verifyCurrent();
        assertBrowserPluginEnabled();
        const signal = toolSignal();

        if (args.action === 'follow_up') {
          if (!args.prompt) {
            throw new AppError('INVALID_INPUT', 'follow_up 操作必须提供非空的 prompt。', 400);
          }
          const browserRevision = run.browserRevision;
          if (!browserAccess || !browserRevision) {
            throw new AppError(
              'BROWSER_UNAVAILABLE',
              '当前运行未绑定桌面浏览器控制权，无法向云端标签发送追问。',
              409,
            );
          }
          const opSignal = combineAbortSignals(
            signal,
            browserAccess.signal(projectId, browserRevision),
          );
          opSignal.throwIfAborted();
          browserAccess.verify(projectId, browserRevision);
          const result = await branchOrchestration.sendTaskFollowUp(
            projectId,
            args.waveId,
            args.taskId,
            { prompt: args.prompt },
            opSignal,
          );
          return result;
        }

        if (args.action === 'verify') {
          await approve(
            {
              toolCallId,
              kind: 'command',
              command: `branch_wave_verify (${args.waveId}/${args.taskId})`,
              reason: '在独立工作树中运行分支任务验收命令。',
            },
            signal,
          );
          verifyCurrent();
          signal.throwIfAborted();
          return branchOrchestration.verifyTask(
            projectId,
            args.waveId,
            args.taskId,
            args.fetchRemote !== undefined ? { fetchRemote: args.fetchRemote } : undefined,
            signal,
          );
        }

        if (args.action === 'close') {
          return branchOrchestration.closeTask(projectId, args.waveId, args.taskId, {
            ...(args.reason ? { reason: args.reason } : {}),
          });
        }

        return branchOrchestration.reopenTask(projectId, args.waveId, args.taskId);
      },
    ),
  );
}
