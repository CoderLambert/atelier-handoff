/**
 * @file 定义项目分屏 v1、用户动作和外部状态读取契约。
 * @implementation 递归 Zod 对象只保留布局字段，临时可见性和权限查询不进入载荷。
 * @updated 2027-01-01T00:24:15+08:00
 */
import { z } from 'zod';

export const idSchema = z.string().min(1).regex(/^\S+$/);
const axis = z.enum(['horizontal', 'vertical']);
const ratio = z.number().gt(0).lt(1);
const target = z.object({ projectId: idSchema, worktreeId: idSchema });
const pane = z.object({
  kind: z.literal('pane'),
  id: idSchema,
  tabs: z.array(idSchema),
  active: idSchema.nullable(),
});
const split = z.object({
  kind: z.literal('split'),
  id: idSchema,
  axis,
  ratio,
  get first(): z.ZodUnion<readonly [typeof pane, typeof split]> {
    return node;
  },
  get second(): z.ZodUnion<readonly [typeof pane, typeof split]> {
    return node;
  },
});
const node = z.union([pane, split]);
export const layoutSchema = z.object({
  version: z.literal(1),
  projectId: idSchema,
  root: node,
  focus: idSchema,
  git: z.object({ open: z.boolean(), target: target.nullable() }),
});
const presets = z.enum(['one', 'two', 'three', 'lead', 'four', 'six']);
const index = z.int().nonnegative().optional();
export const actionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('reset') }),
  z.object({ type: z.literal('reconcile') }),
  z.object({ type: z.literal('preset'), preset: presets }),
  z.object({ type: z.literal('focus'), paneId: idSchema }),
  z.object({ type: z.literal('open'), paneId: idSchema, sessionId: idSchema, index }),
  z.object({ type: z.literal('close'), sessionId: idSchema }),
  z.object({ type: z.literal('move'), paneId: idSchema, sessionId: idSchema, index }),
  z.object({ type: z.literal('swap'), paneId: idSchema, otherId: idSchema }),
  z.object({ type: z.literal('resize'), id: idSchema, ratio }),
  z.object({ type: z.literal('split'), paneId: idSchema, axis }),
  z.object({ type: z.literal('merge'), paneId: idSchema, into: idSchema }),
  z.object({ type: z.literal('gitOpen'), open: z.boolean() }),
  z.object({ type: z.literal('gitTarget'), target }),
]);

export type GridAction = z.infer<typeof actionSchema>;
export type GridLayout = z.infer<typeof layoutSchema>;
export type GridNode = z.infer<typeof node>;
export type Pane = z.infer<typeof pane>;
export type Preset = z.infer<typeof presets>;
type Access = 'available' | 'pending' | 'denied' | 'missing';
export interface GridContext {
  readonly projectId: string;
  readonly initialSessionId?: string;
  readonly sessionAccess: (sessionId: string) => Access;
  readonly gitAccess: (candidate: z.infer<typeof target>) => Access;
}
