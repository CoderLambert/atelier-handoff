/**
 * @file 定义引擎可用性、新会话和投递目标的 HTTP 契约。
 * @implementation 请求限定用户可选择字段。响应只投影工作区、引擎代次和公开能力，不包含原生会话标识与本机配置。
 * @updated 2027-01-01T20:25:00+08:00
 */
import { codexEffortSchema } from '#shared/sessions/interop/codex.js';
import { z } from 'zod';
import { permissionTierSchema } from '#shared/run/permission-tier.js';
import { engineBindingSchema, engineCapabilitiesSchema, identifier } from './binding.js';

const engine = engineBindingSchema.shape.engine;
export const interopCreateSchema = z.strictObject({
  projectId: identifier,
  engine,
  model: identifier.optional(),
  draftId: z.uuid().optional(),
});
export const interopTargetSchema = z.looseObject({
  sessionId: identifier,
  engine,
  generation: z.int().nonnegative(),
  scope: z.looseObject({
    kind: z.literal('workspace'),
    projectId: identifier,
    worktreeId: identifier.nullish(),
  }),
});
export const interopEngineSchema = z.looseObject({
  engine,
  available: z.boolean(),
  reason: z.string().optional(),
  models: z.array(z.string()),
  codexTrusted: z.boolean().optional(),
  codexModels: z
    .array(
      z.object({
        model: identifier,
        efforts: z.array(codexEffortSchema),
        defaultEffort: codexEffortSchema.optional(),
      }),
    )
    .optional(),
  capabilities: z.looseObject(engineCapabilitiesSchema.shape),
  approvalModes: z.array(permissionTierSchema),
  tools: z.array(z.string()),
  pluginReads: z.boolean().optional(),
  nativePolicy: z.enum(['claude', 'codex', 'read_only', 'unavailable']),
});
export const interopEnginesSchema = z.looseObject({
  engines: z.array(interopEngineSchema),
  target: interopTargetSchema.optional(),
});
export const interopCreatedSchema = z.looseObject({ target: interopTargetSchema });
export type InteropTarget = z.infer<typeof interopTargetSchema>;
export type InteropEngine = z.infer<typeof interopEngineSchema>;
export type InteropCreate = z.infer<typeof interopCreateSchema>;
