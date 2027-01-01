/**
 * @file 本机引擎状态与受控设置动作。
 * @implementation 仅公开可用性和模型，不接受路径、凭据、命令或 URL。
 * @updated 2027-01-01T13:35:00+08:00
 */
import { z } from 'zod';
const engine = z.enum(['codex', 'acp']);
export const localActionSchema = z.strictObject({
  engine,
  action: z.enum(['enable', 'disable', 'login', 'cancelLogin']),
});
export const localEnginesSchema = z.looseObject({
  engines: z.array(
    z.looseObject({
      engine,
      source: z.enum(['automatic', 'configured']),
      installed: z.boolean(),
      enabled: z.boolean(),
      available: z.boolean(),
      reason: z.string().optional(),
      models: z.array(z.string()),
      loginPending: z.boolean(),
      canLogin: z.boolean(),
    }),
  ),
});
export type LocalEngines = z.infer<typeof localEnginesSchema>;
export type LocalAction = z.infer<typeof localActionSchema>;
