/**
 * @file 本机引擎状态与受控设置动作。
 * @implementation 统一声明本机引擎标识与名称，仅公开受控设置和模型状态。
 * @updated 2027-01-01T16:34:00+08:00
 */
import { z } from 'zod';
export const localEngineIds = ['codex', 'acp', 'opencode', 'pi'] as const;
export const localEngineNames = {
  codex: 'Codex',
  acp: 'GitHub Copilot',
  opencode: 'OpenCode',
  pi: 'Pi',
} as const satisfies Record<(typeof localEngineIds)[number], string>;
const engine = z.enum(localEngineIds);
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
