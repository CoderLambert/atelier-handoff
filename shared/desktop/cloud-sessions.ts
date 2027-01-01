/**
 * @file 定义云端 Web 会话启动与 Gemini 任务轮次协议。
 * @implementation 供服务端 HTTP 路由与桌面面板共享请求校验和轮次状态。
 * @updated 2027-01-02T00:08:15+08:00
 */
import { z } from 'zod';
import { desktopBrowserProjectIdSchema, desktopBrowserUrlSchema } from './browser.js';

export const cloudSessionLaunchModeSchema = z.enum(['prefill', 'auto-send']);
export const cloudSessionKindSchema = z.enum(['task', 'chat']);

export const cloudSessionLaunchStatusSchema = z.enum([
  'prefilled',
  'sent',
  'needs_human_auth',
  'fallback_clipboard',
  'failed',
]);

export const cloudSessionLaunchTaskSchema = z.strictObject({
  branchName: z.string().trim().min(1).max(200),
  promptText: z.string().trim().min(1).max(32_000),
  entryUrl: desktopBrowserUrlSchema.optional(),
});

export const cloudSessionLaunchRequestSchema = z.strictObject({
  projectId: desktopBrowserProjectIdSchema,
  providerId: z.string().trim().min(1).max(64).optional(),
  sessionKind: cloudSessionKindSchema.optional(),
  mode: cloudSessionLaunchModeSchema.optional(),
  staggerMs: z.int().min(0).max(15_000).optional(),
  tasks: z.array(cloudSessionLaunchTaskSchema).min(1).max(6),
});

export const cloudSessionLaunchResultItemSchema = z.looseObject({
  branchName: z.string(),
  providerId: z.string(),
  status: cloudSessionLaunchStatusSchema,
  tabId: z.string().min(1).optional(),
  currentUrl: z.string().optional(),
  sessionUrl: z.string().optional(),
  promptText: z.string(),
  message: z.string(),
});

export const cloudSessionLaunchResponseSchema = z.looseObject({
  results: z.array(cloudSessionLaunchResultItemSchema),
});

export type CloudSessionLaunchRequestPayload = z.infer<typeof cloudSessionLaunchRequestSchema>;
export type CloudSessionLaunchResponsePayload = z.infer<typeof cloudSessionLaunchResponseSchema>;
export type CloudSessionLaunchResultItem = z.infer<typeof cloudSessionLaunchResultItemSchema>;

const cloudTurnIdSchema = z.string().trim().min(1).max(200);
const cloudTurnProject = { projectId: desktopBrowserProjectIdSchema };

export const geminiTaskEntryUrlSchema = desktopBrowserUrlSchema.refine((value) => {
  try {
    const url = new URL(value);
    return (
      url.origin === 'https://gemini.google.com' &&
      !url.username &&
      !url.password &&
      !url.searchParams.has('authuser') &&
      /^(?:\/u\/\d+)?\/app\/?$/u.test(url.pathname)
    );
  } catch {
    return false;
  }
});

const cloudTurnStatusSchema = z.enum([
  'preparing',
  'submitting',
  'waiting',
  'completed',
  'uncertain',
  'paused',
  'failed',
  'stopped',
]);

const cloudTurnSchema = z.looseObject({
  turnId: z.string(),
  requestId: z.string(),
  branchName: z.string(),
  status: cloudTurnStatusSchema,
  turnCount: z.int().positive(),
  tabId: z.string().min(1).optional(),
  sessionUrl: z.string().optional(),
  replyText: z.string().optional(),
  replyTruncated: z.boolean().optional(),
  message: z.string().optional(),
  canFollowUp: z.boolean().optional(),
  startup: z
    .strictObject({
      samples: z
        .array(
          z.strictObject({
            attempt: z.union([z.literal(1), z.literal(2)]),
            elapsedMs: z.number().nonnegative(),
            mode: z.enum(['chat', 'task', 'unknown']),
            inputReady: z.boolean(),
            inputControl: z.boolean(),
            taskControl: z.boolean(),
            generating: z.boolean(),
            blocked: z.enum(['none', 'auth', 'approval', 'error']),
          }),
        )
        .max(100),
      firstFailure: z
        .string()
        .regex(/^[a-z_]{1,64}$/u)
        .optional(),
      recovered: z.boolean(),
      readyMs: z.number().nonnegative().optional(),
    })
    .optional(),
});

export const cloudTurnStartRequestSchema = cloudSessionLaunchTaskSchema.extend({
  ...cloudTurnProject,
  requestId: cloudTurnIdSchema,
});

export const cloudTurnStatusRequestSchema = z.strictObject(cloudTurnProject);

export const cloudTurnActionRequestSchema = cloudTurnStatusRequestSchema.extend({
  turnId: cloudTurnIdSchema,
});

export const cloudTurnFollowUpRequestSchema = cloudTurnActionRequestSchema.extend({
  requestId: cloudTurnIdSchema,
  promptText: cloudSessionLaunchTaskSchema.shape.promptText,
});

export const cloudTurnResponseSchema = z.looseObject({ turn: cloudTurnSchema });
export const cloudTurnStatusResponseSchema = z.looseObject({ turns: z.array(cloudTurnSchema) });

export type CloudTurn = z.infer<typeof cloudTurnSchema>;
export type CloudTurnStartRequest = z.infer<typeof cloudTurnStartRequestSchema>;
export type CloudTurnActionRequest = z.infer<typeof cloudTurnActionRequestSchema>;
export type CloudTurnFollowUpRequest = z.infer<typeof cloudTurnFollowUpRequestSchema>;
