/**
 * @file 解码个人偏好与项目预览的响应。
 * @implementation 沿用共享字段与互斥约束，允许未来响应扩充元数据，写入时另按确认契约选择字段。
 * @updated 2027-01-01T01:20:00+08:00
 */
import { z } from 'zod';
import { personalMemorySchema, personalPreviewSchema } from '@shared/memory/personal';

export const personalMemoryResponseSchema = z.looseObject(personalMemorySchema.shape);
export const personalPreviewResponseSchema = z.looseObject(personalPreviewSchema.shape);
