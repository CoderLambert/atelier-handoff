/**
 * @file 解码当前项目学习授权、学习建议与已确认偏好。
 * @implementation 保留共享枚举与数量边界，并允许服务端扩展响应字段。
 * @updated 2027-01-01T01:45:00+08:00
 */
import { z } from 'zod';
import { learningViewSchema } from '@shared/memory/learning';

export const learningViewResponseSchema = z.looseObject({
  ...learningViewSchema.shape,
  candidates: z.array(z.looseObject(learningViewSchema.shape.candidates.element.shape)).max(9),
});
