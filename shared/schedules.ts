/**
 * @file 定义定时任务与运行历史的共享 Schema 与类型契约。
 * @implementation 用 Zod 统一前后端、HTTP 接口、MCP 工具与 SQLite 持久层的调度规则、AI/脚本双执行器字段、变更检测、回调联动、状态校验及高危脚本识别。
 * @updated 2026-12-29T03:55:00-08:00
 */
import { z } from 'zod';
import { reasoningEfforts } from './providers/models.js';

export const scheduleExecutorKindSchema = z.enum(['agent', 'script']);
export type ScheduleExecutorKind = z.infer<typeof scheduleExecutorKindSchema>;

export const scheduleScriptEnvPolicySchema = z.enum(['host_inherit']);
export type ScheduleScriptEnvPolicy = z.infer<typeof scheduleScriptEnvPolicySchema>;

export const scheduleCallbackConditionSchema = z.enum([
  'on_error',
  'on_change',
  'on_attention',
  'always',
]);
export type ScheduleCallbackCondition = z.infer<typeof scheduleCallbackConditionSchema>;

export const scheduleTargetModeSchema = z.enum(['session', 'new_once', 'new']);

export const scheduleExecutionPreferenceSchema = z.enum(['project-v1', 'native-v1']);
export const scheduleModelSchema = z.string().trim().min(1).max(200).regex(/^\S+$/u);
export const scheduleEffortSchema = z.enum(reasoningEfforts);
export type ScheduleExecutionPreference = z.infer<typeof scheduleExecutionPreferenceSchema>;
export type ScheduleTargetMode = z.infer<typeof scheduleTargetModeSchema>;

export const scheduleMisfirePolicySchema = z.enum(['run_once', 'skip']);
export type ScheduleMisfirePolicy = z.infer<typeof scheduleMisfirePolicySchema>;

export const scheduleOverlapPolicySchema = z.enum(['skip', 'queue']);
export type ScheduleOverlapPolicy = z.infer<typeof scheduleOverlapPolicySchema>;

export const scheduleNotifyPolicySchema = z.enum([
  'always',
  'on_error',
  'on_attention',
  'on_change',
  'never',
]);
export type ScheduleNotifyPolicy = z.infer<typeof scheduleNotifyPolicySchema>;

export const scheduleStatusSchema = z.enum(['active', 'paused', 'ended']);
export type ScheduleStatus = z.infer<typeof scheduleStatusSchema>;

export const scheduleRunTriggerKindSchema = z.enum([
  'scheduled',
  'manual',
  'misfire',
  'agent',
  'webhook',
  'script',
]);
export type ScheduleRunTriggerKind = z.infer<typeof scheduleRunTriggerKindSchema>;

export const scheduleRunStatusSchema = z.enum(['dispatched', 'completed', 'failed', 'skipped']);
export type ScheduleRunStatus = z.infer<typeof scheduleRunStatusSchema>;

export const scheduleCreatedBySchema = z.enum(['user', 'agent']);
export type ScheduleCreatedBy = z.infer<typeof scheduleCreatedBySchema>;

export const scheduleSlugSchema = z
  .string()
  .trim()
  .min(2, '任务别名至少需要 2 个字符。')
  .max(64, '任务别名不能超过 64 个字符。')
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, '任务别名仅支持小写字母、数字和连字符（如 daily-sync）。');
export type ScheduleSlug = z.infer<typeof scheduleSlugSchema>;

const hhmmRegex = /^([01]\d|2[0-3]):[0-5]\d$/;

export const scheduleManualTimingSchema = z
  .object({
    kind: z.literal('manual'),
  })
  .strict();

export const scheduleOnceTimingSchema = z
  .object({
    kind: z.literal('once'),
    runAt: z.string().datetime({ offset: true }),
  })
  .strict();

export const scheduleIntervalTimingSchema = z
  .object({
    kind: z.literal('interval'),
    everySeconds: z.number().int().min(60).max(31_536_000),
    anchorAt: z.string().datetime({ offset: true }).optional(),
  })
  .strict();

export const scheduleDailyTimingSchema = z
  .object({
    kind: z.literal('daily'),
    time: z.string().regex(hhmmRegex, '时间格式需为 HH:mm'),
    everyDays: z.number().int().min(1).max(365).default(1),
  })
  .strict();

export const scheduleWeeklyTimingSchema = z
  .object({
    kind: z.literal('weekly'),
    time: z.string().regex(hhmmRegex, '时间格式需为 HH:mm'),
    weekdays: z
      .array(z.number().int().min(1).max(7))
      .min(1)
      .max(7)
      .refine((days) => new Set(days).size === days.length, '星期不能重复'),
  })
  .strict();

export const scheduleCronTimingSchema = z
  .object({
    kind: z.literal('cron'),
    expression: z.string().trim().min(9).max(120),
  })
  .strict();

export const scheduleTimingSchema = z.discriminatedUnion('kind', [
  scheduleManualTimingSchema,
  scheduleOnceTimingSchema,
  scheduleIntervalTimingSchema,
  scheduleDailyTimingSchema,
  scheduleWeeklyTimingSchema,
  scheduleCronTimingSchema,
]);
export type ScheduleTiming = z.infer<typeof scheduleTimingSchema>;

export const runScheduleMetaSchema = z
  .object({
    taskId: z.string().min(1),
    taskName: z.string().min(1),
    triggerKind: scheduleRunTriggerKindSchema,
    scheduledFor: z.string().datetime({ offset: true }),
    triggerSource: z.string().min(1).max(200).optional(),
    chainDepth: z.number().int().min(0).optional(),
    visitedTaskIds: z.array(z.string().min(1)).max(16).optional(),
  })
  .strict();
export type RunScheduleMeta = z.infer<typeof runScheduleMetaSchema>;

export const SCHEDULE_SCRIPT_DEFAULT_TIMEOUT_MS = 60_000;
export const SCHEDULE_SCRIPT_MIN_TIMEOUT_MS = 5_000;
export const SCHEDULE_SCRIPT_MAX_TIMEOUT_MS = 1_800_000;
export const SCHEDULE_SCRIPT_MAX_OUTPUT_BYTES = 64 * 1024;
export const SCHEDULE_SCRIPT_CONCURRENCY_CAP = 4;
export const SCHEDULE_SCRIPT_LIVE_FLUSH_INTERVAL_MS = 200;
export const SCHEDULE_SCRIPT_LIVE_CHUNK_MAX_BYTES = 16 * 1024;

export const scheduleRunOutputEventSchema = z.looseObject({
  taskId: z.string().min(1),
  runRecordId: z.string().min(1),
  stream: z.enum(['stdout', 'stderr']),
  seq: z.number().int().min(1),
  chunk: z.string(),
  truncated: z.boolean(),
  elapsedMs: z.number().int().min(0),
});
export type ScheduleRunOutputEvent = z.infer<typeof scheduleRunOutputEventSchema>;

export const scheduleRunLiveOutputResponseSchema = z.discriminatedUnion('active', [
  z.looseObject({
    active: z.literal(false),
  }),
  z.looseObject({
    active: z.literal(true),
    taskId: z.string().min(1),
    runRecordId: z.string().min(1),
    stdout: z.string(),
    stderr: z.string(),
    truncated: z.boolean(),
    seq: z.number().int().min(0),
    elapsedMs: z.number().int().min(0),
  }),
]);
export type ScheduleRunLiveOutputResponse = z.infer<typeof scheduleRunLiveOutputResponseSchema>;

export const scheduledTaskSchema = z
  .object({
    id: z.string().min(1),
    projectId: z.string().min(1),
    executorKind: scheduleExecutorKindSchema.default('agent'),
    slug: scheduleSlugSchema.nullable(),
    targetMode: scheduleTargetModeSchema,
    targetSessionId: z.string().min(1).nullable(),
    agentRevisionId: z.string().min(1).nullable(),
    model: scheduleModelSchema.nullable(),
    effort: scheduleEffortSchema.nullable(),
    title: z.string().min(1).max(160),
    prompt: z.string().min(1).max(32_000),
    scriptCwd: z.string().max(500).nullable().default(null),
    scriptEnvPolicy: scheduleScriptEnvPolicySchema.default('host_inherit'),
    callbackCondition: scheduleCallbackConditionSchema.nullable().default(null),
    callbackTaskId: z.string().min(1).max(160).nullable().default(null),
    notifyTelegram: z.boolean().default(false),
    notifyTelegramChatId: z.string().trim().min(1).max(120).nullable().default(null),
    timing: scheduleTimingSchema,
    timeZone: z.string().min(1).max(100),
    mode: z.enum(['readonly', 'edit']),
    executionPreference: scheduleExecutionPreferenceSchema,
    approvalMode: z.literal('automatic').nullable(),
    maxSearchChargeFen: z.number().int().min(0).max(100_000),
    timeoutMs: z.number().int().min(5_000).max(3_600_000).nullable(),
    misfirePolicy: scheduleMisfirePolicySchema,
    overlapPolicy: scheduleOverlapPolicySchema,
    notifyPolicy: scheduleNotifyPolicySchema,
    remoteTriggerEnabled: z.boolean(),
    hasTriggerToken: z.boolean(),
    status: scheduleStatusSchema,
    pauseReason: z.string().max(200).nullable(),
    nextRunAt: z.string().datetime({ offset: true }).nullable(),
    lastRunAt: z.string().datetime({ offset: true }).nullable(),
    consecutiveFailures: z.number().int().min(0),
    createdBy: scheduleCreatedBySchema,
    createdSessionId: z.string().min(1).nullable(),
    createdAt: z.string().datetime({ offset: true }),
    updatedAt: z.string().datetime({ offset: true }),
  })
  .strict();
export type ScheduledTask = z.infer<typeof scheduledTaskSchema>;

export const scheduledTaskRunSchema = z
  .object({
    id: z.string().min(1),
    taskId: z.string().min(1),
    triggerKind: scheduleRunTriggerKindSchema,
    scheduledFor: z.string().datetime({ offset: true }),
    targetSessionId: z.string().min(1).nullable(),
    runId: z.string().min(1).nullable(),
    promptSnapshot: z.string(),
    status: scheduleRunStatusSchema,
    skipReason: z.string().nullable(),
    error: z.string().nullable(),
    exitCode: z.number().int().nullable().default(null),
    durationMs: z.number().int().min(0).nullable().default(null),
    stdout: z.string().nullable().default(null),
    stderr: z.string().nullable().default(null),
    outputTruncated: z.boolean().default(false),
    outputHash: z.string().max(128).nullable().default(null),
    outputChanged: z.boolean().nullable().default(null),
    idempotencyKey: z.string().min(1).max(200).nullable(),
    triggerSource: z.string().min(1).max(200).nullable(),
    chainDepth: z.number().int().min(0),
    createdAt: z.string().datetime({ offset: true }),
    finishedAt: z.string().datetime({ offset: true }).nullable(),
  })
  .strict();
export type ScheduledTaskRun = z.infer<typeof scheduledTaskRunSchema>;

export const scheduledTaskResponseSchema = z.object({ task: scheduledTaskSchema });
export type ScheduledTaskResponse = z.infer<typeof scheduledTaskResponseSchema>;

export const scheduledTaskListResponseSchema = z.object({ items: z.array(scheduledTaskSchema) });
export type ScheduledTaskListResponse = z.infer<typeof scheduledTaskListResponseSchema>;

export const scheduledTaskRunResponseSchema = z.object({ run: scheduledTaskRunSchema });
export type ScheduledTaskRunResponse = z.infer<typeof scheduledTaskRunResponseSchema>;

export const scheduledTaskRunListResponseSchema = z.object({
  items: z.array(scheduledTaskRunSchema),
});
export type ScheduledTaskRunListResponse = z.infer<typeof scheduledTaskRunListResponseSchema>;

export const scheduleTriggerTokenResponseSchema = z.object({
  task: scheduledTaskSchema,
  token: z.string(),
});
export type ScheduleTriggerTokenResponse = z.infer<typeof scheduleTriggerTokenResponseSchema>;

export const scheduleDeleteResponseSchema = z.object({ deleted: z.literal(true) });

export const createScheduledTaskInputSchema = z
  .object({
    projectId: z.string().min(1),
    executorKind: scheduleExecutorKindSchema.default('agent'),
    slug: scheduleSlugSchema.nullable().optional(),
    title: z.string().trim().min(1).max(160),
    prompt: z.string().trim().min(1).max(32_000),
    scriptCwd: z.string().trim().max(500).nullable().optional(),
    scriptEnvPolicy: scheduleScriptEnvPolicySchema.default('host_inherit'),
    callbackCondition: scheduleCallbackConditionSchema.nullable().optional(),
    callbackTaskId: z.string().trim().min(1).max(160).nullable().optional(),
    notifyTelegram: z.boolean().default(false),
    notifyTelegramChatId: z.string().trim().min(1).max(120).nullable().default(null),
    timing: scheduleTimingSchema,
    timeZone: z.string().trim().min(1).max(100).optional(),
    targetMode: scheduleTargetModeSchema.default('new_once'),
    targetSessionId: z.string().min(1).nullable().optional(),
    agentRevisionId: z.string().min(1).nullable().optional(),
    model: scheduleModelSchema.nullable().optional(),
    effort: scheduleEffortSchema.nullable().optional(),
    mode: z.enum(['readonly', 'edit']).default('readonly'),
    executionPreference: scheduleExecutionPreferenceSchema.default('project-v1'),
    approvalMode: z.literal('automatic').nullable().optional(),
    maxSearchChargeFen: z.number().int().min(0).max(100_000).default(0),
    timeoutMs: z.number().int().min(5_000).max(3_600_000).nullable().optional(),
    misfirePolicy: scheduleMisfirePolicySchema.default('run_once'),
    overlapPolicy: scheduleOverlapPolicySchema.default('skip'),
    notifyPolicy: scheduleNotifyPolicySchema.default('on_error'),
  })
  .strict();
export type CreateScheduledTaskInput = z.input<typeof createScheduledTaskInputSchema>;

export const updateScheduledTaskInputSchema = z
  .object({
    expectedUpdatedAt: z.string().datetime({ offset: true }).optional(),
    slug: scheduleSlugSchema.nullable().optional(),
    title: z.string().trim().min(1).max(160).optional(),
    prompt: z.string().trim().min(1).max(32_000).optional(),
    scriptCwd: z.string().trim().max(500).nullable().optional(),
    scriptEnvPolicy: scheduleScriptEnvPolicySchema.optional(),
    callbackCondition: scheduleCallbackConditionSchema.nullable().optional(),
    callbackTaskId: z.string().trim().min(1).max(160).nullable().optional(),
    notifyTelegram: z.boolean().optional(),
    notifyTelegramChatId: z.string().trim().min(1).max(120).nullable().optional(),
    timing: scheduleTimingSchema.optional(),
    timeZone: z.string().trim().min(1).max(100).optional(),
    targetMode: scheduleTargetModeSchema.optional(),
    targetSessionId: z.string().min(1).nullable().optional(),
    agentRevisionId: z.string().min(1).nullable().optional(),
    model: scheduleModelSchema.nullable().optional(),
    effort: scheduleEffortSchema.nullable().optional(),
    mode: z.enum(['readonly', 'edit']).optional(),
    executionPreference: scheduleExecutionPreferenceSchema.optional(),
    approvalMode: z.literal('automatic').nullable().optional(),
    maxSearchChargeFen: z.number().int().min(0).max(100_000).optional(),
    timeoutMs: z.number().int().min(5_000).max(3_600_000).nullable().optional(),
    misfirePolicy: scheduleMisfirePolicySchema.optional(),
    overlapPolicy: scheduleOverlapPolicySchema.optional(),
    notifyPolicy: scheduleNotifyPolicySchema.optional(),
    status: z.enum(['active', 'paused']).optional(),
  })
  .strict();
export type UpdateScheduledTaskInput = z.infer<typeof updateScheduledTaskInputSchema>;

export const generateScriptDraftInputSchema = z
  .object({
    projectId: z.string().min(1),
    goal: z.string().trim().min(2).max(4_000),
    existingScript: z.string().max(32_000).optional(),
    model: scheduleModelSchema.nullable().optional(),
  })
  .strict();
export type GenerateScriptDraftInput = z.infer<typeof generateScriptDraftInputSchema>;

export const scriptDraftSchema = z
  .object({
    title: z.string().trim().min(1).max(160),
    script: z.string().trim().min(1).max(32_000),
    suggestedTiming: scheduleTimingSchema.optional(),
    explanation: z.string().trim().max(1_000).optional(),
    requiredTools: z.array(z.string().trim().min(1).max(60)).max(12).optional(),
  })
  .strict();
export type ScriptDraft = z.infer<typeof scriptDraftSchema>;

export const scriptDraftResponseSchema = z.object({ draft: scriptDraftSchema });
export type ScriptDraftResponse = z.infer<typeof scriptDraftResponseSchema>;

export const SCHEDULE_TRIGGER_INPUT_MAX_LENGTH = 8_000;
export const SCHEDULE_MAX_CHAIN_DEPTH = 3;
export const SCHEDULE_REMOTE_RATE_LIMIT_PER_MINUTE = 30;

export const triggerScheduledTaskBodySchema = z
  .object({
    input: z.string().trim().min(1).max(SCHEDULE_TRIGGER_INPUT_MAX_LENGTH).optional(),
    idempotencyKey: z.string().trim().min(1).max(160).optional(),
    allowPaused: z.boolean().optional(),
  })
  .strict();
export type TriggerScheduledTaskBody = z.infer<typeof triggerScheduledTaskBodySchema>;

export const SCHEDULE_CONSECUTIVE_FAILURE_LIMIT = 5;
export const SCHEDULE_HISTORY_LIMIT = 200;
export const SCHEDULE_MIN_NEW_SESSION_INTERVAL_SECONDS = 300;

export const telegramScheduleAlertSchema = z
  .object({
    id: z.string().min(1),
    chatId: z.string().min(1),
    taskId: z.string().min(1),
    taskTitle: z.string().min(1),
    executorKind: scheduleExecutorKindSchema,
    status: scheduleRunStatusSchema,
    text: z.string().min(1),
    createdAt: z.string().datetime({ offset: true }),
  })
  .strict();
export type TelegramScheduleAlert = z.infer<typeof telegramScheduleAlertSchema>;

const HIGH_RISK_SCRIPT_PATTERNS: readonly RegExp[] = [
  /\b(?:shutdown|reboot|poweroff|halt)\b/iu,
  /\binit\s+[06]\b/u,
  /\bsystemctl\s+(?:poweroff|reboot|halt|suspend|hibernate)\b/iu,
  /\brm\s+(?:-[A-Za-z]*[rf][A-Za-z]*|--(?:recursive|force))\b/u,
  /\bgit\s+(?:reset\s+--hard|clean\s+-[A-Za-z]*f|push\s+(?:--force|-f)\b)/u,
  /\b(?:mkfs(?:\.[A-Za-z0-9_-]+)?\b|dd\s+if=|(?:killall|pkill\s+-9)\b)/u,
];

/**
 * 识别手动一键执行前建议弹出二次确认的高危脚本特征（仅作 UI 防误触，不作为安全沙箱边界）。
 */
export function isHighRiskScheduleScript(script: string): boolean {
  const activeLines = script
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('#'))
    .join('\n');
  if (!activeLines) return false;
  return HIGH_RISK_SCRIPT_PATTERNS.some((pattern) => pattern.test(activeLines));
}
