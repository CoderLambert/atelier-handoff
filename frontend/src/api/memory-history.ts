/**
 * @file 解码项目历史检索结果与来源复验响应。
 * @implementation 复用共享字段校验与批次上限，允许扩展响应元数据，游标只保留下一批可提交的字段。
 * @updated 2027-01-01T02:25:00+08:00
 */
import { z } from 'zod';
import { historyViewSchema, historyVerifiedSchema } from '@shared/memory/history';

const shape = historyViewSchema.shape;
const hit = shape.hits.element.shape;
export const historyResponseSchema = z.looseObject({
  ...shape,
  hits: z
    .array(
      z.looseObject({
        ...hit,
        context: z.array(z.looseObject(hit.context.element.shape)).max(2),
      }),
    )
    .max(12),
  next: z.object(shape.next.unwrap().shape).nullable().pipe(shape.next),
});
export const historyVerifiedResponseSchema = z.looseObject(historyVerifiedSchema.shape);
