/**
 * @file 定义通用实时任务日志流（LogStream）的跨端共享数据契约与校验 Schema。
 * @implementation 面向多步骤后台任务（分支验收、预合并集成门禁、插件构建等）提供步骤级进度、单调字符偏移增量分页与瞬态 SSE 更新信标契约；响应侧统一采用 z.looseObject 保持前向兼容。
 * @updated 2026-12-26T12:15:00+08:00
 */
import { z } from 'zod';

export const LOG_STREAM_ID_RE = /^ls_[a-zA-Z0-9_-]{8,76}$/;

export const logStreamStatusSchema = z.enum(['running', 'succeeded', 'failed', 'cancelled']);
export type LogStreamStatus = z.infer<typeof logStreamStatusSchema>;

export const logStreamStepStatusSchema = z.enum([
  'pending',
  'running',
  'succeeded',
  'failed',
  'skipped',
  'cancelled',
]);
export type LogStreamStepStatus = z.infer<typeof logStreamStepStatusSchema>;

export const logStreamStepSchema = z.looseObject({
  id: z.string().min(1),
  index: z.int().nonnegative(),
  total: z.int().positive(),
  label: z.string().min(1),
  command: z.string().optional(),
  status: logStreamStepStatusSchema,
  startedAt: z.string().optional(),
  finishedAt: z.string().optional(),
  durationMs: z.number().nonnegative().optional(),
  exitCode: z.int().optional(),
  timedOut: z.boolean().optional(),
  startOffset: z.int().nonnegative(),
  endOffset: z.int().nonnegative().optional(),
});
export type LogStreamStep = z.infer<typeof logStreamStepSchema>;

export const logStreamMetaSchema = z.looseObject({
  streamId: z.string().min(1),
  projectId: z.string().optional(),
  scopeKind: z.string().min(1),
  scopeId: z.string().min(1),
  title: z.string().min(1),
  subtitle: z.string().optional(),
  status: logStreamStatusSchema,
  steps: z.array(logStreamStepSchema),
  activeStepIndex: z.int().min(-1),
  totalChars: z.int().nonnegative(),
  truncated: z.boolean(),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
  finishedAt: z.string().optional(),
  error: z.string().optional(),
});
export type LogStreamMeta = z.infer<typeof logStreamMetaSchema>;

export const logStreamOutputPageSchema = z.looseObject({
  streamId: z.string().min(1),
  text: z.string(),
  offset: z.int().nonnegative(),
  nextOffset: z.int().nonnegative().nullable(),
  totalChars: z.int().nonnegative(),
  truncated: z.boolean(),
  status: logStreamStatusSchema,
  eof: z.boolean(),
});
export type LogStreamOutputPage = z.infer<typeof logStreamOutputPageSchema>;

export const logStreamUpdatedEventSchema = z.looseObject({
  streamId: z.string().min(1),
  projectId: z.string().optional(),
  scopeKind: z.string().min(1),
  scopeId: z.string().min(1),
  status: logStreamStatusSchema,
  activeStepIndex: z.int().min(-1),
  totalChars: z.int().nonnegative(),
  updatedAt: z.string().min(1),
});
export type LogStreamUpdatedEvent = z.infer<typeof logStreamUpdatedEventSchema>;

export const logStreamListResponseSchema = z.looseObject({
  streams: z.array(logStreamMetaSchema),
});
export type LogStreamListResponse = z.infer<typeof logStreamListResponseSchema>;

export const cancelLogStreamResponseSchema = z.looseObject({
  streamId: z.string().min(1),
  cancelled: z.boolean(),
  meta: logStreamMetaSchema,
});
export type CancelLogStreamResponse = z.infer<typeof cancelLogStreamResponseSchema>;
