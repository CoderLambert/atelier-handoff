/**
 * @file 定义云端 Web 会话一键启动的共享请求与响应协议。
 * @implementation 供服务端 HTTP 路由与桌面前端联调面板共享校验 schema 与类型定义。
 * @updated 2026-12-23T05:25:00-08:00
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
