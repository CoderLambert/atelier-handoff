/**
 * @file 注册定时任务管理与跨会话触发相关的内置 MCP 工具。
 * @implementation 本机模式下仅在项目已有定时任务、本轮为定时运行或提示包含调度意图时按需挂载，避免普通代码会话承担 ~12 KB 工具 schema 开销；创建或修改脚本正文及高权限写任务时强制走人工审批并传递链路深度防环。
 * @updated 2026-12-17T21:50:00+08:00
 */
import { z } from 'zod';
import { AppError } from '#shared/errors.js';
import {
  SCHEDULE_TRIGGER_INPUT_MAX_LENGTH,
  scheduleCallbackConditionSchema,
  scheduleEffortSchema,
  scheduleExecutionPreferenceSchema,
  scheduleExecutorKindSchema,
  scheduleModelSchema,
  scheduleMisfirePolicySchema,
  scheduleNotifyPolicySchema,
  scheduleOverlapPolicySchema,
  scheduleSlugSchema,
  scheduleTargetModeSchema,
  scheduleTimingSchema,
} from '#shared/schedules.js';
import type { RunMcpToolHost, ToolRegistration } from './types.js';

function previewScript(script: string): string {
  const singleLine = script.trim().replace(/\s+/gu, ' ');
  return singleLine.length > 240 ? `${singleLine.slice(0, 240)}…` : singleLine;
}

const SCHEDULE_INTENT_PATTERN =
  /定时|计划任务|提醒|每天|每周|每隔|周期|cron|schedule|timer|remind|trigger|automate|recurring|periodic/iu;

function shouldRegisterScheduleTools(host: RunMcpToolHost): boolean {
  const { schedules, run, projectId, native } = host;
  if (!schedules || !projectId) return false;
  if (host.isPluginEnabled && !host.isPluginEnabled('atelier.schedules', projectId)) return false;
  if (!native || run.scheduleMeta) return true;
  if (SCHEDULE_INTENT_PATTERN.test(run.prompt)) return true;
  return schedules.list({ projectId }).length > 0;
}

export function registerScheduleTools(host: RunMcpToolHost, registration: ToolRegistration) {
  if (!shouldRegisterScheduleTools(host)) return;
  const { schedules, run, projectId, approve, toolSignal, verifyCurrent, automaticApproval } = host;
  const isAutomaticApproval = () =>
    typeof automaticApproval === 'function' ? automaticApproval() : automaticApproval;
  if (!schedules || !projectId) return;
  const { custom, mcpTools } = registration;
  const assertEnabled = () => {
    if (host.isPluginEnabled && !host.isPluginEnabled('atelier.schedules', projectId)) {
      throw new AppError('PLUGIN_DISABLED', '自动化定时任务插件已停用。', 403);
    }
  };

  mcpTools.push(
    custom(
      'list_scheduled_tasks',
      'List scheduled or on-demand automation tasks (both AI agent tasks and standalone Bash script tasks) in the current project, including their id, executorKind, slug, title, timing, status, and nextRunAt.',
      {
        status: z
          .enum(['active', 'paused', 'ended'])
          .optional()
          .describe(
            'Filter by task lifecycle status: active, paused, or ended. Omit to return all.',
          ),
        executorKind: scheduleExecutorKindSchema
          .optional()
          .describe(
            'Filter by executor kind: "agent" (AI session task) or "script" (standalone Bash script).',
          ),
      },
      async (args) => {
        verifyCurrent();
        assertEnabled();
        return {
          items: schedules.list({
            projectId,
            status: args.status,
            executorKind: args.executorKind,
          }),
        };
      },
    ),
    custom(
      'create_scheduled_task',
      'Create a durable scheduled or on-demand (timing.kind="manual") automation task in the current project. Set executorKind="script" to create a zero-AI Bash command/script task (prompt holds the Bash script). Note: script tasks run directly in the host user\'s login Bash environment (scriptEnvPolicy="host_inherit"), NOT inside run_command\'s isolated command sandbox, so host utilities (such as git credentials, system tools, and local CLIs) are available when the schedule fires—do not assume sandbox run_command restrictions apply to scheduled scripts. Creating a script task or an edit + automatic AI task requires explicit manual user approval.',
      {
        executorKind: scheduleExecutorKindSchema.default('agent'),
        slug: scheduleSlugSchema.nullable().optional(),
        title: z.string().trim().min(1).max(160),
        prompt: z.string().trim().min(1).max(32_000),
        scriptCwd: z.string().trim().max(500).nullable().optional(),
        callbackCondition: scheduleCallbackConditionSchema.nullable().optional(),
        callbackTaskId: z.string().trim().min(1).max(160).nullable().optional(),
        notifyTelegram: z.boolean().default(false),
        notifyTelegramChatId: z.string().trim().min(1).max(120).nullable().optional(),
        timeoutMs: z.number().int().min(5_000).max(3_600_000).nullable().optional(),
        timing: scheduleTimingSchema,
        timeZone: z.string().trim().min(1).max(100).optional(),
        targetMode: scheduleTargetModeSchema.default('new_once'),
        targetSessionId: z.string().min(1).nullable().optional(),
        model: scheduleModelSchema.nullable().optional(),
        effort: scheduleEffortSchema.nullable().optional(),
        mode: z.enum(['readonly', 'edit']).default('readonly'),
        executionPreference: scheduleExecutionPreferenceSchema.default('project-v1'),
        approvalMode: z.literal('automatic').nullable().optional(),
        maxSearchChargeFen: z.number().int().min(0).max(100_000).default(0),
        misfirePolicy: scheduleMisfirePolicySchema.default('run_once'),
        overlapPolicy: scheduleOverlapPolicySchema.default('skip'),
        notifyPolicy: scheduleNotifyPolicySchema.default('on_error'),
        reason: z.string().trim().min(1).max(500).optional(),
      },
      async (args, toolCallId) => {
        assertEnabled();
        const isScript = args.executorKind === 'script';
        const targetSessionId =
          !isScript && args.targetMode === 'session'
            ? (args.targetSessionId ?? run.sessionId)
            : (args.targetSessionId ?? null);
        const requiresManual =
          isScript ||
          args.executionPreference === 'native-v1' ||
          (args.mode === 'edit' &&
            (args.approvalMode === 'automatic' || args.maxSearchChargeFen > 0));
        if (requiresManual) {
          await approve(
            {
              toolCallId,
              kind: 'mcp',
              command: isScript
                ? `create_scheduled_task [script]: ${args.title}\n${previewScript(args.prompt)}`
                : `create_scheduled_task: ${args.title} (${args.mode}/${args.approvalMode ?? 'manual'})`,
              reason:
                args.reason ??
                (isScript
                  ? `创建将在本机无人值守执行的定时脚本任务「${args.title}」需要人工确认。`
                  : `创建具有无人值守修改权限的定时任务「${args.title}」需要人工确认。`),
              requireManual: true,
            },
            toolSignal(),
          );
        }
        verifyCurrent();
        assertEnabled();
        const task = schedules.create(
          {
            projectId,
            executorKind: args.executorKind,
            ...(args.slug !== undefined ? { slug: args.slug } : {}),
            title: args.title,
            prompt: args.prompt,
            ...(args.scriptCwd !== undefined ? { scriptCwd: args.scriptCwd } : {}),
            ...(args.callbackCondition !== undefined
              ? { callbackCondition: args.callbackCondition }
              : {}),
            ...(args.callbackTaskId !== undefined ? { callbackTaskId: args.callbackTaskId } : {}),
            notifyTelegram: args.notifyTelegram,
            ...(args.notifyTelegramChatId !== undefined
              ? { notifyTelegramChatId: args.notifyTelegramChatId }
              : {}),
            ...(args.timeoutMs !== undefined ? { timeoutMs: args.timeoutMs } : {}),
            timing: args.timing,
            ...(args.timeZone ? { timeZone: args.timeZone } : {}),
            targetMode: args.targetMode,
            targetSessionId,
            ...(args.model !== undefined ? { model: args.model } : {}),
            ...(args.effort !== undefined ? { effort: args.effort } : {}),
            mode: args.mode,
            executionPreference: args.executionPreference,
            approvalMode: args.approvalMode ?? null,
            maxSearchChargeFen: args.maxSearchChargeFen,
            misfirePolicy: args.misfirePolicy,
            overlapPolicy: args.overlapPolicy,
            notifyPolicy: args.notifyPolicy,
          },
          { createdBy: 'agent', createdSessionId: run.sessionId },
        );
        return { task };
      },
    ),
    custom(
      'update_scheduled_task',
      'Update, pause, or resume an existing AI or script scheduled task in the current project. Editing a paused task keeps it paused unless status="active" is explicitly passed.',
      {
        id: z.string().min(1),
        expectedUpdatedAt: z.string().datetime({ offset: true }).optional(),
        slug: scheduleSlugSchema.nullable().optional(),
        title: z.string().trim().min(1).max(160).optional(),
        prompt: z.string().trim().min(1).max(32_000).optional(),
        scriptCwd: z.string().trim().max(500).nullable().optional(),
        callbackCondition: scheduleCallbackConditionSchema.nullable().optional(),
        callbackTaskId: z.string().trim().min(1).max(160).nullable().optional(),
        notifyTelegram: z.boolean().optional(),
        notifyTelegramChatId: z.string().trim().min(1).max(120).nullable().optional(),
        timeoutMs: z.number().int().min(5_000).max(3_600_000).nullable().optional(),
        timing: scheduleTimingSchema.optional(),
        timeZone: z.string().trim().min(1).max(100).optional(),
        model: scheduleModelSchema.nullable().optional(),
        effort: scheduleEffortSchema.nullable().optional(),
        mode: z.enum(['readonly', 'edit']).optional(),
        executionPreference: scheduleExecutionPreferenceSchema.optional(),
        approvalMode: z.literal('automatic').nullable().optional(),
        maxSearchChargeFen: z.number().int().min(0).max(100_000).optional(),
        notifyPolicy: scheduleNotifyPolicySchema.optional(),
        status: z.enum(['active', 'paused']).optional(),
        reason: z.string().trim().min(1).max(500).optional(),
      },
      async (args, toolCallId) => {
        assertEnabled();
        const current = schedules.get(args.id);
        if (current.projectId !== projectId) {
          throw new AppError('NOT_FOUND', '当前项目不存在该定时任务。', 404);
        }
        const isScript = current.executorKind === 'script';
        const nextMode = args.mode ?? current.mode;
        const nextApproval =
          args.approvalMode !== undefined
            ? args.approvalMode
            : nextMode === 'readonly'
              ? null
              : current.approvalMode;
        const nextExec = args.executionPreference ?? current.executionPreference;
        const escalatesPrivilege = isScript
          ? args.prompt !== undefined ||
            args.scriptCwd !== undefined ||
            args.callbackTaskId !== undefined ||
            (current.status !== 'active' && args.status === 'active')
          : (nextExec === 'native-v1' &&
              (current.executionPreference !== 'native-v1' || args.prompt !== undefined)) ||
            (nextMode === 'edit' &&
              nextApproval === 'automatic' &&
              (current.approvalMode !== 'automatic' ||
                args.prompt !== undefined ||
                (args.maxSearchChargeFen !== undefined &&
                  args.maxSearchChargeFen > current.maxSearchChargeFen)));
        if (escalatesPrivilege) {
          await approve(
            {
              toolCallId,
              kind: 'mcp',
              command: isScript
                ? `update_scheduled_task [script]: ${current.title}${args.prompt ? `\n${previewScript(args.prompt)}` : ''}`
                : `update_scheduled_task: ${current.title} (${nextMode}/${nextApproval ?? 'manual'})`,
              reason:
                args.reason ??
                (isScript
                  ? `修改或启用定时脚本任务「${current.title}」需要人工确认。`
                  : `修改高权限无人值守定时任务「${current.title}」需要人工确认。`),
              requireManual: true,
            },
            toolSignal(),
          );
        }
        verifyCurrent();
        assertEnabled();
        const { id, reason: _reason, ...patch } = args;
        const task = schedules.update(id, patch);
        return { task };
      },
    ),
    custom(
      'delete_scheduled_task',
      'Delete a scheduled automation task in the current project. Existing conversation sessions are preserved.',
      {
        id: z.string().min(1).describe('Task ID (UUID) returned by list_scheduled_tasks.'),
      },
      async (args) => {
        verifyCurrent();
        assertEnabled();
        const current = schedules.get(args.id);
        if (current.projectId !== projectId) {
          throw new AppError('NOT_FOUND', '当前项目不存在该定时任务。', 404);
        }
        schedules.remove(args.id);
        return { deleted: true, id: args.id };
      },
    ),
    custom(
      'trigger_scheduled_task',
      'Asynchronously trigger an AI or script automation task in the current project by its id or slug. Optional input is appended to this single run (or passed via ATELIER_SCHEDULE_INPUT for script tasks) without mutating the task template. Returns immediately with the task run record.',
      {
        target: z
          .string()
          .trim()
          .min(1)
          .max(160)
          .describe('Task ID or lowercase slug (e.g. "daily-sync") within the current project.'),
        input: z
          .string()
          .trim()
          .min(1)
          .max(SCHEDULE_TRIGGER_INPUT_MAX_LENGTH)
          .optional()
          .describe(
            'Optional one-off runtime input appended to this run (or exposed as ATELIER_SCHEDULE_INPUT to script tasks) without modifying the saved task template.',
          ),
        idempotencyKey: z
          .string()
          .trim()
          .min(1)
          .max(160)
          .optional()
          .describe(
            'Optional deduplication key so retries with the same key do not trigger duplicate runs.',
          ),
        reason: z
          .string()
          .trim()
          .min(1)
          .max(500)
          .optional()
          .describe(
            'Short user-facing explanation shown in the manual approval prompt when triggering script or privileged tasks.',
          ),
      },
      async (args, toolCallId) => {
        assertEnabled();
        const targetTask = schedules.resolve(args.target, projectId);
        const automatic = isAutomaticApproval();
        const requiresManual =
          (targetTask.executorKind === 'script' && !automatic) ||
          (targetTask.executionPreference === 'native-v1' && !host.native) ||
          (targetTask.mode === 'edit' && targetTask.approvalMode === 'automatic' && !automatic);
        if (requiresManual) {
          await approve(
            {
              toolCallId,
              kind: 'mcp',
              command: `trigger_scheduled_task: ${targetTask.slug ?? targetTask.title}`,
              reason: args.reason ?? `触发任务「${targetTask.title}」需要人工确认。`,
              requireManual: true,
            },
            toolSignal(),
          );
        }
        verifyCurrent();
        assertEnabled();
        const currentMeta = run.scheduleMeta;
        const visitedTaskIds = Array.from(
          new Set([
            ...(currentMeta?.visitedTaskIds ?? []),
            ...(currentMeta?.taskId ? [currentMeta.taskId] : []),
          ]),
        );
        const nextChainDepth = currentMeta ? (currentMeta.chainDepth ?? 0) + 1 : 1;
        const triggerSource = currentMeta
          ? `task:${currentMeta.taskId}`
          : `session:${run.sessionId}`;
        const result = await schedules.trigger(targetTask.id, {
          triggerKind: 'agent',
          projectId,
          input: args.input,
          idempotencyKey: args.idempotencyKey,
          triggerSource,
          chainDepth: nextChainDepth,
          visitedTaskIds,
          allowPaused: false,
        });
        return {
          task: {
            id: targetTask.id,
            executorKind: targetTask.executorKind,
            slug: targetTask.slug,
            title: targetTask.title,
          },
          run: result.run,
          deduplicated: result.deduplicated,
        };
      },
    ),
    custom(
      'get_scheduled_task_run',
      'Read the status and result metadata (including exitCode, stdout, stderr, and outputChanged for script tasks) of a previously triggered automation task run in the current project.',
      {
        runRecordId: z
          .string()
          .trim()
          .min(1)
          .describe('Scheduled task run record ID (run.id) returned by trigger_scheduled_task.'),
      },
      async (args) => {
        verifyCurrent();
        assertEnabled();
        const record = schedules.getRun(args.runRecordId);
        const task = schedules.get(record.taskId);
        if (task.projectId !== projectId) {
          throw new AppError('NOT_FOUND', '当前项目不存在该任务运行记录。', 404);
        }
        return {
          task: {
            id: task.id,
            executorKind: task.executorKind,
            slug: task.slug,
            title: task.title,
          },
          run: record,
        };
      },
    ),
  );
}
