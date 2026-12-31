/**
 * @file 解码 Skill 提炼建议和可撤销版本。
 * @implementation 沿用共享字段约束和数量边界，保留建议、历史及响应的扩展元数据。
 * @updated 2027-01-01T02:05:00+08:00
 */
import { z } from 'zod';
import { skillEvolutionViewSchema } from '@shared/memory/skill-evolution';

const shape = skillEvolutionViewSchema.shape;
export const skillEvolutionResponseSchema = z.looseObject({
  ...shape,
  proposals: z.array(z.looseObject(shape.proposals.element.shape)).max(8),
  history: z.array(z.looseObject(shape.history.element.shape)).max(16),
});
