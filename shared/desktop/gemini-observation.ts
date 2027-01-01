/**
 * @file 定义内置 Gemini 页面的固定字段观测合同。
 * @implementation 使用同一 Zod Schema 校验 Electron 与运行时之间的会话信号和临时控件引用，覆盖 Neon 模型选择。
 * @updated 2027-01-02T03:03:54+08:00
 */
import { z } from 'zod';

export const geminiWebOrigin = 'https://gemini.google.com';
const refSchema = z
  .string()
  .regex(/^r[1-9]\d*-[1-9]\d*$/)
  .max(64);

export const geminiObservationSchema = z.strictObject({
  url: z.string(),
  mode: z.enum(['task', 'chat', 'unknown']),
  inputReady: z.boolean(),
  inputText: z.string(),
  generating: z.boolean(),
  userCount: z.int().nonnegative(),
  lastUserText: z.string(),
  replyCount: z.int().nonnegative(),
  lastReplyText: z.string(),
  blocked: z.enum(['auth', 'approval', 'error', 'none']),
  neonSelected: z.boolean().optional(),
  modelRef: refSchema.optional(),
  neonRef: refSchema.optional(),
  taskRef: refSchema.optional(),
  inputRef: refSchema.optional(),
  sendRef: refSchema.optional(),
});

export type GeminiObservation = z.infer<typeof geminiObservationSchema>;
