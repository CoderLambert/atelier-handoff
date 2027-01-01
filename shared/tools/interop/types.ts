/**
 * @file 定义跨引擎工具的稳定来源、可序列化描述、可见性和请求契约。
 * @implementation 从严格 Zod 边界推导协议类型，调用方只能提交请求 ID、公开名及 JSON 业务参数。
 * @updated 2027-01-01T01:59:38+08:00
 */
import { z } from 'zod';

const identifier = z.string().min(1).max(256).regex(/^\S+$/u);
const toolSourceSchema = z.strictObject({
  sourceKind: z.enum([
    'builtin',
    'workbench',
    'plugin-storage',
    'plugin-worker',
    'skill',
    'external-mcp',
  ]),
  ownerId: identifier,
  localName: identifier,
});
export type ToolSource = z.infer<typeof toolSourceSchema>;

/** 包升级不改变工具身份。结构化元组避免来源分隔符造成歧义。 */
export function toolIdentity({ sourceKind, ownerId, localName }: ToolSource): string {
  return JSON.stringify([sourceKind, ownerId, localName]);
}

export const maxPublicToolNameLength = 64 - 'mcp__atelier__'.length;
export const publicToolNameSchema = z
  .string()
  .max(maxPublicToolNameLength)
  .regex(/^[A-Za-z0-9_-]+$/u);

// Task Runner 的 runId、快捷命令的 scope 是业务参数，不能用来构造执行上下文。
const reserved = new Set([
  '__proto__',
  'constructor',
  'prototype',
  'atelierTicket',
  'actor',
  'subagentId',
  'sessionId',
  'generation',
  'context',
  'sdkPromptId',
  'credentials',
  'ticket',
  'projectId',
  'worktreeId',
]);
const parameterName = z
  .string()
  .min(1)
  .refine((name) => !reserved.has(name));

// Deliberately restrict the public Draft 7 vocabulary. Arbitrary Zod metadata is private.
const scalar = z.union([z.string(), z.number(), z.boolean(), z.null()]);
const count = z.int().nonnegative().optional();
const property: z.ZodType<z.core.JSONSchema.JSONSchema> = z.lazy(() =>
  z.strictObject({
    type: z.enum(['string', 'integer', 'number', 'boolean', 'object', 'array', 'null']).optional(),
    description: z.string().optional(),
    enum: z.array(scalar).optional(),
    const: scalar.optional(),
    format: z.string().optional(),
    pattern: z.string().optional(),
    minLength: count,
    maxLength: count,
    minimum: z.number().optional(),
    maximum: z.number().optional(),
    exclusiveMinimum: z.number().optional(),
    exclusiveMaximum: z.number().optional(),
    multipleOf: z.number().positive().optional(),
    minItems: count,
    maxItems: count,
    uniqueItems: z.boolean().optional(),
    items: z.union([property, z.array(property)]).optional(),
    additionalItems: z.union([z.boolean(), property]).optional(),
    minProperties: count,
    maxProperties: count,
    properties: z.record(parameterName, property).optional(),
    propertyNames: property.optional(),
    required: z.array(parameterName).optional(),
    additionalProperties: z.union([z.boolean(), property]).optional(),
    anyOf: z.array(property).optional(),
    oneOf: z.array(property).optional(),
    allOf: z.array(property).optional(),
    not: property.optional(),
  }),
);

export const toolDescriptorSchema = z.strictObject({
  source: toolSourceSchema,
  revision: identifier,
  publicName: publicToolNameSchema,
  description: z.string().trim().min(1),
  access: z.enum(['read', 'approval', 'ui']),
  scope: z.enum(['workspace', 'workspace_free']),
  resultBudgetBytes: z.int().positive(),
  inputSchema: z.strictObject({
    $schema: z.literal('http://json-schema.org/draft-07/schema#'),
    type: z.literal('object'),
    properties: z.record(parameterName, property),
    required: z.array(parameterName).optional(),
    additionalProperties: z.literal(false),
  }),
});
export type ToolDescriptor = z.infer<typeof toolDescriptorSchema>;

export const toolVisibilitySchema = z.discriminatedUnion('status', [
  z.strictObject({ status: z.literal('visible') }),
  z.strictObject({ status: z.literal('deferred') }),
  z.strictObject({
    status: z.literal('hidden'),
    reason: z.enum([
      'undeclared',
      'missing-handler',
      'conflict',
      'unauthorized',
      'disabled',
      'unsupported',
      'disconnected',
      'revoked',
    ]),
  }),
]);

export const toolRequestSchema = z.strictObject({
  requestId: z.union([z.int(), z.string().min(1).max(256)]),
  name: publicToolNameSchema,
  // z.record skips __proto__ while copying values. Reject it before parsing.
  arguments: z
    .unknown()
    .refine(
      (value) => typeof value !== 'object' || value === null || !Object.hasOwn(value, '__proto__'),
    )
    .pipe(z.record(parameterName, z.json())),
});
