/**
 * @file 解码项目知识整理快照。
 * @implementation 沿用共享枚举、数量和字段边界，允许建议、经验与 Skill 返回扩展元数据。
 * @updated 2027-01-01T02:16:00+08:00
 */
import { z } from 'zod';
import { curatorViewSchema } from '@shared/memory/curator';

const shape = curatorViewSchema.shape;
export const curatorResponseSchema = z.looseObject({
  ...shape,
  findings: z.array(z.looseObject(shape.findings.element.shape)).max(24),
  experiences: z.array(z.looseObject(shape.experiences.element.shape)).max(64),
  skills: z.array(z.looseObject(shape.skills.element.shape)).max(16),
});
