/**
 * @file 定义本机个人偏好的封闭行为目录、读取及确认契约。
 * @implementation 互斥维度限制单项选择，全局配置和项目开关独立校验版本，禁止接收项目正文。
 * @updated 2027-01-01T01:18:00+08:00
 */
import { z } from 'zod';

export const personalChoiceSchema = z.enum([
  'chinese',
  'english',
  'concise',
  'detailed',
  'conclusion',
  'plan',
  'research',
  'visuals',
  'noRepeat',
]);
export type PersonalChoice = z.infer<typeof personalChoiceSchema>;

export function personalDimension(choice: PersonalChoice) {
  if (choice === 'chinese' || choice === 'english') return 'language';
  if (choice === 'concise' || choice === 'detailed') return 'length';
  return choice;
}

export const personalChoicesSchema = z
  .array(personalChoiceSchema)
  .max(7)
  .refine((choices) => new Set(choices.map(personalDimension)).size === choices.length);
export const personalMemorySchema = z.strictObject({
  revision: z.int().nonnegative(),
  projectRevision: z.int().nonnegative(),
  choices: personalChoicesSchema,
  enabled: z.boolean(),
});
export type PersonalMemory = z.infer<typeof personalMemorySchema>;
export const savePersonalMemorySchema = personalMemorySchema.extend({ confirmed: z.literal(true) });
export type SavePersonalMemory = z.infer<typeof savePersonalMemorySchema>;
export const personalPreviewSchema = z.strictObject({
  available: z.boolean(),
  choices: z.array(personalChoiceSchema).max(personalChoiceSchema.options.length),
});
export type PersonalPreview = z.infer<typeof personalPreviewSchema>;
