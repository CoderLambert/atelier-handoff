/**
 * @file 解码当前项目的任务经验与来源证据。
 * @implementation 复用受控证据字段和条数限制，检查验证时间是否可显示并保留未来扩展字段。
 * @updated 2027-01-01T01:55:00+08:00
 */
import { z } from 'zod';
import { experienceViewSchema } from '@shared/memory/experience';
const entry = experienceViewSchema.shape.entries.element.shape;
export const experienceViewResponseSchema = z.looseObject({
  ...experienceViewSchema.shape,
  entries: z
    .array(z.looseObject({ ...entry, verifiedAt: entry.verifiedAt.max(8_640_000_000_000_000) }))
    .max(64),
});
