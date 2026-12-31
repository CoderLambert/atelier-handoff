/**
 * @file 定义会话引擎、持久绑定和协商能力。
 * @implementation 与模型路由分离，只有缺少 engine 字段的历史会话可默认选择 Claude。
 * @updated 2027-01-01T01:57:01+08:00
 */
import { z } from 'zod';
import { runScopeSchema } from '#shared/run/scope.js';

const engineIdSchema = z.enum(['claude', 'codex', 'acp']);
export const identifier = z.string().min(1).max(512).regex(/^\S+$/u);

// Read only the selector from a persisted record. Do not pass legacy fields to a driver.
const storedSession = z.object({ engine: z.unknown().optional() });
export function resolveSessionEngine(record: unknown) {
  const session = storedSession.parse(record);
  if (!Object.hasOwn(session, 'engine')) return { available: true, engine: 'claude' } as const;
  const result = engineIdSchema.safeParse(session.engine);
  return result.success
    ? ({ available: true, engine: result.data } as const)
    : ({ available: false, reason: 'engine_unavailable' } as const);
}

export const engineBindingSchema = z.strictObject({
  sessionId: identifier,
  engine: engineIdSchema,
  profileId: identifier.optional(),
  scope: runScopeSchema,
  nativeSessionId: identifier.nullable(),
  generation: z.int().nonnegative(),
});

// Transport support never implies authorization for an individual tool.
export const engineCapabilitiesSchema = z.strictObject({
  resume: z.boolean(),
  steer: z.boolean(),
  approvals: z.boolean(),
  mcp: z.array(z.enum(['stdio', 'http', 'sse'])),
});
