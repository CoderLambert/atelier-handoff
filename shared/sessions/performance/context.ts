/**
 * @file 定义会话窗口关联记录和提问索引的请求边界。
 * @implementation 限制关联 ID 与目录条数，绑定查询代次且只返回提问预览。
 * @updated 2027-01-01T13:25:00+08:00
 */
import { z } from 'zod';
import {
  transcriptGenerationFields,
  transcriptIdSchema,
  transcriptResponseFields,
} from './identity.js';
const ids = z.array(transcriptIdSchema).max(640);
export const transcriptContextSchema = z.strictObject({
  ...transcriptGenerationFields,
  partMessageIds: ids.default([]),
  runIds: ids,
  artifactIds: ids,
  subagentIds: ids,
  attachmentIds: ids,
  userIds: ids,
});
export type TranscriptContextRequest = z.infer<typeof transcriptContextSchema>;
export const transcriptQuestionsSchema = z.object({
  scope: transcriptResponseFields.scope,
  items: z
    .array(z.object({ id: transcriptIdSchema, text: z.string().max(160), createdAt: z.string() }))
    .max(96),
  before: z.int().positive().nullable(),
});
