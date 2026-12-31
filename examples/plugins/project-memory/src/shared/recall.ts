/**
 * @file 项目记忆的自动提供策略与旧版映射。
 * @implementation 共用有界的 Zod 策略，兼容缺省字段；触发词为普通文本，不执行用户正则。
 * @updated 2027-01-01T00:30:00+08:00
 */
import * as z from 'zod/mini';

const term = z.string().check(
  z.minLength(2),
  z.maxLength(48),
  z.regex(/[\p{L}\p{N}]/u),
  z.refine((value) => value === value.trim() && !/[,，\p{Cc}]/u.test(value)),
);
export const recallSchema = z.union([
  z.strictObject({ mode: z.enum(['always', 'relevant', 'manual']) }),
  z.strictObject({
    mode: z.literal('triggers'),
    terms: z.array(z.pipe(z.string().check(z.trim()), term)).check(z.minLength(1), z.maxLength(8)),
  }),
]);
export type Recall = z.infer<typeof recallSchema>;
export function effectiveRecall(item: { recall?: Recall; pinned: boolean }): Recall {
  return item.recall ?? { mode: item.pinned ? 'always' : 'relevant' };
}
export function parseTriggerList(text: string) {
  return [
    ...new Set(
      text
        .split(/[,，\n]/u)
        .map((t) => t.trim())
        .filter(Boolean),
    ),
  ];
}
